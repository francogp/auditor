# Node.js 26.x LTS (`v26.14.0`) Modernization & Governance in `@francogp/auditor`

- **Author:** Franco Gastón Pellegrini
- **Status:** Implemented
- **Date:** 2026-12-02

---

## Overview

`@francogp/auditor` currently enforces a Node.js `>=26.14.0` ('Lithium' LTS) engine floor, but its runtime internals, AST lint rules, dependency checks, and skill references still reflect the `v26.0.0` feature baseline. This design brings `@francogp/auditor` up to parity with the prioritized stable, default-enabled features introduced between Node.js `v26.1.0` and `v26.14.0`—updating both the auditor's own execution engine and the static rules, dependency checks, and guides that verify modern Node.js usage across consumer repositories.

## The Problem

While `package.json` and `.node-version` have been bumped to `26.14.0`, static analysis and runtime governance remain anchored at `v26.0.0`:

1. **Outdated Subprocess & Permission Internals**:
   - `src/core/streamingRunner.ts` tracks child-process timeouts with a manual `let timedOut = false` flag and `setTimeout` instead of passing `timeout` natively to `spawn()` and reading `child.timedOut` (`v26.14.0`). Meanwhile, `src/cli/auditTaskFactory.ts` does not pass `--process-timeout=N` (`v26.11.0`) as an outer runtime safeguard for hung child suites.
   - `src/core/permissionGuard.ts` retains all startup permissions for the entire process lifetime instead of calling `permission.drop()` (`v26.3.0`) in read-only CLI entrypoints, and `src/cli/auditTaskFactory.ts` grants `--allow-fs-write=*` to read-only non-fix suites at spawn time.
   - `src/suites/architecture/validate_package_scripts.ts`, `src/core/permissionGuard.ts`, and `src/cli/*.ts` shebangs still inject `--experimental-strip-types` even though native TypeScript type-stripping is stable and enabled by default in `v26.14.0`.
2. **Unchecked Security & Runtime Surfaces (`v26.9.0`–`v26.14.0`)**:
   - `node:ffi` became enabled by default in `v26.9.0` without an explicit flag. Consumer code importing `node:ffi` can cause native memory corruption or process crashes unless `validate_oxlint` restricts unapproved static and dynamic imports.
   - Application and script code creating temporary files via `os.tmpdir()` combined with `Date.now()` or `Math.random()` introduces TOCTOU race conditions now that `fs.mkstemp()` (`v26.14.0`) provides atomic temporary file creation.
3. **Redundant Dependencies, Homebrew Parsing & Legacy Patterns**:
   - Consumer projects install external packages (`better-sqlite3`, `sqlite3`, `lodash.debounce`, `lodash.throttle`, `uuidv7`, `adm-zip`, `yauzl`, `fast-crc32c`, `@node-rs/crc32`, `pkcs12`) when Node.js (`v26.14.0`) provides `node:sqlite`, `util.debounce()`, `util.throttle()` (`v26.10.0`), `crypto.randomUUIDv7()` (`v26.1.0`), `zlib.ZipFile`/`ZipEntry`/`ZipBuffer` (`v26.8.0`), `zlib.crc32c` (`v26.14.0`), and `crypto.parsePKCS12()` (`v26.10.0`).
   - Throwing `new MIMEType(...)` wrappers remain unflagged despite non-throwing `util.MIMEType.parse()` (`v26.8.0`), and `fs.Stats` `Date` property reads (`.mtime`, `.ctime`, `.atime`, `.birthtime`) are not flagged by `validate_oxlint` despite `Temporal.Instant` equivalents (`v26.2.0`).
   - Legacy `node:domain` imports (superseded by `AsyncLocalStorage`), `util.TextEncoder`/`util.TextDecoder` imports (superseded by standard globals), `module.register()` deprecations (`v26.0.0`), and `util.markPromiseAsHandled()` (`v26.10.0`) lack explicit lint alignment.
4. **Outdated `node:sqlite` Usage & Documentation**:
   - In `v26.11.0` (PR #65988), `node:sqlite` (Stability 1 Release Candidate in `v26.14.0`) renamed `DatabaseSync` to `Database` and `StatementSync` to `Statement`, keeping the `*Sync` names as doc-deprecated aliases. Neither `validate_oxlint` nor `.agents/skills/database-migrations/` enforces the new names, `Statement.prototype[Symbol.dispose]()` (`v26.8.0`), or automatic `undefined` → `NULL` binding (`v26.10.0`).

## Goals

- **Harden Auditor Engine Internals**: Adopt native `spawn({ timeout })` + `child.timedOut` (`v26.14.0`) in `src/core/streamingRunner.ts`, staggered `--process-timeout=N` (`v26.11.0`) in `src/cli/auditTaskFactory.ts`, `permission.drop()` (`v26.3.0`) in read-only CLI entrypoints (`src/cli/report_findings.ts`, `src/cli/report_dependencies.ts`), spawn-time permission narrowing for read-only suites, and removal of redundant `--experimental-strip-types` flags in `DEFAULT_PERMISSIONS`, `auditTaskFactory.ts`, `package.json` scripts, and `src/cli/*.ts` shebangs.
- **Enforce Modern `node:sqlite` Across Code & Skills**: Add an AST rule in `validate_oxlint` (`domainTypeOxlintPlugin.ts`) flagging doc-deprecated `DatabaseSync`/`StatementSync` usage in favor of `Database`/`Statement` and `using` disposal (`Statement.prototype[Symbol.dispose]()`), flag redundant `better-sqlite3`/`sqlite3` dependencies in `validate_dependency_minimums.ts`, and update `.agents/skills/database-migrations/` (including `examples/in-memory-step-test.ts`).
- **Enforce Modern Node.js (`v26.14.0`) Security & Hygiene via Oxlint**: Add pure AST rules in `src/core/domainTypeOxlintPlugin.ts` (`no-unrestricted-ffi`, `no-insecure-temp-file` recommending `fs.mkstemp()`, `no-deprecated-node-apis` for `module.register()`, `prefer-temporal-fs-stats`, `prefer-native-http-mime-validation` for `try { new MIMEType(...) }`, and `no-silent-promise-catch` remediation mention of `util.markPromiseAsHandled()`), plus native Oxlint `no-restricted-imports` bans for `node:domain` and `util.TextEncoder`/`TextDecoder`.
- **Detect Redundant External Dependencies**: Extend `auditorMinimums.ts`, `validate_dependency_minimums.ts`, and `report_dependencies.ts` to flag external packages (`better-sqlite3`, `sqlite3`, `lodash.debounce`, `lodash.throttle`, `uuidv7`, `adm-zip`, `yauzl`, `fast-crc32c`, `@node-rs/crc32`, `pkcs12`) superseded by stable Node.js (`v26.14.0`) built-ins (`node:sqlite`, `util.debounce`/`throttle`, `crypto.randomUUIDv7`, `zlib.ZipFile`/`crc32c`, `crypto.parsePKCS12`).
- **Update Standards & Skills**: Document the selected stable `v26.1.0`–`v26.14.0` standard library APIs (`Buffer.stringLength`/`isLatin1`, `blob.textStream`, `fs.openAsBlobSync`, `stream.compose`, `TracingChannel`, `process.ref`/`unref`, `perf_hooks` Histogram stats, `fs.mkstemp`, `util.debounce`/`throttle`, `http.isValidHeader*`, `util.MIMEType.parse`) in `.agents/skills/architecture/references/native-nodejs-standard-library.md`.
- **Synchronize Living Tracker**: Update `docs/nodejs-changelog-tracker.md` statuses to `Implemented` or `Deferred / YAGNI` for all `v26.1.0`–`v26.14.0` entries as work lands.

## Non-Goals

- **No Experimental APIs**: Exclude `node:vfs`, `node:bench`, `DTLS`, `Perfetto`, `--experimental-import-text`, `--experimental-strip-private-modules`, and any API requiring `--experimental-*` flags in `v26.14.0`.
- **No Banned APIs**: Exclude `node:test` enhancements (`vitest/no-import-node-test` remains enforced).
- **No Future Node.js 27 Features**: Exclude `--allow-env`, native `fs.glob`, and V8 15.6 memory/API changes.
- **No `unifiedTheme.ts` Hex Migration**: `src/core/unifiedTheme.ts` already uses `util.styleText` exclusively with zero raw ANSI escapes and `FORCE_COLOR = '1'`; `util.styleText` hex colors remain `Deferred / YAGNI`.
- **No Backward-Compatibility Shims**: Do not add runtime fallbacks for Node.js versions below `26.14.0`.

## Open Questions

None. All design boundaries are resolved: `dependency-superseded-by-node-builtin` enforces `severity: 'error'` in `phase: 'normal'` (`remediationPhase: 'hygiene'`) with explicit `.auditor/audit.config.ts` exemptions, `validate_package_scripts` strips redundant `--experimental-strip-types` during `auditor:fix`, and the AST-versus-dependency/guide partition is fixed in the Technical Plan.

## Critical User Journeys (CUJs)

### CUJ 1: Consumer Repository Caught Using Unsafe or Legacy Node.js Patterns

- **Given**: A consumer repository running Node.js `>=26.14.0` contains an unapproved static or dynamic `node:ffi` import, constructs a temporary file path with `os.tmpdir()` + `Date.now()`, imports deprecated `DatabaseSync`/`StatementSync` from `node:sqlite`, imports `node:domain` or `TextEncoder` from `node:util`, reads `.mtime` on a local `fs.statSync()` result, wraps `new MIMEType(...)` in `try/catch`, or calls `module.register()`.
- **When**: The developer or AI agent runs `npm run auditor:lint` (which executes `validate_oxlint` with `@francogp/domain-type`).
- **Then**: `validate_oxlint` fails with the exact rule IDs (`no-unrestricted-ffi`, `no-insecure-temp-file`, `no-deprecated-sqlite-sync-names`, `no-deprecated-node-apis`, `prefer-temporal-fs-stats`, `prefer-native-http-mime-validation`, and `no-restricted-imports`) pointing to `fs.mkstemp()`, `Database`/`Statement` with `using`, `AsyncLocalStorage`, global `TextEncoder`/`TextDecoder`, `fs.Stats` `Temporal.Instant` fields, `MIMEType.parse()`, and `module.register()` replacements.

### CUJ 2: Consumer Repository Audited for Redundant Node.js (`v26.14.0`) Built-in Replacements

- **Given**: A consumer repository declares `better-sqlite3`, `sqlite3`, `lodash.debounce`, `lodash.throttle`, `uuidv7`, `adm-zip`, `yauzl`, `fast-crc32c`, `@node-rs/crc32`, or `pkcs12` in `package.json`.
- **When**: The developer runs `npm run auditor` or `node src/cli/report_dependencies.ts`.
- **Then**: `validate_dependency_minimums` and `report_dependencies.ts` report `dependency-superseded-by-node-builtin` errors recommending `node:sqlite`, `util.debounce()`, `util.throttle()`, `crypto.randomUUIDv7()`, `zlib.ZipFile`, `zlib.crc32c()`, or `crypto.parsePKCS12()`.

### CUJ 3: Auditor Engine Runs Sub-Auditors with Least Privilege & Native Timeout Enforcement

- **Given**: `@francogp/auditor` executes `npm run auditor` or read-only CLI reporters under Node.js `26.14.0` with `--permission`.
- **When**: `auditTaskFactory.ts` spawns read-only suites without `--allow-fs-write=*` and passes staggered `--process-timeout=N` to Node suites, while read-only CLI entrypoints call `permission.drop()` after loading configuration.
- **Then**: Read-only processes cannot mutate the filesystem, hung child suites self-terminate cleanly if `SIGTERM` stalls, and `streamingRunner.ts` reads `child.timedOut` directly from `spawn({ timeout })`.

## Technical Plan (Architecture)

```text
+-----------------------------------------------------------------------------+
| 1. Auditor Core Execution Engine (Node.js 26.14.0+ Native)                  |
|    permissionGuard.ts ──▶ auditTaskFactory.ts ──▶ streamingRunner.ts        |
|    (permission.drop,      (spawn-time perms,      (spawn timeout option +   |
|     strip-types removal)   --process-timeout)      child.timedOut + SIGKILL)|
+-----------------------------------------------------------------------------+
                                      │
          ┌───────────────────────────┼───────────────────────────┐
          ▼                           ▼                           ▼
+-------------------+     +-----------------------+     +---------------------+
| 2. AST Governance |     | 3. Setup & Deps Layer |     | 4. Skills & Tracker |
| validate_oxlint   |     | validate_package_     |     | architecture/refs/  |
| domainTypeOxlint  |     | scripts.ts (setup)    |     | database-migrations |
| Plugin.ts         |     | auditorMinimums.ts    |     | docs/nodejs-        |
| auditConfig       |     | validate_dependency_  |     | changelog-tracker.md|
| Defaults.ts       |     | minimums.ts           |     |                     |
|                   |     | auditConfigTypes.ts   |     |                     |
|                   |     | report_dependencies.ts|     |                     |
+-------------------+     +-----------------------+     +---------------------+
```

### Subsystem 1 — Auditor Core Engine & Script Modernization

1. **Subprocess Timeout State (`src/core/streamingRunner.ts`)**:
   - Pass `timeout: timeoutLimit > 0 ? timeoutLimit : undefined` and `killSignal: 'SIGTERM'` natively to `spawn()` inside `executeAuditorStreaming()`, removing manual `let timedOut = false` tracking and reading `child.timedOut` directly on `close` and `error`.
   - Retain a post-timeout `SIGKILL` escalation timer scheduled at `timeoutLimit + SIGKILL_ESCALATION_DELAY_MS` (cleared on `close`/`error`, checking `child.exitCode === null && child.signalCode === null`) and emit the `onSubProgress` timeout message when `child.timedOut` is observed.
2. **Staggered Process-Level Timeout Flag (`src/cli/auditTaskFactory.ts`)**:
   - Inject `--process-timeout` exclusively in `buildTaskCliArguments()` (`src/cli/auditTaskFactory.ts`), prepended before `scriptArg` only when `command === 'node'` and `timeoutMs > 0` (`DEFAULT_TIMEOUT_MS = 0` remains disabled by default).
   - Stagger the flag as `Math.ceil((timeoutMs + SIGKILL_ESCALATION_DELAY_MS) / 1000) + 1` so it acts as a last-resort watchdog for frozen event loops without racing the parent's `spawn({ timeout })` or breaking `child.timedOut`.
3. **Dynamic Permission Dropping, Spawn-Time Narrowing & Flag Cleanup (`src/core/permissionGuard.ts`, `src/cli/auditTaskFactory.ts`, `src/cli/report_findings.ts`, `src/cli/report_dependencies.ts`)**:
   - Define `export type PermissionDropScope = 'fs.read' | 'fs.write' | 'child' | 'worker' | 'addons' | 'inspector' | 'wasi';` and `dropUnusedPermissions(scopes: readonly PermissionDropScope[]): void` wrapping `process.permission?.drop(...)` (`v26.3.0`) with a no-op guard when executed without `--permission`.
   - Invoke `dropUnusedPermissions(['fs.write', 'child', 'worker'])` strictly inside `isMainModule(import.meta.url)` blocks of pure read-only CLI entrypoints (`src/cli/report_findings.ts`, `src/cli/report_dependencies.ts`) after config loading—never in `audit_full.ts` (which spawns children and writes `scratch/audits/latest_audit.json`) and never in shared Vitest-imported helpers (since `permission.drop()` is irreversible per process).
   - In `auditTaskFactory.ts`, narrow spawn-time permissions for read-only non-fix suites (omitting `--allow-fs-write=*` unless required by `isFixMode` or suite declarations).
   - Remove `'--experimental-strip-types'` from `DEFAULT_PERMISSIONS` in `src/core/permissionGuard.ts`, remove the `.js` splice workaround in `getPermissionsForTask()` (`src/cli/auditTaskFactory.ts`), and update `src/cli/*.ts` shebangs from `#!/usr/bin/env -S node --experimental-strip-types` to `#!/usr/bin/env node`.
4. **Package Script Cleanup (`src/suites/architecture/validate_package_scripts.ts`)**:
   - Update `buildCanonicalScriptCommand()` (including `build_deploy.ts`) to omit `--experimental-strip-types`.
   - Flag redundant `--experimental-strip-types` tokens inside existing `package.json.scripts` `node` invocations under `package-scripts-obsolete` (`runAudit()`), and strip them automatically in `fixObsoleteScripts()` during `npm run auditor:fix` while collapsing extra spaces.

### Subsystem 2 — Pure AST Rules & Native Oxlint Rules (`domainTypeOxlintPlugin.ts` & `auditConfigDefaults.ts`)

Note on `v26.14.0` scope: `node:domain` (superseded by `AsyncLocalStorage`) and `util.TextEncoder`/`util.TextDecoder` (superseded by global `TextEncoder`/`TextDecoder`) are already obsolete in `v26.14.0` and enforced proactively via native Oxlint `no-restricted-imports` ahead of Node.js 27 runtime deprecations.

1. **Native Oxlint `no-restricted-imports` (`src/core/auditConfigDefaults.ts`)**:
   - Register `'node:domain'` / `'domain'` (recommend `node:async_hooks` `AsyncLocalStorage`) and `TextEncoder`/`TextDecoder` imported from `'node:util'` (recommend globals) in `DEFAULT_CANONICAL_LINT_RULES` via native `no-restricted-imports`, avoiding extra JS AST plugin overhead.
2. **Custom AST Visitors (`src/core/domainTypeOxlintPlugin.ts`, registered in `DEFAULT_CANONICAL_LINT_RULES`)**:
   - Extend `OxlintAstNode` with optional `specifiers`, `imported`, `local`, `block`, and `handler` fields. All rules are pure AST visitors with zero hardcoded directory paths:
   - **`no-unrestricted-ffi`**: Flags `ImportDeclaration`, `ImportExpression` (`import('node:ffi')`), `require('node:ffi')`, `createRequire(...)('node:ffi')`, and `process.getBuiltinModule('node:ffi')`.
   - **`no-insecure-temp-file`**: Flags `os.tmpdir()` combined with `Date.now()`, `Math.random()`, or template string concatenation inside filesystem write sinks (`writeFile`, `writeFileSync`, `appendFile`, `appendFileSync`, `open`, `openSync`, `createWriteStream`), while explicitly exempting atomic `fs.mkstemp*` and `fs.mkdtemp*` calls.
   - **`no-deprecated-sqlite-sync-names`**: Flags `DatabaseSync` and `StatementSync` in `ImportDeclaration`, `ExportNamedDeclaration`, `ImportExpression`, and `TSTypeReference` targeting `'node:sqlite'`, recommending `Database`, `Statement`, and `using` disposal (`Symbol.dispose`).
   - **`no-deprecated-node-apis`**: Flags `module.register()` calls (`v26.0.0` runtime deprecation).
   - **`prefer-temporal-fs-stats`**: Scoped strictly to intra-procedural provenance—flags `.mtime`, `.ctime`, `.atime`, and `.birthtime` access on local bindings initialized from `fs.stat*`/`lstat*`/`fstat*` calls or explicitly typed as `Stats`/`BigIntStats`, recommending `Temporal.Instant` properties (`v26.2.0`).
   - **`prefer-native-http-mime-validation`**: Scoped strictly to `try { new MIMEType(...) }` blocks, recommending non-throwing `util.MIMEType.parse()` (`v26.8.0`). (Homebrew HTTP header-name/value regex guidance is placed in reference documentation to avoid false positives.)
   - **`no-silent-promise-catch` Refinement**: Update the diagnostic/remediation message to mention `util.markPromiseAsHandled(promise)` (`v26.10.0`) as an explicit alternative alongside proper error handling.
3. **Dynamic Overrides (`src/core/auditConfigDefaults.ts`)**:
   - Register the 6 new rules as `'error'` in `DEFAULT_CANONICAL_LINT_RULES` (via `CANONICAL_NODE_MODERNIZATION_RULES`). Add `'@francogp/domain-type/no-insecure-temp-file'` to `DYNAMIC_TEST_OFF_RULES` for test fixtures; leave `DYNAMIC_SCRIPT_OFF_RULES` unchanged (`[]` addition).

### Subsystem 3 — Redundant Dependency Detection (`auditorMinimums.ts`, `auditConfigTypes.ts`, `validate_dependency_minimums.ts`, `report_dependencies.ts`)

1. **Declarative Catalog (`src/core/auditorMinimums.ts`)**:
   - Export `SupersededPackageSpec` (`package`, `builtinModule`, `builtinApi`, `sinceNode`, `reason`) and `NODE_BUILTIN_SUPERSEDED_PACKAGES` for unambiguous 1:1 replacements:
     - `better-sqlite3`, `sqlite3` → `node:sqlite` (`Database` / `Statement`; note Stability 1 RC in `v26.14.0`)
     - `lodash.debounce` → `node:util` (`util.debounce`)
     - `lodash.throttle` → `node:util` (`util.throttle`)
     - `uuidv7` → `node:crypto` (`crypto.randomUUIDv7`)
     - `adm-zip`, `yauzl` → `node:zlib` (`ZipFile` / `ZipEntry` / `ZipBuffer`)
     - `fast-crc32c`, `@node-rs/crc32` → `node:zlib` (`zlib.crc32c`; promoted from `Deferred / YAGNI` for zero-dependency native checksums)
     - `pkcs12` → `node:crypto` (`crypto.parsePKCS12`; promoted from `Deferred / YAGNI` for dedicated PKCS12 parsers; `node-forge` is excluded because it is multi-purpose and cannot be paired with PKCS12 via `package.json` alone)
   - Extend `ProjectDependenciesReport` with `superseded: readonly SupersededDependencyEvaluation[]` populated by `evaluateProjectDependencies()` scanning `dependencies`, `devDependencies`, and `optionalDependencies`.
2. **SSoT Exemption Schema (`src/core/auditConfigTypes.ts` & `src/core/auditConfigDefaults.ts`)**:
   - Add `exemptSupersededPackages?: readonly string[]` to `AuditEnvironmentConfig` (default `[]` in `DEFAULT_AUDIT_CONFIG.environment`).
3. **Non-Blocking Phase Rule (`src/suites/architecture/validate_dependency_minimums.ts`)**:
   - Load config via `loadAuditConfig(this.projectRoot)` and add rule `dependency-superseded-by-node-builtin` (`severity: 'error'`, `ruleDescriptions` entry `<= 36` chars so `Dependencies: <desc>` fits `<= 50` chars).
   - Replace `createUniformRemediationPhases(..., 'setup')` with explicit per-rule phases so `dependency-superseded-by-node-builtin` runs in `phase: 'normal'` / `remediationPhase: 'hygiene'` (preventing Imperative Setup Blocking from hiding downstream code errors during migration).
4. **CLI Reporter (`src/cli/report_dependencies.ts`)**:
   - Render `report.superseded` in both `renderDependenciesCompact()` and human Box-Drawing tables, and fail (`process.exitCode = 1`) when `report.outdatedCount > 0 || report.superseded.length > 0` unless `--no-fail` is passed.

### Subsystem 4 — Skills, Documentation & Living Tracker Synchronization

1. **Native Standard Library Reference (`.agents/skills/architecture/references/native-nodejs-standard-library.md`)**: Document the selected stable `v26.1.0`–`v26.14.0` APIs (`fs.mkstemp()`, `fs.openAsBlobSync()`, `fs.Stats` `Temporal.Instant`, `util.debounce()`, `util.throttle()`, `util.MIMEType.parse()`, `util.markPromiseAsHandled()`, `http.isValidHeaderName()`/`Value()`, `crypto.randomUUIDv7()`, `crypto.parsePKCS12()`, `zlib.ZipFile`/`crc32c`, `Buffer.stringLength()`/`isLatin1()`, `blob.textStream()`, `stream.compose`, `diagnostics_channel.TracingChannel`, `process.ref`/`unref`, `perf_hooks` Histogram utilities).
2. **Database Migrations Skill (`.agents/skills/database-migrations/SKILL.md`, `references/in-memory-fixture-testing.md`, and `examples/in-memory-step-test.ts`)**: Migrate `DatabaseSync`/`StatementSync` to `Database`/`Statement`, `using stmt = db.prepare(...)` (`Symbol.dispose`), `undefined` → `NULL` binding, and remove `--experimental-strip-types`.
3. **Living Tracker (`docs/nodejs-changelog-tracker.md`)**: Synchronize Section 2 tables, Section 4 roadmap, and `Last Updated` as the mandatory final step.

## Alternatives Considered

### Alternative A: Enforce Every Stable `v26.1.0`–`v26.14.0` API via AST Rules in `domainTypeOxlintPlugin.ts`

- **Pros**: Static enforcement coverage for low-level APIs (`Buffer.stringLength`, `isLatin1`, `zlib.crc32c`, `crypto.parsePKCS12`, `stream.compose`, `blob.textStream`, `fs.openAsBlobSync`).
- **Cons**: High false-positive rate in consumer repositories when heuristics guess developer intent on binary/stream code, plus extra AST visitor overhead during `validate_oxlint`.
- **Reason for Rejection**: Rejected by technical trade-off: low-level specialized APIs are covered through redundant-dependency checks (`NODE_BUILTIN_SUPERSEDED_PACKAGES`) and reference documentation in `native-nodejs-standard-library.md`, reserving AST rules for unambiguous patterns.

### Alternative B: Create a Separate `validate_nodejs_modernization.ts` Sub-Auditor Suite

- **Pros**: Groups all Node.js (`v26.14.0`) rules into a single standalone suite file.
- **Cons**: Violates `@francogp/auditor`'s Oxlint ownership contract (syntax/API hygiene belongs in `validate_oxlint`), duplicates AST parsing, and adds an extra child process to `auditor:lint`.
- **Reason for Rejection**: Rejected by architecture contract (`auditor/SKILL.md` mandates Oxlint ownership of code/API hygiene and zero redundant suites).

### Alternative C: Include Experimental APIs (`node:vfs`, `node:bench`, `DTLS`) and Node.js 27 Alpha Features

- **Pros**: Enables in-memory VFS test fixtures and early preparation for `--allow-env` and native `fs.glob`.
- **Cons**: Couples `@francogp/auditor` to unstable experimental flags and Alpha APIs that are absent or subject to change relative to the installed `v26.14.0` LTS runtime.
- **Reason for Rejection**: Rejected by author: scope is strictly bounded to stable, default-enabled features up to the installed `v26.14.0` LTS version.

### Alternative D: Keep `node:sqlite` Limited to Skill Documentation Only

- **Pros**: Avoids adding AST and dependency rules for SQLite.
- **Cons**: Leaves doc-deprecated `DatabaseSync`/`StatementSync` names (`v26.11.0`, PR #65988) and redundant `better-sqlite3`/`sqlite3` packages unflagged across audited projects.
- **Reason for Rejection**: Rejected by author: keeping deprecated aliases and redundant SQLite packages unflagged creates technical drift ahead of Node.js 27.

## Non-Functional Requirements

- **Security**: `no-unrestricted-ffi` and `no-insecure-temp-file` (`fs.mkstemp()`) flag common static patterns for unapproved `node:ffi` imports and predictable temp-file path construction; `permission.drop()` and spawn-time permission narrowing drop unneeded runtime permissions in read-only phases.
- **Performance & Latency**: Delegating static import bans to native Rust `no-restricted-imports` and adding 6 targeted AST visitors to `domainTypeOxlintPlugin.ts` avoids spawning extra child processes and keeps `npm run auditor:lint` within a single Oxlint pass.
- **Rollout & Compatibility**: `dependency-superseded-by-node-builtin` enforces `severity: 'error'` in `phase: 'normal'` (`remediationPhase: 'hygiene'`) with explicit per-package exemptions in `.auditor/audit.config.ts`, and `npm run auditor:fix` strips redundant `--experimental-strip-types` flags from existing `package.json` scripts.

## Additional Resources

- [nodejs-changelog-tracker.md](../nodejs-changelog-tracker.md): Living version-by-version Node.js changelog and adoption tracker.

---

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `src/core/streamingRunner.ts` (Modify)

- **Type / Scope**: Core Execution Engine
- **Proposed Changes**: Pass `timeout: timeoutLimit > 0 ? timeoutLimit : undefined` and `killSignal: 'SIGTERM'` natively to `spawn()` inside `executeAuditorStreaming()`, removing manual `let timedOut = false` tracking and reading `child.timedOut` directly on `close` and `error`. Retain only a post-timeout `SIGKILL` escalation guard at `timeoutLimit + SIGKILL_ESCALATION_DELAY_MS` (checking `child.exitCode === null && child.signalCode === null`) and emit `onSubProgress` timeout telemetry when `child.timedOut` is true.

#### 2. `src/cli/auditTaskFactory.ts` (Modify)

- **Type / Scope**: Task Factory & Permission Resolution
- **Proposed Changes**: Remove the `.js` `--experimental-strip-types` splice workaround in `getPermissionsForTask()`. Omit `--allow-fs-write=*` at spawn time for read-only non-fix suites unless declared in `requiredPermissions`. In `buildTaskCliArguments()`, prepend `--process-timeout=${Math.ceil((timeoutMs + SIGKILL_ESCALATION_DELAY_MS) / 1000) + 1}` before `scriptArg` only when `command === 'node'` and `timeoutMs > 0`.

#### 3. `src/core/permissionGuard.ts` (Modify)

- **Type / Scope**: Permission Model Guard
- **Proposed Changes**: Remove `'--experimental-strip-types'` from `DEFAULT_PERMISSIONS`. Export `PermissionDropScope = 'fs.read' | 'fs.write' | 'child' | 'worker' | 'addons' | 'inspector' | 'wasi'` and `dropUnusedPermissions(scopes: readonly PermissionDropScope[]): void` wrapping `process.permission?.drop(...)` (`v26.3.0`) with a no-op guard when executed without `--permission`.

#### 4. `src/cli/report_findings.ts`, `src/cli/report_dependencies.ts` & `src/cli/*.ts` Shebangs (Modify)

- **Type / Scope**: Read-Only CLI Entrypoints & Shebangs
- **Proposed Changes**: Invoke `dropUnusedPermissions(['fs.write', 'child', 'worker'])` inside `isMainModule(import.meta.url)` in `src/cli/report_findings.ts` and `src/cli/report_dependencies.ts` after config loading (never in `audit_full.ts` or shared Vitest helpers). Update `src/cli/*.ts` shebangs from `#!/usr/bin/env -S node --experimental-strip-types` to `#!/usr/bin/env node`.

#### 5. `src/suites/architecture/validate_package_scripts.ts` (Modify)

- **Type / Scope**: Setup Architecture Sub-Auditor (`phase: 'setup'`)
- **Proposed Changes**: Update `buildCanonicalScriptCommand()` (including `build_deploy.ts`) to omit `--experimental-strip-types`. Detect redundant `--experimental-strip-types` in existing `package.json.scripts` `node` invocations under `package-scripts-obsolete` (`runAudit()`), and strip them with whitespace collapsing in `fixObsoleteScripts()` during `npm run auditor:fix`.

#### 6. `src/core/domainTypeOxlintPlugin.ts` (Modify)

- **Type / Scope**: Oxlint AST Plugin (`@francogp/domain-type`)
- **Proposed Changes**: Extend `OxlintAstNode` with optional `specifiers`, `imported`, `local`, `block`, and `handler` fields. Implement pure AST visitors (zero hardcoded directory paths) for:
  - `no-unrestricted-ffi`: Flag `ImportDeclaration`, `ImportExpression`, `require('node:ffi')`, `createRequire(...)('node:ffi')`, and `process.getBuiltinModule('node:ffi')`.
  - `no-insecure-temp-file`: Flag `os.tmpdir()` combined with `Date.now()`, `Math.random()`, or template string concatenation in write sinks (`writeFile*`, `appendFile*`, `open*`, `createWriteStream`), exempting `mkstemp*`/`mkdtemp*`.
  - `no-deprecated-sqlite-sync-names`: Flag `DatabaseSync` and `StatementSync` in `ImportDeclaration`, `ExportNamedDeclaration`, `ImportExpression`, and `TSTypeReference` from `'node:sqlite'`, recommending `Database`, `Statement`, and `using` disposal (`Symbol.dispose`).
  - `no-deprecated-node-apis`: Flag `module.register()` calls.
  - `prefer-temporal-fs-stats`: Flag `.mtime`, `.ctime`, `.atime`, and `.birthtime` access strictly on local intra-procedural `stat*`/`lstat*`/`fstat*` bindings or explicitly typed `Stats`/`BigIntStats` variables, recommending `Temporal.Instant` fields.
  - `prefer-native-http-mime-validation`: Flag `try { new MIMEType(...) }` blocks, recommending `util.MIMEType.parse()`.
  - `no-silent-promise-catch` refinement: Update remediation message to mention `util.markPromiseAsHandled(promise)`.

#### 7. `src/core/auditConfigTypes.ts` & `src/core/auditConfigDefaults.ts` (Modify)

- **Type / Scope**: SSoT Config Types & Defaults
- **Proposed Changes**: Add `exemptSupersededPackages?: readonly string[]` to `AuditEnvironmentConfig` in `src/core/auditConfigTypes.ts` (default `[]` in `DEFAULT_AUDIT_CONFIG.environment`). In `src/core/auditConfigDefaults.ts`, register the 6 new `@francogp/domain-type/*` rules as `'error'` plus native `no-restricted-imports` (`node:domain`, `node:util` `TextEncoder`/`TextDecoder`) inside `DEFAULT_CANONICAL_LINT_RULES` (via `CANONICAL_NODE_MODERNIZATION_RULES`), and add `'@francogp/domain-type/no-insecure-temp-file'` to `DYNAMIC_TEST_OFF_RULES` (`DYNAMIC_SCRIPT_OFF_RULES` unchanged).

#### 8. `src/core/auditorMinimums.ts` (Modify)

- **Type / Scope**: Dependency Governance Catalog
- **Proposed Changes**: Export `SupersededPackageSpec`, `SupersededDependencyEvaluation`, and `NODE_BUILTIN_SUPERSEDED_PACKAGES` mapping `better-sqlite3`, `sqlite3`, `lodash.debounce`, `lodash.throttle`, `uuidv7`, `adm-zip`, `yauzl`, `fast-crc32c`, `@node-rs/crc32`, and `pkcs12` to native Node.js (`v26.14.0`) replacements. Extend `ProjectDependenciesReport` and `evaluateProjectDependencies()` with `superseded` scanning `dependencies`, `devDependencies`, and `optionalDependencies`.

#### 9. `src/suites/architecture/validate_dependency_minimums.ts` (Modify)

- **Type / Scope**: Architecture Sub-Auditor
- **Proposed Changes**: Load config via `loadAuditConfig(this.projectRoot)` and add `dependency-superseded-by-node-builtin` (`severity: 'error'`, `ruleDescriptions` `<= 36` chars, explicit `ruleRemediations`, `ruleRemediationPhases`, `ruleCapabilities`). Replace `createUniformRemediationPhases(..., 'setup')` with explicit per-rule phases so `dependency-superseded-by-node-builtin` runs in `phase: 'normal'` / `remediationPhase: 'hygiene'` while honoring `config.environment?.exemptSupersededPackages`.

#### 10. `src/cli/report_dependencies.ts` (Modify)

- **Type / Scope**: CLI Dependency Reporter
- **Proposed Changes**: Render `report.superseded` in `renderDependenciesCompact()`, human Box-Drawing tables, and JSON output, setting `process.exitCode = 1` when `report.outdatedCount > 0 || report.superseded.length > 0` unless `--no-fail` is set.

#### 11. `.agents/skills/architecture/references/native-nodejs-standard-library.md` (Modify)

- **Type / Scope**: Architecture Reference Documentation
- **Proposed Changes**: Document the listed stable `v26.1.0`–`v26.14.0` standard library APIs (`fs.mkstemp()`, `fs.openAsBlobSync()`, `fs.Stats` `Temporal.Instant`, `util.debounce()`, `util.throttle()`, `util.MIMEType.parse()`, `util.markPromiseAsHandled()`, `http.isValidHeaderName()`/`Value()`, `crypto.randomUUIDv7()`, `crypto.parsePKCS12()`, `zlib.ZipFile`/`crc32c`, `Buffer.stringLength()`/`isLatin1()`, `blob.textStream()`, `stream.compose`, `diagnostics_channel.TracingChannel`, `process.ref`/`unref`, `perf_hooks` Histogram utilities).

#### 12. `.agents/skills/database-migrations/SKILL.md`, `references/in-memory-fixture-testing.md` & `examples/in-memory-step-test.ts` (Modify)

- **Type / Scope**: Database Migrations Skill Documentation & Example
- **Proposed Changes**: Update `node:sqlite` instructions and executable example from `DatabaseSync`/`StatementSync` to `Database`/`Statement`, `using stmt = db.prepare(...)` (`Symbol.dispose`), `undefined` → `NULL` binding, and remove `--experimental-strip-types`.

#### 13. Unit & Canary Tests (`tests/streaming_runner.test.ts`, `tests/permission_guard.test.ts`, `tests/domain_type_oxlint_plugin.test.ts`, `tests/validate_dependency_minimums.test.ts`, `tests/validate_package_scripts.test.ts`, `tests/report_dependencies.test.ts`, `tests/auditor_permissions_contract.test.ts`) (Modify)

- **Type / Scope**: Vitest Unit & Canary Test Suites
- **Proposed Changes**: Add positive and negative test cases covering `spawn({ timeout })` + `child.timedOut` + staggered `--process-timeout`, `dropUnusedPermissions()` + spawn-time narrowing, all 6 AST rules + `no-restricted-imports`, `dependency-superseded-by-node-builtin` + `exemptSupersededPackages` + `report_dependencies.ts` exit codes, and `--experimental-strip-types` stripping in `validate_package_scripts`.

#### 14. `docs/nodejs-changelog-tracker.md` (Modify — Mandatory Final Step)

- **Type / Scope**: Living Changelog Tracker
- **Proposed Changes**: Once implementation and tests pass, synchronize the tracker so no completed work remains marked as pending:
  1. Update every affected row in Section 2 (`v26.1.0`–`v26.14.0` tables) from `Planned (High)` / `Evaluating (Medium)` to `Implemented` (or `Deferred / YAGNI` for excluded items such as `util.styleText` hex colors) with links to the implemented modules and rules.
  2. Remove completed items from the pending lists in Section 4 (`Prioritized Auditor Adoption Roadmap`) so only genuinely pending or `Deferred / YAGNI` items remain.
  3. Refresh `Last Updated` in `## Tracking Metadata`.

### Verification Plan

- **Unit Tests**: Run `npm test` across all updated unit test suites.
- **Fast Static & Markdown Checks**: Run `npm run auditor:lint` and `npm run auditor:md` (0 errors, 0 warnings).
- **Full Self-Audit**: Run `npm run auditor` (0 errors, 0 new warnings against baseline).
- **Compilation & Post-Build Verification**: Run `npm run build`.
- **Remote Cross-Project Regression Audit (Read-Only)**: Discover all local sibling repositories configured with `@francogp/auditor` (containing `.auditor/audit.config.ts` or `@francogp/auditor` in `package.json`), and execute `npm run auditor project=<consumerRepoPath>` (and `npm run auditor:lint project=<consumerRepoPath>`) strictly in read-only mode from `@francogp/auditor` (never running `fix` or `build:deploy` on consumer repos). Confirm zero false positives, zero `ERR_ACCESS_DENIED` permission regressions, and zero runtime errors across all new AST rules, dependency checks, and runner changes; add regression tests in `tests/` for any false positive found.
- **Tracker Synchronization**: Confirm `docs/nodejs-changelog-tracker.md` (Section 2 tables, Section 4 pending roadmap, and `Last Updated`) reflects all implemented changes with zero stale `Planned` or `Evaluating` entries for completed work.

---

Drafted with EGM.
