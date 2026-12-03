# `@francogp/auditor` Architecture & Subsystem Contracts Catalog

Detailed subsystem contracts modularized from the root `AGENTS.md` so the root DOX stays concise and untruncated in agent context windows.

---

## 1. Setup Phase, Satellite Configs & Vite+ Governance

- **Absolute Priority of Setup Phase (`phase: 'setup'`)**: Infrastructure, configuration, runtime environment, dependency, and package script suites (`validate_audit_config`, `validate_tsconfig`, `validate_vite_plus_config`, `validate_stylelint_config`, `validate_dependency_minimums`, `validate_package_scripts`, etc.) MUST declare `phase: 'setup'`. Any setup error activates **Imperative Setup Blocking**, hiding downstream application findings until setup is healthy. In `--fix` mode, setup suites run before any code mutation (`resolveFixOrderWeight < 200`).
- **Mandatory AST Structural Integrity (`auditConfigAstValidator`, `validate_audit_config`)**: `.auditor/audit.config.ts` is parsed via TypeScript Compiler AST before dynamic import. Duplicate keys (`audit-config-duplicate-key`), duplicate array entries (`audit-config-duplicate-entry`), and missing explicit `enabled: true | false` flags (`audit-config-missing-enabled`) fail loudly. `paths.migrationsDir` defaults to `'database/migrations'` when `persistence.engine === 'sqlite'`.
- **Strict Subsystem Ignore Isolation & Sovereign Configuration**: Sub-auditors encapsulate their own ignores (`paths.ignoreGlobs`, `oxlint.ignoreGlobs`). Cross-polluting `paths.dataRoots`, `paths.demoRoots`, `paths.testRoots`, `paths.e2eRoots`, or `coverage.exemptGlobs` into another tool's ignores or `vite.config.ts` `lint.ignorePatterns` is prohibited. File-scoped `lint.overrides` derive dynamically from `paths.testRoots`, `paths.scriptsRoots`, and `paths.cliRoots` via `npm run auditor:fix`.
- **AST Rules Zero-Hardcoding Mandate**: Linter rules in `domainTypeOxlintPlugin.ts` MUST be pure AST visitors and MUST NEVER inspect directory path segments (`tests`, `cli`, `scripts`, etc.). Scoping belongs exclusively to `.auditor/audit.config.ts` (`paths.*`) and `DYNAMIC_TEST_OFF_RULES` / `DYNAMIC_SCRIPT_OFF_RULES` / `DYNAMIC_DEMO_OFF_RULES` in `src/core/auditConfigDefaults.ts`.
- **`vite.plugins.ts` Mandatory Auditing & Auto-Wiring**: `vite.plugins.ts` is developer-owned code and MUST ALWAYS be linted, formatted, and audited by default. `validate_vite_plus_config` auto-scaffolds and wires `./vite.plugins.ts` during `npm run auditor:fix`.
- **Automated Strong Typing on Satellite Configs**: `synchronizeViteConfigAst` automatically injects explicit TypeScript return types on Vite/Rollup callbacks in `vite.config.ts`. `typescript/explicit-function-return-type` is configured with `allowExpressions: true`.
- **Native Vite+/Oxlint Linter Plugins (`vitePlusConfig.lint.plugins`)**: Canonical default across Node.js 26+, Vitest, and Vue repos is `['vitest', 'node', 'promise', 'unicorn', 'typescript', 'vue', 'import', 'jsx-a11y']`. Undeclared plugins in `vite.config.ts` fail loudly (`vite-plus-undeclared-config-entry`).
- **Satellite Configs Guide**: See [./satellite-configs-sovereignty-guide.md](./satellite-configs-sovereignty-guide.md).

---

## 2. Sub-Auditor Contracts, Capabilities & Auto-Fix

- **Mandatory `AuditorOptions` Contract**: Every `BaseAuditor`, `FileScanAuditor`, and host extension MUST declare `id`, `name`, `description`, `family`, `packageName`, `icon`, `ruleDescriptions`, `ruleRemediations` (4-section structure: `Root Cause`, `Diagnosis`, `Canonical Solution`, `Example / Command`), `ruleRemediationPhases` (`setup` -> `prune` -> `dedup` -> `contracts` -> `behavior` -> `hygiene` -> `polish`), `requiredPermissions`, `ruleCapabilities` (`speed`, `phase`, `md`, `ast`, `changedOnly`, `critical`), `ruleFixers`, `configKey`, `defaultConfig` (`enabled: boolean`), and `criticalConfig`. See [./sub-auditor-authoring-guide.md](./sub-auditor-authoring-guide.md) and [./remediation-order-guide.md](./remediation-order-guide.md).
- **Single Options Object & Dedicated `audit()` / `fix()` API**: Constructors accept a single typed options object (zero positional params). Execution uses `auditor.audit(astContext?)` and `auditor.fix(astContext?)`.
- **Canonical `ViolationInput` (`file`, `col`)**: Legacy aliases `filePath` and `column` are eradicated.
- **Zero False-Fix & Function Identity Deduplication**: Findings report `fixable: true` ONLY when a mechanical fixer exists (`ruleFixers`, `declareFileSubAuditor`, `declarePatternSubAuditor`, `configFiles`). Shared `audit`/`fix` references execute strictly once per document (`Set<Function>`).
- **Strict Serial Auto-Fix (`concurrency = 1`)**: `auditor fix` runs sequentially across 4 phases (Bootstrap -> Structural/AST -> Third-Party Linters -> Final Formatting).
- **Third-Party Tool Policy (`usesThirdPartyTool`)**: Suites invoking external binaries MUST declare `thirdPartyToolPolicy` and `explainSatelliteConfig` (or explicit `undefined` if no satellite config exists).
- **AST Traversing & Extension Hygiene**: Never use `RegExp` to parse `.ts`, `.js`, or `.vue` `<script>` code; use `SharedAstContext` / TypeScript Compiler AST and `scanFilesSinglePass`. See [./extension-helpers-guide.md](./extension-helpers-guide.md).
- **Dynamic Suite Gating & Scaffolding**: Suites gate dynamically via `evaluateSuiteStatus()` and `createDefaultAuditConfigContent()` with zero hardcoded suite lists.
- **Post-Build Artifact Verification**: Suites with `phase: 'post-build'` run strictly via `npm run auditor:post-build`.

---

## 3. CLI, Permissions, Refactoring & Fallow Governance

- **Universal CLI Entrypoint (`isMainModule`) & Citty (`citty@^0.2.2`)**: All CLIs use `src/core/cli/cittyHarness.ts` and `isMainModule(import.meta.url, binaryAliases)`. Direct `process.argv` access and third-party arg parsers are prohibited.
- **Dynamic Script Permissions (`validate_package_scripts`)**: `--permission` flags in `package.json` are generated from `DEFAULT_PERMISSIONS` in `permissionGuard.ts`. `check` aliases `npm run auditor:lint`.
- **`BaseRefactorEngine` Parity**: All `auditor:<tool>` refactor engines inherit `BaseRefactorEngine<TFinding, TPlan>` and resolve files via `getScannableFiles()`.
- **Strict 3-Layer Interface Protection (`IBaseEntityRegistry`, `IRefactorEngine`)**: Singletons export masked by strict interfaces (`SuiteIgnoreRegistry: ISuiteIgnoreRegistry`, etc.) and verified at compile time (`AssertNever`) and runtime prototype checks.
- **Fallow Zero-Defect & Coupled Typing**: Never relax `fallow.maxTargetPriority` or `fallow.enforceTargets`. Internal coupling `import type` assertions stay unexported in `src/core/**` to preserve `rolldown-plugin-dts` bundling. `mapDeadCodeFindings()` merges root and nested `workspace_diagnostics`.
- **Subsystem Rules Reference**: See [./subsystem-rules-reference.md](./subsystem-rules-reference.md).

---

## 4. Console, DOX, Skills, Windows & Deployment Contracts

- **AI Compact Output vs. Human Box-Drawing Mode**: Default output is AI compact mode (no decorative emojis, uppercase ASCII `[OK]`/`[FAIL]`/`[Notice]`). Human mode (`human`, `:human`) uses `UnifiedTheme` Box-Drawing tables (`<= 80` cols, wide emojis only). Rule descriptions use positive health phrasing (`<= 50` chars with `packageName`).
- **Headless CI & `build:deploy` Safety**: Never run `npm run build:deploy` locally inside consumer projects. In `CI=true` / `AUDITOR_ENV=production`, suppress interactive AI hints and display Top 10 errors (`DEPLOY_TOP_ERRORS_LIMIT = 10`).
- **Dynamic Subauditor Conformance & Negative Isolation Tests**: Isolation tests must dynamically iterate `discoverAuditors()` and assert negative containment (`not.toContain('tests/**')`).
- **Locked Skills (`skills-lock.json`) & Upstream Ownership**: Update locked vendor skills only in their owner repo via `npm exec --yes -- skills update -p -y` (never hand-edit `computedHash`). Sync dependency upgrades with their corresponding skills. See [../../architecture/references/skills-lock.md](../../architecture/references/skills-lock.md).
- **Database Migrations (`database-migrations`)**: Fail-loud migrations, in-memory fixture testing, dual PostgreSQL/SQLite parity. See [../../architecture/references/database-migrations.md](../../architecture/references/database-migrations.md).
- **DOX, Mermaid & Markdown**: Root/child `AGENTS.md` keep the 6 canonical sections (`# Purpose`, `## Ownership`, `## Local Contracts`, `## Work Guidance`, `## Verification`, `## Child DOX Index`), optional `## Key Files`, English default (`config.documentation.language`), quoted Mermaid labels, and verified documented commands (`validate_documented_commands`).
- **Windows Defender & Smart App Control**: `setup-windows.ps1` registers `node_modules` exclusions and runs `Unblock-File`. Advise rebooting Windows first on unsigned binary blocks; if SAC persists, notify the user and run in compliant `auditor-node26:local` Linux Docker per [./windows-smart-app-control-docker-guide.md](./windows-smart-app-control-docker-guide.md).
- **Target Release Version Invariance**: Never downgrade SemVer versions in docs to silence `markdown-outdated-project-version`; run `npm run version:bump -- <type>` after explicit user selection.
- **Node.js Changelog Tracker**: Keep [../../../../docs/nodejs-changelog-tracker.md](../../../../docs/nodejs-changelog-tracker.md) synchronized whenever studying new Node.js releases or adopting runtime features.
