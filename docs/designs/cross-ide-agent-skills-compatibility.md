# Cross-IDE Compatibility for Agent Skills and AGENTS.md in @francogp/auditor

- **Author**: Franco Gastón Pellegrini
- **Status**: Proposed
- **Date**: 2026-12-10

---

## Overview

This design defines the changes required for `@francogp/auditor` Agent Skills and `AGENTS.md` hierarchy to comply with official open standards (`agentskills.io` and `AGENTS.md`) across Antigravity, OpenAI Codex CLI, Claude Code, Cursor, VS Code / GitHub Copilot, Gemini CLI, Windsurf, and OpenCode.

The scope covers strict YAML frontmatter validation in `validate_agent_plugin.ts`, fixing out-of-spec in-house skills, deterministic symlink/junction projection and reconciliation in `auditor fix` (for `.agents/skills/` in consumer projects and `.claude/skills/` when `agentPlugin.claudeCode` is enabled, defaulting to `true`), and shipping a `.claude-plugin/plugin.json` manifest in the package.

## The Problem

1. **Non-compliant `description` length in `SKILL.md`**: Five in-house skills under `.agents/skills/` exceed the hard 1,024-character limit defined by `agentskills.io` (`auditor`: 3,707; `architecture`: 1,112; `systematic-debugging`: 1,060; `learn-with-docs`: 1,056; `domain-type-first`: 1,026). OpenAI Codex CLI enforces this limit strictly and rejects loading each skill with `invalid description: exceeds maximum length of 1024 characters`.
2. **Auditor skills invisible outside Antigravity in consumer projects**: In consumer repositories, `src/cli/init_agent.ts` only registers `.agents/plugins.json` and `.agents/skills.json` (Antigravity-specific), while `host-duplicate-auditor-skill` in `src/suites/architecture/validate_agent_plugin.ts` forbids auditor skills under `.agents/skills/`. Codex CLI, Claude Code, Cursor, VS Code / GitHub Copilot, Windsurf, and OpenCode do not read `.agents/skills.json`; they scan `.agents/skills/` (or `.claude/skills/` in Claude Code), so they discover zero `@francogp/auditor` skills.
3. **Claude Code incompatibility and missing lifecycle reconciliation**: Claude Code does not natively scan `.agents/skills/`; it requires `.claude/skills/` or a package with `.claude-plugin/plugin.json`. In addition, when projecting links toward `@francogp/auditor/.agents/skills` or `.agents/skills/`, future `@francogp/auditor` updates can add, rename, or remove skills, leaving broken or stale links unless `auditor fix` recreates and prunes the links it manages.

## Goals

- Extend `skill-invalid-yaml-frontmatter` in `validate_agent_plugin.ts` to validate the `agentskills.io` specification for custom/in-house skills (`!isLocked` in `@francogp/auditor` and consumer projects), while skipping third-party locked skills (`skills-lock.json`) completely (zero errors, zero warnings):
  - `name`: 1–64 characters, lowercase kebab-case format (`^[a-z0-9]+(-[a-z0-9]+)*$`) validated without `.trim()`, matching the parent directory name.
  - `description`: maximum 1,024 characters (`fixable: false`, never auto-truncated by `auditor fix`), enforced as a blocking `error` for custom/in-house skills (`!isLocked`).
  - `compatibility`: when present on custom/in-house skills (`!isLocked`), non-empty string of 1–500 trimmed characters (`severity: 'error'`, `fixable: false`).
- Shorten the five `@francogp/auditor` in-house skills whose `description` currently exceeds 1,024 characters to meet the specification.
- Set `agentPlugin.claudeCode: true` by default in `DEFAULT_AUDIT_CONFIG.agentPlugin` and `AgentPluginAuditor.defaultConfig`.
- Make `auditor fix` project, refresh, and prune symlinks/junctions (`'junction'` on Windows, `'dir'` on POSIX) for all active skills:
  - In consumer projects (skipped when `isSelfProviderProject` identifies `@francogp/auditor` itself via `src/core/auditConfig.ts`): project skills from the resolved `@francogp/auditor` package `.agents/skills` into `.agents/skills/`.
  - When `agentPlugin.claudeCode` is `true` (and `agentPlugin.enabled` is not `false`): project active skills into `.claude/skills/`.
  - Recreate outdated links and remove stale auditor-created links when a skill is removed or renamed, leaving host project custom skills intact.
- Ship a `.claude-plugin/plugin.json` manifest in `@francogp/auditor` to enable future `/plugin install` distribution in Claude Code.
- Coordinate `.gitignore` rules (`CORE_GITIGNORE_REQUIREMENTS` in `src/core/gitIgnoreRegistry.ts`, enforced by `validate_git_config`) so projected symlinks and `.agents/skills/.gitignore` are ignored without hiding host custom skills.

## Non-Goals

- Physically copying or duplicating skill directories into `.claude/skills/`, `.cursor/skills/`, or `.github/skills/`.
- Generating legacy `.cursorrules` or duplicate `.github/copilot-instructions.md` files, as Cursor and GitHub Copilot natively read `AGENTS.md` and `.agents/skills/`.
- Auto-truncating `description` strings in `auditor fix`.
- Committing `node_modules`-dependent symlinks, `.agents/skills/.gitignore`, or `.claude/skills/` projections into Git.
- Generating `CLAUDE.md` files (neither at the root nor inside nested DOX subdirectories); `AGENTS.md` is used exclusively, relying on native support in Claude Code >= v2.1.277, Codex, Cursor, Copilot, Antigravity, Gemini CLI, Windsurf, and OpenCode.

## Critical User Journeys (CUJs)

### CUJ 1: Cross-IDE discovery after running `auditor fix`

- **Given**: A consumer repository with `@francogp/auditor` installed and its own custom skills in `.agents/skills/`.
- **When**: The developer runs `auditor fix` and opens the project in Codex CLI, Claude Code, Cursor, or VS Code Copilot.
- **Then**: Each target IDE discovers both `@francogp/auditor` skills and host project skills, with zero duplicate files or untracked links in `git status`.

### CUJ 2: Skill updates in future `@francogp/auditor` releases

- **Given**: A consumer project with previously projected links where a new version of `@francogp/auditor` added a skill, renamed another, and removed a third.
- **When**: The developer runs `auditor fix`.
- **Then**: New links are created, existing links are refreshed, and stale auditor-created links are removed from `.agents/skills/` and `.claude/skills/`, while consumer custom skills remain untouched.

### CUJ 3: Blocking failure on `agentskills.io`-incompatible frontmatter

- **Given**: A developer creates or edits a custom skill in `@francogp/auditor` or a consumer project with `description` longer than 1,024 characters or `name` differing from its parent directory.
- **When**: `auditor` or `auditor fix` runs.
- **Then**: `skill-invalid-yaml-frontmatter` reports a blocking error with the exact constraint, and `auditor fix` does not truncate or alter `description` semantics.

## Technical Plan (Architecture)

### 1. Strict `agentskills.io` validation (`src/suites/architecture/validate_agent_plugin.ts`)

- **Extend `validateSkillName`**: for custom/in-house skills (`!isLocked`), validate `parsed.name` without `.trim()` for length `1..64` characters, format `^[a-z0-9]+(-[a-z0-9]+)*$`, and exact parent directory match (`ruleId: 'skill-invalid-yaml-frontmatter'`, `severity: 'error'`).
- **Extend `validateSkillDescription`**: run the `<= 1024` check on `ctx.parsed.description.trim().length` only for custom/in-house skills (`!ctx.isLocked`, `severity: 'error'`, `fixable: false`). Third-party locked skills (`ctx.isLocked` in `skills-lock.json`) are skipped completely for `agentskills.io` length/format rules (emitting neither errors nor warnings, since consumers cannot edit them).
- **Add `validateSkillCompatibility`**: for custom/in-house skills (`!ctx.isLocked`), when `compatibility` is present in frontmatter, require `typeof === 'string'` and `1..500` non-empty trimmed characters (`ruleId: 'skill-invalid-yaml-frontmatter'`, `severity: 'error'`, `fixable: false`). Skip for `ctx.isLocked`.
- **Fix in-house skills**: shorten the five `@francogp/auditor` descriptions currently exceeding 1,024 characters (`auditor`, `architecture`, `systematic-debugging`, `learn-with-docs`, `domain-type-first`) while preserving their primary triggers.

### 2. SSoT Configuration (`src/core/auditConfigTypes.ts`, `src/core/auditConfigDefaults.ts`, and `src/suites/architecture/validate_agent_plugin.ts`)

- Extend `AuditAgentPluginConfig` with `readonly claudeCode?: boolean;` (alongside existing `enabled: boolean`, default `true`).
- Set `claudeCode: true` by default in both `DEFAULT_AUDIT_CONFIG.agentPlugin` and `AgentPluginAuditor.defaultConfig`.

### 3. Symlink synchronization and reconciliation engine (`agentSkillsSync.ts` under `src/core/`)

A dedicated module manages directory links idempotently across platforms, sharing canonical package-root and skill discovery with `src/core/lockedSkills.ts`:

- **Dynamic package resolution (npm / yarn / pnpm / hoisted monorepos)**: resolve the `@francogp/auditor` root dynamically from `projectRoot` via `createRequire(path.join(projectRoot, 'package.json')).resolve('@francogp/auditor/package.json')` (falling back to `import.meta.dirname`) and inspect skill directories with `fs.statSync` so symlinked pnpm store entries are discovered.
- **Helper `createDirLink(targetAbs, linkAbs, platform?)`**:
  - On Windows (`'win32'`): creates a directory junction via `fs.symlinkSync(targetAbs, linkAbs, 'junction')`, requiring neither administrator privileges nor Developer Mode.
  - On POSIX (Linux/macOS): computes `path.relative(path.dirname(linkAbs), targetAbs)` and creates a directory symlink via `fs.symlinkSync(relTarget, linkAbs, 'dir')`.
  - Creates `path.dirname(linkAbs)` recursively; if an existing broken or mismatched symlink sits at `linkAbs`, removes it first (`fs.unlinkSync`, or `fs.rmSync` fallback if needed for Windows junctions); if a regular directory or file exists at `linkAbs`, skips creation (`EEXIST` guard) and records it in `skippedPhysicalCollisions`.
- **Phase A — Projection into `.agents/skills/` (consumer projects only; skipped when `isSelfProviderProject` is `true`)**:
  1. Discovers active auditor skills in `<auditorPkgRoot>/.agents/skills/` (subdirectories containing `SKILL.md`).
  2. Scans `<projectRoot>/.agents/skills/` directly with `fs.readdirSync` + `fs.lstatSync` and resolves raw targets (`path.resolve(path.dirname(entryPath), rawTarget)` normalized via `normalizePosixPath` / `isPathContained` from `src/core/safePath.ts`) to match hoisted or local `node_modules/@francogp/auditor/.agents/skills/<name>` paths:
     - If an auditor-owned symlink points to a removed or renamed skill, deletes it.
     - If its target is outdated or broken, unlinks it so it is recreated.
     - Regular directories with colliding names are skipped and left to `host-duplicate-auditor-skill`.
  3. Creates missing links for every active auditor skill.
  4. Generates `.agents/skills/.gitignore` with LF (`\n`) endings using:
     - Line 1: `# Auto-generated by @francogp/auditor — do not edit`
     - Sorted anchored entries without trailing slash (`/<skill-name>`, because Git evaluates symlinks as files and unanchored names match nested files).
     - `.agents/skills/.gitignore` is statically registered in `CORE_GITIGNORE_REQUIREMENTS` (`src/core/gitIgnoreRegistry.ts`, applicable when `agentPlugin.enabled !== false && !isSelfProviderProject(projectRoot)`) so it is ignored by the root `.gitignore`, producing zero tracked diffs on auditor updates while leaving host custom skills unignored.
- **Phase B — `.claude/skills/` mirror (in `@francogp/auditor` and consumer projects when `agentPlugin.claudeCode !== false`)**:
  1. Ensures `.claude/skills/` exists at runtime (while `.claude/skills/` is statically registered in `CORE_GITIGNORE_REQUIREMENTS` in `src/core/gitIgnoreRegistry.ts` when `agentPlugin.enabled !== false && agentPlugin.claudeCode !== false`, and `.claude` is added to `ALWAYS_IGNORE_DIRS` in `src/core/canonicalIgnoreRegistry.ts` so regular files inside `.claude/` are not scanned by DOX or coverage suites).
  2. Performs a clean rebuild: scans `.claude/skills/` with `fs.lstatSync`, removes all existing symlinks (preserving regular directories and files), and creates single-hop links for every active skill—pointing directly to `<auditorPkgRoot>/.agents/skills/<name>` for auditor-owned skills (avoiding Windows junction-to-junction chains) and to `.agents/skills/<name>` for host custom skills—skipping any collision with a regular directory.
- **Invocation points**: called from `src/cli/init_agent.ts` (`initAgentSkill`) and `src/suites/architecture/validate_agent_plugin.ts` in `--fix` mode (`auditor fix`), preserving the two-site pattern used by `syncGitSafetyHook`. When `initAgentSkill` runs on `isSelfProviderProject`, it still executes Phase B (skipping only `.agents/plugins.json`, `.agents/skills.json`, and Phase A) and reflects sync mutations in its `created` boolean.

### 4. Coordination with `validate_agent_plugin.ts` and `BaseAuditor` contracts

- **`collectFiles` symlink safety**: `processDirentEntry` (`src/core/auditorBase.ts:454-467`) already filters with `entry.isDirectory()` and `entry.isFile()`, both of which return `false` for POSIX symlinks and Windows junctions. Downstream documentation suites and `validate_agent_plugin.ts` `collectFiles(this.skillsRoots, ...)` therefore already skip projected auditor symlinks without per-suite filters.
- **`host-duplicate-auditor-skill`**: stays focused strictly on case-insensitive regular duplicate directories in `skillsRoots` (configured via `config.documentation.skillsRoots`, defaulting to `['.agents/skills']`) and `skills-lock.json` entries.
- **New rule `agent-skills-links-out-of-sync`**:
  - Added to `AGENT_PLUGIN_RULES` and `AgentPluginRuleId`, with `ruleRemediationPhases: 'setup'`, `ruleDescriptions['agent-skills-links-out-of-sync']: 'Skill links or gitignore out of sync'` (`Agent: Skill links or gitignore out of sync` = 43 chars `<= 50`), and a 4-part guide in `ruleRemediations`.
  - Scans `skillsRoots` and `.claude/skills/` directly via `syncAllAgentSkills({ ..., dryRun: !this.isFixActive() })` (reusing the sync engine directly rather than `collectFiles` or separate diffing logic), emitting `severity: 'error'` on `.agents/skills/.gitignore` or `.claude/skills` when links or `.gitignore` are out of sync.
  - Wired via a `RuleFixContext<'agent-skills-links-out-of-sync'>` wrapper in `ruleFixers`, gated in `checkGating()` when `agentPlugin.enabled === false`, skipping `.claude/skills/` when `agentPlugin.claudeCode === false`, and skipping Phase A when `isSelfProviderProject` is `true`. In `--fix` mode, `AgentPluginAuditor.runAudit()` coordinates with `tryAutoFixPlugin` so `syncAllAgentSkills` executes at most once per pass.
- **Node.js 26 `--permission` contract**: `validate_agent_plugin.ts` must verify `fs.lstatSync`/`fs.readlinkSync` under `--allow-fs-write=scratch` (check mode) and declare `--allow-fs-write=*` in `requiredPermissions` (or verify via real `node --permission` canary) for `fs.symlinkSync` (`'dir'` and `'junction'`) in `--fix` mode.

### 5. Claude Code plugin manifest (`.claude-plugin/plugin.json`)

- Create `.claude-plugin/plugin.json` at the root of `@francogp/auditor` with `$schema: "https://anthropic.com/claude-code/plugin.schema.json"`, `name: "auditor"`, `version` synchronized with `package.json` (via `version.syncTargets` or verified in tests), `description`, `author: { "name": "Franco Gastón Pellegrini" }`, and `"skills": "./.agents/skills"` without duplicating skill folders in the npm package.
- Add `".claude-plugin"` to `package.json#files` and `.claude-plugin/plugin.json` to `coverage.exemptGlobs` in `.auditor/audit.config.ts` (with a `reason` >= 15 chars).

### 6. Architecture flow diagram

```mermaid
flowchart TD
  SRC["Single Source of Truth: resolved @francogp/auditor .agents/skills + host .agents/skills"] --> SYNC["auditor fix / init_agent (agentSkillsSync)"]
  SYNC -->|"Consumer only (Phase A)"| AGENTS_DIR[".agents/skills/"]
  SYNC -->|"claudeCode !== false (Phase B, single-hop)"| CLAUDE_DIR[".claude/skills/"]
  AGENTS_DIR -->|"Symlinks/junctions + anchored .gitignore"| TOOLS_A["Codex, Cursor, Copilot, Windsurf, OpenCode"]
  AGENTS_DIR -->|".agents/skills.json + .agents/plugins.json"| TOOLS_B["Antigravity"]
  CLAUDE_DIR -->|"Full symlink rebuild + root .gitignore"| TOOLS_C["Claude Code"]
  ROOT_AGENTS["Root & nested AGENTS.md (no CLAUDE.md)"] --> TOOLS_A
  ROOT_AGENTS --> TOOLS_B
  ROOT_AGENTS --> TOOLS_C
```

## Alternatives Considered

### Alternative A: Use `.git/info/exclude` or root `.gitignore` for auditor skills in `.agents/skills/`

- **Pros**: `.git/info/exclude` creates no files in the working tree; root `.gitignore` is visible to the entire team.
- **Cons**: `.git/info/exclude` requires resolving `git rev-parse --git-common-dir` in `git worktree` setups and does not apply outside Git; root `.gitignore` adds one line per skill (currently ~73) and causes frequent diffs whenever the auditor skill catalog changes.
- **Reason for Rejection**: Generating `.agents/skills/.gitignore` via `auditor fix` and ignoring `.agents/skills/.gitignore` itself in root `.gitignore` keeps the root `.gitignore` clean and eliminates tracked Git diffs across auditor upgrades.

### Alternative B: Target-based filtering or `.claude/skills/.auditor-links.json` manifest to prune `.claude/skills/` symlinks

- **Pros**: Preserves user-created manual symlinks in `.claude/skills/` pointing outside `.agents/skills/`.
- **Cons**: Adds ownership logic or an extra state file that can drift if deleted manually.
- **Reason for Rejection**: Since `.claude/skills/` is a local Git-ignored mirror, rebuilding all symlinks from scratch on every `auditor fix` (while preserving regular directories) prevents orphaned links without maintaining a separate manifest file or target-filtering logic.

### Alternative C: Generate a root `CLAUDE.md` importing `@AGENTS.md`

- **Pros**: Guarantees `AGENTS.md` ingestion in Claude Code versions older than `v2.1.277`.
- **Cons**: Adds an IDE-specific file to the repository root and overrides Claude Code >= `v2.1.277` native fallback.
- **Reason for Rejection**: `AGENTS.md` is used as the sole project instruction file, leveraging native support in Claude Code >= `v2.1.277` and other IDEs.

### Alternative D: Physically copy skill directories or commit symlinks in Git

- **Pros**: Skills are present after `git clone` without running `auditor fix`.
- **Cons**: Duplicates currently ~73 skills in Git (causing drift and conflicting with `host-duplicate-auditor-skill`) or fails on Windows without `core.symlinks` or elevated privileges.
- **Reason for Rejection**: Directory junctions on Windows and relative symlinks on POSIX regenerated locally by `auditor fix` and ignored by Git preserve a single source of truth.

### Alternative E: Auto-truncate `description` to 1,024 characters in `auditor fix`

- **Pros**: Fixes length violations automatically without human intervention.
- **Cons**: Blind truncation removes activation trigger keywords and degrades agent skill selection accuracy.
- **Reason for Rejection**: The rule must fail without auto-truncation (`fixable: false`) so descriptions are summarized while preserving semantic triggers.

## Non-Functional Requirements

- **Windows / POSIX Compatibility**: Uses `'junction'` on Windows (no `SeCreateSymbolicLinkPrivilege` required) and relative `'dir'` symlinks on POSIX.
- **Performance**: Synchronization operates locally on currently ~73 skill entries using metadata and directory/gitignore calls (`readdirSync`, `lstatSync`, `readlinkSync`, `mkdirSync`, `symlinkSync`, `unlinkSync`, `writeFileSync`; target: `< 50 ms` on local SSDs), and `collectFiles` skips symlinks so consumer audits do not re-scan `node_modules/@francogp/auditor`.
- **Rollout and Rollback**: Setting `agentPlugin.claudeCode: false` in `.auditor/audit.config.ts` stops `.claude/skills/` generation and skips `.claude/skills/` checks; deleting `.claude/skills/`, `.agents/skills/.gitignore`, and the projected auditor symlinks inside `.agents/skills/` reverts all local links without affecting tracked files.

## Detailed Implementation Plan

### Target Files to Create/Modify

#### 1. `src/core/auditConfigTypes.ts` (Modify)

- **Type / Scope**: TypeScript Config Schema
- **Proposed Changes**: Add `readonly claudeCode?: boolean;` to the `AuditAgentPluginConfig` interface.

#### 2. `src/core/auditConfigDefaults.ts` (Modify)

- **Type / Scope**: Default Config SSoT
- **Proposed Changes**: Set `claudeCode: true` by default inside `DEFAULT_AUDIT_CONFIG.agentPlugin`.

#### 3. `src/core/canonicalIgnoreRegistry.ts` (Modify)

- **Type / Scope**: Canonical Ignore Registry
- **Proposed Changes**: Add `'.claude'` to `ALWAYS_IGNORE_DIRS` so regular directories/files preserved inside `.claude/skills/` are excluded from DOX, coverage, and documentation scans.

#### 4. `src/core/gitIgnoreRegistry.ts` (Modify)

- **Type / Scope**: GitIgnore SSoT Registry
- **Proposed Changes**: Register two requirements inside `CORE_GITIGNORE_REQUIREMENTS`:
  - `claude-skills`: `pattern: '.claude/skills/'`, `samplePath: '.claude/skills/auditor/SKILL.md'`, `reason: 'Local Claude Code mirror symlinks managed by auditor fix'`, `isApplicable: (config) => config.agentPlugin?.enabled !== false && config.agentPlugin?.claudeCode !== false`.
  - `auditor-skills-gitignore`: `pattern: '.agents/skills/.gitignore'`, `samplePath: '.agents/skills/.gitignore'`, `reason: 'Generated ignore list for projected auditor skill symlinks'`, `isApplicable: (config) => config.agentPlugin?.enabled !== false`.

#### 5. `agentSkillsSync.ts` under `src/core/` (Create)

- **Type / Scope**: Core Runtime Module (Node.js 26+ Native)
- **Proposed Changes**: Implement and export the deterministic symlink/junction engine, sharing package/skill discovery with `src/core/lockedSkills.ts` and reusing `isPathContained`, `normalizePosixPath` (`src/core/safePath.ts`), `tryOrNull` (`src/core/safeUtils.ts`), and `isSelfProviderProject` (`src/core/auditConfig.ts`):
  - Interfaces:
    - `AgentSkillsSyncOptions`: `{ readonly projectRoot: string; readonly config?: AuditEngineConfig; readonly skillsRoots?: readonly string[]; readonly dryRun?: boolean; readonly platform?: NodeJS.Platform }`
    - `AgentSkillsSyncResult`: `{ readonly created: readonly string[]; readonly updated: readonly string[]; readonly pruned: readonly string[]; readonly gitignoreUpdated: boolean; readonly claudeCreated: readonly string[]; readonly claudePruned: readonly string[]; readonly skippedPhysicalCollisions: readonly string[] }`
  - `resolveAuditorPackageRoot(projectRoot)`: checks direct `node_modules/@francogp/auditor` and falls back to `createRequire(path.join(projectRoot, 'package.json')).resolve('@francogp/auditor/package.json')`, returning `null` if not installed (without falling back to `import.meta.dirname` so isolated projects/tests without the package do not project repo skills).
  - `isAuditorOwnedSkillSymlinkTarget(targetPath)`: checks whether a resolved POSIX-normalized target path points inside `node_modules/@francogp/auditor/.agents/skills/`.
  - `isManagedAuditorSkillSymlink(entryPath, projectRoot)`: uses `fs.lstatSync` + `fs.readlinkSync`, resolves relative targets via `path.resolve(path.dirname(entryPath), rawTarget)`, normalizes backslashes, and checks containment via `isAuditorOwnedSkillSymlinkTarget`.
  - `createDirLink(targetAbs, linkAbs, platform?)`: creates parent dirs, unlinks broken/mismatched symlinks (with `fs.rmSync` fallback for Windows junctions), skips with `skippedPhysicalCollisions` if a regular file/directory exists (`EEXIST` guard), and creates `'junction'` on `win32` or relative `'dir'` on POSIX.
  - `syncAuditorSkillsToProject(options)`: Phase A (consumer projects only), projecting active skills, pruning stale auditor symlinks, and writing `.agents/skills/.gitignore` (`# Auto-generated by @francogp/auditor — do not edit\n` + sorted `/<skill-name>` entries + `\n`).
  - `syncClaudeSkillsMirror(options)`: Phase B, rebuilding `.claude/skills/` symlinks with single-hop direct targets while preserving regular directories/files.
  - `syncAllAgentSkills(options)`: orchestrates Phase A (skipped when `isSelfProviderProject` is `true`) and Phase B (when `claudeCode !== false`), returning `AgentSkillsSyncResult` without mutating disk when `dryRun: true`.

#### 6. `src/core/AGENTS.md` (Modify)

- **Type / Scope**: DOX Index
- **Proposed Changes**: Register `agentSkillsSync.ts` under `## Key Files` with a concise summary of its responsibility.

#### 7. `src/cli/init_agent.ts` (Modify)

- **Type / Scope**: CLI Registrator
- **Proposed Changes**: Invoke `syncAllAgentSkills({ projectRoot: targetDir, config, dryRun: options.dryRun })` inside `initAgentSkill` so Phase B still runs on `isSelfProviderProject` (while Antigravity `.agents/plugins.json`/`.agents/skills.json` and Phase A are skipped on `isSelfProviderProject`), and incorporate `syncAllAgentSkills` changes into `initAgentSkill`'s returned `created` boolean.

#### 8. `src/suites/architecture/validate_agent_plugin.ts` (Modify)

- **Type / Scope**: Architecture Suite (`AgentPluginAuditor`)
- **Proposed Changes**:
  - Update `defaultConfig` to `{ enabled: true, gitSafetyHook: true, claudeCode: true }`.
  - Update `requiredPermissions` if needed for `fs.symlinkSync` under Node.js 26 `--permission`.
  - Extend `validateSkillName` for custom skills (`!isLocked`) to enforce `1..64` characters, `^[a-z0-9]+(-[a-z0-9]+)*$`, and exact parent directory match without `.trim()`.
  - Extend `validateSkillDescription` for custom skills (`!ctx.isLocked`) to enforce `<= 1024` characters (`severity: 'error'`, `fixable: false`), skipping third-party locked skills (`ctx.isLocked`) completely so zero errors or warnings are emitted.
  - Add `validateSkillCompatibility` for custom skills (`!ctx.isLocked`) to validate `1..500` non-empty trimmed characters (`ruleId: 'skill-invalid-yaml-frontmatter'`, `severity: 'error'`, `fixable: false`), skipping `ctx.isLocked`.
  - Keep `host-duplicate-auditor-skill` scoped strictly to case-insensitive regular duplicate directories and `skills-lock.json` entries.
  - Register `agent-skills-links-out-of-sync` in `AGENT_PLUGIN_RULES` and `AgentPluginRuleId` (`ruleRemediationPhases: 'setup'`, `ruleDescriptions: 'Skill links or gitignore out of sync'`, 4-part `ruleRemediations`, `severity: 'error'`, `RuleFixContext` wrapper in `ruleFixers`, `checkGating()` handling), calling `syncAllAgentSkills({ projectRoot: this.projectRoot, config, skillsRoots: this.skillsRoots, dryRun: !this.isFixActive() })` once per `runAudit()` pass.

#### 9. In-house skills with `description > 1024` characters (Modify — 5 files)

- **Type / Scope**: Agent Skills Frontmatter (`.agents/skills/auditor/SKILL.md`, `.agents/skills/architecture/SKILL.md`, `.agents/skills/systematic-debugging/SKILL.md`, `.agents/skills/learn-with-docs/SKILL.md`, `.agents/skills/domain-type-first/SKILL.md`)
- **Proposed Changes**: Summarize each `description: >-` field to `<= 1024` characters while preserving primary activation triggers.

#### 10. `.claude-plugin/plugin.json` (Create)

- **Type / Scope**: Claude Code Plugin Manifest
- **Proposed Changes**: Declare `{ "$schema": "https://anthropic.com/claude-code/plugin.schema.json", "name": "auditor", "version": "<synced with package.json>", "description": "...", "author": { "name": "Franco Gastón Pellegrini" }, "skills": "./.agents/skills" }` without duplicating skill folders.

#### 11. `package.json` (Modify)

- **Type / Scope**: NPM Package Manifest
- **Proposed Changes**: Add `".claude-plugin"` to `"files"` so the manifest is included in the published tarball.

#### 12. `.auditor/audit.config.ts` (Modify)

- **Type / Scope**: Auditor SSoT Config
- **Proposed Changes**: Add `{ glob: '.claude-plugin/plugin.json', reason: 'Claude Code plugin manifest referencing .agents/skills' }` to `coverage.exemptGlobs`, register `.claude-plugin/plugin.json` in `version.syncTargets`, and materialize `claudeCode: true` under `agentPlugin` as required by `tests/no_implicit_config_defaults.test.ts`.

#### 13. `agent_skills_sync.test.ts` under `tests/` (Create)

- **Type / Scope**: Unit & Filesystem Integration Tests
- **Proposed Changes**: Verify initial link creation, hoisted/pnpm package resolution, refresh on changes, pruning of stale symlinks for removed or renamed skills, preservation of custom skills in `.agents/skills/`, deterministic `.agents/skills/.gitignore` generation (`/<skill-name>`), single-hop `.claude/skills/` rebuild preserving regular directories and `EEXIST` collision safety, `'junction'` (`win32`) vs `'dir'` (POSIX), and a negative test confirming `collectFiles` skips projected symlinks/junctions.

#### 14. `tests/validate_agent_plugin.test.ts` and `tests/init_agent.test.ts` (Modify)

- **Type / Scope**: Suite & CLI Tests (RED-GREEN)
- **Proposed Changes**: Cover `name` whitespace/`> 64`/invalid kebab-case, `description > 1024` (`error` for custom skills, completely skipped with zero findings for third-party locked skills, `fixable: false`), `compatibility` empty/`> 500`, `agent-skills-links-out-of-sync` detection and `--fix` single-pass repair, `.claude-plugin/plugin.json` schema validation, `initAgentSkill` Phase B execution on `isSelfProviderProject`, and a real `node --permission` subprocess canary for `fs.symlinkSync`.

### Verification Plan

- **Unit & Integration Tests (RED-GREEN)**: Run `vp test run` on `agent_skills_sync.test.ts`, `tests/validate_agent_plugin.test.ts`, and `tests/init_agent.test.ts`, followed by `npm test` for the full test suite.
- **Static Analysis & Self-Audit**: Run `npm run auditor:lint` during implementation and `npm run auditor` upon completion (verifying DOX, coverage >= 82%, `validate_agent_plugin`, and `ratchet`).
- **Standards Validation, Package Hygiene & Real Canary Scenario**:
  - Verify all in-house/custom skills in `.agents/skills/` satisfy `name <= 64`, `description <= 1024`, and `compatibility <= 500`.
  - Validate `.claude-plugin/plugin.json` via Vitest JSON/schema checks in CI and `claude plugin validate . --strict` when Claude Code CLI is available.
  - Run `npm pack --dry-run` to confirm `.claude/` and `.agents/skills/.gitignore` are excluded from the tarball.
  - Run a real canary in a temporary consumer directory executing `auditor fix` under `node --permission`, verifying `.agents/skills/.gitignore`, `.claude/skills/`, and an upgrade simulation where a skill is removed and its stale symlink is pruned.

---

<!-- Provenance: Indicates initial structural drafting via EGM. -->

Drafted with EGM.
