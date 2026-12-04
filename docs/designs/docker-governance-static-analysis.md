# Deterministic Docker Governance in `@francogp/auditor`

- **Author:** Franco Gastón Pellegrini
- **Status:** Draft
- **Date:** 2026-12-03

---

## Overview

`@francogp/auditor` includes 11 official `docker/skills` installed under `.agents/skills/docker-*`, yet its static auditor ([validate_docker_config.ts](../../src/suites/architecture/validate_docker_config.ts)) currently validates `.dockerignore` existence, four baseline patterns (`node_modules`, `.git`, `scratch`, `.env*`), Supabase managed artifact exclusions (`dockerignore-missing-supabase-pattern`), and the schema header in generated Supabase Compose artifacts.

This design converts the verifiable rules from `docker-build-strategies`, `docker-project-foundations`, `docker-compose-patterns`, `docker-destructive-guardrails`, and `GoogleContainerTools/distroless` into deterministic static analysis over `Dockerfile` and `compose.yaml` / `compose.yml` (`docker-compose.yml` / `docker-compose.yaml`). Host repositories (such as Node.js/Vue applications like `facturacion2` or media workers like `video-organizer`) can then catch image bloat, credential leaks, and startup race conditions before building or deploying images.

## The Problem

In Node.js, Vue, and fullstack repositories, the lack of static verification on `Dockerfile` and Compose files causes four concrete failures:

1. **Bloated production images**: Single-stage `Dockerfile`s run `npm ci`/`npm install` and `npm run build` on full base images, retaining compilers, `devDependencies` (`vite`, `typescript`, `@francogp/auditor`, `playwright`), and package caches inside the final runtime image.
2. **Mutable tags and unsafe build context**: Using `:latest` (or untagged base images) breaks reproducibility and can pull larger layers without repo changes; existing `.dockerignore` files do not exclude `**/.npmrc` in subdirectories.
3. **Credential exposure and `root` runtime execution**: Passing tokens through `ARG`/`ENV`, copying `.env` or `.npmrc` with `COPY`, or omitting a non-root `USER` in the final stage exposes secrets in `docker history` and widens process-compromise impact.
4. **Startup race conditions and literal secrets in Compose**: Services declaring `depends_on` without `condition: service_healthy` boot before Postgres or Redis accept connections, and literal secrets in `environment:` end up committed.

## Goals

- **G1 — Deterministic coverage of `Dockerfile` build and runtime hygiene**: Enforce BuildKit syntax headers, pinned base images, multi-stage separation, non-root runtime users (with `distroless` UID `65532` and exec-form `CMD`/`ENTRYPOINT` support), secret exclusion, and BuildKit cache mounts (see the Complete Rule Catalog for per-rule criteria).
- **G2 — Close `.dockerignore` leakage**: Require `**/.npmrc` alongside existing mandatory patterns (`node_modules`, `.git`, `scratch`, `.env*`), with idempotent repair in `auditor fix`.
- **G3 — Deterministic coverage of Compose hygiene**: Detect via YAML AST (`yaml.parseDocument`) unpinned images, hardcoded secrets in `environment:` or `build.args`, and `depends_on` missing healthchecks.
- **G4 — Zero overhead on non-Docker repositories**: Preserve `isDockerProjectContext` as an early gate (filtered by `exemptFiles`, `ignoreGlobs`, `paths.ignoredDirs`, and `supabaseDocker.supabaseDir`) so repositories with no active Docker artifacts return `skipped` without scanning source files.

## Non-Goals

- **NG1**: Auditing or translating advisory/agent skills (`docker-docs`, `docker-agent-config`, `docker-agent-deploy`, `docker-agent-run`, `docker-sandboxes-*`) into static rules.
- **NG2**: Invoking `docker build`, `docker compose`, or requiring the Docker daemon during `npm run auditor:lint` or `npm run auditor` (static verification does not measure final image MB or replace host build verification scripts).
- **NG3**: Automatically rewriting a single-stage `Dockerfile` to multi-stage via regex/AST in `auditor fix` (auto-fix is limited to idempotent edits such as `.dockerignore` and `# syntax=docker/dockerfile:1`; multi-stage migration is guided via `ruleRemediations` and `auditor guide`, which prints per-rule fix steps).

## Architectural Decisions

- **Decision 1 — Dedicated `docker` subsystem in `.auditor/audit.config.ts`**: Add `docker?: DeepPartial<AuditDockerConfig>` to `AuditEngineConfig` ([auditConfigTypes.ts](../../src/core/auditConfigTypes.ts)), where `AuditDockerConfig extends BaseAuditSubsystemConfig` (`readonly enabled: boolean`, plus inherited `ignoreGlobs`, `exemptPaths`, `exemptFiles`, and `readonly requireComposeHealthchecks: boolean`). `ValidateDockerConfigAuditor` switches `configKey` (the `AuditEngineConfig` property key read by `suiteGating.ts`) from `'paths'` to `'docker'`, delegating `enabled` gating to [suiteGating.ts](../../src/core/suiteGating.ts).
- **Decision 2 — Blocking `error` severity for `docker-missing-cache-mount`**: Missing `--mount=type=cache` (or missing `--no-install-recommends` in `apt-get install`) emits a blocking `error` from day one rather than a `warning` tracked by the warning ratchet ([auditRatchet.ts](../../src/cli/auditRatchet.ts), which baselines existing warnings so CI only fails on new ones), preventing uncached builds from remaining baselined. Ephemeral Alpine CI builds can use `apk add --no-cache` instead of cache mounts.
- **Decision 3 — `docker-destructive-guardrails` remains skill-only**: Keep `docker-destructive-guardrails` as an agent skill policy without expanding `.agents/scripts/prevent_destructive_git.js` ([gitSafetyHook.ts](../../src/core/gitSafetyHook.ts), the `PreToolUse` hook that intercepts destructive Git commands before execution) to block Tier 2 destructive Docker commands (`docker system prune`, `docker compose down -v`, `docker volume prune`, bulk `docker rm -f`).

## Critical User Journeys (CUJs)

### CUJ 1: Auditing a bloated single-stage `Dockerfile`

- **Given**: A host project with `package.json`, a single-stage `Dockerfile` (`FROM node:22` without `# syntax=`, running `npm install && npm run build` and without `USER`), and a `.dockerignore` missing `**/.npmrc`.
- **When**: The developer or agent runs `npm run auditor` (or `npm run auditor:lint`).
- **Then**: `validate_docker_config` reports `docker-missing-buildkit-syntax`, `docker-missing-multistage`, `docker-unpinned-base-image`, `docker-root-runtime-user`, `docker-missing-cache-mount`, and `dockerignore-missing-pattern` (`**/.npmrc`) with exact file paths and line numbers, providing 3-stage (`deps` → `build` → `runtime`) migration guidance in `auditor guide`.

### CUJ 2: Auditing `compose.yaml` with literal secrets and startup race conditions

- **Given**: A host project with `compose.yaml` defining an `app` service (`depends_on: [db]` without `condition: service_healthy`) and a `db` service (`image: postgres:latest`, `environment: { POSTGRES_PASSWORD: "devpassword" }`, without `healthcheck:`).
- **When**: `npm run auditor` is executed.
- **Then**: `validate_docker_config` fails reporting `docker-compose-unpinned-image`, `docker-compose-hardcoded-secret`, and `docker-compose-unhealthy-depends` with exact YAML lines, without flagging `@francogp/auditor/supabase` generated `docker-compose.yml` files.

### CUJ 3: Clean pass on a multi-stage BuildKit + `distroless` stack

- **Given**: A project with `# syntax=docker/dockerfile:1`, stages `deps` (`npm ci --omit=dev` + `--mount=type=cache,target=/root/.npm`), `build` (`npm run build`), `runtime` (`gcr.io/distroless/nodejs26-debian13:nonroot@sha256:...` with `CMD ["dist/index.js"]` and `HEALTHCHECK CMD ["node", "-e", ...]`), a complete `.dockerignore` (including `**/.npmrc`), and `compose.yaml` with pinned tags, `${DB_PASSWORD}`, and `healthcheck` (or sidecar `network_mode: "service:..."`).
- **When**: `npm run auditor` is executed.
- **Then**: `validate_docker_config` finishes with `status: 'passed'`, `0` errors, and `0` warnings.

## Technical Plan (Architecture)

### 1. Architecture and Data Flow

`ValidateDockerConfigAuditor` ([validate_docker_config.ts](../../src/suites/architecture/validate_docker_config.ts)) filters `discoverDockerTriggerFiles()` using `config.docker.exemptFiles`, `config.docker.ignoreGlobs`, `paths.ignoredDirs`, and `config.supabaseDocker.supabaseDir` before evaluating `isDockerProjectContext` so repositories with only ignored or generated-only Docker files return `skipped`. When active, the suite runs `.dockerignore` checks, Supabase schema validation, and `dockerGovernanceAnalyzer.ts` (under `src/analyzers/`) without returning early when `.dockerignore` is missing:

```text
  [Host Repo]
      │
      ├─► discoverDockerTriggerFiles() (filtered by exemptFiles, ignoreGlobs, paths.ignoredDirs, supabaseDir)
      │      └──(no active Dockerfile/compose/supabase)──► status: 'skipped'
      │
      ▼ (Docker context active)
  [ValidateDockerConfigAuditor]
      │
      ├──► 1. .dockerignore Audit & Fix (phase: 'setup') ──► node_modules, .git, scratch, .env*, **/.npmrc
      │
      ├──► 2. Supabase Schema Gate (phase: 'setup') ───────► config.supabaseDocker.supabaseDir (isolated)
      │
      └──► 3. dockerGovernanceAnalyzer.ts (phase: 'static')
               │
               ├──► Dockerfile Stage & Command Analysis
               │      ├─ Reuses extractCommandsFromDockerfile() (scriptCommandExtractors.ts)
               │      ├─ Groups instructions per stage (FROM ... AS <alias>)
               │      └─ Evaluates intermediate stages vs final stage (runtime / distroless)
               │
               └──► Compose YAML AST (yaml.parseDocument + modernDomAstUtils.ts offsets)
                      ├─ Excludes artifacts under supabaseDocker.supabaseDir
                      ├─ Inspects services.*.image, environment (map/list), and build.args
                      └─ Validates depends_on + healthcheck (Compose, Dockerfile exec HEALTHCHECK, or sidecar)
```

- **Codebase reuse**: `dockerGovernanceAnalyzer.ts` reuses `extractCommandsFromDockerfile`, `parseExecJsonRun`, `parseHeredocRun`, and `unbash` from [scriptCommandExtractors.ts](../../src/core/scriptCommandExtractors.ts) for `\` continuations and heredocs (`<<`), and reuses `computeRawLineOffsets` / `getLineFromRawOffsets` from `src/analyzers/modernDomAstUtils.ts` with `yaml.parseDocument`. Malformed YAML emits a structured diagnostic finding rather than throwing an unhandled exception.
- **Idempotent auto-fix (`auditor fix`)**: Adds missing patterns to `.dockerignore` (preserving comments and existing entries) and inserts `# syntax=docker/dockerfile:1` via a BOM- and `# escape=`-aware parser-directive helper. Multi-stage migrations and `compose.yaml` edits are reported with guidance in `auditor guide`.

### 2. Complete Rule Catalog (14 Rules)

| `ruleId`                                | Source                                      | `ruleDescriptions` (`<= 50` chars)               | Phase    | Fixable | Detection Criteria                                                                                                                                                                                                                                                                |
| :-------------------------------------- | :------------------------------------------ | :----------------------------------------------- | :------- | :------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `dockerignore-missing`                  | Existing                                    | `Docker: Missing .dockerignore file`             | `setup`  | Yes     | Missing `.dockerignore` in a Docker-enabled project.                                                                                                                                                                                                                              |
| `dockerignore-missing-pattern`          | Existing + G2                               | `Docker: Missing .dockerignore pattern`          | `setup`  | Yes     | Missing `node_modules`, `.git`, `scratch`, `.env*`, or `**/.npmrc`.                                                                                                                                                                                                               |
| `dockerignore-missing-supabase-pattern` | Existing                                    | `Docker: Missing Supabase .dockerignore pattern` | `setup`  | Yes     | Missing exclusions for local Supabase volumes/data.                                                                                                                                                                                                                               |
| `docker-supabase-schema-outdated`       | Existing                                    | `Docker: Outdated Supabase Docker schema`        | `setup`  | No      | Generated Supabase `docker-compose.yml` uses an outdated schema version.                                                                                                                                                                                                          |
| `docker-missing-buildkit-syntax`        | `docker-build-strategies`                   | `Docker: Missing BuildKit syntax header`         | `static` | Yes     | `Dockerfile` lacks `# syntax=docker/dockerfile:1` header.                                                                                                                                                                                                                         |
| `docker-unpinned-base-image`            | `docker-project-foundations` + `distroless` | `Docker: Unpinned or debug base image`           | `static` | No      | External `FROM` uses `:latest` or omits tag/digest across stages, or uses `:debug`/`:debug-nonroot` in final stage; skips `FROM scratch`, stage aliases, and unresolved `FROM ${ARG}`.                                                                                            |
| `docker-missing-multistage`             | `docker-build-strategies`                   | `Docker: Single-stage Dockerfile with build`     | `static` | No      | Single-`FROM` `Dockerfile` executes build commands (`npm run build`, `vp build`, `vite build`, `tsc`, `go build`, `cargo build`) or installs `build-base`/`gcc`/`make`.                                                                                                           |
| `docker-root-runtime-user`              | `docker-build-strategies` + `distroless`    | `Docker: Final runtime stage runs as root`       | `static` | No      | Final stage lacks non-root `USER` (accepts `distroless/*:nonroot` UID `65532` and `FROM scratch`; digest-only `distroless` without `:nonroot` requires `USER nonroot` or `USER 65532`).                                                                                           |
| `docker-secret-in-image`                | `docker-build-strategies`                   | `Docker: Secret exposed in image layer`          | `static` | No      | Valued `ARG`/`ENV` matching `validate_secret_leaks` word-boundary sensitive keys (allowing `PRIMARY_KEY`, `TOKEN_TTL`, etc., and valueless `ARG`) or `COPY`/`ADD` of `.env*`, `.npmrc`, `*.pem`, `*.p12`, `id_rsa`, `id_ed25519`, `.pypirc`, `.netrc`.                            |
| `docker-missing-cache-mount`            | `docker-build-strategies`                   | `Docker: Missing BuildKit cache mount`           | `static` | No      | `npm ci`/`npm install`/`apt-get`/`apk` (including chained `&&`/`;`) without `--mount=type=cache`, `apt-get`/`apk` `--mount=type=cache` without `sharing=locked`, or `apt-get install` without `--no-install-recommends` (exempts `apk add --no-cache`).                           |
| `docker-shell-form-entrypoint`          | `GoogleContainerTools/distroless`           | `Docker: Shell-form CMD/ENTRYPOINT used`         | `static` | No      | `CMD` or `ENTRYPOINT` in shell form (non-JSON array), incompatible with `distroless`/`scratch` and `SIGTERM`.                                                                                                                                                                     |
| `docker-compose-unpinned-image`         | `docker-compose-patterns`                   | `Docker: Unpinned Compose service image`         | `static` | No      | `compose.yaml`/`compose.yml` service `image:` uses `:latest` or omits tag/digest (excludes `build:`-only services).                                                                                                                                                               |
| `docker-compose-hardcoded-secret`       | `docker-compose-patterns`                   | `Docker: Hardcoded secret in Compose env`        | `static` | No      | Literal secret in `environment:` (map or `- KEY=val` list) or `build.args` instead of `${VAR}`, `${VAR:-default}`, `env_file:`, or `secrets:`.                                                                                                                                    |
| `docker-compose-unhealthy-depends`      | `docker-compose-patterns`                   | `Docker: Missing healthcheck in depends_on`      | `static` | No      | `depends_on` targeting known datastore images or services with `healthcheck` without `condition: service_healthy` (exempts `condition: service_completed_successfully`; accepts Compose `healthcheck:`, `Dockerfile` exec `HEALTHCHECK`, or sidecar `network_mode: "service:*"`). |

### 3. Runtime Archetype Selection Reference

| Service Archetype                | `deps` / `build` Stages                                                                                                   | Recommended `runtime` Image                                    | `USER` / Entrypoint                                         | Healthcheck Pattern                                                                           |
| :------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------- | :---------------------------------------------------------- | :-------------------------------------------------------------------------------------------- |
| **Static SPA** (e.g., Vue/Vite)  | `node:26-alpine` with `--mount=type=cache,target=/root/.npm` + `npm ci` + `npm run build` (`vp build`, VitePlus CLI)      | `nginx:1.27-alpine` copying only `dist/` (`COPY --from=build`) | `USER nginx` + `CMD ["nginx", "-g", "daemon off;"]`         | Native `healthcheck:` (`wget -qO- http://localhost:80/`)                                      |
| **Pure Node.js API**             | `node:26-slim` (`deps` with `--omit=dev`, `build` with `tsc`/`vp build`)                                                  | `gcr.io/distroless/nodejs26-debian13:nonroot@sha256:...`       | Implicit UID `65532` (`:nonroot`) + `CMD ["dist/index.js"]` | `Dockerfile` `HEALTHCHECK CMD ["node", "-e", ...]` (or sidecar for `scratch`/static binaries) |
| **Native binary / media worker** | `node:26-slim` with `--mount=type=cache,target=/var/cache/apt,sharing=locked` + `apt-get install --no-install-recommends` | `node:26-slim` (pinned tag) or static binary copied by stage   | `USER node` + `ENTRYPOINT ["node", "dist/worker.js"]`       | `healthcheck:` via `node -e` or HTTP probe                                                    |

## Risks & Mitigations

1. **Separation of `dev` vs `runtime` stages**: `docker-missing-multistage` triggers only on single-`FROM` `Dockerfile`s with build/compile steps, while `docker-root-runtime-user` evaluates only the final `FROM` stage.
2. **`distroless` healthchecks and `:nonroot` digest pinning**: Node.js `distroless` services can use exec-form `HEALTHCHECK CMD ["node", "-e", ...]` without `/bin/sh`, reserving sidecars (`network_mode: "service:*"`) for `scratch`/static binaries. Dual references (`image:tag@sha256:...`) combine cryptographic immutability with readable tags; digest-only `distroless` references without `:nonroot` still require explicit `USER nonroot` or `USER 65532` (and `:debug`/`:debug-nonroot` remain rejected in final stages).
3. **Single-file Compose scope**: Analyzing each Compose file independently cannot resolve `healthcheck:` definitions split across `compose.override.yaml` merges; projects using split overrides can configure `requireComposeHealthchecks: false` in `AuditDockerConfig`.
4. **Isolation of `@francogp/auditor/supabase` generated artifacts**: Files generated under `config.supabaseDocker.supabaseDir` remain governed exclusively by `docker-supabase-schema-outdated` and the Supabase Compose AST engine.

## Alternatives Considered

1. **Delegating analysis to `hadolint` or `docker build --check`**: Rejected because it introduces external binary dependencies or requires the Docker daemon during `npm run auditor:lint` (violating **NG2**), hits Windows Smart App Control blocks on unsigned binaries, and misses Compose, `**/.npmrc`, and Supabase isolation.
2. **Implementing rules as an Oxlint plugin**: Rejected because Oxlint only parses JavaScript, TypeScript, and Vue SFC, not `Dockerfile` or YAML.
3. **Relying solely on `.agents/skills/docker-*` without a static auditor**: Rejected because skills guide authoring without providing a deterministic CI gate.
4. **Rejected options from Decisions 1–3**:
   - Keeping `configKey: 'paths'` instead of `AuditDockerConfig`: Rejected because it prevents per-repo `exemptFiles` or `requireComposeHealthchecks` toggles.
   - Emitting `warning` for `docker-missing-cache-mount`: Rejected because existing uncached builds would remain baselined in `auditRatchet.ts`.
   - Extending `gitSafetyHook.ts` with Tier 2 Docker blocks: Rejected to avoid coupling container commands into a Git safety hook.

## Detailed Implementation Plan

Implementation follows `/architecture` and `/tdd` (RED-GREEN First) across 6 phases with zero legacy compatibility code.

### Phase 1 — SSoT Configuration (`AuditDockerConfig`)

1. `[Modify]` [src/core/auditConfigTypes.ts](../../src/core/auditConfigTypes.ts): Declare `AuditDockerConfig extends BaseAuditSubsystemConfig` (adding `readonly requireComposeHealthchecks: boolean`) and add `readonly docker: AuditDockerConfig` to `AuditEngineConfig`.
2. `[Modify]` [src/core/auditConfigDefaults.ts](../../src/core/auditConfigDefaults.ts): Define `DEFAULT_DOCKER_AUDIT_CONFIG` (`enabled: true`, `ignoreGlobs: []`, `exemptPaths: []`, `exemptFiles: []`, `requireComposeHealthchecks: true`), register `docker: DEFAULT_DOCKER_AUDIT_CONFIG` in `DEFAULT_AUDIT_CONFIG`, and add `'docker'` to `collectDeclaredSubsystems`.
3. `[Modify]` [src/core/auditConfigBuilders.ts](../../src/core/auditConfigBuilders.ts): Add `buildDockerAuditConfig` using `buildBaseSubsystemConfig` and wire it inside `defineAuditConfig`.
4. `[Modify]` [src/core/auditConfig.ts](../../src/core/auditConfig.ts) and `[Modify]` [src/index.ts](../../src/index.ts): Re-export `AuditDockerConfig` in the public typed package API.

### Phase 2 — Pure Static Analyzer (`dockerGovernanceAnalyzer.ts`)

1. `[Create]` `dockerGovernanceAnalyzer.ts` inside [src/analyzers/](../../src/analyzers/):
   - Export `DockerGovernanceFinding`, `DockerGovernanceOptions` (`projectRoot`, `dockerfilePaths`, `composePaths`, `requireComposeHealthchecks`), `analyzeDockerGovernance(options): DockerGovernanceFinding[]`, and `prependBuildkitSyntaxHeader(content: string): string` (idempotent helper that preserves UTF-8 BOM and `# escape=` parser directives, inserting `# syntax=docker/dockerfile:1` at the directive block top).
   - Reuse `extractCommandsFromDockerfile` from [scriptCommandExtractors.ts](../../src/core/scriptCommandExtractors.ts) for `RUN` extraction, and group `FROM` stages and heredoc/continuation lines with `dockerGovernanceAnalyzer.ts` helpers.
   - Group instructions by `FROM ... AS <alias>` stages, evaluating `docker-unpinned-base-image` (skipping `FROM scratch`, stage aliases, and unresolved `FROM ${ARG}`), `docker-root-runtime-user`, `docker-shell-form-entrypoint`, `docker-missing-multistage`, `docker-secret-in-image` (aligned with `validate_secret_leaks` word-boundaries and valueless `ARG` exemption), and `docker-missing-cache-mount` (`npm ci`/`npm install`/`apt-get`/`apk`, `sharing=locked`, and `apk add --no-cache` exemption).
   - Parse `compose.yml`, `compose.yaml`, `docker-compose.yml`, and `docker-compose.yaml` (and nested `**/compose*.y*ml` / `**/docker-compose*.y*ml` outside `supabaseDir` and `paths.ignoredDirs`) via `yaml.parseDocument` + `computeRawLineOffsets`/`getLineFromRawOffsets` (`modernDomAstUtils.ts`), inspecting `image`, `environment` (map and `- KEY=val` list), `build.args`, and `depends_on` (accepting Compose `healthcheck:`, `Dockerfile` exec `HEALTHCHECK`, sidecar `network_mode: "service:*"`, and `condition: service_completed_successfully`), emitting a structured finding on malformed YAML.

### Phase 3 — Integration in `ValidateDockerConfigAuditor`

1. `[Modify]` [src/suites/architecture/validate_docker_config.ts](../../src/suites/architecture/validate_docker_config.ts):
   - Expand `DOCKER_CONFIG_RULES` from 4 to 14 rules with English `ruleDescriptions` (`<= 50` chars), per-rule `ruleCapabilities` (`phase: 'setup'` for the 4 existing rules, `phase: 'normal'` for the 10 new rules) and `ruleRemediationPhases` (`'setup'` for the 4 existing rules, `'hygiene'` for the 10 new rules).
   - Add `**/.npmrc` to `MANDATORY_DOCKER_IGNORE_PATTERNS` and `CANONICAL_DOCKERIGNORE_LINES`.
   - Update constructor metadata: `configKey: 'docker'`, `defaultConfig: { enabled: true }`, and `criticalConfig: {}`; check `auditConfig.docker?.enabled === false` alongside [suiteGating.ts](../../src/core/suiteGating.ts) gating.
   - Filter `discoverDockerTriggerFiles()` using `exemptFiles`, `ignoreGlobs`, `paths.ignoredDirs`, and `supabaseDir` before evaluating `isDockerProjectContext`.
   - Decouple the missing-`.dockerignore` early return in `runAudit()` so `analyzeDockerGovernance` still executes when `.dockerignore` is absent, and invoke `prependBuildkitSyntaxHeader` when `this.isFixActive()`.

### Phase 4 — RED-GREEN Canary Tests and Regression Suite

1. `[Modify]` [tests/validate_docker_config.test.ts](../../tests/validate_docker_config.test.ts): Add disk-backed fixtures in temporary directories covering all 7 canary scenarios:
   - Scenario 1: Positive detection for all 10 new rules and `**/.npmrc`.
   - Scenario 2: Clean pass on multi-stage + `distroless:nonroot@sha256:...` (`HEALTHCHECK CMD ["node", ...]`) + Compose stack.
   - Scenario 3: Idempotent auto-fix for `.dockerignore` and `# syntax=docker/dockerfile:1` (including UTF-8 BOM and `# escape=\``).
   - Scenario 4: `skipped` gate on repositories with no active Docker context.
   - Scenario 5: Exclusion of `config.supabaseDocker.supabaseDir` and `config.docker.exemptFiles` / `ignoreGlobs`.
   - Scenario 6: Config toggles `config.docker.enabled: false` (`skipped`) and `config.docker.requireComposeHealthchecks: false`.
   - Scenario 7: Reporting `Dockerfile` and `compose.yaml` violations even when `.dockerignore` is missing.
2. `[Create]` `docker_governance_analyzer.test.ts` inside [tests/](../../tests/): Unit tests for stage lexing and YAML AST edge cases (`\` continuations, heredocs, `:debug-nonroot`, `@sha256:...` without `:nonroot`, `FROM scratch`, `FROM ${ARG}`, `apk add --no-cache`, `build:`-only Compose services, `${VAR:-default}`, list-form `environment:`, and malformed YAML).

### Phase 5 — DOX Indices and Final Verification

1. `[Modify]` [src/analyzers/AGENTS.md](../../src/analyzers/AGENTS.md) and `[Modify]` [tests/AGENTS.md](../../tests/AGENTS.md): Register `dockerGovernanceAnalyzer.ts` and `docker_governance_analyzer.test.ts` in English (DOX Indices, directory-level `AGENTS.md` files).
2. **Final verification** (one command per turn in PowerShell, or inside the `auditor-node26:local` Linux Docker container if Windows Smart App Control blocks unsigned `.node` binaries):
   - `npm test`
   - `npm run auditor:lint`
   - `npm run auditor`
   - Two-axis `/code-review` (Standards + Spec) on `git diff HEAD` before completion.

### Phase 6 — Cross-Repo Remote Verification & False-Positive Audit

1. **Discover Docker-enabled host projects**: Scan local sibling/governed host repositories using `@francogp/auditor` (e.g., `facturacion2`, `video-organizer`, and any other governed workspace) to list every repository containing `Dockerfile*`, `compose*.y*ml`, or `docker-compose*.y*ml`.
2. **Run remote read-only audits (`project=<host-repo-path>`)**: Execute `validate_docker_config` remotely against each Docker-enabled host repository via the official CLI parameter (`npm run auditor -- suite=validate_docker_config project=<host-repo-path>`, or inside `auditor-node26:local` if Windows Smart App Control blocks unsigned native `.node` binaries) without modifying `node_modules/`.
3. **Audit real findings line by line**: Inspect every remote report using `npm run auditor:findings` and verify each reported violation against the actual `Dockerfile` / `compose.yaml` lines on disk to confirm all findings are true positives with zero false positives or parser errors.
4. **RED-GREEN regression loop on false positives**: For any false positive or misparsed syntax uncovered during remote host runs, add a failing regression test in [tests/validate_docker_config.test.ts](../../tests/validate_docker_config.test.ts) or `docker_governance_analyzer.test.ts`, fix `dockerGovernanceAnalyzer.ts`, and re-run the remote audit against all Docker-enabled host projects until every finding is verified accurate.
