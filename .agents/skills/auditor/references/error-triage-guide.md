# Master Audit Error Triage and Remediation Guide

This guide provides a comprehensive reference for diagnosing and resolving errors detected by `@francogp/auditor`, its official sub-auditors, and custom host extensions.

---

## 🚀 On-Demand Terminal Remediation Guides (`auditor guide`)

Since version 7.1.6, every sub-auditor and host extension **mandatorily defines step-by-step diagnostic and remediation guides** for 100% of its declared rules (`ruleRemediations`).

Any guide can be rendered on demand in the console with zero text truncation and Box-Drawing formatting:

```bash
# 1. By exact rule ID:
npm run auditor:guide <ruleId>
# Examples:
npm run auditor:guide coverage-missing-ledger
npm run auditor:guide audit-config-missing-section

# 2. By complete suite (displays all declared rules in the suite):
npm run auditor:guide suite=<suiteId>
# or simply:
npm run auditor:guide <suiteId>
# Examples:
npm run auditor:guide validate_audit_coverage
npm run auditor:guide validate_audit_config

# 3. By architectural family:
npm run auditor:guide family=<family>
# Examples:
npm run auditor:guide family=architecture
npm run auditor:guide family=persistence

# 4. Global index of available rules and suites:
npm run auditor:guide
```

---

## 🔍 Critical Errors Catalog and Triage Recipes

### 1. `coverage-missing-ledger`

- **Family**: `architecture` | **Suite**: `validate_audit_coverage`
- **Symptom**: A planned suite completed without generating its coverage ledger file in `scratch/audits/coverage/<suiteId>.json`.
- **Root Cause**:
  1. The sub-process exited with a non-zero code or uncaught runtime exception prior to `finishAudit()`.
  2. The suite lacks `await BaseAuditor.runCliIfMain(...)` or encountered an ESM top-level await cycle under Node.js 26+.
  3. Missing dependencies or invalid constructor options (`ruleRemediations`, `criticalConfig`, etc.).
- **Remediation**:
  1. Execute the suite in isolation to observe the full terminal stack trace:

     ```bash
     npm run auditor suite=<suiteId>
     ```

  2. Ensure the class inherits from `BaseAuditor` or `FileScanAuditor` and passes all required constructor fields.
  3. Ensure `BaseAuditor.runCliIfMain(import.meta.url, new YourAuditor())` is invoked at the bottom of the file.

---

### 2. `audit-config-missing-section`

- **Family**: `architecture` | **Suite**: `validate_audit_config`
- **Symptom**: A sub-auditor or extension declares a `configKey` (e.g. `valibot`, `oxlint`, `customExt`), but the section is missing in `.auditor/audit.config.ts`.
- **Remediation**:
  1. Run the automatic repair command:

     ```bash
     npm run auditor:fix
     ```

  2. Or manually add the configuration block with `enabled: true` to `.auditor/audit.config.ts`.

---

### 3. `audit-config-missing-file` / `audit-config-missing-path`

- **Family**: `architecture` | **Suite**: `validate_audit_config`
- **Symptom**: A file or directory path configured in `paths` or declared by a sub-auditor does not physically exist on disk.
- **Remediation**:
  1. Create the missing directory or file (e.g. migrations directory or source root).
  2. Or update `.auditor/audit.config.ts` to reference the correct relative path.

---

### 4. `audit-config-missing-gitignore-entry`

- **Family**: `architecture` | **Suite**: `validate_audit_config`
- **Symptom**: Missing temporary cache or log pattern in `.gitignore` (e.g. `scratch/`, `*.log`, `cache/`).
- **Remediation**:
  1. Run `npm run auditor:fix` to automatically inject missing requirements.
  2. Or append the required entry directly to your `.gitignore` file.

---

### 5. `audit-config-duplicate-key`

- **Family**: `architecture` | **Suite**: `validate_audit_config`
- **Symptom**: A property key is declared more than once in `.auditor/audit.config.ts` (e.g. two `coverage: { ... }` blocks). In JavaScript object literals, duplicate keys silently overwrite earlier declarations in memory during dynamic import.
- **Remediation**:
  1. Merge the duplicate blocks into a single property declaration.
  2. The diagnostic output reports the exact line and column numbers of both declarations.

---

### 6. `audit-config-duplicate-entry`

- **Family**: `architecture` | **Suite**: `validate_audit_config`
- **Symptom**: An array representing a unique set contains redundant items (e.g. `paths.srcRoots: ['src', 'src']`).
- **Remediation**:
  1. Run `npm run auditor:fix` to automatically deduplicate array elements.
  2. Or manually remove redundant entries from the array.

---

### 7. `audit-config-missing-enabled`

- **Family**: `architecture` | **Suite**: `validate_audit_config`
- **Symptom**: A declared subsystem object omits an explicit `enabled: boolean` declaration. To eradicate implicit blind spots, every declared toggleable subsystem block must explicitly declare its enabled state.
- **Remediation**:
  1. Run `npm run auditor:fix` to auto-inject `enabled: true` into declared blocks.
  2. Or explicitly declare `enabled: false` if the subsystem is intentionally deactivated.

---

### 8. `missing-clean-auditor-test` / `untested-auditor-rule`

- **Family**: `architecture` | **Suite**: `validate_auditor_tests`
- **Symptom**: A sub-auditor or extension lacks complete unit test coverage under the 6-point conformance contract.
- **Remediation**:
  1. Create or update the dedicated test file under `tests/`.
  2. Ensure the test file contains:
     - Construction verification via `validateAuditorConstruction(auditor)`.
     - Clean path testing with `errors === 0` and `status === 'passed'`.
     - Violation detection with `severity === 'error'` and `status === 'failed'`.
     - Warning verification (where applicable) with `warnings > 0`, `errors === 0`, and `status === 'passed'`.
     - Explicit verification of 100% of declared `ruleIds`.
     - Fixer verification (`fix: true`) when `fix: 'normal' | 'priority'`.

---

### 9. `fallow-refactoring-targets` / Architectural Debt

- **Family**: `architecture` | **Suite**: `validate_fallow`
- **Symptom**: A source file exceeds holistic refactoring priority and cyclomatic complexity limits.
- **Remediation**:
  1. Run `npm run auditor:complexity` to inspect function-level hotspots.
  2. Decompose large files by extracting pure composables, utility functions, or isolated sub-modules.
  3. **Autonomous Modularization (No Premature Halts)**: All complexity, duplication, and `Split high-impact file` findings are solvable in source code—execute the modularization autonomously without halting a repair loop to ask permission or propose `.auditor/audit.config.ts` relaxations. Only consult the developer about config thresholds when resolving the finding in source code is objectively impossible.

---

### 10. `cli-contracts-*` / CLI Contracts & Citty Governance

- **Family**: `architecture` | **Suite**: `validate_cli_contracts` (`phase: 'setup'`)
- **Symptom**: A script under `src/cli/`, `scripts/`, or root binaries accesses `process.argv`, uses banned parsers, or performs manual flag parsing.
- **Root Cause**:
  1. Direct or indirect access to `process.argv` (`cli-contracts-direct-argv-access`).
  2. Unauthorized CLI parser (`yargs`, `commander`, `minimist`, `node:util.parseArgs`) (`cli-contracts-banned-parser-library`).
  3. Homebrew argument inspection like `.startsWith('--')` or `args[0]` (`cli-contracts-homebrew-flag-parsing`).
  4. Missing declarative Citty contract (`cli-contracts-missing-citty-contract`).
- **Remediation**:
  1. Define command arguments declaratively using `defineCommand` from `@francogp/auditor` (`cittyHarness`).
  2. Consume options strictly via `run({ args })`.
  3. **CRITICAL GUARD**: Always wrap `runNormalizedMain(command)` with `if (isMainModule(import.meta.url))` to prevent catastrophic background execution storms during module imports.
  4. For comprehensive before/after examples and anti-patterns, consult [citty-cli-governance-guide.md](./citty-cli-governance-guide.md).

---

## 📋 Sub-Auditor Authoring Contract (`ruleRemediations`)

Every sub-auditor and host extension author MUST provide `ruleRemediations` in the `BaseAuditor` options:

```typescript
export class SampleAuditorExtension extends BaseAuditor<'sample-rule-a'> {
  constructor() {
    super({
      id: 'validate_sample_extension',
      name: 'Sample Extension',
      description: 'Validates business domain constraints',
      family: 'architecture',
      packageName: 'Sample',
      icon: '🔧',
      configKey: 'sampleExtension.enabled',
      defaultConfig: { enabled: true },
      criticalConfig: {},
      usesThirdPartyTool: false,
      ruleIds: ['sample-rule-a'],
      ruleDescriptions: {
        'sample-rule-a': 'Short description of the rule'
      },
      // MANDATORY CONTRACT:
      ruleRemediations: {
        'sample-rule-a': 'Step-by-step diagnostic and remediation guide.'
      },
      ruleCapabilities: createUniformRuleCapabilities(['sample-rule-a'], {
        speed: 'light',
        phase: 'normal',
        md: false,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      coverage: { include: ['src/**/*.ts'] }
    });
  }
}
```

Omitting `ruleRemediations` or omitting any declared rule causes `BaseAuditor` to fail loudly during instantiation (`throw new Error(...)`), ensuring all error conditions are always documented.
