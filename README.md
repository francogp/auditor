# @francogp/auditor

> **Autonomous static analysis, architectural governance, AI agent skills packaging, and zero-tolerance code quality engine for native Node.js 26+ (`--permission`, native TypeScript execution).**

Provides the `BaseAuditor` and `FileScanAuditor` object-oriented frameworks, streaming concurrent runner, standardized Box-Drawing terminal reporting (80 fixed columns, visual width emoji alignment, and mandatory `TOTAL CONSOLIDADO` footer row), built-in generic suites across all architectural families, **browser-safe runtime libraries (`@francogp/auditor/modals` for stackable modals, customizable Z-index scales, customizable motion presets & priority queues; `@francogp/auditor/domain` for Domain-Type-First collections)**, **Vite+ static precompression & Oxlint AST plugins**, **native distribution of Antigravity AI agent skills**, **centralized single source of truth (SSoT) dependencies**, and a **cross-platform environment governance system (Linux/Windows) with zero hardcoded paths**.

---

## 📑 Table of Contents

1. [Key Features & Architectural Architecture](#1-key-features--architectural-architecture)
2. [Quickstart & Local Environment Setup](#2-quickstart--local-environment-setup)
3. [Host Project Installation & Governance](#3-host-project-installation--governance)
4. [Execution Modes & Capability-Driven Presets](#4-execution-modes--capability-driven-presets)
5. [Strict Type Safety & Vite+ (Oxlint) Governance](#5-strict-type-safety--vite-oxlint-governance)
6. [Integrated Quality & Analysis Tools (SSoT)](#6-integrated-quality--analysis-tools-ssot)
7. [Bundle & Performance Packaging with Vite+](#7-bundle--performance-packaging-with-vite)
8. [AI Agent Integration (68 Antigravity Skills)](#8-ai-agent-integration-68-antigravity-skills)
9. [Authoring Custom Sub-Auditors](#9-authoring-custom-sub-auditors)
10. [Centralized Configuration (`audit.config.ts`)](#10-centralized-configuration-auditconfigts)
11. [Hermetic Testing with Vite+ & Vitest](#11-hermetic-testing-with-vite--vitest)
12. [CLI Tools & Reporters Reference](#12-cli-tools--reporters-reference)
13. [Provided Libraries, Subpath SDKs & Consumer Developer Tools](#13-provided-libraries-subpath-sdks--consumer-developer-tools)
14. [License & Third-Party Open Source Attribution](#14-license--third-party-open-source-attribution)

---

## 1. Key Features & Architectural Architecture

- **Built-In Generic Architectural Suites**: Comprehensive static verification across 6 canonical families (`architecture/`, `domain_data/`, `persistence/`, `performance/`, `security/`, `documentation/`).
- **Zero Hardcoded Paths Mandate**: Complete eradication of literal path fallbacks (`?? ['src']`, `?? ['scripts']`) across all sub-auditors and extensions. Scan roots are resolved dynamically from `config.paths`, `DEFAULT_AUDIT_CONFIG.paths`, or constructor options using `resolveFileScanRoots(options, selector)`. Probed across 100% of suites via `tests/all_auditors_zero_hardcoded_paths.test.ts`.
- **Single Options Object Mandate**: Positional constructor arguments are strictly prohibited across all sub-auditors, extensions, and refactoring engines. Constructors accept a single typed options object (`options: FileScanRootsOptions = {}` or extended interface) ensuring strict API typing, extensible options, and zero positional parameter fragility.
- **Unified Canonical Ignore Registry (`SuiteIgnoreRegistry`) & SSoT Isolation**: Centralized single source of truth for directory and file exclusion patterns (`src/core/canonicalIgnoreRegistry.ts`), eradicating scattered ignore definitions and intermediate proxy re-exports across sub-auditors and tools. Path exemptions (`reportUtils.ts` -> `isPathExempt`) operate strictly as an authoritative SSoT.
- **BaseEntityRegistry Architecture & Lifecycle Governance**: Strongly typed in-memory entity registry pattern (`src/core/baseRegistry.ts`) providing standardized lifecycle management (`register`, `registerMany`, `get`, `getAll`, `has`, `delete`, `reset`, `size`, `dispose()`, `BaseEntityRegistry.unregister()`), inherited by all framework registries (`GitIgnoreRegistry`, `PackageScriptRegistry`, `ConfigFileRegistry`, `SuiteIgnoreRegistry`) with total eradication of legacy alias methods.
- **Strict 3-Layer Interface Protection & Canary Introspection**: All framework registries and refactor engines implement strict, dedicated TypeScript interfaces (`IBaseEntityRegistry<TItem>`, `IRefactorEngine`). Singletons are exported masked with their interfaces (`SuiteIgnoreRegistry: ISuiteIgnoreRegistry`), compile-time exact type invariance is proven via `VerifyExact` in dedicated test canaries, and runtime prototype purity is verified by inspecting prototype keys against explicit module-level allowed sets (`REGISTRY_ALLOWED_PROTO_METHODS`) with zero alias methods.
- **Node.js 26+ Native Path Utilities**: Strict enforcement of native Node.js path manipulation (`isPathContained`, `stripGlobSuffix`, `toPosixRelative`), eradicating fragile regex and third-party path dependencies.
- **Strategic Remediation Order (`ruleRemediationPhases` & `npm run auditor:next`)**: Every rule is mapped to one of the 7 canonical strategic phases (`setup`, `prune`, `dedup`, `contracts`, `behavior`, `hygiene`, `polish`), enabling targeted iterative remediation.
- **Diagnostic Remediation Guides (`ruleRemediations`)**: 100% of declared rules include structured 4-section English remediation guides (`1. Root Cause`, `2. Diagnosis`, `3. Canonical Solution`, `4. Example / Command`), accessible on demand via `auditor guide <ruleId>`.
- **Capability-Driven Auto-Coordination & Contract-Driven Auto-Fix (`AuditorRuleCapabilities`, `ruleFixers`)**: Sub-auditors declare explicit 6-field orthogonal per-rule capabilities (`speed: 'light' | 'heavy' | 'full' | readonly AuditExecutionSpeed[]`, `phase: 'setup' | 'normal' | 'post-run' | 'post-build'`, `md: boolean`, `ast: boolean`, `changedOnly: boolean`, `critical: boolean`) with zero fallbacks, while `fix` (`'none' | 'normal' | 'priority'`) is computed automatically by `BaseAuditor` from registered executable `ruleFixers`, replace patterns, or configuration files (`configFiles`). Zero manual fix booleans; rules without registered fixers unconditionally report `isFixable = false` (Zero False-Fix Mandate).
- **3-Tier Speed Engine (`light` `🐇`, `heavy` `🐢`, `full` `🐘`) & `TieredCommandProfile`**: Supports cumulative ceiling mode (`speed=light|heavy|full`, default `speed=heavy`) and exact isolation mode (`only-speed=light|heavy|full`). Type-checking and semantic lint verification are unified across 100% of tiers in `validate_oxlint` (`--type-aware` and `--type-check`), while tiered profiles optimize tool scopes and heavy operations (such as test coverage, vector analysis, and cascades).
- **RAM Optimization (`WorkspaceFileCache` & `scanFilesSinglePass`)**: Deduplicates file reads across rules via `WorkspaceFileCache` (`getFileLines()`, `getFileContent()`, `scanFilesSinglePass(files, handlers)`), enforced natively in `validate_oxlint` (`@francogp/domain-type` plugin: `auditor-inefficient-file-scan`).
- **Strict Domain-Type-First Governance**: Complete static eradication of arbitrary type bypasses (`: any`, `as any`, `<any>`, and `as unknown as`) and legacy `new Date()` / `Date.now()` constructors in favor of Temporal API.
- **Automated Vite+ Configuration Auditor (`validate_vite_plus_config`)**: Statically analyzes `vite.config.ts` to ensure host projects enforce strict type safety, banning `any`, double casting, and legacy dates, while prohibiting legacy standalone configs.
- **Official Living Specification Engines**: Standards enforcement via official linters (`html-validate`, `stylelint`, `knip`, `publint`, `type-coverage`, `vue-tsc`) rather than handcrafted regex.
- **Fallow Intelligence & Vector Semantic Duplication**: Code complexity, dead code, circular dependencies, CWE security sink auditing (100% error severity mandate), and Candle CPU vector embeddings (`jina-embeddings-v2-base-code`) with OS cache pre-creation.
- **Child Process Stream Isolation (`executeCliAndReadJson`)**: External subprocesses pipe stdout directly to ephemeral file descriptors, preventing output truncation and heap exhaustion.
- **Declarative CLI Contracts & Citty Governance (`validate_cli_contracts`, `citty@^0.2.2`)**: Eliminates homebrew argument parsing and brittle `process.argv` checks across all CLI binaries, tools, and extensions. Standardizes on `citty` with declarative argument typing, automatic non-hyphenated token normalization (`human` -> `--human`, `key=val` -> `--key=val`), and subcommands.
- **UnifiedTheme Box-Drawing Output**: 80-column terminal tables with exact Unicode visual width measurement (`getVisualWidth`), live progress badges, and mandatory `TOTAL CONSOLIDADO` footer row.
- **Universal Satellite Configuration Sovereignty (`*-undeclared-config-entry`)**: Centralizes ownership of all 6 root satellite tool configuration files (`.fallowrc.json`, `vite.config.ts`, `.stylelintrc.json`, `tsconfig.json`, `.htmlvalidate.json`, `.markdownlint.json`) in `.auditor/audit.config.ts`. Automatically synchronizes them via `npm run auditor:fix`, strictly prohibiting manual edits. Every satellite config validator declares a non-destructively failing rule in `phase: 'setup'` that imperatively blocks Gate 0.0 (`npm run auditor:setup`).
- **Mandatory Third-Party Tool Satellite Config Explanation Contract (`explainSatelliteConfig`)**: Every sub-auditor or extension declaring `usesThirdPartyTool: true` MUST declare `explainSatelliteConfig` in its constructor `thirdPartyToolPolicy` ({ `configFile`, `ssotKey`, `undeclaredEntryRuleId`, `configSuiteId` }) or `explainSatelliteConfig: undefined` explicitly. Fail-loud validation at instantiation ensures external tools never bypass configuration governance.
- **Dual-Standard Streaming Console Output & Zero-Nesting Compact Mandate**: By default (Compact mode for machines and AI), clean suites are completely silent and failed/warned suites output strictly a single flat line (`❌ <TaskName> (<taskId>) (<N> errors) <duration>`) with zero nested sub-rule lines. Interactive Human mode (`human`, `--human`) renders full Box-Drawing trees and live percentages.
- **Config Ratchet Hierarchical Path Containment & Anti-Tamper Precision**: Evaluates spatial path containment (`isPathContained`) to ensure narrowing path exemptions is accepted as an architectural tightening, while exact subset containment governs discrete sets (`ignoreDependencies`, etc.). Anti-tamper verification disambiguates shell redirections (`>` / `>>`) from JavaScript operators (`=>`, `>=`) in inline commands like `node -e`.

---

## 2. Quickstart & Local Environment Setup

When developing directly inside `@francogp/auditor`:

### Initial Setup (Locked to Declared Versions)

Installs dependencies and locks Node.js to the exact version declared in `.node-version` without passing any flags:

```bash
# On Linux / macOS
./setup-linux.sh

# On Windows (PowerShell)
.\setup-windows.ps1
```

### Environment Update (Upgrade to Latest Engine & Dependencies)

Upgrades Node.js, npm, project dependencies, and companion models to the latest versions:

```bash
# On Linux / macOS
./update-linux.sh

# On Windows (PowerShell)
.\update-windows.ps1
```

> [!IMPORTANT]
> **Hermetic Multi-Project Coexistence & Windows Security**:
> Setup scripts preserve all other installed Node.js versions on the host, activate local versions via `.node-version` (with `.nvmrc` fallback) without overriding NVM's `default` alias, scope npm configurations strictly to project `.npmrc` without mutating `~/.npmrc`, and automatically enforce local Git repository settings (`core.filemode false`, `core.autocrlf input`, `core.eol lf`). On Windows, `setup-windows.ps1` configures Windows Defender exclusions (`node_modules` and Fallow binaries) and removes Zone.Identifier marks (`Unblock-File`), requesting UAC elevation interactively if executed in a non-elevated terminal for NVM for Windows installation via winget and Defender whitelist configuration. Note: If Windows blocks an unsigned native `.node` addon (such as `oxlint.win32-x64-msvc.node`) after running `setup-windows.ps1`, **reboot Windows first** so OS security/Defender policies refresh cleanly; if Windows 11 **Smart App Control** (`VerifiedAndReputablePolicyState = 1`) still blocks the binary after reboot, run the workspace inside **WSL2** or a **Dev Container** to execute Linux native bindings without disabling OS-wide Smart App Control.

---

## 3. Host Project Installation & Governance

Install `@francogp/auditor` in any consumer project (Vue/React applications, backend APIs, libraries, or monorepos) as a development dependency directly from GitHub using npm:

### Direct Installation from GitHub via npm

Install `@francogp/auditor` as a development dependency pinned to a release tag (e.g. `#v10.24.11`):

```bash
npm install -D github:francogp/auditor#v10.24.11 --allow-git=all
```

The `--allow-git=all` flag is needed only on the first install (npm 12+ blocks git dependencies by default and fails with `EALLOWGIT`). Afterwards the pre-flight bootstrap writes `allow-git=all` to `.npmrc`, so subsequent installations work without flags.

Or declare it directly in `package.json` using a **pinned release tag** (floating `#semver:*` ranges and branch references are strictly prohibited to ensure deterministic `npm ci` deploys):

```json
{
  "devDependencies": {
    "@francogp/auditor": "github:francogp/auditor#v10.24.11"
  }
}
```

Then install:

```bash
npm install
```

### Initializing a Fresh Project (`auditor init`)

To set up a brand-new, zero-defect repository from scratch (Day 0) adhering 100% to `@francogp/auditor` and Vite+ standards:

```bash
auditor init
# or via npm script:
npm run auditor:init
```

`auditor init` deterministically:

1. Initializes Git (`git init -b main`) if `.git` does not exist.
2. Creates or ensures `package.json` with `"type": "module"`, canonical quality scripts, and dependencies (`@francogp/auditor`, `vite-plus`).
3. Scaffolds initial source and test baseline files.
4. Generates root `AGENTS.md` with all 9 mandatory architectural governance contracts.
5. Bootstraps `.auditor/audit.config.ts` and synchronizes all satellite configs (`tsconfig.json`, `vite.config.ts`, `.fallowrc.json`, `.stylelintrc.json`).
6. Synchronizes `package-lock.json` via `npm install`.

### Zero-Setup Pre-Flight Auto-Bootstrap (npm 12+ Native Architecture)

In **npm 12+**, lifecycle installation scripts (`preinstall`, `postinstall`) are blocked by default for security (`allowScripts: false`). Rather than relying on fragile install hooks, `@francogp/auditor` implements a transparent **Pre-Flight Zero-Setup Auto-Bootstrap engine** (`ensureProjectBootstrapped`) that executes automatically upon the very first run of `auditor` or `npm run auditor`:

1. **Virgin Projects**: Automatically scaffolds `.auditor/audit.config.ts` with 100% of discovered sub-auditors and registered extensions initialized with their canonical default configurations.
2. **Existing / Older Projects**: Detects newly added sub-auditors or missing configuration sections, automatically injecting them via TypeScript Compiler AST (`appendMissingSectionsToConfigFile`) without altering any existing user settings.
3. **Antigravity AI Agent Discovery**: Automatically registers `.agents/plugins.json` and `.agents/skills.json` so Antigravity AI agents instantly discover all 68 bundled skills without duplicating files, while strictly preserving each existing host project's independent `AGENTS.md` hierarchy (`auditor init` scaffolds Day-0 `AGENTS.md` only when initializing a brand-new repository).
4. **Git Hygiene**: Automatically synchronizes required `.gitignore` tool cache entries (`scratch/`, etc.).
5. **npm 12+ git dependencies**: Ensures `.npmrc` contains `allow-git=all` (idempotent, preserves other lines) for git dependencies resolution without flags.
6. **CI/CD Safety**: In automated CI environments (`process.env.CI = 'true'`), auto-mutation is cleanly inhibited to ensure deterministic and immutable build gates.

### Updating from GitHub (`auditor-update`)

To update `@francogp/auditor` across your project, use the dedicated native updater. By default, it automatically discovers and installs the latest release tag from GitHub upstream:

```bash
npm run auditor:update
# or directly:
auditor-update
```

You can also target a specific release version (including major version upgrades):

```bash
npm run auditor:update v10.24.11
# or directly:
auditor-update v10.24.11
```

`auditor-update` snapshots `package.json`, `package-lock.json`, and `.npmrc` (rolling them back cleanly on failure), pre-elevates declared dependency ranges to SSoT minimums while pruning stale `vite-plus`/`vitest`/`@vitest/*` lockfile clusters to prevent `ERESOLVE` peer conflicts, installs the pinned `@francogp/auditor` tag, synchronizes agent skills registration and environment scripts (`setup-windows.ps1`, `setup-linux.sh`), runs `auditor fix`, and automatically upgrades any declared production or development dependencies below the newly installed auditor's `peerDependencies` floors.

To inspect whether an update is available without making changes (safe read-only inspection), pass `check` (`-c`):

```bash
npm run auditor:update check
# or directly:
auditor-update check
```

To display help and available options safely, pass `help` (`-h`):

```bash
npm run auditor:update help
# or directly:
auditor-update help
```

> Dependency changes use `npm install` to regenerate `package-lock.json`; commit it together with `package.json`. Setup scripts install with `npm ci` and, if it fails because the lockfile is out of sync, fall back to `npm install` and print a warning that the lockfile was modified.

### Mandatory Minimum Library Versions & Caret Ranges (`validate_dependency_minimums`)

The auditor exposes a conditional version floor for all 17 shared optional peer libraries (`typescript`, `vite-plus`, `@vitest/coverage-v8`, `citty`, `@types/node`, `@vitejs/plugin-vue`, `vue`, `vue-router`, `pinia`, `gsap`, `valibot`, `sass`, `html-validate`, `markdownlint-cli`, `fallow`, `fallow-similar-code`, `@playwright/test`) through the **optional `peerDependencies`** of `@francogp/auditor/package.json` (single source of truth, zero hardcoded versions).

- If your project declares one of these libraries (`dependencies`, `devDependencies`, `optionalDependencies`), both the declared range and the version locked in `package-lock.json` must be at least the auditor floor; otherwise the audit fails with the exact command (e.g. `npm install -D vite-plus@^1.6.0`).
- **Zero Pinned Versions Mandate (`dependency-exact-version-pinned`)**: Under modern npm standards, dependencies MUST declare minimum ranges using caret (`^`) or greater-than operators (e.g. `"^1.6.0"`). Pinned exact version numbers without range operators (e.g. `"1.6.0"`) are strictly flagged by `validate_dependency_minimums` and automatically repaired to caret ranges via `auditor fix`.
- **Dynamic Vite+ Overrides (`"$vite"`, `"$vitest"`)**: To prevent transitive version collisions and fatal `EOVERRIDE` conflicts when upgrading Vite+, the auditor synchronizes package overrides using dynamic references (`"vite": "$vite"`, `"vitest": "$vitest"`), cleanly binding transitive plugins directly to the version declared in `devDependencies`.
- Libraries you do not use are never required (peers are optional, so npm does not install them).
- To raise a floor for every consumer, edit the auditor `peerDependencies` and release a new tag.

#### Inspecting Minimum Dependencies CLI (`auditor-dependencies`)

To inspect governed dependencies, verify compliance against the current auditor floors, and obtain exact install commands:

```bash
npm run auditor:dependencies
# or directly:
auditor-dependencies
# or via sub-command:
auditor dependencies
```

Supported Citty options (pass directly as bare positional/key-value tokens after `npm run auditor:dependencies`, or with `--` flags on `auditor-dependencies`):

- `json` (`--json`): Emit structured JSON output (`ProjectDependenciesReport`) for scripts and AI agents.
- `outdated` (`--outdated`): Filter table to display only dependencies whose declared range or installed version is below the mandatory floor.
- `undeclared` (`--undeclared`): Display only auditor-governed libraries not currently declared in the host project.
- `strict` (`--strict`): Exit with code 1 if any declared dependency is outdated (ideal for CI pipelines).
- `commands` (`--commands`): Print grouped `npm install` upgrade commands ready to execute.
- `project=<path>` (`--project=<path>`): Inspect dependencies of a specific host project directory.

#### Advising & Hardening Configuration Settings CLI (`auditor:config` / `auditor-config`)

To inspect your project's `.auditor/audit.config.ts`, compare it dynamically against canonical framework defaults and sovereign subauditor contracts, and discover hardening opportunities under the **Unidirectional Config Ratchet**:

```bash
npm run auditor:config
# or directly:
auditor-config
```

Supported Citty options (pass directly as bare tokens after `npm run auditor:config`, e.g. `npm run auditor:config diff`):

- `human` (`--human`): Render interactive Box-Drawing tables with `SUBSYSTEM`, `SETTING`, `CURRENT`, `RECOMMENDED`, `RATIONALE`, and preserved strict rules table.
- `diff` (`--diff`): Display proposed configuration changes in TypeScript/JSON format without modifying files on disk.
- `apply` (`--apply`): Safely and additively write missing sections and recommended hardening into `.auditor/audit.config.ts` via AST (`appendMissingSectionsToConfigFile`).
- `subsystem=<name>` (`--subsystem=<name>`): Restrict evaluation to a single configuration section (e.g. `subsystem=fallow` or `subsystem=vitePlusConfig`).
- `json` (`--json`): Emit structured JSON report (`ConfigAdvisorReport`) for automated pipelines and AI agents.
- `help` (`--help`): Display usage manual and CLI flags.

> [!NOTE]
> **The Unidirectional Config Ratchet Guarantee**:
> If your project already configures stricter thresholds (e.g. `maxCognitive: 12` vs default 20) or higher coverage floors (`threshold: 95` vs default 80), `auditor:config` **NEVER recommends relaxing them**. It honors and preserves all preexisting strict settings.
>
> This also applies to ordered severity/mode scales (e.g. `maxTargetPriority: 'all'`, `failOn: 'info'`, `duplicates.mode: 'semantic'`) and opt-in strict booleans (`enabled: true`, `sharedState: true`, `nearMiss: true`, `includeDev: true`), which are preserved as hardened settings while flagging permissive overrides (`duplicates.mode: 'strict'`, `allow*`) as recommendations.

### 3.1. Auditor Configuration Architecture & SSoT (`.auditor/audit.config.ts`)

Every host project is governed by a Single Source of Truth configuration file located strictly at `.auditor/audit.config.ts` (or `.auditor/audit.config.json`):

```typescript
import { defineAuditConfig } from '@francogp/auditor';

export default defineAuditConfig({
  name: 'MyProject',
  // Automatically synchronized by the auditor pre-flight bootstrap (SemVer + Build ID):
  auditorVersion: '10.24.11-build.20261221-183421',
  paths: {
    enabled: true,
    srcRoots: ['src'],
    testRoots: ['tests'],
    scriptsRoots: ['scripts']
    // For Vue projects, declare componentsRoots: ['src/client/components'], viewsRoots: ['src/client']
    // to enable validate_template_ids (empty [] skips template scanning without silent fallbacks).
  },
  documentation: {
    enabled: true,
    language: 'en', // Repository writing language (code comments, docs, commits)
    chatLanguage: 'es' // AI agent chat and brain-artifacts language
  },
  testCoverage: {
    enabled: true,
    threshold: 82,
    enforceInAudit: true
  },
  fallow: {
    enabled: true,
    enforceTargets: true,
    enforceTemporalCoupling: false, // Fallow resolve_hidden_coupling (git co-change) is advisory; set true to gate
    maxTargetPriority: 'high'
  }
});
```

#### Core Invariants of the Configuration Engine

- **`auditorVersion` (Full SemVer + Build ID)**: Declares the exact running version and build timestamp. The pre-flight bootstrap engine (`ensureProjectBootstrapped`) dynamically detects missing or diverged versions and build IDs, synchronizing them immediately without manual intervention.
- **Preservation vs. Critical Override Contract**: Existing user configurations (paths, thresholds, custom options) are **100% preserved**. Only properties that explicitly violate mandatory minimums or critical policies defined by sub-auditors (`criticalConfig`) are overridden or repaired.
- **AST In-Place Injection**: When new sub-auditors or host extensions declare configuration sections (`configKey`), the engine injects missing sections via TypeScript Compiler AST using idiomatic formatting: trailing commas attached to closing braces (`},`), zero orphaned commas (`}\n,\n`), and unquoted object keys in `.ts` files.

### Automated Package Scripts Setup (`auditor fix`)

Every sub-auditor and registered host extension automatically derives and exposes its canonical package scripts (`auditor:<short-id>` and CLI utilities) via `PackageScriptRegistry`.

To automatically and non-destructively inject missing auditor scripts into your host `package.json`, simply run:

```bash
auditor fix
# or if running via npm:
npm run auditor:fix
```

The engine will:

1. Inspect all active built-in sub-auditors and registered host extensions.
2. Check for naming collisions across commands (`[COMMAND COLLISION]`).
3. Inject any missing scripts into your `package.json` without modifying or duplicating your existing custom scripts or aliases.
4. Automatically chain `npm run auditor:full` and `npm run auditor:post-build` into your `build` script.

### 3.2. AI Agent Installation & Onboarding Protocol (Environment & Config First)

When an AI coding agent (Antigravity, Claude, Cursor, Copilot, etc.) integrates, installs, or updates `@francogp/auditor` in any host repository, it **MUST strictly execute this sequence**:

> [!IMPORTANT]
> **Environment & Auditor Configuration Priority Mandate**:
> When running fixes, the engine and agents **MUST ALWAYS PRIORITIZE ENVIRONMENT AND AUDITOR CONFIGURATION FIRST**. If the environment (`.npmrc`, `setup-windows.ps1`/`setup-linux.sh`), `.auditor/audit.config.ts`, and root linter configurations are not established before running code inspections, downstream fixers will fail or execute against malformed standards.

#### Step 1: Declare the Dependency

Add `@francogp/auditor` to `devDependencies` in `package.json` pinned to an exact release tag (e.g. `"github:francogp/auditor#v10.24.11"`), or install via `npm install -D github:francogp/auditor#v10.24.11 --allow-git=all`.

#### Step 2: Bootstrap the Environment

Run project setup scripts (`./setup-linux.sh` on Linux/macOS, `.\setup-windows.ps1` on Windows) or `npm install`. The canonical setup scripts automatically unlock native Windows binaries (`Unblock-File`), configure Windows Defender exclusions (requesting UAC elevation if required for `fallow-similar-code.exe`), initialize local AI vector embedding models, and execute initial synchronization.

#### Step 3: IMMEDIATELY Run `auditor fix` (`npm run auditor:fix`)

The very first action an AI agent MUST perform after installing or upgrading the package is executing auto-fix:

```bash
npm run auditor:fix
# or directly:
auditor fix
```

In fix mode, `@francogp/auditor` executes **100% serially (`concurrency = 1`)** with `sharedAstContext` disabled across 4 deterministic sequential phases (`FIX_MODE_EXPLICIT_ORDER`) so that zero file write race conditions occur between fixers:

1. **Phase 1 — Configuration & Project Bootstrap (`fix: 'priority'`)**: `validate_audit_config` (verifying physical path existence, schema DTD integrity, duplicate property keys, unique array entries, and explicit `enabled` flags via TypeScript AST), `validate_git_config`, `validate_environment_engines`, `validate_dependency_minimums`, `validate_package_hygiene`, `validate_package_scripts`, `validate_tsconfig`, `validate_vite_plus_config` (via TypeScript Compiler AST in `viteConfigAst.ts`), `validate_playwright_config`, `validate_fallow_config`, `validate_stylelint_config`, `validate_html_validate_config`, `validate_markdown_lint_config`, and `validate_agent_plugin`.
2. **Phase 2 — Structural & AST Code Repair (`fix: 'normal'`)**: `audit_project`, `audit_rules`, `validate_script_extensions`, `validate_accessibility`, `validate_component_styles`, `validate_z_index`, `validate_sql_anti_patterns`, `validate_agents_config_mandate`, `validate_markdown_code_references`, `validate_markdown_syntax`, and `validate_mermaid_syntax`.
3. **Phase 3 — Third-Party Linter Repair (`fix: 'normal'`)**: `validate_oxlint`, `validate_stylelint`, `validate_html_validate`, and `validate_markdown_lint`.
4. **Phase 4 — Final Formatting Pass (`fix: 'normal'`)**: `validate_oxfmt` runs as the absolute final step so all repaired files and configurations end in 100% canonical formatting.

#### Step 4: Verify Clean Baseline (Without Redundant Re-Runs)

Establish the clean baseline with a single fast light pass (`auditor:lint` already includes 100% of `auditor:md` suites, so never run `auditor:md` immediately after `auditor:lint`):

```bash
npm run auditor:lint
```

#### Step 5: Absolute Prohibition on Silencing Rules

AI agents and developers are strictly forbidden from suppressing, disabling, or bypassing audit rules in panic (`"rule": "off"`, skip flags, etc.). All architectural findings must be legitimately resolved in the source code or repaired via canonical tools.

---

## 4. Execution Modes & Capability-Driven Presets

> [!IMPORTANT]
> **Zero Redundant Execution & Strict Command Containment (`auditor:lint ⊂ auditor ⊂ auditor:full ⊂ npm run build`)**:
> Higher-tier commands already execute 100% of lower-tier checks:
>
> - `npm run auditor:lint` (`speed=light` `🐇`) already runs 100% of `npm run auditor:md` (`preset=md`) plus fast Oxlint/Stylelint/HTML/AST checks. Run `npm run auditor:md` **ONLY** when exclusively `.md` / `AGENTS.md` files changed.
> - `npm run auditor` (`speed=heavy` `🐢`) already runs 100% of `auditor:setup`, `auditor:lint`, `auditor:md`, `auditor:fallow`, and the Warning Ratchet.
> - `npm run build` already chains `npm run auditor:full` (`speed=full` `🐘`), production bundling (`vp build` / `vp pack`), and `npm run auditor:post-build` (`phase=post-build`).
> - **NEVER** chain `npm run test:coverage` + `npm run auditor` + `npm run build` or re-run individual sub-suites (`auditor:oxlint`, `auditor:fallow`, `auditor:md`) after a superset gate has already executed; inspect `scratch/audits/latest_audit.json` via `npm run auditor:next` / `npm run auditor:findings` instead!

### 4.1. AI-Friendly Compact Mode (Default) vs. Human Mode (`:human`)

By default, all auditor commands execute in an **AI-friendly compact mode** designed for token efficiency, machine parseability, and zero console spam:

- **Clean Suites**: Suites that encounter zero errors and zero warnings are completely silent.
- **Suite Findings**: Suites with errors or warnings emit strictly **one flat single line** (`❌ <TaskName> (<taskId>) (<N> errors) <duration>` or `⚠️ <TaskName> (<taskId>) (<N> warnings) <duration>`), completely eliminating nested or indented sub-rule lines underneath.
- **Status Verdict**: Upon completion, a concise 3-line English status block summarizes the result:

```text
✔ AUDIT PASSED [54/54 suites] in 1.42s
  Errors: 0 | Warnings: 0 | Ratchet: OK
  Report: scratch/audits/latest_audit.json
```

For human programmers desiring interactive progress, per-rule telemetry (`🔍 [X/Y]`), and full 80-column Box-Drawing summary tables, pass `human`, `format=human`, or invoke dedicated `:human` package scripts:

```bash
# Interactive human inspect mode with Box-Drawing tables and live telemetry:
npm run auditor:human
npm run auditor:lint:human
npm run auditor:full:human
npm run auditor:fix:human
npm run auditor:findings:human

# Or pass CLI flag directly (using positional 'human' to avoid npm intercepting flags):
npm run auditor human
auditor human
auditor --human
```

Node.js native permission warnings (`PERM0002`) are cleanly silenced using `--disable-warning=PERM0002` while preserving 100% of real actionable warnings.

### 4.2. Pre-Flight Setup & Ratchet Gate (`npm run auditor:setup` / `auditor phase=setup`)

The setup phase evaluates all configuration, dependency, and project bootstrap suites (`phase: 'setup'`):

```bash
npm run auditor:setup
# or directly:
auditor phase=setup
```

- **Gate 0.0 in `/safe-commit`**: Must pass cleanly with exit code 0 before any code refactoring, version bumping, or git commits are permitted.
- **Imperative Setup Blocking**: If ANY setup suite emits an error, the console terminal renders a prominent double-bordered Red Boxen Alert and **postpones all downstream application code findings**, completely eradicating induced false positives.
- **Universal Satellite Verification**: Verifies that 100% of root satellite configuration files (`.fallowrc.json`, `vite.config.ts`, `.stylelintrc.json`, `tsconfig.json`, `.htmlvalidate.json`, `.markdownlint.json`) contain zero undeclared exclusions or exemptions (`*-undeclared-config-entry`).
- **Online Config Ratchet**: Compares local `.auditor/audit.config.ts` against `origin/main`. Hardening rules passes silently; relaxing rules requires an explicit user confirmation code (`RELAX-<8hex>`) in the conversation transcript.

### 4.3. Default Project Audit (`speed=heavy` `🐢`) & Exhaustive Audit (`auditor:full` / `speed=full` `🐘`)

The 3-tier speed engine classifies rules across `light` (`🐇`), `heavy` (`🐢`), and `full` (`🐘`), supporting both **cumulative ceiling mode** (`speed=<tier>`) and **exact tier isolation** (`only-speed=<tier>`):

```bash
# Default audit (speed=heavy 🐢 — executes light 🐇 + heavy 🐢 suites):
npm run auditor
# or directly with binary in PATH:
auditor

# Exhaustive pre-commit / build gate (speed=full 🐘 — executes light 🐇 + heavy 🐢 + full 🐘):
npm run auditor:full
# or:
auditor speed=full

# Exact tier isolation (e.g., execute ONLY heavy 🐢 or ONLY full 🐘 suites):
auditor only-speed=heavy
auditor only-speed=full
```

- Streams real-time progress in completion order across background workers, displaying each task's speed tier badge (`🐇`, `🐢`, or `🐘`).
- Renders the Box-Drawing consolidated summary table with the `TOTAL CONSOLIDADO` footer row.
- Saves full structured results to `scratch/audits/latest_audit.json`.

### 4.4. Dynamic Discovery & Suite Introspection (`list`, `info`, `guide`)

Discover and inspect suites dynamically without reading source code (Citty normalizes positional subcommands and `key=value` tokens automatically without `--`):

```bash
# Render 80-column Box-Drawing table of all discovered suites and capabilities:
npm run auditor list
# or directly:
auditor list

# Emit complete manifest catalog in JSON format (AuditorManifestDTO[]):
npm run auditor list json
# or directly:
auditor --list --json

# Inspect single suite specification, purpose, evaluated rules, and configuration key:
npm run auditor info=validate_oxlint
# or directly:
auditor --info=validate_oxlint

# Interactive CLI help manual and specialized refactoring tools catalog:
npm run auditor:help
# or directly:
auditor help

# Specific rule step-by-step diagnostic & remediation manual:
npm run auditor:guide <ruleId>
# or directly:
auditor guide <ruleId>
```

### 4.5. Fast Light Preset (`auditor:lint` / `speed=light` `🐇`)

Dynamically isolates and executes only suites declaring `speed: 'light'` (or multi-profile `speed: ['light', 'full']` in light mode) in milliseconds:

```bash
npm run auditor:lint
# or:
auditor speed=light

# Run unified TypeScript compiler type-check and lint verification standalone when needed:
npm run auditor:oxlint
```

Discovers `light`-tier (`🐇`) suites dynamically (including Oxlint with `--type-aware` and `--type-check`, Stylelint, HTML-Validate, Markdownlint, A11y, `@francogp/domain-type` AST rules, and all `preset=md` documentation suites).

### 4.6. Documentation Preset (`preset=md`)

Dynamically isolates and executes suites declaring `md: true` in their `ruleCapabilities` (use exclusively on Markdown-only edits; `auditor:lint` already includes 100% of these suites):

```bash
npm run auditor:md
# or:
auditor preset=md
```

Discovers documentation suites dynamically (including DOX hierarchy, Markdown syntax, link integrity, Mermaid diagram syntax, code references, and authentic documented commands).

### 4.7. Auto-Fix Mode (`auditor fix`)

Dynamically isolates and runs only suites declaring `fix: 'priority'` or `fix: 'normal'` under the dedicated auto-repair terminal interface (`fix: 'priority'` suites execute first):

```bash
npm run auditor:fix
# or:
auditor fix
```

Auto-repair suites include: `validate_audit_config`, `validate_git_config`, `validate_vite_plus_config`, `validate_fallow_config`, `validate_agent_plugin`, `validate_oxlint`, `validate_oxfmt`, `validate_stylelint`, `validate_html_validate`, `validate_markdown_lint`, `validate_package_hygiene` (Knip dependency fixes), and `validate_z_index`.

### 4.8. Built-In Warning Ratchet (0 errors, 0 new warnings)

Every full default run (`npm run auditor` / `auditor`) and exhaustive run (`npm run auditor:full`) enforces the warning ratchet. Each warning is fingerprinted by content (suite, rule, file, normalized source line, occurrence index), so moving code does not change it, while new or edited offending lines do. The run fails when any fingerprint is missing from `.auditor/audit-baseline.json` as committed at `ratchet.productionRef` (default `origin/main`), including warnings in files you did not touch.

```bash
git fetch origin
npm run auditor                  # 0 errors + 0 new warnings vs origin/main
npm run auditor init-baseline    # one-time bootstrap when the production ref has no baseline yet
```

- The baseline only shrinks: clean full runs rewrite it when warnings disappear; commit the updated file.
- Local fingerprints absent from the production baseline, a missing local baseline, or an unresolvable ref fail loudly. There is no accept-new escape hatch.
- Virgin repositories (no `HEAD`) and local repositories using the default `origin/main` without an `origin` remote bootstrap cleanly via `init-baseline` (`local-bootstrap`) until `origin/main` is published; once `origin` exists or an explicit `productionRef` is set, unresolvable refs fail loudly.
- Partial runs (`speed=light`, `only-speed=...`, `preset=md`, families, tasks, rules, `changed-since`, `fix`, `phase=post-build`) skip the ratchet.
- CI checkouts must expose the production ref (for example `fetch-depth: 0`).
- The former `audit:for-commit` / `auditor-commit` gate is removed; `validate_audit_config` flags leftover scripts (`audit-config-removed-commit-gate`) and `auditor fix` rewrites them.

### 4.9. Post-Build Artifact Phase (`auditor:post-build` / `phase=post-build` / `auditor-post-build`)

Dynamically isolates and executes suites declaring `phase: 'post-build'` against compiled distribution artifacts in `dist/`:

```bash
npm run auditor:post-build
# or:
auditor phase=post-build
# or directly via binary:
auditor-post-build
```

Executes `validate_bundle_budget` post-compilation against `dist/` (ATTW and Publint are executed natively by `vp pack`).

### 4.10. Deployment Build Runner (`build:deploy` / `auditor-build-deploy`)

In headless deployment environments (Docker builds, deployment scripts, CI containers, GitHub Actions — never executed locally inside consumer apps), execute:

```bash
npm run build:deploy
# or directly:
auditor-build-deploy
```

Under `AUDITOR_ENV=production` or `CI=true`:

- Automatically skips `validate_similar_code` (Candle CPU vector embeddings).
- Automatically skips `validate_test_coverage` (coverage artifacts are git-ignored and not generated in production).
- Executes all remaining static analysis suites and post-build verification (`auditor:post-build`) at 100% strictness.
- In case of failure or setup blocking, automatically suppresses interactive local AI remediation hints and directly prints the **Top 10 errors** (`Top Blocking Errors` or `Top Detected Errors`) with file, line, rule, and message for fast headless CI diagnosis.

### 4.11. Remote Project Execution (`project=<path>`, `--project`, `-p`)

During framework development or refactoring of `@francogp/auditor`, you can test changes, auto-fixers, and new sub-auditors against any local repository on the same machine **without publishing, linking (`npm link`), mutating `node_modules/`, or committing to GitHub**:

```bash
# Run full audit against another project on the local disk:
npm run auditor project="../my-app"

# Run quick lint against remote project:
npm run auditor:lint project="../my-app"

# Run auto-fix on remote project:
npm run auditor:fix project="../my-app"

# Inspect findings report from remote project:
npm run auditor:findings project="../my-app"
```

#### Supported Flag Formats

- `project=<path>`
- `--project=<path>` or `--project <path>`
- `-p <path>` or `-p=<path>`

#### Architecture & Subprocess Coordination

```mermaid
flowchart TD
  CLI["CLI: npm run auditor project='../my-app'"] --> B["bootstrapCliProject() in cliUtils.ts"]
  B --> C{"Project flag detected?"}
  C -- "No" --> D["Keep local process.cwd() unchanged"]
  C -- "Yes" --> E["Validate targetDir and package.json with node:path & node:fs"]
  E --> F["AUDITOR_HOME_DIR = cwd() | AUDIT_PROJECT_ROOT = targetDir"]
  F --> G["process.chdir(targetDir)"]
  G --> H["loadAuditConfig() in Host (my-app)"]
  D --> H
  H --> I["Discover Official Suites + Host Extensions"]
  I --> J["Execute StreamingRunner & Workers (cwd = Host)"]
  J --> K["Write Results to Host/scratch/audits/"]

  style CLI fill:#1e293b,stroke:#38bdf8,stroke-width:2px,color:#f8fafc
  style B fill:#064e3b,stroke:#34d399,stroke-width:2px,color:#f8fafc
  style G fill:#78350f,stroke:#fbbf24,stroke-width:2px,color:#f8fafc
  style J fill:#312e81,stroke:#818cf8,stroke-width:2px,color:#f8fafc
  style K fill:#831843,stroke:#f472b6,stroke-width:2px,color:#f8fafc
```

- **Early Chdir**: Operates natively in the host's directory, ensuring Oxlint / Vite+, Stylelint, HTML-Validate, Fallow (Candle CPU), and Git inspect local host configs directly.
- **Binary Fallback**: If an external linter binary is not installed in the host's `node_modules/.bin/`, the framework falls back to `AUDITOR_HOME_DIR/node_modules/.bin/`.
- **Zero Host Pollution**: Runs directly from `@francogp/auditor` in memory and writes reports directly into `host/scratch/audits/`.

### 4.12. Findings & Rule Inspection Tools (`auditor:next`, `auditor:findings`, `auditor:rules`, `auditor:by-file`)

Inspect, filter, and drill down into audit findings recorded in `scratch/audits/latest_audit.json` without writing custom inspection scripts:

```bash
# Focus sequentially on the earliest active strategic phase (setup -> prune -> dedup -> contracts -> behavior -> hygiene -> polish):
npm run auditor:next
# or in human-readable boxed format:
npm run auditor:next:human

# View finding counts grouped by rule in an 80-col Box-Drawing table:
npm run auditor:rules
# or:
auditor-findings rules

# Filter findings by a specific rule ID:
npm run auditor:findings rule=vue-sfc-lang-ts

# Exhaustive un-truncated output (ideal for AI agents and terminals):
npm run auditor:findings flat

# Filter by multiple files or directories:
npm run auditor:findings file=src/core/version.ts,src/cli/report_findings.ts

# Hierarchical directory tree view:
npm run auditor:by-file
```

---

## 5. Strict Type Safety & Vite+ (Oxlint) Governance

All repositories governed by `@francogp/auditor` enforce strict `/domain-type-first` principles:

1. **Unified Configuration (`vite.config.ts`)**:
   - Mandatory Canonical 8-Plugin Suite: `['vitest', 'node', 'promise', 'unicorn', 'typescript', 'vue', 'import', 'jsx-a11y']` active by default across all Node 26+, Vitest, and Vue projects.
   - `typescript/no-explicit-any: 'error'` (Oxlint native `typescript/*` rule keys; legacy `@typescript-eslint/*` keys are prohibited).
   - `typescript/ban-ts-comment: 'error'`
   - Double casting restriction (`as unknown as`) and legacy `new Date()` / `Date.now()` ban.
2. **Static AST Rule `forbiddenTypeCasts`**:
   - Evaluated by `audit_project.ts` across all source roots.
   - Detects `: any`, `as any`, `<any>`, and `as unknown as` with zero tolerance.
   - Requires explicit interfaces, branded types, or domain guards.
3. **Vite+ Config Sub-Auditor (`validate_vite_plus_config`)**:
   - Automatically inspects and self-heals `vite.config.ts` to prevent regressions or accidental disabling of type safety rules, auto-wires modular `vite.plugins.ts` and scaffolds Vue plugin support, while guaranteeing legacy configuration files (`eslint.config.js`, `vitest.config.ts`) remain eradicated.

---

## 6. Integrated Quality & Analysis Tools (SSoT)

`@francogp/auditor` serves as the Single Source of Truth for static analysis dependencies:

| Tool                                 | Integrated Suite                                            | Capability                                                                                                                                                                            |
| :----------------------------------- | :---------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Vite+ Oxlint (`vp lint`)**         | `validate_oxlint`                                           | Unified TypeScript type-checking (`--type-aware`, `--type-check`), syntax hygiene, and `@francogp/domain-type` AST rules (domain types, Vue SFC, Valibot, storage, secrets, queries). |
| **Vite+ Oxfmt (`vp fmt`)**           | `validate_oxfmt`                                            | Source code formatting hygiene validation via Vite+ engine (`vp fmt`) with `--fix`.                                                                                                   |
| **Vite+ Config**                     | `validate_vite_plus_config`                                 | Strict Vite+ unified configuration validator in `vite.config.ts`, modular `vite.plugins.ts` wiring, anti-castration enforcement, and dynamic exclude sync.                            |
| **`fallow` & `fallow-similar-code`** | `validate_fallow`, `report_fallow`, `validate_similar_code` | Refactoring targets, dead code, AST duplicates, Candle CPU vector similarity, CWE security, architecture boundaries, and mutation testing.                                            |
| **Git**                              | `validate_git_config`                                       | Local repository configuration governance (`core.filemode false`, `core.autocrlf input`, `core.eol lf`) with auto-fix.                                                                |
| **Domain Data & O(1)**               | `validate_o1_data_structures`, `validate_oxlint`            | $O(1)$ complexity governance (`Set.has`, `Map.get`), nominal domain typing, catalog collision prevention, and domain union deduplication.                                             |
| **`stylelint`**                      | `validate_stylelint`                                        | CSS, SCSS, and Vue SFC style validation, property order, Sass collision casing (`sass-traps/collision-casing`), `--fix`.                                                              |
| **`html-validate`**                  | `validate_html_validate`                                    | Strict W3C/WHATWG Living Standard HTML5 markup and accessibility validation.                                                                                                          |
| **Magic Numbers (AST)**              | `validate_magic_numbers`                                    | Native TypeScript Compiler AST magic numbers governance with shared context, universal sentinels, and zero directory ignores.                                                         |
| **Stylelint Config**                 | `validate_stylelint_config`                                 | Stylelint configuration integrity, 13 canonical design token properties, configurable `strictValues`, and auto-repair (`--fix`).                                                      |
| **`knip`**                           | `validate_package_hygiene`                                  | Dead dependency, unlisted phantom package, lockfile integrity, and orphan binary script detection with `--fix`.                                                                       |
| **Vite+ Pack (`vp pack`)**           | `vp pack` (Rust Native)                                     | Official ATTW type resolution and Publint export map hygiene verified during build.                                                                                                   |
| **`npm audit`**                      | `validate_dependency_vulnerabilities`                       | Vulnerability scanning and known CVEs across package dependencies.                                                                                                                    |
| **`type-coverage`**                  | `validate_type_coverage`                                    | Quantitative TypeScript coverage percentage (≥95%) and untyped symbol discovery.                                                                                                      |
| **WCAG 2.2 Standards**               | `validate_accessibility`                                    | Static WCAG 2.2 accessibility, modern form hygiene, and dialog/popover rules via JSDOM + AST analysis with `--fix`.                                                                   |
| **`markdownlint-cli`**               | `validate_markdown_lint`                                    | Markdown style, table formatting, and document hygiene with `--fix`.                                                                                                                  |
| **Mermaid Linter**                   | `validate_mermaid_syntax`                                   | Mermaid diagram syntax (`mermaid.parse()`) and special character quoting validator (`speed=light`, `preset=md`).                                                                      |
| **Script Commands (AST)**            | `validate_script_commands`                                  | AST-aware syntax verification for Shell (`unbash`), GitHub Actions (`yaml`), Dockerfiles, PowerShell, and TypeScript scripts (process runners & CLI help logs).                       |
| **Documented Commands**              | `validate_documented_commands`                              | Verifies that every documented `npm run <cmd>` in Markdown and AI skills exists in `package.json.scripts`.                                                                            |
| **Docker Config**                    | `validate_docker_config`                                    | Container governance (`AuditDockerConfig` `docker.*`, 14 rules): `.dockerignore` (`**/.npmrc`), `Dockerfile` multi-stage/BuildKit/`distroless`, and Compose AST healthchecks/secrets. |
| **EditorConfig**                     | `validate_editorconfig`                                     | Cross-editor coding style synchronization (`.editorconfig`) with canonical auto-scaffolding in `--fix`.                                                                               |
| **HTML-Validate Config**             | `validate_html_validate_config`                             | Strict HTML5 linter configuration (`.htmlvalidate.json`) with standard root rules and auto-scaffolding in `--fix`.                                                                    |
| **NPMRC Config**                     | `validate_npmrc_config`                                     | Package manager configuration (`.npmrc`, `allow-git=all`, `engine-strict=true`) with auto-scaffolding in `--fix`.                                                                     |
| **Playwright Config**                | `validate_playwright_config`                                | End-to-end browser testing configuration (`playwright.config.ts`) with modern headless presets and auto-scaffolding in `--fix`.                                                       |
| **TypeScript Config**                | `validate_tsconfig`                                         | Strict compiler configuration (`tsconfig.json`, `ES2025`) with modern type safety baseline and auto-scaffolding in `--fix`.                                                           |
| **MarkdownLint Config**              | `validate_markdown_lint_config`                             | Markdown linter configuration (`.markdownlint.json`) with strict documentation hygiene and auto-scaffolding in `--fix`.                                                               |

### 6.1. Universal Satellite Configuration Sovereignty & SSoT Governance

In projects governed by `@francogp/auditor`, `.auditor/audit.config.ts` is the **SOLE Single Source of Truth (SSoT)**. Root satellite configuration files are projected artifacts owned and synchronized exclusively by the Auditor:

| Satellite Configuration File | Governing Setup Suite (`phase: 'setup'`) | SSoT Key in `.auditor/audit.config.ts`                                             | Blocking Undeclared Entries Rule        |
| :--------------------------- | :--------------------------------------- | :--------------------------------------------------------------------------------- | :-------------------------------------- |
| `.fallowrc.json`             | `validate_fallow_config`                 | `config.fallow.ignoreGlobs` / `ignorePatterns`, `config.fallow.ignoreDependencies` | `fallow-undeclared-config-entry`        |
| `vite.config.ts`             | `validate_vite_plus_config`              | `config.vitePlusConfig`, `config.paths.ignoreGlobs`, `config.testCoverage`         | `vite-plus-undeclared-config-entry`     |
| `.stylelintrc.json`          | `validate_stylelint_config`              | `config.stylelint.strictValues.properties`, `ignoreValues`                         | `stylelint-undeclared-config-entry`     |
| `tsconfig.json`              | `validate_tsconfig`                      | `config.paths.ignoreGlobs`, `config.paths.dataRoots` (dynamic)                     | `tsconfig-undeclared-config-entry`      |
| `.htmlvalidate.json`         | `validate_html_validate_config`          | `config.htmlValidate.rules`, `disabledRules`, `extraPlugins`                       | `html-validate-undeclared-config-entry` |
| `.markdownlint.json`         | `validate_markdown_lint_config`          | `config.documentation.markdownLint.rules`, `disabledRules`                         | `markdownlint-undeclared-config-entry`  |

- **Zero Manual Edits**: AI agents and developers are **strictly prohibited** from proposing work plans or executing manual edits on satellite configuration files.
- **Deterministic Auto-Sync**: The ONLY canonical way to update satellite files is running `npm run auditor:fix`. Setup suites execute first (`resolveFixOrderWeight < 200`) and synchronize all 6 satellite configs deterministically.
- **Immediate Pre-Flight Blocking**: If any undeclared exclusion, ignored pattern, or custom rule is present in a satellite file without being declared in `.auditor/audit.config.ts`, `npm run auditor:setup` (Gate 0.0) fails with a blocking error.

---

## 7. Bundle & Performance Packaging with Vite+

Production bundling, chunk compression, type validation, and export hygiene are powered natively by **Vite+** (`vp pack`):

```bash
vp pack
# or via canonical build pipeline:
npm run build
```

- **Native Rust Compression**: Reports exact bundle sizes, chunk outputs, and real-time Gzip metrics in milliseconds.
- **Official ATTW & Publint Integration**: Built-in verification of dual ESM/CJS type declarations (`attw: { profile: 'esm-only' }`) and package export hygiene (`publint: true`).
- **Main Thread Budget Limits**: Governed via `validate_bundle_budget` ensuring zero heavy driver leaks in UI layers and enforcing chunk size limits against `audit.config.ts`.

### 7.1. Canonical Static Pre-compression Plugin (`vitePrecompressPlugin`)

Centralizes static asset pre-compression across all consumer web applications using Node.js standard library (`node:zlib`) without external dependencies or manual edits to governed `vite.config.ts` (declare options in `.auditor/audit.config.ts` or wire plugins in developer-owned `vite.plugins.ts`, then run `npm run auditor:fix`):

```typescript
import { vitePrecompressPlugin } from '@francogp/auditor';
// vite.plugins.ts (developer-owned modular Vite plugins file, wired into vite.config.ts by auditor:fix)
import vue from '@vitejs/plugin-vue';
import type { PluginOption } from 'vite-plus';

export const plugins: PluginOption[] = [
  vue(),
  vitePrecompressPlugin({
    server: 'nginx', // 'nginx' (default) | 'apache' | 'caddy' | 'all'
    spa: true,
    report: 'summary', // 'summary' (default single-line) | 'silent' | 'table'
    threshold: 512
  })
];
```

- **Maximum Compression Quality**: Generates Brotli Q11 (`.br`) and Gzip Level 9 (`.gz`) for static production assets.
- **Multi-Server Scaffolding**:
  - `server: 'nginx'`: Emits `dist/nginx-precompressed.conf` with `gzip_static on;` and `brotli_static on;`.
  - `server: 'apache'`: Emits `dist/.htaccess` with `mod_rewrite`, `Accept-Encoding` negotiation, MIME types, and SPA fallback.
  - `server: 'caddy'`: Emits `dist/Caddyfile.snippet` with `file_server { precompressed br gzip }`.
- **Zero Homebrew Compression**: `validate_vite_plus_config` automatically detects and migrates legacy/homebrew compression plugins in `auditor fix`.
- **Configurable Subsystem**: Governed dynamically via `vitePlusConfig.precompress` in `.auditor/audit.config.ts`. Non-web packages (libraries/CLIs) explicitly declare `precompress: { enabled: false }`.

---

## 8. AI Agent Integration (68 Antigravity Skills)

`@francogp/auditor` distributes **68 canonical engineering skills** for Google DeepMind Antigravity AI agents (11 framework-owned governance skills + 57 locked upstream vendor skills tracked in `skills-lock.json`).

### 8.1. Initialize Plugin & Cross-IDE Skill Links in Host Projects

```bash
auditor-init-agent
```

Automatically runs during the Pre-Flight Zero-Setup Auto-Bootstrap (`ensureProjectBootstrapped`), during `npm run auditor:update`, `npm run auditor:fix`, or directly via the `auditor-init-agent` CLI (since npm 12+ blocks `postinstall` lifecycle scripts by default).
Registers `"node_modules/@francogp/auditor"` in `.agents/plugins.json` and synchronizes cross-platform skill links (Windows `'junction'` / POSIX relative symlinks) into `.agents/skills/` (for Codex, Cursor, VS Code, Windsurf, and OpenCode via `agentskills.io`) and `.claude/skills/` (single-hop mirror for Claude Code when `agentPlugin.claudeCode` is `true`, plus `.claude-plugin/plugin.json`), while managing `.agents/skills/.gitignore` and pruning stale auditor links.

### 8.2. Skill Catalog Summary

- **Architecture, Planning & Spec Governance**: `auditor`, `architecture`, `brainstorming`, `clean-code`, `codebase-design`, `context-engineering`, `domain-modeling`, `domain-type-first`, `handoff`, `implement-spec`, `improve-codebase-architecture`, `incremental-implementation`, `to-spec`.
- **Vue 3, SFC, Styles & UI Craft**: `awesome-design-md`, `better-accessibility`, `better-colors`, `better-layout`, `better-typography`, `better-ui`, `create-adaptable-composable`, `frontend-design`, `pinia`, `scss-best-practices`, `vite`, `vue-best-practices`, `vue-debug-guides`, `vue-jsx-best-practices`, `vue-options-api-best-practices`, `vue-pinia-best-practices`, `vue-router-best-practices`, `vue-testing-best-practices`, `vueuse-functions`.
- **GSAP UI Animation**: `gsap-core`, `gsap-frameworks`, `gsap-performance`, `gsap-plugins`, `gsap-react`, `gsap-scrolltrigger`, `gsap-timeline`, `gsap-utils`.
- **Codebase Intelligence, Review & Optimization**: `code-review`, `code-simplification`, `fallow`, `fallow-review`, `fallow-setup`, `performance-optimization`, `ponytail`, `ponytail-audit`, `ponytail-debt`, `ponytail-gain`, `ponytail-help`, `ponytail-review`.
- **Security, Pentesting & Hardening**: `security-and-hardening`, `security-review`.
- **Database & Validation**: `database-migrations`, `valibot`.
- **Documentation & DOX Governance**: `dox-navigator`, `grill-with-docs`, `grilling`, `learn-with-docs`.
- **Testing & QA Automation**: `playwright-cli`, `tdd`, `vitest`.
- **DevOps, MCP, Discovery & Meta-Agent Skills**: `ci-cd-and-automation`, `docker-agent-config`, `docker-agent-deploy`, `docker-agent-run`, `docker-build-strategies`, `docker-compose-patterns`, `docker-destructive-guardrails`, `docker-docs`, `docker-project-foundations`, `docker-sandboxes-kits`, `docker-sandboxes-lifecycle`, `docker-sandboxes-network-credentials`, `find-skills`, `mcp-builder`, `safe-commit`, `skill-creator`, `systematic-debugging`.

### 8.3. Dynamic Dual-Language Governance (Zero Hardcoding)

`@francogp/auditor` enforces a strict architectural separation between **chat / brain artifacts** and **codebase files**:

- `config.documentation.chatLanguage`: Governs interactive conversational chat, user interviews, options matrices, and all AI agent brain artifacts (`<appDataDir>/brain/<conversation-id>`, including plans, task lists, walkthroughs, and learning proposals; defaults to `'es'`).
- `config.documentation.language`: Governs repository documentation, code comments, commit messages, skills, and codebase files (defaults to `'en'`).

All agent skills dynamically consult `.auditor/audit.config.ts` without hardcoding language strings or assuming fixed locales.

---

## 9. Authoring Custom Sub-Auditors

Host applications can add bespoke domain sub-auditors in `scripts/auditors/<family>/` and register them in `.auditor/audit.config.ts`. Production-ready blueprints reside in [`.agents/skills/auditor/assets/templates/`](.agents/skills/auditor/assets/templates/):

### AST-Driven File Scanner (`FileScanAuditor`)

```typescript
import {
  AuditedDocument,
  BaseAuditor,
  FileScanAuditor,
  createUniformRemediationPhases,
  createUniformRuleCapabilities,
  deriveCoverageFromRoots,
  isTestFileForCodeAudit,
  resolveFileScanRoots,
  type FileScanRootsOptions
} from '@francogp/auditor';
// scripts/auditors/architecture/validate_no_inline_sql.ts
import ts from 'typescript';

export const NO_INLINE_SQL_RULES = ['inline-sql-detected'] as const;
export type NoInlineSqlRuleId = (typeof NO_INLINE_SQL_RULES)[number];

const SQL_VERB_PREFIX_RE = /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM)\b/i;

export class NoInlineSqlAuditor extends FileScanAuditor<NoInlineSqlRuleId> {
  public constructor(options: FileScanRootsOptions = {}) {
    const { effectiveRoot, targetRoots } = resolveFileScanRoots(
      options,
      (config) => config.paths?.srcRoots
    );
    const allowedExtensions = new Set(['.vue', '.ts']);

    super({
      id: 'validate_no_inline_sql',
      name: 'No Inline SQL Auditor',
      description: 'Prohibits raw SQL queries inside view or component layers',
      icon: '💾',
      family: 'architecture',
      packageName: 'Database',
      configKey: 'paths',
      defaultConfig: { enabled: true, srcRoots: ['src'] },
      criticalConfig: {},
      requiredPermissions: [],
      remediationPhase: 'contracts',
      usesThirdPartyTool: false,
      requiresAst: true,
      ruleIds: NO_INLINE_SQL_RULES,
      ruleDescriptions: {
        'inline-sql-detected': 'No raw SQL literals in UI layer'
      },
      ruleRemediations: {
        'inline-sql-detected':
          '1. Root Cause: View components contain direct raw SQL queries, violating architectural decoupling.\n' +
          '2. Diagnosis: Inspect the reported presentation file and locate the inline SQL literal AST node.\n' +
          '3. Canonical Solution: Extract the query into a dedicated repository or persistence service.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Move inline SQL queries to src/database/repositories/.'
      },
      ruleRemediationPhases: createUniformRemediationPhases(NO_INLINE_SQL_RULES, 'contracts'),
      ruleCapabilities: createUniformRuleCapabilities(NO_INLINE_SQL_RULES, {
        speed: 'light',
        phase: 'normal',
        md: false,
        ast: true,
        changedOnly: false,
        critical: false
      }),
      ruleFixers: {},
      roots: targetRoots,
      allowedExtensions,
      coverage: deriveCoverageFromRoots(targetRoots, allowedExtensions, effectiveRoot),
      projectRoot: effectiveRoot
    });

    this.declareFileSubAuditor('inline-sql-detected', (doc: AuditedDocument): void => {
      if (isTestFileForCodeAudit(doc.filePath, this.projectRoot)) return;
      const ast = doc.getAst();
      if (!ast) return;

      const visit = (node: ts.Node): void => {
        if (
          (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
          SQL_VERB_PREFIX_RE.test(node.text)
        ) {
          const pos = ast.getLineAndCharacterOfPosition(node.getStart(ast));
          this.addViolation({
            ruleId: 'inline-sql-detected',
            severity: 'error',
            file: doc.filePath,
            line: pos.line + 1,
            col: pos.character + 1,
            message: 'Extract inline SQL queries to a dedicated repository or service layer.',
            context: node.text.trim()
          });
        }
        ts.forEachChild(node, visit);
      };
      ts.forEachChild(ast, visit);
    });
  }
}

// Canonical CLI Entrypoint (delegates argument parsing to Citty via BaseAuditor)
await BaseAuditor.runCliIfMain(import.meta.url, new NoInlineSqlAuditor());
```

> [!IMPORTANT]
> **Mandatory Third-Party Tool Satellite Config Contract**:
> When authoring a sub-auditor or extension that delegates execution to an external binary or third-party linter (`usesThirdPartyTool: true`), `thirdPartyToolPolicy` is mandatory and MUST declare `explainSatelliteConfig`:
>
> ```typescript
> usesThirdPartyTool: true,
> thirdPartyToolPolicy: {
>   toolName: 'MyTool',
>   fallbackBehavior: 'violation',
>   fallbackRuleId: 'my-tool-issue',
>   explainSatelliteConfig: () => ({
>     configFile: '.mytoolrc.json',
>     ssotKey: 'myTool',
>     undeclaredEntryRuleId: 'my-tool-undeclared-config-entry',
>     configSuiteId: 'validate_my_tool_config'
>   })
> }
> ```
>
> If the third-party tool requires no satellite configuration file (e.g. `npm audit`), declare `explainSatelliteConfig: undefined` explicitly. If omitted, `BaseAuditor` throws an immediate blocking runtime `Error` during instantiation.

---

## 10. Centralized Configuration (`audit.config.ts`)

Every host project declares its configuration via `defineAuditConfig` in `.auditor/audit.config.ts`. The `.auditor/` directory holds every versioned auditor artifact (configuration and `.auditor/audit-baseline.json`), while run results stay in the git-ignored `scratch/audits/`. Tool configs such as `vite.config.ts` or `.stylelintrc.json` remain at the root so editors keep discovering them. A root-level `audit.config.ts` fails loudly; `auditor fix` (or `npm run auditor:fix`) moves it into `.auditor/` and rewrites its relative imports. Paths inside the config stay relative to the project root.

```typescript
// .auditor/audit.config.ts
import { defineAuditConfig } from '@francogp/auditor';

export default defineAuditConfig({
  name: 'My Web Application',
  paths: {
    enabled: true,
    srcRoots: ['src'],
    testRoots: ['tests'],
    scriptsRoots: ['scripts'],
    codeRoots: ['src', 'scripts'],
    cliRoots: ['scripts/cli'],
    ignoreGlobs: ['node_modules/**', 'dist/**', 'scratch/**'],
    ignoredDirs: ['backup', 'legacy']
  },
  persistence: {
    enabled: true,
    engine: 'supabase',
    schemaQualified: true,
    authorizedSaveFiles: ['src/logic/storage/saveCoordinator.ts']
  },
  domain: {
    enabled: true,
    finiteDomainTypes: ['UserId', 'StatusId', 'RoleId'],
    infraIdWhitelist: ['saveId', 'sessionId', 'fileId'],
    fallbackIdPatterns: ['userId', 'roleId', 'statusId'],
    exemptSignatures: ['front|back', 'f|m'],
    exemptCollections: ['weightedPool']
  },
  bundle: {
    enabled: true,
    distDir: 'dist/assets',
    maxClientChunkErrorBytes: 2 * 1024 * 1024,
    maxClientChunkWarnBytes: 1.2 * 1024 * 1024,
    exemptChunkPrefixes: ['worker-vendor-', 'wasm-engine-']
  },
  styles: {
    enabled: true,
    enforceScss: true,
    zLayersEnabled: true,
    baseScssFile: 'src/styles/_base.scss',
    zLayersScssFile: 'src/styles/_base.scss'
  },
  stylelint: {
    enabled: true
  },
  templates: {
    enabled: true,
    requireInputIds: false,
    safeTemplateFunctions: ['formatMoney', 'translate']
  },
  constants: {
    enabled: true,
    ignoredNames: ['TAX_DEFAULT_ROUNDING', 'FISCAL_YEAR_BASE']
  },
  documentation: {
    enabled: true,
    language: 'en', // Primary documentation and file writing language ('en' | 'es', defaults to 'en')
    chatLanguage: 'es', // AI assistant chat & brain-artifacts language ('en' | 'es', defaults to 'es')
    knownValidAbstractPaths: ['@docs/architecture.md'],
    languageExemptions: []
  },
  coverage: {
    enabled: true,
    exemptGlobs: [
      {
        glob: 'deploy-*.sh',
        reason: 'Host server provisioning and deployment shell scripts'
      }
    ],
    acknowledgedDegradations: [
      {
        policy: 'scripts',
        glob: 'scripts/**',
        reason: 'Maintenance, testing, and deployment scripts'
      },
      {
        policy: 'cli',
        glob: 'scripts/cli/**',
        reason: 'CLI scripts authorized for console operations'
      }
    ]
  },
  testCoverage: {
    enabled: true,
    path: 'scratch/coverage/coverage-final.json',
    threshold: 80,
    enforceInAudit: true
  },
  packageDistribution: {
    enabled: false // Enable (true) for published npm libraries; keep false for web applications
  },
  packageHygiene: {
    enabled: true
  },
  accessibility: {
    enabled: true
  },
  typeCoverage: {
    enabled: true,
    atLeast: 95
  },
  agentPlugin: {
    enabled: true,
    claudeCode: true
  },
  fallow: {
    enabled: true,
    security: {
      enabled: true
    },
    enforceTargets: true,
    enforceTemporalCoupling: false,
    maxTargetPriority: 'high',
    similarCode: {
      enabled: true,
      threshold: 0.95,
      ignoreSameFile: true
    }
  },
  valibot: {
    enabled: true,
    targets: [
      {
        id: 'save-payload',
        typesFile: 'src/types/saveTypes.ts',
        interfaceName: 'SavePayload',
        schemaFile: 'src/logic/validation/saveSchema.ts',
        schemaVarName: 'saveSchema',
        serializerFile: 'src/logic/storage/saveSerializer.ts'
      }
    ]
  },
  webPerformance: {
    enabled: true,
    maxDomDepth: 16,
    maxInlineSvgSize: 2048
  },
  queryPerformance: {
    enabled: true,
    excludeMigrationsDir: true
  },
  securityHardening: {
    enabled: true
  },
  codeSimplification: {
    enabled: true,
    maxNestingDepth: 4,
    allowMatrixLoops: false
  },
  scssArchitecture: {
    enabled: true,
    maxNestingDepth: 3,
    scopedMaxNestingDepth: 3,
    allowedSpacingUnits: ['rem', 'em', 'px', '%', 'vh', 'vw', 'dvh', 'dvw', 'ch']
  },
  modernWebGuidance: {
    enabled: true,
    exemptRules: ['js/structured-clone'],
    exemptFiles: [],
    maxFiles: 5000
  },
  extensions: ['./scripts/auditors/architecture/validate_no_inline_sql.ts']
});
```

> [!IMPORTANT]
> **Active by Default Subsystem Mandate & Zero Silent Skips**:
> All configurations and subsystems in `@francogp/auditor` are ACTIVATED BY DEFAULT (`enabled: true`, `persistence.engine: 'supabase'`, `zLayersEnabled: true`, `requireInputIds: true`, `similarCode.enabled: true`, `packageScripts.enabled: true`, etc.). If a host project omits any subsystem in `audit.config.ts`, that subsystem automatically defaults to active with complete standard defaults. Non-applicable subsystems must be explicitly deactivated (`enabled: false`, `engine: 'none'`). Sub-auditors never silently bypass checks due to missing files or missing configuration.

---

> [!CAUTION]
> **Primordial Anti-Tampering Mandate & Absolute Ban on Silencing Configs**:
> Developers and AI agents are CATEGORICALLY PROHIBITED from turning off subsystems (`domain.enabled: false`, `bundle.enabled: false`, etc.), lowering thresholds, adding arbitrary whitelists, or tampering with `.auditor/audit.config.ts`, `vite.config.ts`, Stylelint, or Fallow configurations when an audit reports errors or warnings. All findings are real architectural or code defects that must be resolved in source code or through canonical tools (`auditor fix`). Modifying or turning off configurations to achieve a fake clean pass without explicit human programmer consultation is strictly forbidden and considered architectural sabotage.

---

## 11. Hermetic Testing with Vite+ & Vitest

Every sub-auditor must be verified with negative (clean path) and positive (dirty fixture) test cases:

1. **Zero Live Repository Scanning**: Never execute `auditor.execute()` on `process.cwd()` in unit tests. Use isolated synthetic snippets with `testScanFile` or temporary sandboxes via `projectRoot`.
2. **Clean Path Verification Mandate**: Every suite must verify that clean code produces `0` errors and `passed` status (`expect(result.summary.errors).toBe(0)`, `expect(result.status).toBe('passed')`).
3. **Dynamic 5-Point Conformance Testing (`runAuditorContractConformanceTests`)**: Host extensions can verify dynamic conformance across all their custom extension sub-auditors in 2 lines without introducing runtime test dependencies into consumer entrypoints:

```typescript
import { runAuditorContractConformanceTests } from '@francogp/auditor';

// Detects Vitest global hooks automatically when globals: true
runAuditorContractConformanceTests();

// Or pass hooks explicitly when globals: false:
// import { describe, it, expect, beforeAll, afterAll } from 'vite-plus/test';
// runAuditorContractConformanceTests({ vitest: { describe, it, expect, beforeAll, afterAll } });
```

---

## 12. CLI Tools & Reporters Reference

All binaries execute directly or through native `npm run` scripts. Running tools via `npx` is strictly prohibited.

| Binary / Package Command        | Script                                     | Description                                                                                                                                                                                                                                                                 |
| :------------------------------ | :----------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auditor`                       | `src/cli/audit_full.ts`                    | Runs global project audit plus the warning ratchet. Supports `list`, `info=<suiteId>`, `guide <ruleId\|suiteId>`, `speed=light\|heavy\|full`, `only-speed=light\|heavy\|full`, `phase=setup\|post-build`, `preset=md`, `fix`, `family=<id>`, `task=<id>`, `init-baseline`.  |
| `auditor-post-build`            | `src/cli/audit_post_build.ts`              | Runs post-build compiled artifact audit suites against `dist/` (`phase=post-build`).                                                                                                                                                                                        |
| `auditor-build-deploy`          | `src/cli/build_deploy.ts`                  | Runs deployment build (`npm run build:deploy`) under `AUDITOR_ENV=production` in headless CI/CD containers.                                                                                                                                                                 |
| `auditor-findings`              | `src/cli/report_findings.ts`               | Interactive finding query and filtering tool (`auditor-report-findings`, `severity=error`, `rule=<id>`, `file=<paths>`, `flat`).                                                                                                                                            |
| `auditor-next`                  | `src/cli/report_findings.ts`               | Focuses findings on the earliest active strategic phase (`setup` -> `prune` -> `dedup` -> `contracts` -> `behavior` -> `hygiene` -> `polish`), postponing downstream errors (`auditor:next`, `auditor:next:human`).                                                         |
| `auditor-by-file`               | `src/cli/report_findings.ts`               | Hierarchical tree report of findings grouped strictly by file and ordered by line ascending (`auditor:by-file` runs `auditor-findings by-file`).                                                                                                                            |
| `auditor-fallow`                | `src/cli/report_fallow.ts`                 | Fallow intelligence breakdown (`category=dupes`, `category=circular`, `category=security`, `category=suppressions`, `category=flags`, `category=viz`, `category=architecture`, `category=shared-state`, `category=mutation`, `category=mutation-tasks`, `category=doctor`). |
| `auditor:fallow:doctor`         | `src/cli/report_fallow.ts`                 | Package script shortcut running Fallow environment and configuration health doctor check with structured diagnostics.                                                                                                                                                       |
| `auditor:fallow:architecture`   | `src/cli/report_fallow.ts`                 | Package script shortcut auditing architectural boundary violations detected by Fallow across layer boundaries.                                                                                                                                                              |
| `auditor:fallow:shared-state`   | `src/cli/report_fallow.ts`                 | Package script shortcut auditing mutable shared state (`imported_writes` and `globals`) across application layers.                                                                                                                                                          |
| `auditor:fallow:mutation`       | `src/cli/report_fallow.ts`                 | Package script shortcut generating and inspecting Fallow mutation testing plan, mutants table, and mutation score.                                                                                                                                                          |
| `auditor:mutation`              | `src/cli/report_fallow.ts`                 | Package script shortcut for opt-in Fallow mutation testing (`--plan` safe default, `tasks`, `inspect mutant=<id>`, `recheck`, `run base=<ref>`).                                                                                                                            |
| `auditor:fallow:mutation:tasks` | `src/cli/report_fallow.ts`                 | Package script shortcut generating and inspecting atomic Fallow mutation test tasks.                                                                                                                                                                                        |
| `auditor:fallow:suppressions`   | `src/cli/report_fallow.ts`                 | Package script shortcut displaying Box-Drawing table of all `// fallow-ignore` code suppressions, rules, and mandatory justifications.                                                                                                                                      |
| `auditor:fallow:flags`          | `src/cli/report_fallow.ts`                 | Package script shortcut discovering and reporting active feature flags across the codebase.                                                                                                                                                                                 |
| `auditor:fallow:viz`            | `src/cli/report_fallow.ts`                 | Package script shortcut generating interactive architecture and dependency HTML map in `scratch/fallow_map.html`.                                                                                                                                                           |
| `auditor:fallow:boundaries`     | `src/cli/report_fallow.ts`                 | Package script alias for `auditor:fallow:architecture`.                                                                                                                                                                                                                     |
| `auditor-complexity`            | `src/cli/report_complexity.ts`             | Fallow refactoring targets and code complexity analysis report.                                                                                                                                                                                                             |
| `auditor-dupes`                 | `src/cli/refactor_dupes.ts`                | Interactive clone discovery, Dirac micro-context extraction, and safe worktree refactoring CLI (`auditor-dupes`, `npm run auditor:dupes`).                                                                                                                                  |
| `auditor-magic`                 | `src/cli/refactor_magic.ts`                | Interactive magic numbers discovery, Value-Clustering Super-Dirac compression, and AST span refactoring CLI (`auditor-magic`, `npm run auditor:magic`).                                                                                                                     |
| `auditor-motion`                | `src/cli/refactor_motion.ts`               | Interactive UI animation and GSAP governance refactoring CLI (`auditor-motion`, `npm run auditor:motion`).                                                                                                                                                                  |
| `auditor-o1`                    | `src/cli/refactor_o1.ts`                   | Interactive O(1) data structures and linear search refactoring CLI (`auditor-o1`, `npm run auditor:o1`).                                                                                                                                                                    |
| `auditor-types`                 | `src/cli/refactor_types.ts`                | Type assertions (`as any`), double casts, and return contracts zero-token refactoring CLI (`auditor-types`, `npm run auditor:types`).                                                                                                                                       |
| `auditor-supabase`              | `src/cli/supabase_manage.ts`               | Unified Upstream-First Supabase Docker stack orchestrator (`remote`, `localFull`, `lite`, `upgrade-pg`) (`auditor-supabase`, `npm run auditor:supabase`).                                                                                                                   |
| `auditor-domain`                | `src/cli/refactor_domain.ts`               | Raw string parameters, mutable catalogs, and unbranded entity IDs refactoring CLI (`auditor-domain`, `npm run auditor:domain`).                                                                                                                                             |
| `auditor-hygiene`               | `src/cli/refactor_hygiene.ts`              | Member accessibility, globalThis, and void expressions zero-token refactoring CLI (`auditor-hygiene`, `npm run auditor:hygiene`).                                                                                                                                           |
| `auditor-similar`               | `src/cli/report_similar_code.ts`           | Semantic clone and function similarity analysis via Fallow vector embeddings.                                                                                                                                                                                               |
| `auditor-review`                | `src/cli/report_review.ts`                 | Graph-grounded architectural review brief for changed code.                                                                                                                                                                                                                 |
| `auditor-css`                   | `src/cli/report_css.ts`                    | Stylelint and stylesheet hygiene analysis report.                                                                                                                                                                                                                           |
| `auditor-update`                | `src/cli/update_package.ts`                | Pulls upstream updates from GitHub, verifies build stamps, and updates skills. Supports `check` (`--check`) for read-only status and `help` (`--help`) for manual.                                                                                                          |
| `auditor-version`               | `src/cli/bump_version.ts`                  | Inspects version/build stamps, analyzes diff metrics (`analyze`), and applies SemVer bumps (`bump <major\|minor\|patch\|build>`).                                                                                                                                           |
| `auditor-guard`                 | `src/cli/report_guard.ts`                  | Pre-flight architectural boundary and policy inspector for target files (`auditor:guard <files>`).                                                                                                                                                                          |
| `auditor-flags`                 | `src/cli/report_flags.ts`                  | Feature flag usage and retirement candidates governance tool (`auditor:flags`).                                                                                                                                                                                             |
| `auditor-test-coverage`         | `src/cli/report_test_coverage.ts`          | Canonical test coverage analyzer, metrics calculator, and complexity hotspot correlator (`auditor:test-coverage`).                                                                                                                                                          |
| `auditor-coverage`              | `src/cli/report_test_coverage.ts`          | Alias for `auditor-test-coverage` (`auditor:coverage`).                                                                                                                                                                                                                     |
| `auditor-init`                  | `src/cli/init_project.ts`                  | Initializes a fresh zero-defect project with Git, Vite+, root `AGENTS.md`, and `.auditor/audit.config.ts`.                                                                                                                                                                  |
| `auditor-config`                | `src/cli/report_config_recommendations.ts` | Interactive configuration hardening advisor comparing `.auditor/audit.config.ts` against canonical defaults under the Unidirectional Config Ratchet (`diff`, `apply`, `human`).                                                                                             |
| `auditor-dependencies`          | `src/cli/report_dependencies.ts`           | Audits minimum shared library versions against `@francogp/auditor` floors and emits ready-to-run upgrade commands (`commands`).                                                                                                                                             |
| `auditor-rules`                 | `src/cli/report_findings.ts`               | Consolidated Box-Drawing breakdown of audit findings grouped by `ruleId` (`auditor-by-rule`).                                                                                                                                                                               |
| `auditor-coverage-map`          | `src/cli/report_coverage_map.ts`           | Generates static audit suite file-coverage maps across workspace directories.                                                                                                                                                                                               |
| `auditor-init-agent`            | `src/cli/init_agent.ts`                    | Registers `@francogp/auditor` in `.agents/plugins.json` / `.agents/skills.json` and syncs `.agents/rules/auditor-execution-hygiene.md` plus `.agents/scripts/prevent_destructive_git.js`.                                                                                   |
| `auditor-sync-env`              | `src/cli/sync_env_scripts.ts`              | Synchronizes `setup-linux.sh`, `setup-windows.ps1`, `update-linux.sh`, `update-windows.ps1`, and setup plugins into host project.                                                                                                                                           |
| `auditor-check-env`             | `src/cli/check_environment.ts`             | Validates Node.js and npm version invariants during host environment checks.                                                                                                                                                                                                |
| `auditor-setup-env`             | `src/cli/setup_env.ts`                     | Detects host OS and runs appropriate setup script (`setup-linux.sh` / `setup-windows.ps1`).                                                                                                                                                                                 |

---

## 13. Provided Libraries, Subpath SDKs & Consumer Developer Tools

`@francogp/auditor` ships a full suite of **reusable runtime libraries, Vite+/Oxlint build plugins, typed registries, Citty CLI harnesses, security-hardened path/I/O utilities, Vitest conformance runners, and interactive Dirac refactoring engines** so consumer repositories never have to reinvent foundational infrastructure.

### 13.1. Consumer Tooling Ecosystem Overview

```mermaid
flowchart TD
    ROOT["@francogp/auditor Consumer Platform"]

    subgraph CLIENT["1. Browser-Safe Runtime Libraries (Zero node:* Imports)"]
        M1["@francogp/auditor/modals (LIFO Stack, Custom Z-Layers, Custom Motion & Priority Queue)"]
        M2["@francogp/auditor/domain (createDomainSet & createDomainMap)"]
        M3["@francogp/auditor/version (AUDITOR_VERSION)"]
    end

    subgraph BUNDLER["2. Build, Bundling & Linter Plugins"]
        B1["vitePrecompressPlugin (Brotli Q11 + Gzip L9 + Nginx/Apache/Caddy)"]
        B2["@francogp/auditor/domain-type-plugin (Oxlint AST Rules)"]
        B3["getEffectiveZLayers & resolveZLayersScssPath (Z-Layer Token Bridge)"]
    end

    subgraph SDK["3. Node Extension, Registry, CLI & Safe I/O SDK"]
        S1["@francogp/auditor/base & /plugin (BaseAuditor, FileScanAuditor, SharedAstContext)"]
        S2["BaseEntityRegistry & resetAllEntityRegistries (O(1) Registries)"]
        S3["cittyHarness (defineCommand, COMMON_CLI_ARGS, runNormalizedMain)"]
        S4["safePath & safeUtils (CWE-22 Path Containment & SafeResult)"]
        S5["@francogp/auditor/theme & runAuditorContractConformanceTests"]
    end

    subgraph WORKFLOW["4. CLI Gates, Advisors & Dirac Refactor Engines"]
        W1["CI Gates & Reporters (auditor, auditor-next, auditor-findings)"]
        W2["Advisors (auditor-config, auditor-dependencies, auditor-fallow)"]
        W3["Dirac Engines (dupes, magic, motion, o1, types, domain, hygiene)"]
    end

    ROOT --> CLIENT
    ROOT --> BUNDLER
    ROOT --> SDK
    ROOT --> WORKFLOW
```

### 13.2. Subpath Exports Reference (`package.json#exports`)

| Import Subpath                         | Environment Compatibility         | Primary Exports & Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :------------------------------------- | :-------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@francogp/auditor/modals`             | Browser, SSR, Web Worker, Node    | Framework-agnostic $O(1)$ LIFO modal stack (`createModalStack`, `ModalStackManager`), customizable Z-layer scales (`resolveModalZLayers`, `CANONICAL_Z_LAYERS`), customizable motion presets & drivers (`DEFAULT_MODAL_MOTION_PRESETS`, `ModalAnimationController`, `createWaapiModalDriver`, `createGsapModalDriver`), structural CSS var helpers (`resolveModalCssVars`, `resolveModalStructuralStyles`, `resolveModalDomIds`), `ModalDomController`, `createBackdropPointerGuard`, and `ModalSequenceQueue`. |
| `@francogp/auditor/supabase`           | Node.js 26+ (CLI & Tooling)       | Upstream-First Supabase Docker AST transformer, 3-container `lite` stack generator, multi-server `.env` key orchestrator, SQL migration runner, and `upgrade-pg` wrapper.                                                                                                                                                                                                                                                                                                                                       |
| `@francogp/auditor/domain`             | Browser, SSR, Web Worker, Node    | `createDomainSet` (with compile-time narrowing `has(value: unknown): value is T`) and `createDomainMap` for strict `/domain-type-first` collections.                                                                                                                                                                                                                                                                                                                                                            |
| `@francogp/auditor/version`            | Browser, SSR, Node                | `AUDITOR_VERSION`, `AUDITOR_BUILD_ID`, and `AUDITOR_BUILD_DATE` constants.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `@francogp/auditor/domain-type-plugin` | Vite+ / Oxlint                    | Native Oxlint AST plugin enforcing domain types, security, and query rules.                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `@francogp/auditor/config`             | Node (`.auditor/audit.config.ts`) | `defineAuditConfig` and `AuditEngineConfig` types.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `@francogp/auditor/base`               | Node (Custom Sub-Auditors)        | `BaseAuditor`, `FileScanAuditor`, `createRuleCapabilities`, and `resolveFileScanRoots`.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `@francogp/auditor/plugin`             | Node (Host Extensions)            | `defineAuditorExtension` helper for modular project extensions.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `@francogp/auditor/contract`           | Node / Tooling                    | `AuditFinding`, `StandardAuditResult`, `AuditRunMetadata`, and `AuditorManifestDTO`.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `@francogp/auditor/theme`              | Node CLI                          | `renderBanner`, `renderBoxTable`, `stringWidth`, `padVisual`, and `truncateVisual` for 80-column Box-Drawing tables.                                                                                                                                                                                                                                                                                                                                                                                            |
| `@francogp/auditor`                    | Node (Full Barrel)                | Complete framework SDK including `vitePrecompressPlugin`, `BaseEntityRegistry`, `COMMON_CLI_ARGS`, `safeResolve`, `tryCatchSync`, `parseVueSfc`, and `runAuditorContractConformanceTests`.                                                                                                                                                                                                                                                                                                                      |

---

### 13.3. Stackable Modals, Customizable Z-Index & Animation Coordinator (`@francogp/auditor/modals`)

`@francogp/auditor/modals` provides a zero-dependency, 100% browser-safe coordinator for stackable windows and dialogs across Vue 3, Pinia, React, Svelte, or Vanilla TypeScript:

- **Customizable Z-Index Scales (Zero Hardcoding)**: `CANONICAL_Z_LAYERS` (`MODAL: 11000`, `MODAL_STEP: 10`, `TOOLTIP: 15000`) serves strictly as an overridable default. Consumers can pass their own `zLayers` dictionary (`resolveModalZLayers`), custom `baseZIndex` / `stepZIndex` / `ceilingZIndex`, or per-modal `customZIndex` / `zIndexOffset` overrides.
- **Customizable Animations & Styles (Zero Hardcoded Chrome)**: `DEFAULT_MODAL_MOTION_PRESETS` (`'scale-fade'`, `'fade'`, `'slide-up'`, `'slide-down'`, `'slide-left'`, `'slide-right'`, `'none'`) and `resolveModalStructuralStyles` act strictly as overridable defaults. Plug in browser-native Web Animations API (`createWaapiModalDriver`), dependency-injected GSAP (`createGsapModalDriver` with automatic `gsap.context()` cleanup), or any custom `ModalAnimationDriver`.
- **Instant Active-Top & Hierarchical Simplification (`isSimplified`)**: When a new modal opens, lower modals immediately switch to `isSimplified: true` so heavy blurs/shaders can pause; when the top modal starts closing (`close-start`), `activeTop` and `isSimplified: false` transfer immediately to the modal below while the exiting modal freezes its `zIndex` until `close-end` (zero z-fighting).
- **Fast-Mode Background Occlusion (`obscuresBackground`)**: Tracks whether one or more active modals obscure the viewport while allowing non-obscuring floating panels (`obscuresBackground: false`).
- **Safe Light-Dismiss & Back-Navigation Trap**: `createBackdropPointerGuard` requires `pointerdown` + `pointerup` with `button === 0` on `activeTop`'s backdrop (preventing text-selection drags from closing modals), while `ModalDomController` handles single-listener `Escape` routing, `prefers-reduced-motion`, browser `history.pushState` traps, mouse buttons `3`/`4`, and non-editable `Backspace`.
- **Zero-Polling Priority Sequence Queue (`ModalSequenceQueue`)**: Executes queued modals strictly one after another by descending priority (`100 -> 80 -> 60`) via event-driven `stack.waitForClose(modalUid)` and `queue.waitUntilIdle()`.

```mermaid
stateDiagram-v2
    [*] --> opening : "open() [allocates zIndex synchronously, marks lower modals isSimplified=true, emits open-start]"
    opening --> open : "completeOpen(modalUid) or openTimeoutMs [emits open-end]"
    opening --> closing : "requestClose() during entrance [clean interruption, emits close-start]"
    open --> open : "requestClose() vetoed by dismissMode or async canClose() [emits close-prevented]"
    open --> closing : "requestClose() approved [transfers activeTop & isSimplified=false, freezes zIndex, emits close-start]"
    closing --> [*] : "done() / finalizeClose(modalUid) / closeTimeoutMs [emits close-end & stack-empty]"
```

```mermaid
sequenceDiagram
    participant U as "User (Escape / Backdrop)"
    participant D as "ModalDomController"
    participant S as "ModalStackManager"
    participant A as "ModalAnimationController (WAAPI / GSAP)"

    U->>D: "Presses Escape on dirty AlarmRulesModal (z=4000)"
    D->>S: "closeTop('escape')"
    S->>S: "canClose() opens ConfirmModal at z=4020 (AlarmRules becomes isSimplified=true)"
    S-->>A: "Emits close-prevented (scoped micro-shake)"
    U->>D: "Presses Escape (dismisses ConfirmModal first)"
    D->>S: "closeTop('escape') -> ConfirmModal phase='closing' (z=4020 frozen)"
    S-->>A: "Emits close-start with deferClose()"
    A->>S: "Exit tween finishes -> done() -> finalizeClose()"
    S-->>A: "Emits close-end (unmounts DOM & reverts gsap.context)"
```

```typescript
import {
  ModalAnimationController,
  ModalDomController,
  createBackdropPointerGuard,
  createGsapModalDriver,
  createModalSequenceQueue,
  createModalStack,
  resolveModalDomIds,
  resolveModalStructuralStyles
} from '@francogp/auditor/modals';
import gsap from 'gsap';

// 1. Configure stack with custom project Z-layers and customizable default motion
const modalStack = createModalStack<'AlarmRules' | 'Confirm' | 'Reward'>({
  zLayers: { MODAL: 4000, MODAL_STEP: 20, TOOLTIP: 6000 },
  defaultMotion: {
    basePreset: 'scale-fade',
    enter: { durationSec: 0.24, ease: 'power2.out' },
    exit: { durationSec: 0.18, ease: 'power2.in' }
  }
});

// 2. Attach global Escape / Vue Router-safe history back-navigation controller + pluggable GSAP (or WAAPI) driver
const domController = new ModalDomController({
  stack: modalStack,
  backNavigation: {
    enabled: true,
    onUnhandledPopState: (): boolean => false
  }
});

const animController = new ModalAnimationController({
  stack: modalStack,
  driver: createGsapModalDriver(gsap)
});

// 3. Open modal with async dirty-form guard spawning Confirm above AlarmRules (z=4020 > z=4000)
let hasUnsavedChanges = true;
const alarmEntry = modalStack.open({
  kind: 'AlarmRules',
  dismissMode: 'closerequest',
  async canClose(): Promise<boolean> {
    if (!hasUnsavedChanges) return true;
    const confirmEntry = modalStack.open({ kind: 'Confirm', motion: 'fade' });
    const decision = await modalStack.waitForClose(confirmEntry.modalUid);
    return decision.reason === 'programmatic';
  }
});

// 4. Generate accessible ARIA IDs, CSS variables, structural styles, and drag-safe backdrop guard
const domIds = resolveModalDomIds('alarm-rules-dialog');
const surfaceStyles = resolveModalStructuralStyles(alarmEntry, {
  fallbackZIndexVar: 'var(--app-z-modal)'
});
const backdropGuard = createBackdropPointerGuard({
  stack: modalStack,
  getModalUid: () => alarmEntry.modalUid
});

// 5. Coordinate priority-ordered sequential modals with zero polling
const sequenceQueue = createModalSequenceQueue<'Reward', { readonly stack: typeof modalStack }>();
sequenceQueue.enqueue({
  taskUid: 'reward-1',
  kind: 'Reward',
  priority: 100,
  async execute(ctx): Promise<void> {
    const opened = ctx.stack.open({ kind: 'Reward', motion: 'slide-up' });
    await ctx.stack.waitForClose(opened.modalUid);
  }
});

// Clean teardown when unmounting application root:
void domIds;
void surfaceStyles;
void backdropGuard;
animController.dispose();
domController.dispose();
```

---

### 13.4. Domain Collections (`@francogp/auditor/domain`), Registries & Core SDK Helpers

```typescript
// 1. Browser-safe Domain-Type-First Set & Map (@francogp/auditor/domain)
import { createDomainMap, createDomainSet } from '@francogp/auditor/domain';

export const ROLES = createDomainSet(['admin', 'editor', 'viewer'] as const);
export const ROLE_WEIGHTS = createDomainMap([
  ['admin', 100],
  ['editor', 50],
  ['viewer', 10]
] as const);

export function isKnownRole(input: string): boolean {
  // ROLES.has(input) narrows `input` to `'admin' | 'editor' | 'viewer'`
  return ROLES.has(input);
}
```

```typescript
// 2. Node SDK: BaseEntityRegistry, Citty CLI Harness & Safe Path/IO (@francogp/auditor)
import {
  BaseEntityRegistry,
  COMMON_CLI_ARGS,
  defineCommand,
  safeJsonParse,
  safeReadFileSync,
  safeResolve
} from '@francogp/auditor';

interface PluginDescriptor {
  readonly pluginId: string;
}

export const PluginRegistry = new BaseEntityRegistry<PluginDescriptor>((p) => p.pluginId);

export const inspectPluginsCmd = defineCommand({
  meta: { name: 'inspect-plugins', description: 'Lists registered plugins safely' },
  args: { ...COMMON_CLI_ARGS },
  run(): void {
    const manifestPath = safeResolve('package.json');
    const raw = safeReadFileSync(manifestPath);
    if (raw !== null) {
      const parsed = safeJsonParse<{ readonly name: string }>(raw);
      if (parsed !== undefined) {
        process.stdout.write(`${parsed.name}: ${PluginRegistry.size} plugin(s)\n`);
      }
    }
  }
});
```

### 13.5. End-to-End Developer & AI CLI Workflow

```mermaid
flowchart LR
    INIT["auditor init / npm run auditor:setup"] --> ITER["npm run auditor:lint (Fast Iteration)"]
    ITER -->|"Errors"| TRIAGE["npm run auditor:next & npm run auditor:guide <ruleId>"]
    TRIAGE -->|"Auto-Fixable"| AUTOFIX["npm run auditor:fix"]
    AUTOFIX --> ITER
    ITER -->|"Clean"| GATE["npm run auditor (Full Gate + Ratchet)"]
    GATE --> HARDEN["npm run auditor:config & npm run auditor:dependencies"]
    GATE --> DIRAC["Dirac Refactor Engines (dupes, magic, motion, o1, types, domain, hygiene)"]
```

See the complete reference guides in [`.agents/skills/auditor/references/provided-libraries-and-tools-guide.md`](.agents/skills/auditor/references/provided-libraries-and-tools-guide.md) and [`.agents/skills/auditor/references/modal-stack-governance-guide.md`](.agents/skills/auditor/references/modal-stack-governance-guide.md).

---

## 14. License & Third-Party Open Source Attribution

### Package License

**MIT License** © 2026 Franco Gastón Pellegrini ([`@francogp`](https://github.com/francogp)).  
See [`LICENSE`](LICENSE) for complete details.

### Third-Party Software & Open-Source Licenses

`@francogp/auditor` integrates and coordinates the following open-source libraries and living specification engines. All third-party software remains the intellectual property of its respective authors under its respective open-source licenses:

| Software / Library                     | Repository / Project                                                                                          | License                                                                                            |
| :------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------- |
| **Vite+**                              | [`voidzero-dev/vite-plus`](https://github.com/voidzero-dev/vite-plus)                                         | [MIT License](https://github.com/voidzero-dev/vite-plus/blob/main/LICENSE)                         |
| **Oxlint (Oxc)**                       | [`oxc-project/oxc`](https://github.com/oxc-project/oxc)                                                       | [MIT License](https://github.com/oxc-project/oxc/blob/main/LICENSE)                                |
| **Stylelint**                          | [`stylelint/stylelint`](https://github.com/stylelint/stylelint)                                               | [MIT License](https://github.com/stylelint/stylelint/blob/main/LICENSE)                            |
| **Stylelint SCSS**                     | [`stylelint-scss/stylelint-scss`](https://github.com/stylelint-scss/stylelint-scss)                           | [MIT License](https://github.com/stylelint-scss/stylelint-scss/blob/master/LICENSE)                |
| **Stylelint Order**                    | [`hudochenkov/stylelint-order`](https://github.com/hudochenkov/stylelint-order)                               | [MIT License](https://github.com/hudochenkov/stylelint-order/blob/master/LICENSE)                  |
| **Stylelint Declaration Strict Value** | [`AndyOGo/stylelint-declaration-strict-value`](https://github.com/AndyOGo/stylelint-declaration-strict-value) | [MIT License](https://github.com/AndyOGo/stylelint-declaration-strict-value/blob/master/LICENSE)   |
| **postcss-html**                       | [`ota-meshi/postcss-html`](https://github.com/ota-meshi/postcss-html)                                         | [MIT License](https://github.com/ota-meshi/postcss-html/blob/master/LICENSE)                       |
| **postcss-value-parser**               | [`TrySound/postcss-value-parser`](https://github.com/TrySound/postcss-value-parser)                           | [MIT License](https://github.com/TrySound/postcss-value-parser/blob/master/LICENSE)                |
| **HTML-Validate**                      | [`html-validate/html-validate`](https://gitlab.com/html-validate/html-validate)                               | [MIT License](https://gitlab.com/html-validate/html-validate/-/blob/master/LICENSE)                |
| **HTML-Validate Vue**                  | [`html-validate/html-validate-vue`](https://gitlab.com/html-validate/html-validate-vue)                       | [MIT License](https://gitlab.com/html-validate/html-validate-vue/-/blob/master/LICENSE)            |
| **Markdownlint CLI**                   | [`igorshubovych/markdownlint-cli`](https://github.com/igorshubovych/markdownlint-cli)                         | [MIT License](https://github.com/igorshubovych/markdownlint-cli/blob/master/LICENSE)               |
| **Markdownlint**                       | [`DavidAnson/markdownlint`](https://github.com/DavidAnson/markdownlint)                                       | [MIT License](https://github.com/DavidAnson/markdownlint/blob/main/LICENSE.txt)                    |
| **Mermaid**                            | [`mermaid-js/mermaid`](https://github.com/mermaid-js/mermaid)                                                 | [MIT License](https://github.com/mermaid-js/mermaid/blob/develop/LICENSE)                          |
| **Fallow & Fallow Similar Code**       | [`fallow-rs/fallow`](https://git.mitgai.net/fallow-rs/fallow)                                                 | [Apache-2.0 / MIT Dual License](https://git.mitgai.net/fallow-rs/fallow/blob/main/LICENSE)         |
| **Knip**                               | [`webpro-nl/knip`](https://github.com/webpro-nl/knip)                                                         | [ISC License](https://github.com/webpro-nl/knip/blob/main/LICENSE)                                 |
| **Publint**                            | [`bluwy/publint`](https://github.com/bluwy/publint)                                                           | [MIT License](https://github.com/bluwy/publint/blob/master/LICENSE)                                |
| **@arethetypeswrong/core**             | [`arethetypeswrong/arethetypeswrong`](https://github.com/arethetypeswrong/arethetypeswrong)                   | [MIT License](https://github.com/arethetypeswrong/arethetypeswrong/blob/main/LICENSE)              |
| **Type-Coverage**                      | [`plantain-00/type-coverage`](https://github.com/plantain-00/type-coverage)                                   | [MIT License](https://github.com/plantain-00/type-coverage/blob/master/LICENSE)                    |
| **TypeScript**                         | [`microsoft/TypeScript`](https://github.com/microsoft/TypeScript)                                             | [Apache-2.0 License](https://github.com/microsoft/TypeScript/blob/main/LICENSE.txt)                |
| **Vitest**                             | [`vitest-dev/vitest`](https://github.com/vitest-dev/vitest)                                                   | [MIT License](https://github.com/vitest-dev/vitest/blob/main/LICENSE)                              |
| **@ast-grep/napi**                     | [`ast-grep/ast-grep`](https://github.com/ast-grep/ast-grep)                                                   | [MIT License](https://github.com/ast-grep/ast-grep/blob/main/LICENSE)                              |
| **ts-morph**                           | [`dsherret/ts-morph`](https://github.com/dsherret/ts-morph)                                                   | [MIT License](https://github.com/dsherret/ts-morph/blob/latest/LICENSE.txt)                        |
| **Magic-String**                       | [`Rich-Harris/magic-string`](https://github.com/Rich-Harris/magic-string)                                     | [MIT License](https://github.com/Rich-Harris/magic-string/blob/master/LICENSE)                     |
| **Valibot**                            | [`fabian-hiller/valibot`](https://github.com/fabian-hiller/valibot)                                           | [MIT License](https://github.com/fabian-hiller/valibot/blob/main/LICENSE.md)                       |
| **Citty**                              | [`unjs/citty`](https://github.com/unjs/citty)                                                                 | [MIT License](https://github.com/unjs/citty/blob/main/LICENSE)                                     |
| **Boxen**                              | [`sindresorhus/boxen`](https://github.com/sindresorhus/boxen)                                                 | [MIT License](https://github.com/sindresorhus/boxen/blob/main/license)                             |
| **cli-table3**                         | [`cli-table/cli-table3`](https://github.com/cli-table/cli-table3)                                             | [MIT License](https://github.com/cli-table/cli-table3/blob/master/LICENSE)                         |
| **GSAP**                               | [`greensock/GSAP`](https://github.com/greensock/GSAP)                                                         | [Standard GreenSock License](https://gsap.com/licensing/)                                          |
| **Jina Embeddings v2**                 | [`jinaai/jina-embeddings-v2-base-code`](https://huggingface.co/jinaai/jina-embeddings-v2-base-code)           | [Apache-2.0 License](https://huggingface.co/jinaai/jina-embeddings-v2-base-code/blob/main/LICENSE) |
