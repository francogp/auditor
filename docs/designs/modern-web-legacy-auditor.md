# Modern Web Legacy-Pattern Auditor (`validate_modern_web_guidance`)

- **Author:** Franco Gastón Pellegrini
- **Status:** Proposed
- **Date:** 2026-12-11

---

## Overview

`@francogp/auditor` will add a deterministic static suite (`validate_modern_web_guidance`) powered by the official IDE-installed `modern-web-guidance` plugin (`legacy-scan --json --telemetry=false`) to detect and eradicate legacy web platform patterns and established bad practices. `@francogp/auditor` **never** bundles or hardcodes `modern-web-guidance` in its own `package.json` `dependencies`; instead, it discovers the official plugin maintained by the developer's IDE (Antigravity, Codex, Claude Code, Cursor, or Gemini CLI) or project-local skill directory, verifies minimum version and runtime compatibility in `phase=setup` (the initial setup validation phase), and dynamically filters `legacy-scan` findings using the guide Baseline maturity metadata so only Baseline `Widely available` rules are reported. If the plugin is missing, outdated, or incompatible on a local developer machine with web roots, the suite emits a `warning` (tracked by the warning ratchet against `.auditor/audit-baseline.json`) in `phase=setup` and automatically deactivates the `legacy-scan` check.

## The Problem

1. **Unchecked legacy web patterns outside general linters**:
   General static linters (`oxlint`, `stylelint`, `html-validate`) cover language syntax, types, and formatting, but do not catch several established web platform anti-patterns—such as `document.createEvent()` + `init*Event()`, `decodeURIComponent(escape(...))`, `el.innerHTML = ""` (instead of `replaceChildren()`), `AbortController + setTimeout` (instead of `AbortSignal.timeout()`), missing `autocomplete` attributes on payment/address forms, `:host-context()`, or `-webkit-mask*` / `-webkit-image-set()` without standard properties.
2. **Unfiltered `legacy-scan` includes experimental and Newly Available features**:
   Running `modern-web-guidance legacy-scan` unfiltered reports patterns whose modern replacements (as of writing) are still `Limited availability` or `Newly available` (such as `interpolate-size`, `field-sizing`, `sibling-index()`, `scroll-target-group`, `interestfor`, `closedby="any"`, `switch`, `setHTML()`, Speculation Rules, or `light-dark()`). Hardcoding an allowlist of rules to suppress those would create maintenance drift whenever upstream `modern-web-guidance` updates its catalog or browser Baseline status changes.
3. **Coupling the plugin lifecycle to `@francogp/auditor` is wrong**:
   Bundling `modern-web-guidance` in `@francogp/auditor`'s `dependencies` couples the plugin's version and updates to `@francogp/auditor` releases rather than the IDE's plugin manager, and breaks when the IDE updates the plugin independently. Conversely, assuming the plugin is always compatible without checking version and CLI compatibility risks breaking builds if an IDE plugin is missing, outdated, or introduces an upstream breaking change.

## Goals

- Keep `@francogp/auditor` **completely decoupled** from `modern-web-guidance` (zero `modern-web-guidance` entry in `@francogp/auditor`'s `package.json` `dependencies`), assuming the IDE keeps the official plugin updated.
- Discover the officially installed `modern-web-guidance` plugin across standard IDE plugin roots (Antigravity under `.gemini`, Codex, Claude Code, Cursor) and project-local `.agents`, `.gemini`, `.claude`, or `.codex` skill directories.
- Enforce a **3-step compatibility & presence gate** in `phase=setup` (after confirming existing web roots):
  1. **Presence**: If no official plugin/skill or local/global CLI is installed: in headless CI (`process.env.CI === 'true'`), mark both rules `not-applicable` with zero warnings so CI never breaks the warning ratchet due to missing `$HOME` IDE plugins; on local developer machines, emit a ratchet-tracked `warning` (tracked against `.auditor/audit-baseline.json`) recommending IDE plugin installation and deactivate `modern-web-legacy-pattern`.
  2. **Minimum Version**: Read `plugin.json` or `.claude-plugin` `plugin.json` (`version`) when present (or `skill-version.txt`); if older than `MIN_MODERN_WEB_GUIDANCE_VERSION` (e.g., `1.0.4`), emit a `warning` recommending updating the plugin in the IDE and deactivate `modern-web-legacy-pattern`. When a project-local `SKILL.md` has no `plugin.json` or `skill-version.txt`, skip version pinning and resolve only local/global `modern-web-guidance` binaries (never unpinned `npm exec`).
  3. **Runtime & Schema Compatibility**: Probe the resolved runtime CLI (`legacy-scan --help` / `--json` support). If the CLI is unreachable (e.g., offline cold cache) or incompatible due to an upstream breaking change, emit a `warning` in `phase=setup` and deactivate `modern-web-legacy-pattern` cleanly without failing the audit.
- Filter `legacy-scan` findings **dynamically** with zero hardcoded rule lists by resolving each finding's `guideId` 1:1 to its guide Markdown (from the local package root when known, or via `retrieve <guideId> --telemetry=false` on the resolved CLI) and keeping only guides confirmed as Baseline `Widely available` (excluding `Newly available`, `Limited availability`, or unrecognized formats).
- Keep dedicated linters (`oxlint`, `stylelint`, `html-validate`) as the primary engines for general JS/TS, CSS/SCSS, and HTML bad practices, using `validate_modern_web_guidance` strictly for web-platform legacy patterns via `legacy-scan` (and excluding Oxlint/Stylelint/HTML-Validate-owned rules via default `exemptRules`).
- Default `modernWebGuidance.enabled` to `true` everywhere (including `@francogp/auditor` itself, which has empty web roots and therefore marks the suite `not-applicable` with `0` warnings).

## Non-Goals

- Do not bundle or hardcode `modern-web-guidance` in `@francogp/auditor`'s `package.json` `dependencies`.
- Do not hardcode static allowlists or denylists of `legacy-scan` rule IDs in `@francogp/auditor`.
- Do not enforce `Newly available` or `Limited availability` (experimental) web features in automated audits.
- Do not invoke `npx` or scrape internal npm `_npx` cache directories.
- Do not auto-modify source code or fail builds as hard `error` violations on legitimate browser fallbacks matching `dropWhen` (criteria indicating a false positive or legitimate fallback where the finding should be dropped) or on missing/outdated/incompatible IDE plugins.
- Do not duplicate checks already owned by `oxlint`, `stylelint`, or `html-validate`.

## Critical User Journeys (CUJs)

### CUJ 1: Web project with compatible IDE plugin installed

- **Given**: A web project with `modernWebGuidance.enabled: true`, existing configured web roots (`componentsRoots`, `viewsRoots`, `stylesRoots`, `composablesRoots`, `logicRoots`, or `demoRoots`), and the official `modern-web-guidance` plugin installed and compatible in the IDE (or local skill + binary).
- **When**: The developer runs `npm run auditor` (which defaults to `maxSpeed: 'heavy'`, executing `speed: ['heavy', 'full']` rules) or `npm run auditor:full` (`npm run auditor:lint` runs `speed=light` and skips both rules).
- **Then**: `phase=setup` passes, `legacy-scan` runs against the project's web roots, dynamically drops any finding whose guide is `Newly available`, `Limited availability`, or unrecognized, and reports established legacy patterns as ratchet-tracked `warning` findings with `guideId`, `keepWhen` (criteria confirming a true legacy-pattern finding), and `dropWhen` guidance.

### CUJ 2: Web project without plugin installed, with outdated plugin, or with incompatible CLI

- **Given**: A web project with `modernWebGuidance.enabled: true` and existing web roots on a developer machine, where the official `modern-web-guidance` plugin is missing, older than `MIN_MODERN_WEB_GUIDANCE_VERSION`, or its runtime CLI is incompatible/unreachable.
- **When**: `npm run auditor` runs.
- **Then**: `phase=setup` emits a ratchet-tracked `warning` explaining the exact condition (install plugin, update outdated plugin in the IDE, or incompatible CLI version) and deactivates `modern-web-legacy-pattern` via `markRuleNotApplicable` (marking the rule inapplicable so no false pass or `(0 ms)` timing badge is recorded). In headless CI (`process.env.CI === 'true'`) with no plugin/skill/CLI installed, both rules are marked `not-applicable` with zero warnings.

### CUJ 3: Experimental or Newly Available pattern in source code

- **Given**: A stylesheet or component uses a pattern whose guide in `modern-web-guidance` is marked `Newly available` or `Limited availability` (e.g., `max-height` transition with `interpolate-size` Limited availability, or `::-webkit-scrollbar` with `scrollbar-color` Newly available).
- **When**: `validate_modern_web_guidance` runs.
- **Then**: The dynamic Baseline filter excludes that finding with zero hardcoded rule lists; the developer invokes `/modern-web-guidance` manually when modernizing interactively.

### CUJ 4: Non-web / CLI-only repository (`@francogp/auditor` and backends)

- **Given**: A backend or CLI package (such as `@francogp/auditor` itself) with `modernWebGuidance.enabled: true` (default) whose configured web roots are empty on disk.
- **When**: `npm run auditor` runs.
- **Then**: The suite marks all rules `not-applicable` cleanly with zero warnings, even if `modern-web-guidance` is not installed.

---

## Technical Plan (Architecture)

The suite is implemented as a `BaseAuditor` subclass (`ValidateModernWebGuidanceAuditor`) that separates web-root & IDE-plugin compatibility gating (`phase=setup`), runtime CLI resolution & `legacy-scan` execution (`phase=normal`), and dynamic Baseline maturity filtering using `modern-web-guidance`'s own guide metadata.

```mermaid
flowchart TD
    A["phase=setup: modern-web-guidance-setup-check"] --> B{"config.modernWebGuidance.enabled?"}
    B -- "false" --> C["markSkipped (disabled in config)"]
    B -- "true" --> D{"Existing web roots in config.paths?"}
    D -- "No" --> E["markRuleNotApplicable (0 warnings)"]
    D -- "Yes" --> F{"Plugin/skill installed or CI?"}
    F -- "Missing in CI" --> E
    F -- "Missing locally" --> G["Setup warning: install plugin"]
    F -- "Present" --> H{"Version >= MIN_VERSION (if plugin.json exists)?"}
    H -- "No" --> I["Setup warning: update plugin in IDE"]
    H -- "Yes" --> J{"CLI compatibility probe OK?"}
    J -- "No" --> K["Setup warning: incompatible/unreachable CLI"]
    J -- "Yes" --> L["phase=setup passes"]

    M["phase=normal: modern-web-legacy-pattern"] --> N{"Re-check memoized readiness gate OK?"}
    N -- "No" --> O["markRuleNotApplicable"]
    N -- "Yes" --> P["Run legacy-scan [...roots] --json --telemetry=false"]
    P --> Q["Deduplicate (file, line, column, ruleId) + Baseline maturity (local guide or retrieve <guideId>)"]
    Q --> R{"maturity === 'widely'?"}
    R -- "No (Newly / Limited / Unknown)" --> S["Drop finding dynamically"]
    R -- "Yes (Widely available)" --> T["toPosixRelative -> isPathIgnored + exemptRules + exemptFiles -> emit warning"]
```

### 1. Official IDE Plugin Discovery & Compatibility Gate (`phase=setup`)

- Pure memoized discovery helper `discoverModernWebGuidancePlugin(projectRoot: string, homeDir = os.homedir())`:
  - Probes standard IDE plugin installation directories and project-local skill roots in order:
    1. Antigravity / Gemini: `path.join(homeDir, '.gemini', 'config', 'plugins', 'modern-web-guidance-plugin')`
    2. Codex: `path.join(homeDir, '.codex', 'plugins', 'modern-web-guidance-plugin')` and `path.join(homeDir, '.codex', 'skills', 'modern-web-guidance')`
    3. Claude Code: `path.join(homeDir, '.claude', 'plugins', 'modern-web-guidance-plugin')` and `path.join(homeDir, '.claude', 'skills', 'modern-web-guidance')`
    4. Cursor: `path.join(homeDir, '.cursor', 'plugins', 'modern-web-guidance-plugin')` and `path.join(homeDir, '.cursor', 'skills', 'modern-web-guidance')`
    5. Project-local skill roots (`.agents`, `.gemini`, `.claude`, `.codex` -> `skills` -> `modern-web-guidance`)
  - Reads `<pluginRoot>/plugin.json` or `<pluginRoot>/.claude-plugin/plugin.json` (`version`) when present (or `skill-version.txt` if present).
  - Accepts `homeDir` and custom `pluginRoots` overrides via `ValidateModernWebGuidanceOptions` for deterministic unit and canary testing.
- **Version check**: When `plugin.json` or `skill-version.txt` is present, compares `version` against `MIN_MODERN_WEB_GUIDANCE_VERSION` (`semver.lt` / numeric tuple comparison); if older, emits a setup `warning` recommending updating the plugin in the IDE and marks `modern-web-legacy-pattern` not applicable. When a project-local `SKILL.md` lacks both `plugin.json` and `skill-version.txt`, skips version pinning and allows only local/global binary resolution (never unpinned `npm exec`).
- **Runtime CLI resolution & compatibility probe**:
  - Resolves the runtime CLI in priority order (never modifying `node_modules/` and never calling `npx`):
    1. Bundled `modern-web.mjs` inside the discovered IDE plugin directory (when shipped by the IDE plugin).
    2. Local `node_modules/.bin/modern-web-guidance` (via `resolveNodeModuleBin`, the framework's `node_modules/.bin` locator) or global `modern-web-guidance` on `PATH`.
    3. Version-pinned `npm exec --yes --package=modern-web-guidance@<pluginVersion> -- modern-web-guidance` (only when `plugin.json#version` is known, invoked via `runNpmCommandSync` from `src/core/npmCommandUtils.ts` for Windows compatibility and clean `stdout`/`stderr` separation).
  - Probes `legacy-scan --help` (confirming `--json` support). If the CLI is unreachable (e.g., offline without cache) or its `--json` interface is incompatible, emits a `warning` on `modern-web-guidance-setup-check` and deactivates `modern-web-legacy-pattern` via `markRuleNotApplicable`.

### 2. Dynamic Baseline Maturity Resolver (Zero Hardcoded Rule Lists)

- Resolves each finding's `guideId` 1:1 to its single guide Markdown content (memoized per `guideId` in `Map<string, 'widely' | 'newly' | 'limited'>`):
  - When a local package/plugin root is known (Priorities 1–2), maps `guideId` via `guides.json` (`Array<{ id: string; category: string }>`) directly to its single guide Markdown file (`guides/<category>/<id>.md`, never a shared multi-feature file).
  - When invoked via `npm exec` (Priority 3), runs `retrieve <guideId> --telemetry=false` on the resolved CLI (only once per unique `guideId` present in `legacy-scan` findings), eliminating any need to scrape internal npm `_npx` cache directories.
- Evaluates the single guide's Markdown text:
  - Matches `/Browser support for [^:]+:\s*.*Limited availability/i` -> `'limited'`
  - Matches `/Baseline status for [^:]+:\s*Newly available/i` -> `'newly'`
  - Matches `/Baseline status for [^:]+:\s*Widely available/i` -> `'widely'`
  - Any unmatched, unreadable, or missing guide defaults conservatively to `'limited'` so upstream prose changes or unverified experimental guides never leak into automated findings.
- Filters `legacy-scan --json` findings strictly to `maturity === 'widely'`, with zero hardcoded rule IDs.

### 3. `ValidateModernWebGuidanceAuditor` (`validate_modern_web_guidance.ts` in `src/suites/architecture`)

- Extends `BaseAuditor<ModernWebGuidanceRuleId>` with all mandatory `AuditorOptions` contract fields:
  - `id: 'validate_modern_web_guidance'`, `name: 'Modern Web Legacy Auditor'`, `description: 'Audits web roots via modern-web-guidance'`, `packageName: 'ModernWeb'`, `family: 'architecture'`, `icon: '🧭'`, `configKey: 'modernWebGuidance.enabled'`
  - `requiredPermissions: ['--allow-child-process']`
  - `usesThirdPartyTool: true`, `thirdPartyToolPolicy: { toolName: 'modern-web-guidance', fallbackBehavior: 'violation', fallbackRuleId: 'modern-web-guidance-setup-check', explainSatelliteConfig: undefined }` (governed directly by `.auditor/audit.config.ts`; no separate satellite config file)
  - `defaultConfig: DEFAULT_MODERN_WEB_GUIDANCE_CONFIG`, `criticalConfig: {}`, `ruleIds`, `ruleCapabilities`, `ruleDescriptions` (each `<= 50` chars), `ruleRemediations`, `ruleRemediationPhases`, `ruleFixers: {}` (`fix: 'none'`), and `coverage` (`AuditorCoverageDeclaration` with `source: 'runtime'`, `include` globs derived as `<root>/**/*` from resolved web roots, and `allowEmpty: true` when no web roots exist).
  - Wraps both rule checks in `this.runSubAuditorSync(...)` and records scanned files via `this.recordScanned(...)`.
- **Web root resolution**: collects existing directories from `config.paths.componentsRoots`, `config.paths.viewsRoots`, `config.paths.stylesRoots`, `config.paths.composablesRoots`, `config.paths.logicRoots`, and `config.paths.demoRoots`. When none exist on disk, both rules call `markRuleNotApplicable` with zero warnings.
- **Rule 1 — `modern-web-guidance-setup-check`** (`phase: 'setup'`, `speed: ['heavy', 'full']`, `severity: 'warning'`):
  - Runs only when existing web roots are present. Executes the 3-step Presence -> Minimum Version -> Runtime Compatibility gate (marking `not-applicable` with 0 warnings in `CI=true` when no plugin/skill/CLI exists).
- **Rule 2 — `modern-web-legacy-pattern`** (`phase: 'normal'`, `speed: ['heavy', 'full']`, `severity: 'error'`):
  - Re-checks the memoized readiness gate at the start of `phase=normal` (calling `markRuleNotApplicable` if web roots are empty or setup failed).
  - Executes `legacy-scan ...targetRoots --json --telemetry=false --max-files <maxFiles>` (using `spawnSync(process.execPath, [...NODE_PERMISSION_WARNING_FLAGS, binPath, ...args], { shell: false, encoding: 'utf-8', maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES, timeout })` for Node binaries or `runNpmCommandSync` for `npm exec`, keeping `stdout` and `stderr` cleanly separated).
  - Deduplicates findings by `(file, line, column, ruleId)`, normalizes paths via `toPosixRelative(projectRoot, finding.file)`, filters dynamically to `maturity === 'widely'`, applies `isPathIgnored` + `config.modernWebGuidance.exemptRules` + `exemptFiles`, and emits `warning` findings containing `ruleId`, `guideId`, `keepWhen`, and `dropWhen` guidance.
  - If `legacy-scan` fails unexpectedly or returns malformed JSON after passing setup, emits a `warning` finding on `modern-web-guidance-setup-check` (and warns if `--max-files` truncated results).

### 4. Configuration Schema (`auditConfigTypes.ts`, `auditConfigDefaults.ts`, `auditConfigBuilders.ts`)

- Adds `AuditModernWebGuidanceConfig extends BaseAuditSubsystemConfig` under `AuditEngineConfig` (`AuditConfig` alias) -> `modernWebGuidance`:
  - `enabled: boolean` (always defaults to `true` in `DEFAULT_AUDIT_CONFIG` under the Active-by-Default Subsystem Mandate—all subsystems default to enabled unless explicitly disabled—and stays `true` in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts) subject to explicit user approval; existing web consumers upgrading can remediate, exempt, or baseline initial warnings in `.auditor/audit-baseline.json`).
  - `exemptRules: readonly string[]` (default excluding Oxlint/Stylelint/HTML-Validate-owned rules such as `js/structured-clone`, finalized by auditing `legacy-scan`'s `Widely available` catalog against existing suites during implementation).
  - `exemptFiles: readonly string[]` (default `[]`, alongside inherited `ignoreGlobs` and `exemptPaths`).
  - `maxFiles: number` (default `5000`, validated as `Number.isInteger(maxFiles) && maxFiles >= 1`).

---

## Alternatives Considered

### Alternative A: Bundle `modern-web-guidance` in `@francogp/auditor`'s `package.json` `dependencies`

- **Pros**: Guarantees local `node_modules` availability without resolving IDE plugins.
- **Cons**: Couples the plugin's version and updates to `@francogp/auditor` releases instead of letting the IDE keep the official plugin updated.
- **Reason for Rejection**: Rejected by author: the official IDE plugin owns its lifecycle and updates; `@francogp/auditor` must remain decoupled from `modern-web-guidance` in `package.json`.

### Alternative B: Hardcoded allowlist of `legacy-scan` rule IDs

- **Pros**: Simple static set lookup with zero runtime guide lookups.
- **Cons**: Creates maintenance drift whenever upstream `modern-web-guidance` adds, renames, or updates rules, or when browser features graduate to Baseline `Widely available`.
- **Reason for Rejection**: Rejected by author: hardcoded rule lists violate dynamic Single Source of Truth (SSoT) governance; resolving Baseline maturity directly from `modern-web-guidance`'s guide metadata keeps filtering automatic.

### Alternative C: Re-implementing matchers natively in Oxlint / Stylelint / HTML-Validate without `legacy-scan`

- **Pros**: Zero external CLI invocation.
- **Cons**: Requires duplicating and maintaining dozens of CSS/HTML/DOM/JS legacy matchers internally instead of consuming upstream updates from GoogleChrome/MDN.
- **Reason for Rejection**: Rejected by author: delegating web-platform legacy detection to the official plugin's `legacy-scan` engine while keeping general linting in `oxlint`, `stylelint`, and `html-validate` avoids matcher duplication.

### Alternative D: Invoking `npx` directly without IDE plugin discovery or compatibility checks

- **Pros**: Single-line shell invocation.
- **Cons**: Violates `@francogp/auditor`'s prohibition on `npx`, ignores whether the IDE plugin is installed or up to date, and fails loudly on upstream breaking changes.
- **Reason for Rejection**: Gating on the official IDE plugin, checking `plugin.json#version`, and probing CLI compatibility in `phase=setup` keeps failures graceful and aligned with IDE plugin management.

---

## Non-Functional Requirements

- **Performance**: Both rules use `speed: ['heavy', 'full']` (running in default `npm run auditor` and `npm run auditor:full`, skipped in fast iterative `npm run auditor:lint`), memoize guide Baseline lookups per `guideId` per run, and cap scanned files via `--max-files` (default `5000`).
- **Security & Determinism**: Invokes `spawnSync(process.execPath, ..., { shell: false })` with `DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES` and explicit timeout for Node CLI binaries (or `runNpmCommandSync` for `npm exec`), keeps `stdout`/`stderr` separated, passes `--telemetry=false`, and declares `requiredPermissions: ['--allow-child-process']` (zero `npx`).
- **Reliability**: Unreadable, missing, or unrecognized guides default conservatively to `'limited'` so unverified experimental rules are never surfaced; missing, outdated, or incompatible IDE plugins emit a clear `phase=setup` `warning` on developer machines (or mark `not-applicable` cleanly in CI when absent) and deactivate `modern-web-legacy-pattern`.

---

## Detailed Implementation Plan

### Target Files to Create or Modify

#### 1. [`package.json`](../../package.json) (Modify — scripts only, NO new dependency)

- **What & Why**: Add ONLY the canonical `auditor:modern-web-guidance` script (synchronized via `npm run auditor:fix` from `PackageScriptRegistry`, the framework's package script registry); do **not** add `modern-web-guidance` to `dependencies` or `devDependencies`.

#### 2. [`src/core/auditConfigTypes.ts`](../../src/core/auditConfigTypes.ts) (Modify)

- **What & Why**: Define `AuditModernWebGuidanceConfig extends BaseAuditSubsystemConfig` (`enabled: boolean`, `exemptRules: readonly string[]`, `exemptFiles: readonly string[]`, `maxFiles: number`, plus inherited `ignoreGlobs` and `exemptPaths`) and expose `modernWebGuidance?: AuditModernWebGuidanceConfig` on `AuditEngineConfig` (`AuditConfig` alias).

#### 3. [`src/core/auditConfigDefaults.ts`](../../src/core/auditConfigDefaults.ts) (Modify)

- **What & Why**: Register `DEFAULT_MODERN_WEB_GUIDANCE_CONFIG` (`enabled: true`, `ignoreGlobs: []`, `exemptPaths: []`, `exemptRules` populated after overlap audit with `oxlint`/`stylelint`/`html-validate`, `exemptFiles: []`, `maxFiles: 5000`) in `DEFAULT_AUDIT_CONFIG` and add `'modernWebGuidance'` to `collectDeclaredSubsystems`.

#### 4. [`src/core/auditConfigBuilders.ts`](../../src/core/auditConfigBuilders.ts) (Modify)

- **What & Why**: In `defineAuditConfig()`, delegate to a new `buildModernWebGuidanceConfig()` helper that calls `buildBaseSubsystemConfig<AuditModernWebGuidanceConfig>` and explicitly normalizes `exemptRules` and validates `Number.isInteger(maxFiles) && maxFiles >= 1`.

#### 5. [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts) (Modify — requires explicit user approval)

- **What & Why**: Populate `modernWebGuidance: { enabled: true, ... }` via `npm run auditor:fix` so `validate_audit_config` (`audit-config-missing-section`) stays in sync with the SSoT.

#### 6. `validate_modern_web_guidance.ts` in `src/suites/architecture` (Create)

- **What & Why**: Implement `ValidateModernWebGuidanceAuditor` extending `BaseAuditor<ModernWebGuidanceRuleId>` (`description: 'Audits web roots via modern-web-guidance'`, `configKey: 'modernWebGuidance.enabled'`, `icon: '🧭'`, `packageName: 'ModernWeb'`, `requiredPermissions: ['--allow-child-process']`, `usesThirdPartyTool: true`, `thirdPartyToolPolicy: { toolName: 'modern-web-guidance', fallbackBehavior: 'violation', fallbackRuleId: 'modern-web-guidance-setup-check', explainSatelliteConfig: undefined }`, `defaultConfig: DEFAULT_MODERN_WEB_GUIDANCE_CONFIG`, `criticalConfig: {}`, `ruleDescriptions <= 50` chars, `ruleFixers: {}`, `coverage` with `<root>/**/*` globs and `allowEmpty: true`, and `runSubAuditorSync` / `recordScanned`):
  - `discoverModernWebGuidancePlugin(projectRoot, homeDir)`: probes Antigravity (`.gemini/config/plugins/modern-web-guidance-plugin`), Codex, Claude, Cursor, and project-local skill roots for `SKILL.md` and `plugin.json` / `.claude-plugin` `plugin.json` (`version`).
  - `resolveGuideBaselineMaturity(...)`: reads 1:1 guide Markdown from local package root (`guides.json` -> `guides/<category>/<id>.md`) or `retrieve <guideId> --telemetry=false` on the resolved CLI, requires explicit `Widely available` confirmation, and defaults unrecognized/missing guides conservatively to `'limited'`.
  - `modern-web-guidance-setup-check` (`phase: 'setup'`, `speed: ['heavy', 'full']`, `severity: 'warning'`): runs only when configured web roots (`componentsRoots`, `viewsRoots`, `stylesRoots`, `composablesRoots`, `logicRoots`, `demoRoots`) exist on disk; checks presence (marking `not-applicable` with 0 warnings in `CI=true` when absent), `version >= MIN_MODERN_WEB_GUIDANCE_VERSION` (when version metadata exists; `SKILL.md`-only skips version pinning and requires local/global binary), and CLI compatibility (`legacy-scan --help`), emitting a `warning` if any check fails.
  - `modern-web-legacy-pattern` (`phase: 'normal'`, `speed: ['heavy', 'full']`, `severity: 'error'`): re-checks the memoized readiness gate, invokes `legacy-scan ...targetRoots --json --telemetry=false` via `spawnSync(process.execPath, ...)` or `runNpmCommandSync` (separated `stdout`/`stderr`, `DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES`, explicit timeout, warning on `--max-files` truncation), deduplicates `(file, line, column, ruleId)`, normalizes paths via `toPosixRelative`, filters dynamically to `maturity === 'widely'`, applies `isPathIgnored` + `exemptRules` + `exemptFiles`, and emits `error` findings with `guideId`, `keepWhen`, and `dropWhen` guidance.

#### 7. `validate_modern_web_guidance.test.ts` in `tests` (Create)

- **What & Why**: RED -> GREEN unit tests and **real end-to-end runtime canary tests** (executing the real `ValidateModernWebGuidanceAuditor` and real `node --permission --allow-fs-read=* --allow-fs-write=* --allow-child-process` subprocesses against self-contained real Node CLI + guide fixtures on disk for hermetic CI determinism, plus an optional live canary when `modern-web-guidance` is locally available) covering:
  - **Contract conformance & gating canaries**: `validateAuditorConstruction`, `all_auditors_contract_conformance.test.ts`, `all_suites_gating_canary.test.ts`, and `no_implicit_config_defaults.test.ts`.
  - **Empty web roots & CI missing-plugin canaries**: `enabled: true` with no web roots emits `0` warnings; `CI=true` with no plugin/skill/CLI marks rules `not-applicable` with `0` warnings.
  - **Missing plugin setup gate canary**: web roots present locally + isolated `homeDir` without plugin -> `phase=setup` emits `modern-web-guidance-setup-check` (`warning`) and `modern-web-legacy-pattern` is marked not applicable.
  - **Outdated plugin & `SKILL.md`-only canaries**: `plugin.json` with `version: '0.9.0'` emits update `warning` and deactivates scan; `SKILL.md`-only without binary emits setup `warning`.
  - **Incompatible CLI setup gate canary**: broken/incompatible CLI binary -> `phase=setup` emits incompatibility `warning` and deactivates scan without crashing.
  - **Positive legacy detection, clean compliance, and dynamic Baseline exclusion canaries**: real `legacy-scan` subprocesses detect `Widely available` legacy patterns (`document.createEvent`, `decodeURIComponent(escape(...))`, `-webkit-mask-image` without `mask-image`), pass on clean modern fixtures (`new Event`, `TextDecoder`, standard `mask-image`), and dynamically drop `Newly available` / `Limited availability` guides (`max-height` transition) with zero hardcoded rule lists.
  - **Config gating & exemptions canary**: `modernWebGuidance.enabled: false` skips with `0` warnings; `exemptRules` and `exemptFiles` suppress targeted warnings.

#### 8. [`src/suites/architecture/AGENTS.md`](../../src/suites/architecture/AGENTS.md) (Modify)

- **What & Why**: Register `validate_modern_web_guidance.ts` in the architecture suites DOX (hierarchical directory documentation) index.

### Verification Sequence

1. **RED**: Run the new `validate_modern_web_guidance.test.ts` suite before creating the auditor and confirm expected failure.
2. **GREEN**: Implement all files above, re-run `validate_modern_web_guidance.test.ts` (including all real runtime canary scenarios under `--permission`) and `npm test` (including `all_auditors_contract_conformance.test.ts`, `all_suites_gating_canary.test.ts`, and `no_implicit_config_defaults.test.ts`), and confirm 100% pass.
3. **Full Gate**: Run `npm run auditor:fix`, then `npm run build` (which runs `auditor:full`, `vp pack`, and `auditor:post-build`), verifying exit code `0`, `0` errors, and `0` warnings.
