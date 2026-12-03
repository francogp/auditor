# Purpose

Modular static analysis and architecture verification suites for `@francogp/auditor`. Contains 55 domain-agnostic suites organized across 6 canonical families: `architecture/`, `domain_data/`, `persistence/`, `performance/`, `security/`, and `documentation/`.

## Ownership

Architecture & Tooling Engineers.

## Local Contracts

- **Family Organization**: Every suite resides in its canonical family directory.
- **Suite Naming Convention**: Generic suites follow `validate_<topic>.ts`.
- **Inheritance Mandate**: Every suite extends `BaseAuditor` or `FileScanAuditor`.
- **Oxlint-First Rule Migration Mandate**: Every static JS/TS/Vue code check that can be expressed as a native Rust Oxlint rule or a pure single-file AST visitor in `@francogp/domain-type` (`src/core/domainTypeOxlintPlugin.ts`) MUST be migrated to Oxlint and registered in `DEFAULT_CANONICAL_LINT_RULES` (`src/core/auditConfigDefaults.ts`) — preferring native Rust rules first when available. Never leave plugin rules unregistered or duplicate them inside Node.js `BaseAuditor` suites; reserve `BaseAuditor` suites strictly for cross-file graph checks, filesystem/config governance, and non-JS/TS assets (`.scss`, `.html`, `.md`, SQL).
- **Zero Hardcoded Paths Mandate**: Suites must NEVER hardcode literal fallback arrays (`?? ['src']`, `?? ['scripts']`). Roots must be resolved dynamically from `config.paths`, `DEFAULT_AUDIT_CONFIG.paths`, or constructor options using `resolveFileScanRoots(options, selector)`.
- **Single Options Object Mandate**: Sub-auditors must accept constructor arguments exclusively via a single typed options object (`options: FileScanRootsOptions = {}` or domain interface extending it). Positional arguments are strictly prohibited.
- **Mandatory Thematic Emojis (`icon`)**: Every suite declares its dedicated thematic emoji representing its domain.
- **Zero Untested Rules**: Every suite has a corresponding test in `tests/<suite_filename>.test.ts`.
- **Universal English Output & Dual Console Model Mandate**: All CLI outputs, terminal messages, progress logs, skip reasons, diagnostic violation messages (`addViolation({ message })`), rule descriptions (`ruleDescriptions`), package names (`packageName`), and remediation manuals (`ruleRemediations`) MUST be strictly and exclusively in 100% technical English. The console provides a strict dual output model: (1) Default AI mode emits minimal, token-efficient executive blocks without decorative emojis or Boxen frames (`[OK]`, `[FAIL]`). (2) Human mode (`human`, `--human`, `isHumanConsoleMode`) ONLY changes language to English, preserving full Box-Drawing frames, tables, speed badges (`🐇`, `🐢`, `🐘`), status icons (`✅`, `❌`, `⏭️`), step progression (`🔍 [X/Y]`), and emojis (`🎉`, `🚨`, `⚠️`, `🛠️`). Every sub-auditor MUST declare English `packageName: string` and English `ruleDescriptions: Record<TRuleId, string>`, with composed descriptions (`${packageName}: ${ruleDescription}`) strictly bounded to `<= 50` characters.
- **Universal Empirical Individual Timing Mandate**: Multi-rule suites must measure each declared rule individually using superclass execution wrappers (`this.runSubAuditorSync<T>`, `this.runSubAuditor<T>`, or `declareFileSubAuditor`). Synthetic duration division or duplicate batch stamping across rules is strictly prohibited. Calling `markRuleEvaluated` immediately prior to `runSubAuditorSync` is redundant boilerplate because `runSubAuditorSync` automatically marks the rule evaluated. Legacy batch methods (`runSubAuditorsBatch`, `runSubAuditorsBatchSync`) are strictly prohibited and fail loudly with an immediate runtime Error; monolithic external tools report individual rule telemetry directly via `this.reportRuleDuration(ruleId, durationMs)`. When a subsystem or directory does not exist or is disabled in config, suites must explicitly call `this.markRuleNotApplicable(ruleId, 'reason')` to prevent false passes with `(0 ms)` badges.
- **Explicit Suite Gating (`isSuiteGatingDisabled`) & Worker Cache Write Permissions**: Toggleable suites must check `if (this.isSuiteGatingDisabled(...)) return;` at the start of `runAudit()` (centralized in `FileScanAuditor.runAudit()` for file-scan suites) so gated suites return `status: 'skipped'` without blocking root configuration validators like `validate_audit_config` in `BaseAuditor.executeCore`. Furthermore, read-only workers default to `--allow-fs-write=scratch`; suites invoking external tools that write OS/temp caches (`validate_oxlint`, `validate_oxfmt`, `validate_similar_code`) must explicitly declare `'--allow-fs-write=*'` in `requiredPermissions`.

## Work Guidance

- Ensure all sub-auditors implement `toManifest()` accurately with description `<= 60` characters.
- Maintain pure English `packageName` and `ruleDescriptions` composed as `${packageName}: ${ruleDescription}` under `<= 50` characters.
- Use explicit 6-field orthogonal `ruleCapabilities` (`speed`, `phase`, `md`, `ast`, `changedOnly`, `critical`) via `createUniformRuleCapabilities` or `createRuleCapabilities` (never pass manual `fix` booleans or strings; `fix` is derived automatically from `ruleFixers` and `configFiles`), and use `this.scanFilesSinglePass(files, handlers)` backed by `WorkspaceFileCache` in multi-rule `BaseAuditor` suites.

## Verification

- Run all family suites: `vp test run tests/validate_*.test.ts` (or `npm test -- tests/validate_*.test.ts`)
- Run light speed suites: `npm run auditor:lint` (or `npm run auditor speed=light`)

## Child DOX Index

- [`architecture/AGENTS.md`](./architecture/AGENTS.md): Architectural integrity suites (Vue, GSAP, CSS, Fallow, Z-index, simplification, SCSS).
- [`documentation/AGENTS.md`](./documentation/AGENTS.md): Documentation integrity suites (DOX, links, markdownlint).
- [`domain_data/AGENTS.md`](./domain_data/AGENTS.md): Domain modeling and O(1) data structure suites.
- [`persistence/AGENTS.md`](./persistence/AGENTS.md): Persistence integrity and SQL anti-pattern suites.
- [`performance/AGENTS.md`](./performance/AGENTS.md): Web performance, asset budgets, Core Web Vitals, and database query optimization suites.
- [`security/AGENTS.md`](./security/AGENTS.md): Security hardening, secret leak detection, ReDoS prevention, and OWASP compliance suites.
