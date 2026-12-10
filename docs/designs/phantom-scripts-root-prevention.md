# Phantom Roots Prevention (`scripts`) & Disk-Aware Materialization in `@francogp/auditor`

- **Author:** Franco Gastón Pellegrini
- **Status:** Proposed
- **Date:** 2026-12-10

---

## Overview

`@francogp/auditor` encountered a `phase=setup` (the initial setup validation phase) blocking failure (`[audit-config-missing-path]`) because its own [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts#L10-L11) referenced `scripts` in `paths.scriptsRoots` and `paths.codeRoots`, even though no `scripts` directory exists in Git. This design eliminates the unnecessary creation of a setup plugins directory inside the auditor repository itself and hardens disk-aware `paths.*Roots` materialization so empty directories or placeholder-only directories (case-insensitive `.gitkeep`, `.DS_Store`, `Thumbs.db`, `*.sample`) are never registered as active code roots.

## The Problem

1. **Self-package phantom directory generation**:
   [`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L94) skips copying root scripts when `srcPath === destPath` (running inside `@francogp/auditor`), yet unconditionally invokes `ensurePluginsDirectory(targetDir, options.dryRun)` ([`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L51)). That helper calls `fs.mkdirSync(..., { recursive: true })` for the setup plugins directory (`scripts` -> `setup` -> `plugins`), creating the nested directory chain on disk containing `.gitkeep`, `01_sample.sh.sample`, and `01_sample.ps1.sample` inside the auditor's own repository despite never being tracked in Git.
2. **Naive disk-aware materialization**:
   When `validate_audit_config` runs `applyFilesystemConstraintsToExpectedTree` (during both `audit()` and `npm run auditor:fix`), `filterPathsArrayOnDisk` treats any directory where `fs.existsSync` returns `true` as an active root without checking for non-placeholder files. As a result, the transient `.gitkeep` inside the setup plugins folder caused `'scripts'` to be injected into `paths.scriptsRoots` and `paths.codeRoots`.
3. **Failure on clean clones or after untracked cleanup**:
   Because the `scripts` directory is absent from Git, as soon as the untracked folder disappears from disk, `validate_audit_config` fails loudly with `[audit-config-missing-path]` during `phase=setup` (setup validation) and blocks `npm run build`.

## Goals

- Prevent `sync_env_scripts.ts` from creating the setup plugins directory (`scripts` -> `setup` -> `plugins`) inside `@francogp/auditor` itself by reusing `isSelfProviderProject(targetDir)` from [`src/core/auditProjectIdentity.ts`](../../src/core/auditProjectIdentity.ts), while preserving setup plugins scaffolding for consumer repositories.
- Harden disk-aware materialization of `PATH_ROOT_KEYS` (declared directory root arrays in `.auditor/audit.config.ts`) so it only injects default directories containing at least one non-placeholder file (ignoring empty directories and case-insensitive `.gitkeep`, `.DS_Store`, `Thumbs.db`, and `*.sample` files, with no per-root extension allowlists under YAGNI).
- Keep `[audit-config-missing-path]` strict for any path explicitly declared in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts) (without adding silent empty-directory exemptions).
- Remove the phantom `'scripts'` entries from [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts#L10-L11) (`scriptsRoots: ['src/cli']`, `codeRoots: ['src']`), noting that `scriptsRoots` and `codeRoots` are outside [`src/core/configRatchet.ts`](../../src/core/configRatchet.ts#L181-L207) and only require explicit Config-Consultation-First user approval.

## Non-Goals

- Do not disable or weaken `[audit-config-missing-path]` for missing or empty directories already declared manually in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts).
- Do not remove setup plugins scaffolding in consumer repositories that rely on `syncEnvScripts` for setup hook initialization.
- Do not alter the broader `paths.*` taxonomy, per-root extension rules, or Oxlint dynamic override rules.

## Critical User Journeys (CUJs)

### CUJ 1: Running `auditor:fix` and `npm run build` in `@francogp/auditor`

- **Given**: `@francogp/auditor` has no `scripts` directory on disk or in Git, and [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts#L10-L11) declares `scriptsRoots: ['src/cli']` and `codeRoots: ['src']`.
- **When**: A developer runs `syncEnvScripts({ targetDir })`, `npm run auditor:fix`, and `npm run build`.
- **Then**: No setup plugins directory is created on disk, `pluginsDirectoryEnsured` is `false` (suppressing the initialization footer log), `'scripts'` is not re-injected into [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts), and `validate_audit_config` passes with zero errors.

### CUJ 2: Consumer repository initializing the setup plugins directory

- **Given**: A consumer repository (`isSelfProviderProject(targetDir) === false`) runs `auditor:update` or `syncEnvScripts({ targetDir })`.
- **When**: `syncEnvScripts({ targetDir })` runs `ensurePluginsDirectory` ([`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L51)).
- **Then**: The nested `scripts` -> `setup` -> `plugins` directory chain is scaffolded with `.gitkeep`, `01_sample.sh.sample`, and `01_sample.ps1.sample`, `pluginsDirectoryEnsured` is `true`, and the CLI logs the plugin structure initialization footer without `validate_audit_config` injecting `'scripts'` into `paths.scriptsRoots` or `paths.codeRoots`.

### CUJ 3: Disk-aware materialization with empty or placeholder-only directories

- **Given**: A project has only placeholder files (`.gitkeep`, `.DS_Store`, `Thumbs.db`, or `*.sample`) inside its setup plugins directory (`scripts` -> `setup` -> `plugins`), with no non-placeholder files.
- **When**: `validate_audit_config` runs `applyFilesystemConstraintsToExpectedTree` (during `audit()` or `--fix`).
- **Then**: Disk-aware materialization does not add `'scripts'` to `paths.scriptsRoots` or `paths.codeRoots`.

### CUJ 4: Explicitly declared missing path in `.auditor/audit.config.ts`

- **Given**: A project explicitly declares `paths.scriptsRoots: ['scripts']` in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts), and the directory was deleted from disk.
- **When**: `npm run auditor:setup` runs.
- **Then**: `validate_audit_config` still fails loudly with `[audit-config-missing-path]` so broken configurations are never silently masked.

---

## Technical Plan (Architecture)

The design splits into two decoupled layers: prevention in the environment script synchronizer (`sync_env_scripts.ts`) and non-placeholder content filtering during configuration materialization (`validate_audit_config.ts`), preserving strict validation for explicitly declared paths.

```mermaid
flowchart TD
    A["syncEnvScripts({ targetDir })"] --> B{"isSelfProviderProject(targetDir)?"}
    B -- "Yes (@francogp/auditor)" --> C["Skip copy, skip ensurePluginsDirectory, pluginsDirectoryEnsured: false"]
    B -- "No (consumer repo)" --> D["Sync scripts + ensurePluginsDirectory, pluginsDirectoryEnsured: true"]

    E["validate_audit_config (audit / --fix)"] --> F["filterPathsArrayOnDisk(..., hasNonPlaceholderFile)"]
    F --> G{"hasNonPlaceholderFile(dirPath)"}
    G -- "Empty / placeholders only" --> H["Exclude root from materialized defaults"]
    G -- "Contains >= 1 non-placeholder file" --> I["Materialize root in .auditor/audit.config.ts"]
```

### 1. Self-package guard in [`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L70-L128)

- In `syncEnvScripts`, reuse `isSelfProviderProject(targetDir)` from [`src/core/auditProjectIdentity.ts`](../../src/core/auditProjectIdentity.ts) instead of duplicating package-root identity detection.
- When `isSelfProviderProject(targetDir)` is `true`, skip calling `ensurePluginsDirectory` ([`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L51)) and return `pluginsDirectoryEnsured: false`.
- Expose `pluginsDirectoryEnsured: boolean` on the `syncEnvScripts` result object so the CLI entrypoint at [`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L128) only prints the plugin structure initialization footer when `pluginsDirectoryEnsured` is `true`.
- In consumer projects (`isSelfProviderProject(targetDir) === false`), preserve `ensurePluginsDirectory` scaffolding (`pluginsDirectoryEnsured: true`).

### 2. Non-placeholder predicate in [`src/core/auditorBase.ts`](../../src/core/auditorBase.ts) & [`src/suites/architecture/validate_audit_config.ts`](../../src/suites/architecture/validate_audit_config.ts#L213-L285)

- Export a pure helper `hasNonPlaceholderFile(targetPath: string, projectRoot?: string): boolean` in [`src/core/auditorBase.ts`](../../src/core/auditorBase.ts):
  - Reuse `ALWAYS_IGNORE_DIRS` and `isPathIgnored` inside a short-circuit iterative directory check (avoiding `@francogp/domain-type/no-homebrew-file-walker` and hardcoded directory skip lists).
  - Wrap filesystem reads in `tryOrNull`, skip directory symlinks (`entry.isSymbolicLink()`) to prevent symlink cycles or escaping the workspace, and return `true` as soon as a non-placeholder file is found (`!isPlaceholderFile(entry.name)`).
  - Match placeholder filenames case-insensitively (`name.toLowerCase()`) against `.gitkeep`, `.ds_store`, `thumbs.db`, and `*.sample`.
- Update `filterPathsArrayOnDisk(container, key, projectRoot, predicate = fs.existsSync)` so callers keep plain `fs.existsSync` by default for `toolingFiles` (single configuration files such as `tsconfig.json` or `vite.config.ts`) and `persistence.allowedDatabaseDirs` / `persistence.allowedDatabaseFiles`.
- Pass `hasNonPlaceholderFile` inside `applyFilesystemConstraintsToExpectedTree` (which executes during both `audit()` and `--fix`) **exclusively** for `PATH_ROOT_KEYS` (directory root arrays such as `codeRoots`, `scriptsRoots`, `testRoots`, `uiRoots`, `serverRoots`, `stylesRoots`, `assetsRoots`, `docsRoots`).
- **Strict validation invariant**: `verifyPathRoots()`, `verifyPersistencePaths()`, and `verifyDomainAndStylePaths()` ([`src/suites/architecture/validate_audit_config.ts`](../../src/suites/architecture/validate_audit_config.ts#L900-L904)) remain unchanged; if a config explicitly declares `'scripts'` in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts) and the directory is absent on disk, `validate_audit_config` still reports `[audit-config-missing-path]`. Update `ruleRemediations['audit-config-missing-path']` at [`src/suites/architecture/validate_audit_config.ts`](../../src/suites/architecture/validate_audit_config.ts#L727) if needed to keep remediation guidance aligned.

### 3. Cleanup of [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts#L10-L11)

- Remove `'scripts'` from `paths.scriptsRoots` (`['src/cli']`) and `paths.codeRoots` (`['src']`) after obtaining explicit author approval under Config-Consultation-First (`scriptsRoots` and `codeRoots` are not ratcheted in [`src/core/configRatchet.ts`](../../src/core/configRatchet.ts#L181-L207)).

---

## Alternatives Considered

### Alternative A: Exempt empty or missing default directories inside `validate_audit_config`

- **Pros**: Unblocks `phase=setup` (setup validation) immediately without touching `sync_env_scripts.ts` or [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts).
- **Cons**: Silences `[audit-config-missing-path]` when a developer accidentally renames or deletes a real code or scripts directory, weakening the auditor's fail-loud guarantee and leaving `'scripts'` declared in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts) without existing in Git.
- **Reason for Rejection**: Masking broken paths via exemptions degrades configuration integrity; preventing phantom directory creation and filtering empty directories only during default materialization is cleaner and safer.

### Alternative B: Commit the setup plugins directory in Git inside `@francogp/auditor`

- **Pros**: Ensures the directory exists on clean clones without editing `sync_env_scripts.ts` or `validate_audit_config.ts`.
- **Cons**: Pollutes the `@francogp/auditor` source repository with a consumer template directory that the package itself does not use (its CLI scripts live in `src/cli/`).
- **Reason for Rejection**: Adds no value to the source package and leaves an unused artifact in repository history.

### Alternative C: Remove `ensurePluginsDirectory` for consumer repositories too

- **Pros**: Prevents creating the setup plugins directory in any repository until created manually.
- **Cons**: Removes automatic `01_sample.sh.sample` and `01_sample.ps1.sample` scaffolding for new consumer projects using `auditor:update` or `syncEnvScripts`.
- **Reason for Rejection**: With `hasNonPlaceholderFile` in `filterPathsArrayOnDisk`, consumers keep the setup plugins template without `validate_audit_config` injecting `'scripts'` into `paths.scriptsRoots` or `paths.codeRoots` until real scripts exist.

---

## Non-Functional Requirements

- **Performance**: `hasNonPlaceholderFile` performs a short-circuit traversal (returns `true` on the first non-placeholder file encountered without reading file contents) and only runs on `PATH_ROOT_KEYS` candidates during `validate_audit_config`, adding negligible I/O overhead.
- **Reliability & Security**: `hasNonPlaceholderFile` uses `tryOrNull` for Node `--permission` read resilience, skips directory symlinks (`entry.isSymbolicLink()`) to avoid cycles and out-of-tree traversal, and normalizes placeholder comparisons with `toLowerCase()`.
- **Compatibility**: Preserves existing `syncEnvScripts` parameters and defaults `filterPathsArrayOnDisk`'s new optional `predicate` parameter to `fs.existsSync`.

---

## Detailed Implementation Plan

### Target Files to Modify

#### 1. [`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L50-L128) (Modify)

- **Type / Scope**: TypeScript CLI Module (`syncEnvScripts`).
- **What & Why**: Reuse `isSelfProviderProject(targetDir)` from [`src/core/auditProjectIdentity.ts`](../../src/core/auditProjectIdentity.ts). When `true`, skip calling `ensurePluginsDirectory(targetDir, options.dryRun)` ([`src/cli/sync_env_scripts.ts`](../../src/cli/sync_env_scripts.ts#L51)) so the `scripts` -> `setup` -> `plugins` chain is not created in the source repo, and return `pluginsDirectoryEnsured: false` so line [`L128`](../../src/cli/sync_env_scripts.ts#L128) does not log the plugin structure initialization footer. Preserve existing scaffolding (`pluginsDirectoryEnsured: true`) for consumer projects.

#### 2. [`src/suites/architecture/validate_audit_config.ts`](../../src/suites/architecture/validate_audit_config.ts#L213-L285) (Modify)

- **Type / Scope**: Architecture Sub-Auditor (`applyFilesystemConstraintsToExpectedTree` / `filterPathsArrayOnDisk`).
- **What & Why**: Export `hasNonPlaceholderFile(targetPath, projectRoot)` in [`src/core/auditorBase.ts`](../../src/core/auditorBase.ts) reusing `ALWAYS_IGNORE_DIRS`, `isPathIgnored`, `tryOrNull`, non-following directory symlinks, and case-insensitive placeholder matching (`.gitkeep`, `.ds_store`, `thumbs.db`, `*.sample`). Add an optional `predicate: (resolvedPath: string) => boolean = fs.existsSync` parameter to `filterPathsArrayOnDisk` and pass `hasNonPlaceholderFile` exclusively for `PATH_ROOT_KEYS` (keeping `fs.existsSync` for `toolingFiles` and `persistence.allowedDatabaseDirs`/`allowedDatabaseFiles`). Keep `verifyPathRoots()`, `verifyPersistencePaths()`, and `verifyDomainAndStylePaths()` ([`L900-L904`](../../src/suites/architecture/validate_audit_config.ts#L900-L904)) strict, and align `ruleRemediations['audit-config-missing-path']` ([`L727`](../../src/suites/architecture/validate_audit_config.ts#L727)) if needed.

#### 3. [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts#L10-L11) (Modify)

- **Type / Scope**: Auditor SSoT Configuration (requires explicit prior author authorization).
- **What & Why**: Remove `'scripts'` from `paths.scriptsRoots` (`['src/cli']`) and `paths.codeRoots` (`['src']`), eliminating the phantom reference and unblocking `phase=setup` and `npm run build` (no ratchet entry applies in [`src/core/configRatchet.ts`](../../src/core/configRatchet.ts#L181-L207)).

#### 4. [`tests/sync_env_scripts.test.ts`](../../tests/sync_env_scripts.test.ts) (Modify)

- **Type / Scope**: Vitest Unit & Integration Tests (RED -> GREEN).
- **What & Why**: Add a test (with `try/finally` temporary directory cleanup) verifying that `syncEnvScripts({ targetDir: packageRootDir })` does not create the setup plugins directory (`scripts` -> `setup` -> `plugins`) or write `.gitkeep` / `*.sample` inside the package itself and returns `pluginsDirectoryEnsured: false`, while keeping consumer-project tests passing (`pluginsDirectoryEnsured: true`).

#### 5. [`tests/validate_audit_config.test.ts`](../../tests/validate_audit_config.test.ts#L167-L170) (Modify)

- **Type / Scope**: Vitest Unit & Integration Tests (RED -> GREEN).
- **What & Why**: Update existing disk-aware assertions around [`L167-L170`](../../tests/validate_audit_config.test.ts#L167-L170) and add test cases for `applyFilesystemConstraintsToExpectedTree` and `ValidateAuditConfigAuditor`:
  - Case 1: Empty `scripts` directory or containing only `.gitkeep`, `.DS_Store`, `Thumbs.db`, and `01_sample.sh.sample` -> `'scripts'` is not materialized into `paths.scriptsRoots` or `paths.codeRoots`.
  - Case 2: `scripts` directory containing a non-placeholder file -> `'scripts'` is materialized.
  - Case 3: `'scripts'` explicitly declared in [`.auditor/audit.config.ts`](../../.auditor/audit.config.ts) while missing on disk -> still fails loudly with `[audit-config-missing-path]`.

#### 6. [`src/core/AGENTS.md`](../../src/core/AGENTS.md) (Modify)

- **Type / Scope**: DOX (hierarchical directory index) Governance Documentation.
- **What & Why**: Clarify in the _Disk-Aware Materialization Mandate_ contract that automatic `paths.*Roots` materialization requires at least one non-placeholder file (excluding empty directories and case-insensitive `.gitkeep`, `.DS_Store`, `Thumbs.db`, and `*.sample` files).

### Verification Sequence

1. **RED**: Run `npm test -- tests/sync_env_scripts.test.ts tests/validate_audit_config.test.ts` after adding the new test cases and confirm the expected failures.
2. **GREEN**: Apply the changes in `src/cli/sync_env_scripts.ts`, `src/suites/architecture/validate_audit_config.ts`, and `.auditor/audit.config.ts`; re-run `npm test -- tests/sync_env_scripts.test.ts tests/validate_audit_config.test.ts` and verify 100% pass.
3. **Full Gate**: Run `npm run auditor:fix`, `npm run test:coverage`, and `npm run build` (`auditor:full` + `vp pack` (Vite+ package bundler) + `auditor:post-build`), verifying exit code `0`, `0` errors, and `0` warnings.
