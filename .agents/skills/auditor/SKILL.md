---
name: auditor
description: >-
  MANDATORY governance engine for running, analyzing, creating, refactoring, and
  updating static analysis tools, sub-auditors, AST rules, CLI scripts, and
  SDKs (@francogp/auditor/modals, @francogp/auditor/supabase, domain,
  BaseEntityRegistry, cittyHarness). ALWAYS TRIGGER when analyzing audit
  results, findings, errors, or warnings ('errores', 'fallos', 'warnings',
  'findings', 'auditor:next', 'auditor:findings', 'latest_audit.json'),
  prioritizing official CLI tools over ad-hoc scripts. ALSO TRIGGER for modals
  ('modal stack', 'z-index'), refactors ('duplicados', 'auditor:dupes',
  'numeros magicos', 'auditor:magic', 'auditor:motion', 'auditor:o1',
  'auditor:types', 'auditor:domain', 'auditor:dependencies'), updates
  ('auditor:update', 'hay actualizaciones', 'actualizaciones', 'check updates',
  'changelogs'), project improvements ('mejoras para el proyecto'), or config
  hardening ('auditor:config', 'config ratchet', 'comparar con defaults'). Never
  invoke npx; pass Citty args without --.
license: MIT
metadata:
  author: Franco Gastón Pellegrini
  organization: FrancoGP Core Architecture
  date: October 2026
---

# Auditor: Architecture, Verification & Governance Engine

This skill defines the immutable standard and architectural contract for creating, administering, refactoring, and maintaining all sub-auditors, reporting scripts, and the `@francogp/auditor` engine across the repository.

Every sub-auditor and reporter is part of a unified static analysis and verification system orchestrated by `npm run auditor`.

## 🏗️ 3-Tier Hierarchical Architecture & Atomic Console Mandate

The framework enforces a universal, 3-tier hierarchical and symmetric architecture where official suites and host project extensions share identical OOP abstractions:

```mermaid
graph TD
  M["Auditor Maestro (Global Orchestrator)"] --> O["Official Suites (src/suites/)"]
  M --> E["Host Project Extensions (.auditor/audit.config.ts)"]
  O --> SO["Official Sub-Auditors (Shared Resources & AST)"]
  E --> SE["Extension Sub-Auditors (Shared Resources & AST)"]
```

1. **Global Orchestrator (`npm run auditor`)**: Discovers suites dynamically, manages CPU worker pools, and coordinates atomic console output.
2. **Symmetric OOP Model**: Both official suites and host extensions inherit from `BaseAuditor` or `FileScanAuditor`, implementing identical interfaces, capability declarations, and error handling.
3. **Resource Sharing (`SharedAstContext`)**: Multi-rule sub-auditors share cached resources (filesystem reads, preheated ASTs, external tool passes) to maximize performance.
4. **Atomic Console Mandate**: Multi-rule suites MUST wait for all sub-checks to finish before rendering step reports (`│  🔍 [X/Y] ...`), preventing mixed output across concurrent workers.
5. **Mandatory Construction Contract (`ruleRemediations`, `ruleRemediationPhases`, `requiredPermissions`)**: `AuditorOptions` strictly requires: `id`, `name`, `description`, `family`, `packageName`, `icon`, `ruleDescriptions`, `ruleRemediations`, `ruleRemediationPhases`, `requiredPermissions`, `ruleCapabilities`, `configKey`, `defaultConfig`, and `criticalConfig`. Omitting any field, lacking a remediation guide, omitting `ruleRemediationPhases`, or omitting `requiredPermissions` throws an immediate loud runtime error.
6. **Strategic Remediation Order (7 Canonical Phases) & Sequential Focus (`npm run auditor:next`)**: Findings are deterministically mapped to 7 canonical phases (`setup` -> `prune` -> `dedup` -> `contracts` -> `behavior` -> `hygiene` -> `polish`). Developers and AI agents MUST execute `npm run auditor:next` to focus strictly on the earliest phase containing unresolved errors, postponing downstream findings to eradicate wasted effort. Host extension failures fall under `phase: 'setup'` (`audit-config-invalid-extension`), activating Imperative Setup Blocking and suppressing application findings until infrastructure is healthy. See [remediation-order-guide.md](./references/remediation-order-guide.md).
7. **On-Demand Diagnostic Guides (`auditor guide`)**: Any diagnostic and remediation manual can be rendered on-demand in the terminal via `npm run auditor guide <ruleId>`, `auditor guide suite=<suiteId>`, or `auditor guide family=<family>` with zero truncation and Box-Drawing formatting.
8. **Compiled Artifact Verification (`npm run auditor:post-build`)**: Rules declaring `phase: 'post-build'` (`capabilities.phase === 'post-build'`) are excluded from pre-build source audit and execute post-build against `dist/` via `npm run auditor:post-build` (`auditor phase=post-build`).

---

## 🏛️ Core Principles & Tooling Mandates

### 1. Absolute Prohibition on Backward-Compatible Code & Strict 3-Layer Interface Protection

- Writing backward-compatible shims, deprecated aliases (e.g. `count()` on registries), or legacy fallback wrappers is **STRICTLY PROHIBITED**. Outdated calls MUST fail loudly with immediate, blocking errors (`throw new Error(...)`).
- **Strict 3-Layer Interface Protection**: Registries and engines implement strict TypeScript interfaces (`IBaseEntityRegistry<TItem>`, `IRefactorEngine`). Singletons are exported masked with interfaces (`SuiteIgnoreRegistry: ISuiteIgnoreRegistry`), compile-time exact type invariance is proven via `VerifyExact` in test canaries, and runtime prototype purity is verified against `REGISTRY_ALLOWED_PROTO_METHODS`.

### 2. Prohibition on Modifying Configurations & Auditor Exclusive SSoT Sovereignty

- **Auditor Exclusive SSoT Sovereignty & Zero Manual Satellite Edits**: `.auditor/audit.config.ts` is the SOLE Single Source of Truth (SSoT). All satellite configurations (`.fallowrc.json`, `vite.config.ts`, `.stylelintrc.json`, `tsconfig.json`, `.htmlvalidate.json`, `.markdownlint.json`) are derived artifacts owned exclusively by `@francogp/auditor`. The Auditor is the **ONLY authorized entity** to generate, mutate, and synchronize them via official setup suites (`phase: 'setup'`) in `npm run auditor:fix`.
- **Categorical Prohibition on Manual Config Plans**: AI agents and developers are **STRICTLY PROHIBITED** from proposing in work plans (`/plan`, `/brainstorming`, walkthroughs) or executing manual edits (`write_file`, `edit_file`) on satellite configuration files. Whenever an audit flags satellite config diagnostics (such as `fallow-workspace-diagnostic`, `*-undeclared-config-entry`), the ONLY canonical action is running `npm run auditor:fix`.
- **PreToolUse Hook Invariance & Modular Vite Plugins (`vite.plugins.ts`)**: AI agents and developers are **STRICTLY PROHIBITED** from bypassing or evading PreToolUse safety hooks (such as `prevent_destructive_git.js`) through proxy scripts in `scratch/`, brain directories, or temporary paths. When an operation on a satellite config is blocked, the action is intentionally forbidden. For Vite plugins specifically, application plugins are delegated to `vite.plugins.ts` (100% developer/AI-owned and directly editable, typed explicitly as `export const plugins: PluginOption[] = [...]` via `import type { PluginOption } from 'vite-plus'` to eliminate `TS2321` generic recursion without loose casts); running `npm run auditor:fix` automatically migrates inline plugins from `vite.config.ts` into `vite.plugins.ts`.
- **Config-Consultation-First & Zero Config Tampering Mandate**: NEVER turn off, relax, or alter `.auditor/audit.config.ts` unilaterally to silence errors, and NEVER add inline `eslint-disable` / `oxlint-disable` comments (`oxlint-forbidden-suppression`). Config consultation applies **ONLY** when a finding is objectively impossible to resolve in source code (e.g., intentional public API exports in `fallow.ignoreExports` or verified upstream bugs)—**NEVER** halt to propose config relaxations or ask permission before refactoring/modularizing solvable complexity, duplication, or `fallow-refactoring-targets` (`Split high-impact file`, `long-file`) findings. Only when a configuration change is genuinely required, propose the exact `.auditor/audit.config.ts` change to the human programmer FIRST via `ask_question` with pros, cons, and trade-offs (and propose alternatives only if explicitly refused). Once approved, declare changes strictly in `.auditor/audit.config.ts` and sync with `npm run auditor:fix`. See [satellite-configs-sovereignty-guide.md](./references/satellite-configs-sovereignty-guide.md), [path-taxonomy-and-overrides-guide.md](./references/path-taxonomy-and-overrides-guide.md), and [satellite-tool-integration-manual.md](./references/satellite-tool-integration-manual.md).
- **Auto-Fix First Mandate (`auditor fix` Prior to Manual Edits)**: Whenever an audit reports auto-fixable findings (`(N auto-fixable)`), developers and AI agents MUST invoke `npm run auditor:fix` FIRST before touching any code.
- **Oxlint-First Migration Mandate & Zero Redundant Auditor Rules**: Oxlint (`vp lint` / `validate_oxlint`) is the sole owner of code hygiene, syntax rules, `: any` eradication, and any single-file JS/TS/Vue static rule expressible as a native Rust rule or a pure AST visitor in `@francogp/domain-type` (`DEFAULT_CANONICAL_LINT_RULES`). Anything migratable to Oxlint MUST be migrated (never duplicated in Node.js `BaseAuditor` suites or left unactivated in the plugin). Reserve `BaseAuditor` suites strictly for cross-file, filesystem, config, and non-JS/TS checks.

### 3. Absolute Prohibition on Suppressing Audit Rules & Zero-Tolerance Fake Pass Mandate

- Suppressing, silencing, or bypassing rules (e.g., setting `"rule": null`, `"rule": "off"`, passing arbitrary skip flags) to achieve a fake pass is considered critical architectural sabotage.
- **Dependency Immutability (`node_modules/`) & Upstream Bug Reporting**: Modifying, editing, patching, or writing files inside `node_modules/` under ANY circumstances is **STRICTLY AND CATEGORICALLY PROHIBITED**. Reading and inspecting dependency source code or type definitions (`.d.ts`) is completely permitted, but installed dependencies are immutable runtime artifacts. If an agent suspects a bug or false positive in `@francogp/auditor` or any installed dependency, it **MUST HALT AND REPORT IT TO THE HUMAN PROGRAMMER** so it is legitimately resolved in the upstream source repository—never hot-patch or mutate `node_modules/`.

### 4. Node.js 26+ Native Engine & Prohibition of NPX / Third-Party Runners

- Executes strictly under Node.js 26+ native engine with native TypeScript (no `--experimental-strip-types` flag).
- Compiles with `compilerOptions.target: 'ESNext'` (so the latest ECMAScript standard and libs, including `Temporal`, are always available; targets below `'ESNext'` such as `'ES2025'` fail loudly) and stable `build.target >= 'es2025'` for Vite+ bundles, enforced by `validate_tsconfig` (including `tsconfig.*.json`) and `validate_vite_plus_config` (including `vite.*.config.{ts,mts,js,mjs}` and `pack.target` on `pack`-only configs), and auto-repaired via `auditor fix` where literal and safe.
- Invoking or recommending npx runners (such as tsx, legacy auditor, or vitest via npx) or third-party runners is **STRICTLY PROHIBITED**. Use native Node.js or canonical npm scripts (`npm run <script>`, `npm test`).

### 5. Strict OOP Inheritance Mandate

- Every sub-auditor MUST extend `BaseAuditor<TRuleId>` or `FileScanAuditor<TRuleId>`.
- Procedural scripts, custom CLI loggers, and ad-hoc result printers are **STRICTLY FORBIDDEN**.

### 6. AI-Friendly Compact Output by Default & Box-Drawing Human Mode

- By default, all executions operate in AI-friendly compact mode (concise 3-line status in English: status, counts, latest_audit.json path).
- Interactive human inspections and full Box-Drawing progress tables (80-col limit, zero wrapping) are rendered on demand via `human`, `--human`, or dedicated package scripts (`npm run auditor:human`, `npm run auditor:lint:human`, `npm run auditor:full:human`). Multi-row summary tables include `TOTAL CONSOLIDADO`.
- Node.js intrinsic `--permission` warnings (`PERM0002`) are cleanly suppressed via `--disable-warning=PERM0002` while preserving 100% of actionable warnings.

### 7. Universal Empirical Individual Timing Mandate

- 100% of declared sub-auditors and rules must record real empirical execution runtime badges (`(X ms)` or `(<0,1 ms)`). Suites taking seconds or hundreds of ms must NEVER show `(0 ms)` on child rules.
- **Prohibition of Synthetic Division**: Multi-rule suites must NEVER synthetically divide suite duration or stamp batch durations identically onto rules.
- **Superclass Wrappers**: Wrap rule checks with `this.runSubAuditorSync(ruleId, () => T)` or `await this.runSubAuditor(ruleId, async () => T)`. These helpers invoke `markRuleEvaluated(ruleId)` internally.
- **Deconstruction of External Tools**: Execute the shared tool pass, then aggregate findings per rule inside dedicated `this.runSubAuditorSync(ruleId, () => { ... })` blocks.
- **Explicit Non-Applicability (`markRuleNotApplicable`)**: When a subsystem or directory does not exist, call `this.runSubAuditorSync(ruleId, () => this.markRuleNotApplicable(ruleId, 'reason'))`.

### 8. Atomic Console Streaming & Completion-Ordered Output (`streamingRunner.ts`)

- Master audit executes suites concurrently across CPU workers (`Math.max(1, Math.floor(availableCpus / 2))`).
- **Completion Order**: Suites appear in console strictly in the order they **FINISH** ($T_{\text{finish}} = T_{\text{start}} + \text{durationMs}$). The printed duration reflects active child runtime (`performance.now() - taskStart`), not global wall-clock time. Short suites queued later display after earlier heavy suites.
- **`printLock` Mutex**: Guarantees each suite's output block renders as an unbroken atomic unit.

### 9. Execution Lifecycle Phases (`phase: 'setup' | 'normal' | 'post-run' | 'post-build'`)

- **`phase: 'setup'` (ABSOLUTE PRIORITY & IMPERATIVE BLOCKING)**: Project infrastructure, configuration, runtime environment, dependency, and package script suites (`validate_audit_config`, `validate_tsconfig`, `validate_vite_plus_config`, `validate_stylelint_config`, etc.). When errors exist in setup suites, the auditor activates **Imperative Setup Blocking**: downstream application and stylesheet findings are postponed in console to eradicate induced false positives, mandating setup remediation first (e.g. `npm run auditor:fix`). In auto-fix mode (`auditor fix`), setup suites execute strictly before any code mutations or third-party linters (`resolveFixOrderWeight < 200`). Developers and AI agents are PROHIBITED from refactoring application code or styling while setup errors remain.
- **`phase: 'normal'`**: Standard source code and architecture suites dispatched across concurrent worker pools once setup is clean.
- **`phase: 'post-run'` (`validate_audit_coverage`)**: Completely excluded from concurrent worker pools; executes sequentially ONLY AFTER 100% of preceding suites finish and flush coverage ledgers to `scratch/audits/coverage/<suiteId>.json`, eliminating false `coverage-missing-ledger` alarms.
- **`phase: 'post-build'` (`npm run auditor:post-build` / `auditor phase=post-build`)**: Verifies compiled distribution artifacts in `dist/` after compilation completes.

### 10. Shared AST Engine & Zero Duplicate Parse Mandate (`SharedAstContext`)

- Suites requiring AST or Vue SFC `<script>` parsing declare `requiresAst: true` (and `ast: true` in `ruleCapabilities`).
- NEVER call `ts.createProgram` or `ts.createSourceFile` in file loops. Consume `SharedAstContext` preheated by the orchestrator.

### 11. Centralized Directory Scanning & In-RAM File Cache (`WorkspaceFileCache`, `scanFilesSinglePass`)

- Sub-auditors MUST NEVER implement custom recursive directory traversals (`fs.readdir` loops, `walkDir`, `getAllFiles`). Use `this.context.collectFiles(roots, extensions)` or `collectRepositoryFiles()`.
- Multi-rule suites scanning the same file set MUST use `await this.scanFilesSinglePass(files, handlers)` backed by the in-RAM `WorkspaceFileCache`, reading each file once and prohibiting nested rule-over-files disk loops (`auditor-inefficient-file-scan`).

### 12. Mandatory Modular Identity & Human-Friendly Description Standard

- `packageName`: Mandatory package/technology scope (e.g. `'Oxlint'`, `'TypeScript'`, `'Config'`, `'Styles'`).
- `description`: Suite purpose in English, max 60 characters (`MAX_AUDITOR_SUITE_DESCRIPTION_LENGTH = 60`).
- `ruleDescriptions`: Concise English explanation for each rule ID. Composed `${packageName}: ${ruleDescription}` MUST be `<= 50` characters (`MAX_AUDITOR_DESCRIPTION_LENGTH = 50`) without newlines.
- Positive health phrasing for active checks (e.g. `'Similar-code engine health'`), reserving error phrasing for violation messages.

### 13. Single Source of Truth Directory Ignores & Canonical Registry (`SuiteIgnoreRegistry`, `isPathIgnored`)

- **Canonical Ignore Registry (`SuiteIgnoreRegistry`)**: Centralized Single Source of Truth (`src/core/canonicalIgnoreRegistry.ts`) for universal directory ignores (`ALWAYS_IGNORE_DIRS`), binary extensions (`CANONICAL_BINARY_EXTENSIONS`), dynamic caches, and configuration unignore resolution.
- **Strict Ignore Isolation & Prohibition of Hardcoding Ignores**: Sub-auditors are fully sovereign to configure their own ignores voluntarily if desired (`subsystem.ignoreGlobs`, `paths.ignoreGlobs`). However, HARDCODING IGNORES IN SOURCE CODE OR CROSS-POLLUTING IGNORES ACROSS SUBAUDITORS WITHOUT EXPLICIT DECLARATION IS STRICTLY PROHIBITED. Subsystem-specific paths (`dataRoots`, `testRoots`, `coverage.exemptGlobs`) MUST NEVER leak into other sub-auditors or satellite configurations (`vite.config.ts.lint.ignorePatterns`).
- **Mandatory Default Auditing for `vite.plugins.ts`**: `vite.plugins.ts` is developer-owned application code and MUST ALWAYS be audited, linted, and formatted by default across all static analyzers. Placing `vite.plugins.ts` in any default ignore list is strictly prohibited.
- **ESLint Absolute Eradication & Execution Prohibition Mandate**: ESLint is NOT installed and does NOT exist in this repository or any project governed by `@francogp/auditor`. AI agents and developers are STRICTLY AND CATEGORICALLY PROHIBITED from invoking ESLint commands, suggesting `.eslintrc` or `eslint.config.*` files, or assuming ESLint is present. Static code analysis and lint hygiene are executed 100% exclusively by **Vite+ / Oxlint** (`vp check`, `npm run auditor:lint`, `npm run auditor`).
- **Auditor AST Automated Strong Typing on Governed Satellites (`vite.config.ts`)**: Since `vite.config.ts` is an auditor-owned satellite configuration, the AST synchronization engine (`synchronizeViteConfigAst`, `applyViteConfigAstTransformations`) automatically constructs and injects explicit TypeScript return types on all standard Vite/Rollup functions (`onwarn(warning, warn): void`, `bypass: (req): string | undefined =>`, `manualChunks(id): string | undefined`, `outExtensions: (): { js: string; dts: string } =>`), ensuring 100% compliance with strict Java-style typing (`typescript/explicit-function-return-type`) without manual developer intervention.
- **Binary Governance for Ignored Paths**:
  1. **Universal Dirs**: `.git`, `node_modules`, `scratch`, `tmp`, `volumes`, `.vscode`, `.github`, `.gemini`, `.auditor` belong strictly to `ALWAYS_IGNORE_DIRS`. Hardcoding application code roots is strictly prohibited.
  2. **Tool Caches (`cachePaths`)**: Declared by governing sub-auditors in constructor (`.fallow`, `.oxlintcache`, etc.) and registered dynamically.
  3. **Section-Isolated Ignores (`subsystem.ignoreGlobs`)**: Each sub-auditor isolates ignores in its own section without leaking across other suites.
  4. **Universal Formula**: $\text{UNION}(\text{ALWAYS\_IGNORE\_DIRS}, \text{DynamicCaches}, \text{LockedSkills}, \text{paths.ignoreGlobs}, \text{subsystem.ignoreGlobs})$.
  5. **Additive AST Defaults**: Defaults are injected additively by `auditor fix`, strictly preserving user configurations.
- `FileScanAuditor` natively accepts `exemptPaths` in constructor options and evaluates `isPathExempt(relPath, this.exemptPaths)`, cleanly ignoring configured files or patterns.

### 14. Universal Ephemeral Scratch (`scratch/`) & Build Output (`dist/`) Isolation

- `scratch/`: All temporary files, AI drafts, testing dumps, and raw audit outputs (`scratch/audits/`). Must be in `.gitignore`.
- `dist/`: All compiled outputs and production bundles. Must be in `.gitignore`.

### 15. Dynamic Auto-Discovery & Zero Hardcoded Suite Maps

- Generic suites in `src/suites/<family>/` and host extensions in `.auditor/audit.config.ts` are discovered dynamically. Never hardcode static suite arrays.

### 16. Pure Configuration-Driven Resolution, Zero Hardcoded Paths & Single Options Object

- **Zero Hardcoded Paths Mandate**: `@francogp/auditor` MUST remain 100% domain-agnostic with ZERO hardcoded paths, candidate file arrays, or literal fallback lists (`?? ['src']`, `?? ['scripts']`). Roots resolve dynamically via `resolveFileScanRoots(options, selector)` from `config.paths` or `DEFAULT_AUDIT_CONFIG.paths`. Probed by `tests/all_auditors_zero_hardcoded_paths.test.ts`.
- **Single Options Object Mandate**: Sub-auditor constructors strictly accept a single typed options object (`options: FileScanRootsOptions = {}` or extended interface). Positional constructor parameters are strictly prohibited.
- **Anti-Hardcoding Hygiene (`auditor-hardcoded-config`)**: Enforced at build and audit time by `validate_oxlint` (`@francogp/domain-type` plugin), which flags hardcoded candidate arrays and fallback path lists with `severity: 'error'`.

### 17. Active by Default Subsystem Mandate ("All Defaults ON")

- All subsystems in `@francogp/auditor` are ACTIVATED BY DEFAULT (`enabled: true`). Host configurations declare customizations or explicit deactivations (`enabled: false`, `engine: 'none'`).
- **GSAP UI Animation Governance**: Use GSAP primitives (`gsapSleep`, `delayedCall`, `gsap.to`); stripping CSS transitions to pass audits is **STRICTLY FORBIDDEN** (migrate them cleanly to GSAP tweens).

### 19. Vector Semantic Duplication Architecture (`validate_similar_code`)

- Detects semantic clones via Fallow embeddings (`jina-embeddings-v2-base-code`) on **Candle CPU** (CPU-only, no GPU/CUDA) with `--threads ${os.availableParallelism()}`. Caches persist in `%LOCALAPPDATA%\fallow\similar-code` (Windows) or `~/.cache/fallow/similar-code` (Linux); Fallow 4+ isolates vectors under `vectors/fallow-4/v2` (`embedding_semantics_version: 2`).
- **Cold-Cache Rebuild & Anti-Kill Mandate**: On fresh machines or after upgrading `fallow` / `fallow-similar-code` across embedding versions (e.g. `v3` → `v4`), the **first** run of `auditor:full`, `npm run build`, or `npm run auditor:similar-code` embeds the entire repo silently on CPU (**~5–10+ min**, high CPU, ~700 MB RAM). **NEVER kill** it for quiet stdout — check `Get-Process -Name "*fallow*"` (Windows) or `ps aux | grep fallow` (Linux/macOS) first; if `fallow-similar-code` is accumulating CPU, let it finish (`NotificationTimeoutSeconds: 300+`).
- Bypassed cleanly in `speed=light` (`npm run auditor:lint`) and `AUDITOR_ENV=production` (`npm run build:deploy`). Skipping via `AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS=true` / `AUDIT_SKIP_SIMILAR=1` in local dev to avoid a cold cache is prohibited.

### 20. Fallow 100% Error Severity & Holistic Refactoring Targets

- All Fallow findings map strictly to `severity: 'error'`. Downgrading to warning is prohibited.
- Governed by holistic Fallow Refactoring Targets (`fallow-refactoring-targets`, `config.fallow.enforceTargets: true`), eliminating artificial function fragmentation; all solvable `fallow-refactoring-targets` (`Split high-impact file`, cognitive/cyclomatic complexity, `long-file`) MUST be resolved autonomously in source code by simplifying control flow and modularizing files—never halting repair loops to ask for config relaxation.
- Consistent with Fallow's native semantics (`resolve_hidden_coupling` / Git co-change coupling is advisory and never gates), temporal coupling targets (`category === 'resolve_hidden_coupling'`) are omitted by default (`config.fallow.enforceTemporalCoupling: false`) so client-server architectures (Vue/React + Node.js HTTP/SSE) are never falsely blocked; set `fallow.enforceTemporalCoupling: true` only when explicit temporal coupling gating is desired.
- **Explicit Root Declarations for Vue Templates (`validate_template_ids`)**: `validate_template_ids` scans strictly `paths.componentsRoots` and `paths.viewsRoots` with zero silent fallbacks to `paths.srcRoots`. Vue projects wanting template ID validation MUST declare `paths.componentsRoots` and/or `paths.viewsRoots` explicitly in `.auditor/audit.config.ts`; when both are `[]`, the suite declares empty coverage (`include: []`) and marks its rules as non-applicable without triggering `coverage-declared-not-scanned`.

### 21. Orthogonal Rule Capabilities Contract (`AuditorRuleCapabilities`)

- Every sub-auditor declares capabilities on each rule individually via `ruleCapabilities: Record<TRuleId, AuditorRuleCapabilities>` (suite-level `capabilities` is forbidden: `capabilities?: never`).
- Each rule capability defines 6 orthogonal properties (`speed`, `phase`, `md`, `ast`, `changedOnly`, `critical`); `fix` (`'none' | 'normal' | 'priority'`) is derived automatically by `BaseAuditor` and must NEVER be declared manually:
  - `speed`: `'light' | 'heavy' | 'full' | readonly AuditExecutionSpeed[]` (`🐇` `'light'`, `🐢` `'heavy'`, `🐘` `'full'`, or `['light', 'full']`).
  - `phase`: `'setup' | 'normal' | 'post-run' | 'post-build'`.
  - `md`: `boolean` (included in `auditor preset=md` / `npm run auditor:md`, which is also 100% included inside `npm run auditor:lint`).
  - `ast`: `boolean` (preheats `SharedAstContext`).
  - `changedOnly`: `boolean` (supports differential scoping via `--changed-since`).
  - `critical`: `boolean` (indispensable for correctness/typing/syntax; bypasses speed ceiling in `auditor:lint` and `auditor:critical`).
- Canonical templates export `LINT_RULE_CAPABILITIES` and `AST_RULE_CAPABILITIES`, or accept uniform presets via `createUniformRuleCapabilities(RULES, { ... })`.

### 21.3 Contract-Driven Auto-Fix Protocol & Function Deduplication Mandate

- **Contract-Driven Zero False-Fix Protocol**: Auto-fix is 100% contract-driven. If a rule lacks an automated deterministic repair algorithm, it is strictly NOT fixable (`fix: 'none'`). Suites register repair functions via `ruleFixers` in `AuditorOptions` or via sub-auditors (`declareFileSubAuditor({ audit, fix })`, `declarePatternSubAuditor({ regex, replace })`, or `configFiles`). Manual boolean/string declarations in capabilities are prohibited; `BaseAuditor` dynamically derives `fixableRuleIds` and `capabilities.fix`. Violations without registered fixers unconditionally report `fixable: false`.
- **Function Identity Deduplication Mandate (`Set<Function>`)**: When multiple sub-auditors share the exact same `audit` or `fix` function across rules, the engine executes it strictly ONCE per document, eliminating redundant passes. When `audit === fix`, running in `--fix` mode executes the function strictly ONCE instead of running audit and fix sequentially. Similarly, shared `ruleFixers` execute strictly once per run.

### 21.1 Speed Engine & Execution Tiers (`AuditExecutionSpeed`)

- **3 Canonical Tiers**: `'light'` (`🐇`, fast static lint/AST with unified type-check), `'heavy'` (`🐢`, default workspace ceiling), `'full'` (`🐘`, exhaustive pre-build ceiling with heavy operations such as cascade expansion and vector deduplication).
- **Execution Modes**: Cumulative Ceiling (`speed=light|heavy|full`) vs. Exact Isolation (`only-speed=tier`).
- **LPT Task Scheduler & Multithreading**: Longest Processing Time first in `audit_full`; permanent cache & multithreading (`--threads ${os.availableParallelism()}`).
- **Zero Redundant Execution (`auditor:lint ⊂ auditor ⊂ auditor:full ⊂ build`)**: `auditor:lint` already includes 100% of `auditor:md`, and `npm run build` already chains `auditor:full && <compile> && auditor:post-build`. Never stack overlapping commands:

| Stage / Goal                      | Run ONLY this                                                                                                             | NEVER also run                                                                                                                                                                            |
| :-------------------------------- | :------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fast edit loop (code/styles/docs) | `npm run auditor:lint` (or `auditor:md` if ONLY `.md` changed)                                                            | `auditor`, `auditor:full`, `auditor:md` after `auditor:lint`, `vp check`, `fmt:check`                                                                                                     |
| Fix auto-fixable issues           | `npm run auditor:fix`                                                                                                     | `npm run fmt` beforehand (`fix` includes formatting)                                                                                                                                      |
| Inspect failure details           | `npm run auditor:next` / `auditor:findings`                                                                               | Re-running `auditor` / `build` just to read errors                                                                                                                                        |
| Verify single repaired suite      | `npm run auditor suite=<id>`                                                                                              | `auditor:full` or `build` on every fix iteration                                                                                                                                          |
| Task complete (no dist build)     | `npm run auditor`                                                                                                         | `auditor:setup`, `auditor:lint`, `auditor:md`, or `auditor:fallow` before/after                                                                                                           |
| Release / final build w/ tests    | `npm run test:coverage` (once) -> `npm run build` (once; allow 5–10+ min silent warm-up if Fallow 4 vector cache is cold) | `npm test` before `test:coverage`, killing `fallow-similar-code` while CPU is active, or `auditor:lint` / `auditor` / `auditor:full` / `auditor:md` / `auditor:post-build` around `build` |

- 📘 **Full Speed Engine & Build Chaining Guide**: See [speed-and-execution-tiers-guide.md](./references/speed-and-execution-tiers-guide.md).

### 22. Strict Vite+ (`vp`) Unified Configuration & Code Hygiene Governance (`validate_vite_plus_config`, `validate_oxlint`, `validate_oxfmt`)

- Eradicates standalone `eslint.config.*`, `vitest.config.*`, `tsdown.config.*`, `tsconfig.build.json`, and `.nvmrc` across all projects in favor of unified **Vite+ (`vite-plus` / CLI `vp`)**.
- Governs `vite.config.ts` (`defineConfig` from `'vite-plus'`) enforcing:
  1. `lint`: Oxlint + type-aware rules (`options: { typeAware: true, typeCheck: true }`), JS plugin `@francogp/auditor/domain-type-plugin` enforcing the `/domain-type-first` rules, native Oxlint rules `typescript/no-explicit-any: 'error'`, `typescript/ban-ts-comment: 'error'`, `typescript/consistent-type-assertions: ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }]`, `typescript/no-floating-promises: 'error'`, `typescript/explicit-function-return-type: ['error', { allowExpressions: true }]`, `no-unused-vars: 'error'`, and banning double casting `as unknown as T` or uncoordinated `Date` constructors without explicit domain wrappers. **Oxlint Sovereignty Mandate**: ESLint is completely eradicated. Writing any ESLint directives (`eslint-disable*`), Oxlint suppressions (`oxlint-disable*`), or `@ts-ignore` is strictly prohibited. All TypeScript rules MUST be configured with Oxlint's native `typescript/*` syntax, never legacy `@typescript-eslint/*`.
  2. `test`: Vitest runner importing from `'vite-plus/test'`, supporting workspace projects (SSoT via `vitePlusConfig.test.projects`) with strict runner isolation (prohibiting root `include` contamination) and V8 coverage.
  3. `fmt`: Oxfmt formatting (`singleQuote: true`, `semi: true`, `trailingComma: 'none'`, `printWidth: 100`), audited and validated by `validate_oxfmt`.
  4. `staged`: Native git hooks (`{ '*': 'vp check --fix' }`).
  5. `pack`: Tsdown library packaging when `packageDistribution.enabled: true`.
  6. `dynamic exclusion sync`: `syncViteConfigWithAuditConfig` dynamically projects `config.paths.ignoreGlobs` into `lint.ignorePatterns` and `fmt.ignorePatterns`.
  7. `dynamic lint overrides`: `resolveEffectiveLintOverrides` automatically projects dynamic file-scoped overrides into `lint.overrides` of `vite.config.ts` derived 100% dynamically from `paths` in `.auditor/audit.config.ts` with zero hardcoding:
     - **Test Overrides** (derived dynamically from `paths.testRoots`, `paths.e2eRoots`, `paths.integrationRoots`): Relaxes strict production assertions in test suites (`unicorn/prefer-global-this: 'off'`, `vue/require-typed-ref: 'off'`, `no-console: 'off'`, `typescript/explicit-function-return-type: 'off'`, `vitest/*: 'off'`, `max-depth: 'off'`, `no-script-url: 'off'`, `typescript/no-implied-eval: 'off'`, `no-new-func: 'off'`, `no-unused-expressions: 'off'`, `@francogp/domain-type/unsafe-path-concat: 'off'`, `@francogp/domain-type/hardcoded-slash-path: 'off'`, `@francogp/domain-type/no-raw-local-storage: 'off'`, `@francogp/domain-type/no-insecure-random: 'off'`, `@francogp/domain-type/no-select-star-in-queries: 'off'`, `@francogp/domain-type/require-paginated-queries: 'off'`, `@francogp/domain-type/no-untyped-string-set-map: 'off'`, `@francogp/domain-type/no-hardcoded-secrets: 'off'`).
     - **Script/CLI Overrides** (derived dynamically from `paths.scriptsRoots`, `paths.cliRoots`): Relaxes console output, unpaginated queries, PRNG, nesting limits, and floating promise checks for Node CLI, fuzzers, seeds, simulations, and maintenance scripts (`no-console: 'off'`, `unicorn/prefer-global-this: 'off'`, `typescript/no-floating-promises: 'off'`, `typescript/explicit-function-return-type: 'off'`, `max-depth: 'off'`, `@francogp/domain-type/unsafe-path-concat: 'off'`, `@francogp/domain-type/hardcoded-slash-path: 'off'`, `@francogp/domain-type/no-insecure-random: 'off'`, `@francogp/domain-type/no-broad-string-array: 'off'`, `@francogp/domain-type/no-raw-local-storage: 'off'`, `@francogp/domain-type/no-select-star-in-queries: 'off'`, `@francogp/domain-type/require-paginated-queries: 'off'`, `@francogp/domain-type/no-untyped-string-set-map: 'off'`, `@francogp/domain-type/no-direct-database-instantiation: 'off'`, `@francogp/domain-type/require-storage-try-catch: 'off'`).
     - **Demo/Prototype Overrides** (derived dynamically from `paths.demoRoots`): Relaxes console and return types for UI sandboxes and interactive prototypes (`no-console: 'off'`, `typescript/explicit-function-return-type: 'off'`, `@francogp/domain-type/no-insecure-random: 'off'`, `@francogp/domain-type/no-broad-string-array: 'off'`).
     - **Coverage vs Linter Exemption Distinction Mandate**: `coverage.acknowledgedDegradations` is evaluated EXCLUSIVELY by `validate_audit_coverage` (scanner coverage), and `testCoverage.exemptGlobs` is evaluated EXCLUSIVELY by `validate_test_coverage` (line coverage); NEITHER affects Oxlint or Vite+. To scope non-production files in linters, configure `paths.scriptsRoots`, `paths.cliRoots`, `paths.testRoots`, or `paths.demoRoots`, or use `paths.ignoreGlobs` / `paths.ignoredDirs` in `.auditor/audit.config.ts`.
     - **Path Taxonomy and Overrides Specification**: See [path-taxonomy-and-overrides-guide.md](./references/path-taxonomy-and-overrides-guide.md) for full mapping matrix and consumer diagnostic workflows.
     - **Custom Project Overrides**: Host projects declare custom module overrides in `.auditor/audit.config.ts` (`vitePlusConfig.lint.overrides`). The auditor synchronizes them automatically via AST on `npm run auditor:fix`. Manually editing `vite.config.ts` is strictly prohibited.
     - **Explicit Return Types Standard**: `typescript/explicit-function-return-type` enforces strict Java-style return types on declared functions, class methods, and exported functions (`allowExpressions: true`), while allowing inferred inline callbacks in method expressions (`items.map(x => x.id)`).
- **Mandatory Injected Rule & Configuration Canary Verification**: Every injected rule and configuration option must have automated canary tests verifying failure detection, clean compliance, auto-fix, and `enabled: false` deactivation.
- **Non-Destructive Auto-Fix Migration Workflow (`auditor fix`)**: Preserves and merges `vitest.config.*` into `vite.config.ts`, rewrites `'vitest'` imports to `'vite-plus/test'`, migrates `.nvmrc` to `.node-version`, adds `"vite-plus": "^1.7.0"` (resolved dynamically via `getAuditorMinimumVersions()`) while stripping legacy `eslint*` packages, and purges obsolete config files only after preceding steps succeed.

### 23. Authentic Documented Commands Governance (`validate_documented_commands`)

- Every documented command in Markdown files and AI skills (`.agents/skills/**`) is validated against executable truth (`package.json.scripts`, `node_modules/.bin`).

### 24. Executable Script & Pipeline Commands Governance (`validate_script_commands`)

- Audits all executable scripts (`.sh`, `.bash`, `.zsh`, `.ps1`, `.bat`, `.cmd`), Dockerfiles, GitHub Actions workflows (`.github/workflows/*.yml`), and maintenance scripts (`scripts/**/*.{ts,js,mjs}`).
- Uses AST parsers (`unbash` for Shell, `yaml` for CI workflows, TypeScript Compiler AST for maintenance scripts) rather than fragile regex line scanners.
- Inspects both process runner calls (`execSync`, `spawn`, `execa`) and CLI diagnostic help guidance (`console.log`, `throw new Error(...)`), verifying scripts exist in `package.json.scripts` while ignoring generic syntax placeholders (`<comando>`, `[...]`, `$...`).
- All rules enforce `severity: 'error'` and `fix: 'none'` with zero backwards-compatibility shims.

### 25. Single Source of Truth Configuration Layout & Mandatory AST Structural Integrity (`.auditor/`, `auditConfigAstValidator`)

- All auditor-owned configuration and warning baselines live in `.auditor/` (`audit.config.ts`, `audit-baseline.json`). Root-level `audit.config.ts` fails loudly.
- **Mandatory AST Structural Integrity, Duplicate Prevention & Schema Validation Mandate (`auditConfigAstValidator`, `validate_audit_config`)**: `.auditor/audit.config.ts` is parsed and structurally verified via native TypeScript Compiler AST (`auditConfigAstValidator.ts`) prior to dynamic import in `loadAuditConfig()` and during `validate_audit_config` (`phase: 'setup'`).
  - **Duplicate Object Keys (`audit-config-duplicate-key`)**: Duplicate property keys in object literals are strictly prohibited (`severity: 'error'`), reporting the exact line and column numbers of both original and duplicate declarations to prevent JavaScript/V8 silent memory overwrite.
  - **Duplicate Array Entries (`audit-config-duplicate-entry`)**: Duplicate elements in unique array sets (such as `ignoredDirs`, `bannedWords`, `allowedNumericPrefixes`, `knownValidAbstractPaths`) are strictly flagged with line and column numbers.
  - **Mandatory Explicit Enabled Flag (`audit-config-missing-enabled`)**: All declared toggleable subsystems in `.auditor/audit.config.ts` MUST explicitly declare `enabled: true` or `enabled: false` (`severity: 'error'`) to prevent silent drift or accidental omissions.
  - **Dynamic SQLite Migrations Directory Resolution**: `paths.migrationsDir` automatically defaults to `'database/migrations'` whenever `persistence.engine === 'sqlite'`, while preserving sovereign developer overrides.

### 26. Warning Ratchet & Baseline Governance (`ratchet`)

- Full audit (`npm run auditor` / `npm run auditor:full`) enforces **0 errors AND 0 new warnings** comparing fingerprints against `.auditor/audit-baseline.json`. Resolving existing warnings monotonically shrinks the baseline.
- Virgin repositories (no `HEAD`) and local repositories using default `origin/main` without an `origin` remote bootstrap cleanly via positional `init-baseline` (`npm run auditor init-baseline` or `auditor --init-baseline`) (`local-bootstrap`) until `origin/main` is published; configured `origin` remotes or explicit `productionRef` values that fail to resolve fail loudly.

### 27. Canonical DOX Hierarchy Governance (`validate_dox_integrity`)

- Every `AGENTS.md` MUST contain all 6 mandatory sections in order: `# Purpose` ➔ `## Ownership` ➔ `## Local Contracts` ➔ `## Work Guidance` ➔ `## Verification` ➔ `## Child DOX Index`.
- Source code files in governed directories MUST be indexed under `## Key Files`.

### 28. Test Execution Code Coverage Ratcheting (`validate_test_coverage`)

- V8/Istanbul coverage (`scratch/coverage/coverage-final.json`) evaluated against `config.testCoverage.threshold` (singular, default `80`). Untested files detected as shadow code.

### 29. Universal Dynamic Language Governance

- `config.documentation.language`: Governs repository documentation, Markdown files, DOX (`AGENTS.md`), code comments, commit messages, and release notes (default: `'en'`).
- `config.documentation.chatLanguage`: Governs conversational chat communication, `ask_question` dialogs, and AI brain artifacts (`walkthrough.md`, `task.md`, `implementation_plan.md`) (default: `'es'`). Never conflate the two.

### 30. Sub-Auditor & Extension Hygiene Governance (`validate_oxlint`)

- Enforces strict sub-auditor and extension hygiene rules inside `validate_oxlint` (`@francogp/domain-type` plugin) eradicating homebrew utilities, hardcoded configurations, and inefficient I/O: `auditor-manual-package-json` (`getPackageJson()`), `auditor-manual-vue-sfc-regex` (`parseVueSfc()`), `auditor-isolated-ts-ast` (`SharedAstContext`), `auditor-manual-path-normalization` (`normalizePosixPath` / `toPosixRelative`), `auditor-direct-console-call` (`BaseAuditor` / `UnifiedTheme`), `auditor-manual-comment-stripping` (`stripComments`), `auditor-manual-brace-counting` (`scanBalancedDelimiter`), `auditor-manual-cwe22-path-check` (`isPathInside`), `auditor-manual-dir-walk` (`collectFiles`), `auditor-manual-path-predicate` (`isTestPath`), `auditor-manual-timing` (`runSubAuditorSync`), `auditor-hardcoded-config`, `auditor-manual-step-logging`, `auditor-unmeasured-rule`, `auditor-redundant-rule-evaluated`, `auditor-third-party-tool-contract`, and `auditor-inefficient-file-scan` (`scanFilesSinglePass` + `WorkspaceFileCache`).

### 31. Grounded Fixability (`fixable: boolean`) & Safe-Commit Protocol

- A finding reports `fixable: true` ONLY when a programmatic automated fixer exists (`BaseAuditor.countFixableFindings()` / `computeFixableViolations()`).
- Manual `git commit`, `git tag`, or `git push` without running `/safe-commit` is strictly forbidden.
- Deep subsystem specifications (Dart Sass casing, mixin ordering, sentinels, by-file grouping, emoji selectors, AGENTS.md auto-repairs, Mermaid syntax): see [subsystem-rules-reference.md](./references/subsystem-rules-reference.md).

## 📂 Canonical Architecture, Templates & Host Extensions

- **Built-in Suites & Extensions**: Official suites are discovered dynamically across 6 families (`architecture/`, `domain_data/`, `performance/`, `security/`, `persistence/`, `documentation/`); host extensions reside in `scripts/auditors/` extending `BaseAuditor`. See [built-in-suites-catalog.md](./references/built-in-suites-catalog.md), [blueprints.md](./references/blueprints.md), [audit.config.enterprise.example.ts](./references/audit.config.enterprise.example.ts), and [audit.config.gaming.example.ts](./references/audit.config.gaming.example.ts).
- **Scaffolding Templates (`assets/templates/`)**: [`file_scan_auditor_template.ts`](./assets/templates/file_scan_auditor_template.ts), [`base_auditor_template.ts`](./assets/templates/base_auditor_template.ts), [`ast_auditor_template.ts`](./assets/templates/ast_auditor_template.ts), [`auditor_unit_test_template.test.ts`](./assets/templates/auditor_unit_test_template.test.ts), [`vite_plus_config_template.ts`](./assets/templates/vite_plus_config_template.ts), and [`vite_coverage_config_template.ts`](./assets/templates/vite_coverage_config_template.ts). See [sub-auditor-authoring-guide.md](./references/sub-auditor-authoring-guide.md) and [extension-helpers-guide.md](./references/extension-helpers-guide.md).

## 🧰 Provided Libraries, Subpath SDKs & Consumer Tooling Ecosystem

Beyond static analysis suites, `@francogp/auditor` ships **browser-safe runtime libraries, Vite+/Oxlint build plugins, typed in-memory registries, declarative Citty CLI harnesses, CWE-22 safe I/O helpers, Vitest conformance runners, and 35 CLI tools** ready to be consumed directly by host applications.

```mermaid
flowchart TD
    AUD["@francogp/auditor Consumer Ecosystem"]
    AUD --> L1["1. Browser-Safe Runtime Subpaths (@francogp/auditor/modals, /domain, /version)"]
    AUD --> L2["2. Build & Linter Plugins (vitePrecompressPlugin, /domain-type-plugin, Z_LAYERS)"]
    AUD --> L3["3. Node SDK & Registries (BaseAuditor, BaseEntityRegistry, cittyHarness, safePath, safeUtils, UnifiedTheme)"]
    AUD --> L4["4. CLI Gates & Dirac Refactor Engines (auditor, auditor-next, auditor-config, dupes, magic, motion, o1, types, domain, hygiene)"]
```

### Subpath Exports & Reuse Mandate

| Subpath / Export                         | Environment                        | Provided Capabilities                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| :--------------------------------------- | :--------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@francogp/auditor/modals`               | Browser, SSR, Node (Zero `node:*`) | `ModalStackManager` (`createModalStack`), customizable Z-layer scales (`resolveModalZLayers`, `CANONICAL_Z_LAYERS`), customizable motion presets & drivers (`DEFAULT_MODAL_MOTION_PRESETS`, `ModalAnimationController`, `createWaapiModalDriver`, `createGsapModalDriver`), structural CSS var helpers (`resolveModalCssVars`, `resolveModalStructuralStyles`, `resolveModalDomIds`), `ModalDomController`, `createBackdropPointerGuard`, and zero-polling `ModalSequenceQueue`. |
| `@francogp/auditor/domain`               | Browser, SSR, Node (Zero `node:*`) | `createDomainSet` (with `has(x: unknown): x is T` type guard) and `createDomainMap` for strict `/domain-type-first` collections.                                                                                                                                                                                                                                                                                                                                                 |
| `vitePrecompressPlugin`                  | Vite+ (`vite.plugins.ts`)          | Native `node:zlib` Brotli Q11 + Gzip L9 static precompression and Nginx/Apache/Caddy config scaffolding.                                                                                                                                                                                                                                                                                                                                                                         |
| `@francogp/auditor/domain-type-plugin`   | Vite+ / Oxlint                     | AST rules enforcing `/domain-type-first`, query pagination, and security guardrails.                                                                                                                                                                                                                                                                                                                                                                                             |
| `BaseEntityRegistry` & `cittyHarness`    | Node CLI / Backend                 | $O(1)$ lifecycle registries (`resetAllEntityRegistries`), `defineCommand`, `COMMON_CLI_ARGS`, `runNormalizedMain`, and `isMainModule`.                                                                                                                                                                                                                                                                                                                                           |
| `safePath`, `safeUtils` & `UnifiedTheme` | Node CLI / Extensions              | CWE-22 bounded `safeResolve`, `isPathContained`, `tryCatchSync`, `safeJsonParse`, 80-col `renderBoxTable`, and `runAuditorContractConformanceTests`.                                                                                                                                                                                                                                                                                                                             |

- **Mandatory Reuse Rule for AI Agents**: Never reinvent ad-hoc modal `z-index` stores, manual `Set<string>` casts, custom Brotli/Gzip Vite scripts, `process.argv` parsers, or manual directory walkers in consumer projects when `@francogp/auditor` already provides the canonical primitive.
- **Zero Hardcoding in `@francogp/auditor/modals`**: `CANONICAL_Z_LAYERS`, `DEFAULT_MODAL_MOTION_PRESETS`, and `resolveModalStructuralStyles` act strictly as **overridable defaults**. Host projects can inject their own `zLayers` dictionary, custom `baseZIndex` / `stepZIndex` / `ceilingZIndex`, per-modal `customZIndex` / `zIndexOffset`, custom `defaultMotion` or per-modal `motion` keyframes, and custom animation drivers (WAAPI, GSAP, or custom).

📘 **Complete SDK & Modal Stack Specifications**: See [provided-libraries-and-tools-guide.md](./references/provided-libraries-and-tools-guide.md) and [modal-stack-governance-guide.md](./references/modal-stack-governance-guide.md).

---

## 🚀 Host Installation, Updates & Governance

`@francogp/auditor` is consumed across host projects as a pinned GitHub npm package with an exact release tag (`github:francogp/auditor#vX.Y.Z`). Floating ranges (`#semver:*`) and branches (`#main`) are strictly prohibited because SemVer prerelease suffixes (`-build.TIMESTAMP`) cause `npm ci` to fail with `EUSAGE` in clean clones and CI/CD deployments.

- **Installation (`npm install -D github:francogp/auditor#vX.Y.Z --allow-git=all`)**: Pinned GitHub release tag (`--allow-git=all` needed on first npm 12+ install; bootstrap persists it in `.npmrc`).
- **Pre-Flight Auto-Bootstrap (`ensureProjectBootstrapped`)**: Runs on `auditor` / `npm run auditor` to scaffold `.auditor/audit.config.ts`, inject missing subsystems via AST, register Antigravity skills, and sync `.gitignore` + `.npmrc`.
- **Minimum Library Versions (`auditor-dependencies`, `validate_cli_contracts`)**: Enforces `peerDependencies` floors dynamically via `getAuditorMinimumVersions()` (including `"citty": "^0.2.2"` in `devDependencies`) without altering `package.json#overrides` (`dependency-conflicting-override`). Always diagnose via `npm run auditor:dependencies` (never ad-hoc `node -e` or `npm view`).
- **Updates (`npm run auditor:update [targetVersion]`)**: Installs pinned upstream tags, updates `package-lock.json`, syncs skills/scripts, and runs `auditor fix`. Never edit `package.json`, `package-lock.json`, or `auditorVersion` manually in consumer repos; use `npm run auditor:version` for read-only checks and [update-discovery-guide.md](./references/update-discovery-guide.md) for `"busca actualizaciones"`.
- **Vite+/Oxlint Plugins & Health**: SSoT defaults (`vitest`, `node`, `promise`, `unicorn`, `typescript`, `vue`, `import`, `jsx-a11y`) and `fallow.health` (`maxCognitive: 20`, `maxCyclomatic: 25`) sync via AST (`cleanLegacyConfigFiles` deletes legacy configs only after `vite.config.ts` is verified).
- **Deployment Builds (`AUDITOR_ENV=production` / `CI=true`)**: `npm run build:deploy` skips Candle similarity and coverage checks, emitting the top 10 errors (`DEPLOY_TOP_ERRORS_LIMIT = 10`). Never run `build:deploy` locally in consumer apps.

📘 **Detailed Governance Guide**: See [host-package-governance.md](./references/host-package-governance.md).

---

## 🎯 Remote Project Execution & Cross-Repository Testing (`--project` / `-p`)

Test new suites, fixes, and analyzers against local host applications without intermediate commits:

```bash
npm run auditor project="../my-app"
npm run auditor:lint project="../my-app"
npm run auditor:fix project="../my-app"
npm run auditor:findings project="../my-app"
```

📘 **Detailed Architecture & CLI Guide**: See [cross-repo-testing-guide.md](./references/cross-repo-testing-guide.md).

---

## 🛡️ Testing & Conformance Verification

Every sub-auditor, AST rule, CLI flag, and host extension MUST follow **RED-GREEN First** (even for new features and rules, not only reactive bug fixes) and adhere to the **5-Point Conformance Contract**:

1. Instantiation & Metadata verification (`validateAuditorConstruction(auditor)`).
2. Clean Workspace / Negative Verification (`errors === 0`, `status === 'passed'`).
3. Violation Detection (`errors > 0`, `status === 'failed'`).
4. Warning Verification (where warnings are declared).
5. 100% of declared rule IDs tested.

- **Real End-to-End Runtime Canaries Mandatory**: Every injected Oxlint/AST rule, CLI/permission flag, or diagnostic path MUST have an automated **real runtime canary** executing the actual tool (`vp lint`, `vp fmt`, real `node --permission` subprocess) against fixtures on disk. In-memory AST mocks or unit stubs alone are strictly insufficient.
- **Hermetic Isolation**: Use `testScanFile` + `finishAudit()` for snippets, or a temporary sandbox directory (`os.tmpdir()` / `projectRoot`). Live repository scanning in unit tests is strictly prohibited.

📘 **Comprehensive Testing Guide**: See [auditor-testing-guide.md](./references/auditor-testing-guide.md).

---

## 🔍 Interactive Findings Reporter (`report_findings.ts`) & CLI Tools

- `npm run auditor:next`: Focus immediately on the most critical unresolved remediation phase (`setup` -> `prune` -> `dedup` -> `contracts` -> `behavior` -> `hygiene` -> `polish`), hiding and postponing findings from downstream phases.
- `npm run auditor:help`: Interactive catalog of commands, general options, and specialized tools.
- `npm run auditor:guide <ruleId>`: Direct inspection of step-by-step diagnostic and remediation manuals.
- `npm run auditor:findings`: Multi-dimensional findings reporter (`rule=<id>`, `file=<a,b>`, `flat`, `search=...`, `phase=next`).
- `npm run auditor:rules` / `npm run auditor:by-rule`: Consolidated Box-Drawing breakdown of violations sorted by `ruleId` with `TOTAL CONSOLIDADO`.
- `npm run auditor:errors` / `npm run auditor:warnings` / `npm run auditor:summary`: Severity presets.
- `npm run auditor:by-file`: Hierarchical Box-Drawing tree inspection of findings grouped by file and line.
- `npm run auditor:test-coverage`: Test execution code coverage analysis, directory aggregates, and uncovered line ranges.
- `npm run auditor:complexity`: Code complexity hotspots and Fallow refactoring targets.
- `npm run auditor:similar`: Semantic and structural clone detection using Fallow ML vector embeddings.
- `npm run auditor:review`: Graph-grounded architectural review brief for changed code.
- `npm run auditor:mutation` (or `npm run auditor:fallow mutation`): Opt-in test mutation analysis (`--plan` safe preview by default, `tasks`, `inspect mutant=<id>`, `recheck`, `run base=<ref>`). Never auto-run mutants inside `auditor:lint` or `auditor`; delegate test-strengthening loops to `/fallow-mutation`. See [fallow-mutation-guide.md](./references/fallow-mutation-guide.md).
- `npm run auditor:config`: Interactive configuration hardening advisor (`auditor-config`) comparing `.auditor/audit.config.ts` against canonical defaults and subauditor contracts under the Unidirectional Config Ratchet principle. Supports `human`, `diff`, `apply`, `subsystem=<name>`, `json`.
- **Mandatory `latest_audit.json` Analysis via Official Auditor Tools**: Whenever analyzing, querying, or inspecting `scratch/audits/latest_audit.json` or `latest_audit.json`, AI agents and developers MUST activate `/auditor` and MUST use the canonical inspection suite designed to consume `latest_audit.json` (`npm run auditor:next`, `npm run auditor:findings` with `rule=<id>`, `file=<path>`, `flat`, `search=<term>`, `npm run auditor:rules` / `npm run auditor:by-rule`, `npm run auditor:by-file`, `npm run auditor:errors`, `npm run auditor:warnings`, `npm run auditor:summary`, `npm run auditor:guide <ruleId>`). Reading raw JSON directly, running manual shell greps, or creating ad-hoc parsing scripts (`scratch/analyze_*.ts`, `node -e`) to inspect `latest_audit.json` is STRICTLY PROHIBITED.
- **Mandatory Official Tools Priority & Zero Premature Scratch Scripts**: Developers and AI agents MUST ALWAYS prioritize and use the official CLI tools provided by the framework (`npm run auditor:next`, `npm run auditor:findings`, `npm run auditor:rules`, `npm run auditor:by-rule`, `npm run auditor:by-file`, `npm run auditor:dupes`, `npm run auditor:magic`, `npm run auditor:motion`, `npm run auditor:o1`, `npm run auditor:types`, `npm run auditor:domain`, `npm run auditor:dependencies`, `npm run auditor:config`, `npm run auditor:version`, `auditor guide <ruleId>`, `vp check`) before attempting manual inspection or writing code. Creating ad-hoc scripts in `scratch/` or running `node -e` one-liners for tasks already covered by official tools is **STRICTLY PROHIBITED**. Temporary scratch scripts are permitted ONLY as an exceptional last resort when no official tool exists for the specific diagnostic or verification task.
- **Windows PowerShell Execution Hygiene & Fast-Fail Order (`fmt ⊂ auditor:lint ⊂ auditor ⊂ auditor:full ⊂ build`)**: Execute ONE command per turn in `run_command`. Never use unconditional `;` (which runs subsequent commands even after failure) or `&&` in Windows PowerShell 5.1; if conditional chaining is needed, use `; if ($LASTEXITCODE -eq 0) { ... }`. Never chain `auditor:fix` with `fmt`, `fmt` with `auditor:lint`/`auditor`/`build`, `auditor:lint`/`auditor` with `build`, or `npm test` with `test:coverage`. After fixing a single failing suite, verify `npm run auditor task=<suiteId>` or `npm run auditor:lint` first before running `npm run build`.
- **Dependency Immutability & Zero Reverse Engineering Mandate**: AI agents and developers are STRICTLY AND CATEGORICALLY PROHIBITED from modifying, editing, patching, or creating files inside `node_modules/` under ANY circumstances, and from using search tools (`Select-String`, `grep`, `Get-ChildItem`) or reading internal source files in `node_modules/@francogp/auditor/` to figure out rules, configs, or commands. All commands and rules are 100% documented and queryable via `npm run auditor:help`, `npm run auditor:guide <ruleId>`, `npm run auditor info <suiteId>`, and `npm run auditor:<tool> help`. Reverse-engineering dependency internals is a critical anti-pattern. If a tool exhibits a bug, report it upstream or update via `npm run auditor:update`, NEVER tamper with or disassemble `node_modules/`.
- **Npm Arguments Passing Rule (Citty Positional Normalization) & Prohibition of NPX**: Because `npm run` forwards all non-dash tokens directly to the script and `cittyHarness.ts` (`normalizeCliArgv`) automatically normalizes positional subcommands (`discover`, `inspect`, `apply`, `guide`, `info`, `help`), `key=value` pairs (`suite=<id>`, `project=<path>`, `rule=<id>`, `file=<path>`), and bare Citty booleans (`worktree`, `human`, `json`, `diff`, `apply`, `flat`, `run`, `check`), pass them cleanly **WITHOUT `--`** (e.g. `npm run auditor:types help`, `npm run auditor:guide <ruleId>`, `npm run auditor suite=<suiteId>`, `npm run auditor:motion apply scratch/motion-plan.json worktree`, `npm run auditor:types project=<path>`), or invoke the binary directly (`auditor-motion help`). Reserve `--` strictly for dashed `--flags`; NEVER pass `--help` via npm (npm traps `--help` even after `--`) and NEVER invoke `npx`.
- **BaseRefactorEngine Canonical Inheritance & Configuration Parity**: All refactor CLI tools inherit from `BaseRefactorEngine`, enforcing 1:1 parity with audit configurations via `getScannableFiles()`, respecting `codeRoots`, `dataRoots`, `includeTestsInCodeAudit`, global ignore patterns, and tool-specific exclusions.
- **Non-blocking Partial Inspection**: Inspecting partial audit runs (`latest_audit.json` from a single suite) renders immediately without requiring full audit reruns.

### Canonical Configuration Advisor Protocol (`auditor:config` & Config Ratchet)

The configuration advisor (`auditor-config` / `npm run auditor:config`) compares `.auditor/audit.config.ts` against canonical defaults discovered via `discoverAuditors()`.

- **Config Ratchet & `RELAX-<8hex>`**: Stricter settings are preserved under `🛡️ PREEXISTING STRICT RULES`; never recommend relaxing them. If `auditor:config apply` adds taxonomy paths that trigger `audit-config-ratchet-relaxation` (`RELAX-<8hex>`), never revert them—ask the user to confirm the `RELAX-<8hex>` code.
- **Invocations**: `npm run auditor:config` (`human`, `diff`, `apply`, `subsystem=<name>`). Run `diff` first and obtain confirmation before `apply`. See [config-advisor-guide.md](./references/config-advisor-guide.md) and [cli-reporters-guide.md](./references/cli-reporters-guide.md).

---

## 🛠️ Setup, Update & Playwright E2E Governance

- **Root lifecycle scripts** (`setup-linux.sh`, `setup-windows.ps1`, `update-linux.sh`, `update-windows.ps1`) belong to `@francogp/auditor` and must be updated upstream via `syncEnvScripts`. See [setup-extension-guide.md](./references/setup-extension-guide.md).
- **Playwright E2E (`validate_playwright_config`, `playwright-browser-missing`)**: if Chromium is missing, run `npm run auditor:fix` or `npm exec -- playwright install chromium` (never `npx`). Use `/playwright-cli` (`npm exec -- playwright-cli open <url>`, `snapshot`, `console`, `requests`) or `<e2eRoot>/reproduce_<slug>.spec.ts`. See [playwright-e2e-guide.md](./references/playwright-e2e-guide.md).
- **Mutation Testing (`auditor:mutation` / `auditor:fallow:mutation`)**: injected into `package.json` only when `fallow.enabled !== false && fallow.mutation.enabled !== false`. See [fallow-mutation-guide.md](./references/fallow-mutation-guide.md).

## 🌐 Modern Web Guidance Pillar (`/modern-web-guidance`)

- **Automated Legacy Suite & Web Pillar**: `validate_modern_web_guidance` (`npm run auditor:modern-web-guidance`) runs automatically in `auditor` / `auditor:full` when web roots (or `index.html`) exist, filtering `legacy-scan --json` to Baseline `Widely available` rules. Treat `/modern-web-guidance` as mandatory for HTML/CSS/Vue/JS; if `modern-web-guidance-plugin` is missing or disabled, surface it via `search_marketplace` or guide the user to enable it in **Plugins Manager**.
- **Active Audit & Advice Execution**: Whenever auditing web code or giving improvement advice (`auditor:config`, `auditor:motion`, `auditor:magic`), run its internal CLI tools via `npm exec --yes -- modern-web-guidance@latest` (never `npx`): `search`, `retrieve`, `list`, and `legacy-scan <path> --json` (verifying `keepWhen`/`dropWhen`). See [modern-web-guidance-guide.md](./references/modern-web-guidance-guide.md).

---

## ⚖️ CI Quality Gates vs. Interactive Refactor Engines

The framework strictly partitions verification into **blocking CI Quality Gates** (`npm run auditor` / `auditor:lint`) and **elective Interactive Refactor Engines** (`npm run auditor:<tool>`, proposals via `worktree`; see diagram and templates in [quality-gates-vs-refactor-engines.md](./references/quality-gates-vs-refactor-engines.md) and the full end-to-end flow in [recommended-workflow-guide.md](./references/recommended-workflow-guide.md)):

1. **The Green CI vs. Candidates Paradox**: `npm run auditor` **NEVER** runs interactive refactor tools (`auditor:magic`, `auditor:hygiene`, `auditor:dupes`, `auditor:o1`, `auditor:types`, `auditor:domain`, `auditor:motion`). If CI reports 0 errors, the repository is 100% healthy. Finding candidates in `discover` reflects elective modernization opportunities, NOT broken code.
2. **Reaction Protocol for Errors (CI Quality Gates)**:
   - Run `npm run auditor:next` to isolate the active strategic phase (`setup` -> `polish`).
   - Consult `npm run auditor:guide <ruleId>` for the canonical solution.
   - Run `npm run auditor:fix` first for auto-fixable rules.
   - **Windows Unsigned Native Binary Block / Smart App Control (`Cannot find native binding` / `An Application Control policy has blocked this file`)**: If Windows blocks an unsigned `.node` addon (such as `oxlint.win32-x64-msvc.node` or `vite-plus.win32-x64-msvc.node`), run `.\setup-windows.ps1` (`Unblock-File` + Windows Defender `node_modules` exclusion) and **reboot Windows first** to rule out Defender/MotW false positives. If Windows 11 Smart App Control (SAC) continues blocking unsigned `.node` files after reboot, **explicitly notify the user** (in `config.documentation.chatLanguage`) that the affected commands (`npm test`, `npm run auditor:lint`, `npm run fmt`, `npm run build`) will run temporarily inside the compliant Linux Docker container (`auditor-node26:local`, strictly matching `package.json#engines`) **until the library maintainers digitally sign their Windows `.node` binaries** (`https://github.com/oxc-project/oxc/issues/27486`), following [windows-smart-app-control-docker-guide.md](./references/windows-smart-app-control-docker-guide.md).
   - Formulate a **Correction Plan** for manual fixes; verify with `npm run auditor suite=<id>` during iteration, then finish with ONE `npm run auditor` gate.
3. **Reaction Protocol for Improvements (Refactor Engines)**:
   - Verify green CI baseline (`npm run auditor`) before touching anything; for broad project improvement requests, follow [`references/improvement-discovery-guide.md`](./references/improvement-discovery-guide.md).
   - Run `npm run auditor:<tool> discover` and `npm run auditor:<tool> inspect <file>` for Dirac micro-context (98%+ token savings), formulate an **Improvement Plan**, and apply safely via `npm run auditor:<tool> apply <plan.json> worktree`.
4. **The 2 Advisory Tools & 7 Interactive Refactor Engines** (full details in [quality-gates-vs-refactor-engines.md](./references/quality-gates-vs-refactor-engines.md) and the References Index below):
   - **Advisory Tools**: `auditor:config` (hardening advisor), `auditor:dependencies` (version floors).
   - **Refactor Engines**: `auditor:magic` (SCSS/Vue tokens), `auditor:hygiene` (visibility/globals), `auditor:dupes` (clones), `auditor:o1` (Sets/Maps/`structuredClone`), `auditor:types` (return types/guards), `auditor:domain` (frozen catalogs/Brands), `auditor:motion` (GSAP `delayedCall`/GPU transforms).

🐘 **Supabase Delegation**: Delegate SQL/RLS/Postgres authoring & tuning to `/supabase` and `/supabase-postgres-best-practices`; `validate_docker_config` enforces `SUPABASE_DOCKER_SCHEMA_VERSION` (`docker-supabase-schema-outdated`) in `phase: 'setup'`. See [supabase-docker-guide.md](./references/supabase-docker-guide.md).

---

## 🚀 Improvement Suggestions Protocol

For broad project improvement requests (`"sugerencias de mejoras"`, `"qué mejoras recomiendas"`, `"oportunidades de mejora"`, `"mejoras para el proyecto"`, `"improvement suggestions"`):

1. **Mandatory Protocol & Task Ledger**: Immediately read [`references/improvement-discovery-guide.md`](./references/improvement-discovery-guide.md) and instantiate `task.md` from [`references/improvement-discovery-task-template.md`](./references/improvement-discovery-task-template.md) (`Status: IN_PROGRESS`). Never grep `node_modules/@francogp/auditor/`.
2. **Context Gates & Baseline Invariant**: Classify `AUDITOR_REPO`/`CONSUMER_PROJECT`, `WEB_PROJECT`/`NON_WEB_PROJECT` (resolving `<webRoot>` from `paths.*`), and `SECURITY_SURFACE`. Run `npm run auditor` first (halt electives if `phase: 'setup'` fails), then `auditor:config`, `auditor:dependencies`, and targeted `auditor:<tool> discover`.
3. **Web & Security Pillars**: Run `/modern-web-guidance` (`legacy-scan` + `search`/`retrieve` with `--offline` fallback) strictly on `WEB_PROJECT` (`SKIPPED` otherwise), and run `/security-review` + `/security-and-hardening` (reusing `validate_dependency_vulnerabilities` before `npm audit --json`). Pause before applying edits to unify `Ask First` & SSoT Sovereignty confirmations.
4. **Clean Chat Presentation**: Internal phase numbering (`Phase 0..5`) is strictly for `task.md` tracking — **NEVER** expose phase numbers (e.g., `"Phase 4"`, `"Phase 5"`) in user-facing chat messages; use natural headings localized to `config.documentation.chatLanguage` (e.g., `"Next Step"` or `"Confirmation"`).

## 🔄 Update Discovery Protocol ("hay actualizaciones" / "busca actualizaciones")

For any update-discovery request (`"hay actualizaciones"`, `"actualizaciones"`, `"busca actualizaciones"`, `"buscar actualizaciones"`, `"revisar actualizaciones"`, `"check for updates"`, `"changelogs"`, including typos or compound prompts like `"busca actualizaciones y corregí errores nuevos"`):

1. **All-Surfaces-By-Default & Task Ledger**: Unless the user explicitly narrows scope (`"solo librerías"`, `"solo skills"`), ALWAYS audit ALL surfaces—npm libraries (`npm outdated --json` + `auditor:dependencies`), `@francogp/auditor` (`auditor:update check` in consumers), skills (`npm exec --yes -- skills check` + `/find-skills` + `.agents/skills/`), and configured runtimes/Docker (Node.js, Supabase)—NEVER return a libraries-only report without the Skills Status Table. Read [`references/update-discovery-guide.md`](./references/update-discovery-guide.md) and instantiate `task.md` from [`references/update-discovery-task-template.md`](./references/update-discovery-task-template.md) (`Status: IN_PROGRESS`); NEVER grep `node_modules/@francogp/auditor/`.
2. **Compound Prompts & Approval Gate**: Even when fixing audit errors in the same prompt, NEVER skip discovery steps, NEVER use `node -e` to read `package.json`, and NEVER mutate `package.json` / `package-lock.json` before user approval (follow the Clean Chat Presentation rule above).
3. **Required Output & Guardrails**: Include `/find-skills` + `skills check` (marking skills covered by `/auditor` as `REDUNDANT`, and reporting local skills state in consumers), **Pending Libraries & Changelogs** with real **Changelog Summary** entries (marking `AUDITOR_MAXIMUM_VERSIONS` / `vite-plus`-pinned packages as `HOLD / PINNED`), and **Required Project Changes**.

## 🚫 Zero-Hardcoding Mandate for AST Rules & Linter Plugins

1. **AST Rules Are Pure Visitors**: Oxlint rules/AST plugins inspect syntax trees and semantic patterns (`defineStore`, `createApp`), NEVER directory names (`/tests/`, `/cli/`). Scoping belongs strictly to `paths.*` in `.auditor/audit.config.ts`.
2. **Zero In-Rule Path Filtering**: Never add `fname.includes(...)` inside rules; register rules in `DYNAMIC_TEST_OFF_RULES` / `DYNAMIC_SCRIPT_OFF_RULES` (`auditConfigDefaults.ts`) so `npm run auditor:fix` projects overrides dynamically. `getRuleContextFilename` is restricted to extensions (`.vue`, `.ts`, `.js`). See [path-taxonomy-and-overrides-guide.md](./references/path-taxonomy-and-overrides-guide.md).

---

## 📚 References & Host Integration Blueprints Index

| Reference Guide                                                                                                                                                                      | Description                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`references/architecture-contracts-catalog.md`](./references/architecture-contracts-catalog.md)                                                                                     | Detailed subsystem, setup, AST, CLI, Fallow, and DOX contracts modularized from root `AGENTS.md`.                                                                                                            |
| [`references/provided-libraries-and-tools-guide.md`](./references/provided-libraries-and-tools-guide.md)                                                                             | Complete catalog, architecture diagrams, and usage recipes for all runtime libraries, subpath SDKs, plugins, and CLIs.                                                                                       |
| [`references/modal-stack-governance-guide.md`](./references/modal-stack-governance-guide.md)                                                                                         | Guide for `@francogp/auditor/modals`: LIFO modal stack, custom Z-layer scales, custom motion drivers, and queues.                                                                                            |
| [`references/supabase-docker-guide.md`](./references/supabase-docker-guide.md)                                                                                                       | Guide for `@francogp/auditor/supabase` & `auditor-supabase`: Upstream-First Docker stacks (`remote`, `localFull`, `lite`), `SUPABASE_DOCKER_SCHEMA_VERSION`, multi-server `.env` contract, and `upgrade-pg`. |
| [`references/update-discovery-guide.md`](./references/update-discovery-guide.md)                                                                                                     | `"busca actualizaciones"` workflow: `/find-skills`, pending-libraries + changelog-summary table, host vs auditor scoping, and required changes list.                                                         |
| [`references/update-discovery-task-template.md`](./references/update-discovery-task-template.md)                                                                                     | Standardized `task.md` checklist template for deterministic `"busca actualizaciones"` execution.                                                                                                             |
| [`references/improvement-discovery-guide.md`](./references/improvement-discovery-guide.md)                                                                                           | `"sugerencias de mejoras"` orchestrator: CI baseline, advisors, targeted refactors, conditional `/modern-web-guidance`, `/security-review`, and `/security-and-hardening`.                                   |
| [`references/improvement-discovery-task-template.md`](./references/improvement-discovery-task-template.md)                                                                           | Standardized `task.md` checklist template for deterministic `"sugerencias de mejoras"` execution.                                                                                                            |
| [`references/quality-gates-vs-refactor-engines.md`](./references/quality-gates-vs-refactor-engines.md)                                                                               | Architectural dichotomy, paradox guide, reaction protocols, and plan blueprints.                                                                                                                             |
| [`references/config-advisor-guide.md`](./references/config-advisor-guide.md)                                                                                                         | Guide for interactive configuration hardening and Unidirectional Config Ratchet.                                                                                                                             |
| [`references/zero-ignore-type-remediation.md`](./references/zero-ignore-type-remediation.md)                                                                                         | Guide for zero escape hatches (// *-ok:) via canonical semantic types & ratchet.                                                                                                                             |
| [`references/types-refactoring-guide.md`](./references/types-refactoring-guide.md)                                                                                                   | Guide for automated type assertion, double cast, and return type refactoring.                                                                                                                                |
| [`references/hygiene-refactoring-guide.md`](./references/hygiene-refactoring-guide.md)                                                                                               | Guide for member accessibility, globalThis, and void expression refactoring.                                                                                                                                 |
| [`references/domain-refactoring-guide.md`](./references/domain-refactoring-guide.md)                                                                                                 | Guide for automated domain catalogs, naked strings, and branded ID refactoring.                                                                                                                              |
| [`references/magic-numbers-refactoring-guide.md`](./references/magic-numbers-refactoring-guide.md)                                                                                   | Guide for magic numbers, Super-Dirac clustering, and token governance.                                                                                                                                       |
| [`references/duplicate-refactoring-guide.md`](./references/duplicate-refactoring-guide.md)                                                                                           | Guide for automated clone refactoring, Dirac micro-context, and safe worktrees.                                                                                                                              |
| [`references/motion-refactoring-guide.md`](./references/motion-refactoring-guide.md)                                                                                                 | Guide for automated UI animation refactoring, GPU transforms, and timer migration.                                                                                                                           |
| [`references/o1-data-structures-guide.md`](./references/o1-data-structures-guide.md)                                                                                                 | Guide for algorithmic O(1) refactoring, Set hoists, and structuredClone modernization.                                                                                                                       |
| [`references/error-triage-guide.md`](./references/error-triage-guide.md)                                                                                                             | Master catalog of error triage and remediation workflows, root causes, and `auditor guide` usage.                                                                                                            |
| [`references/remediation-order-guide.md`](./references/remediation-order-guide.md)                                                                                                   | Deterministic 7-phase remediation hierarchy (`auditor:next`) from Setup through Polish.                                                                                                                      |
| [`references/sub-auditor-authoring-guide.md`](./references/sub-auditor-authoring-guide.md)                                                                                           | Complete sub-auditor authoring guide with boilerplate implementations.                                                                                                                                       |
| [`references/extension-helpers-guide.md`](./references/extension-helpers-guide.md)                                                                                                   | Standard framework helpers, base methods, and migration guide for host extensions.                                                                                                                           |
| [`references/subsystem-rules-reference.md`](./references/subsystem-rules-reference.md)                                                                                               | Detailed technical specifications for Dart Sass casing, sentinels, by-file grouping, and more.                                                                                                               |
| [`references/path-taxonomy-and-overrides-guide.md`](./references/path-taxonomy-and-overrides-guide.md)                                                                               | Sovereign `paths.*` taxonomy, dynamic linter override projection, and zero-hardcoding rules.                                                                                                                 |
| [`references/blueprints.md`](./references/blueprints.md)                                                                                                                             | Configuration blueprints overview and active subsystem settings.                                                                                                                                             |
| [`references/cross-repo-testing-guide.md`](./references/cross-repo-testing-guide.md)                                                                                                 | Cross-repository testing guide for `--project` / `-p` CLI execution.                                                                                                                                         |
| [`references/auditor-testing-guide.md`](./references/auditor-testing-guide.md)                                                                                                       | Conformance testing contract and hermetic unit testing patterns.                                                                                                                                             |
| [`references/host-package-governance.md`](./references/host-package-governance.md)                                                                                                   | Host installation, GitHub npm updates, CI reproducibility, and binary inheritance.                                                                                                                           |
| [`references/cli-reporters-guide.md`](./references/cli-reporters-guide.md)                                                                                                           | Reference manual for interactive findings reporting and CLI diagnostic options.                                                                                                                              |
| [`references/test-coverage-guide.md`](./references/test-coverage-guide.md)                                                                                                           | Test execution code coverage analysis, Istanbul/V8 JSON parsing, and CI gating.                                                                                                                              |
| [`references/setup-extension-guide.md`](./references/setup-extension-guide.md)                                                                                                       | Environment setup script architecture and extension plugins for Linux and Windows.                                                                                                                           |
| [`references/windows-smart-app-control-docker-guide.md`](./references/windows-smart-app-control-docker-guide.md)                                                                     | Linux Docker fallback (`node:26-bookworm` + isolated `node_modules` volume) when Windows Smart App Control blocks unsigned `.node` binaries.                                                                 |
| [`references/audit.config.enterprise.example.ts`](./references/audit.config.enterprise.example.ts) / [`audit.config.gaming.example.ts`](./references/audit.config.gaming.example.ts) | Reference configs for Enterprise (Supabase, strict types) and Gaming (hybrid persistence, Web Workers).                                                                                                      |
| [`references/extensions/`](./references/extensions/) / [`plugins/`](./references/plugins/)                                                                                           | Reference blueprints for host extension plugins and Docker/SSL setup plugins.                                                                                                                                |
