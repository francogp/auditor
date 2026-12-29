/**
 * scripts/auditors/architecture/validate_fallow_config.ts
 *
 * FALLOW CONFIGURATION & EXPORTS HYGIENE AUDITOR (Node.js 26+)
 *
 * Enforces the integrity of .fallowrc.json:
 *   1. Prohibits banned blanket entry globs (e.g. src/components/**) that suppress dead code.
 *   2. Guarantees that 100% of files listed in ignoreExports actually exist on disk.
 *   3. Guarantees that 100% of symbols in ignoreExports are legitimately exported in their files.
 *   4. Flags duplicate entries and empty export lists.
 */
import "../../core/auditConfig.js";
import { getAuditConfig } from "../../core/auditConfigLoader.js";
import { AuditFallowBaselinesConfig, CanonicalRuleSeverityLevel, FallowCrapCoverageMode, FallowTypeAwareRequirePolicy } from "../../core/auditConfigTypes.js";
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export type FallowConfigRuleId = 'fallow-config-missing' | 'fallow-config-syntax' | 'fallow-banned-entry-glob' | 'fallow-stale-file' | 'fallow-stale-export' | 'fallow-empty-export-list' | 'fallow-duplicate-entry' | 'fallow-config-workspace-diagnostic' | 'fallow-undeclared-config-entry' | 'fallow-config-doctor';
export declare const FALLOW_CONFIG_RULES: readonly FallowConfigRuleId[];
export declare function getBannedEntryGlobs(projectRoot?: string): readonly string[];
export declare const BANNED_ENTRY_GLOBS: readonly string[];
export declare const escapeRegExp: (s: string) => string;
/**
 * Checks whether a symbol is exported from file content.
 */
export declare function isSymbolExportedInContent(content: string, symbol: string, isVue?: boolean): boolean;
export interface FallowIgnoreExportEntry {
  file: string;
  exports: string[];
}
export declare const FALLOW_CYCLOMATIC_POLICIES: readonly ["standard", "literal-membership"];
export type FallowCyclomaticPolicy = (typeof FALLOW_CYCLOMATIC_POLICIES)[number];
export interface FallowTypeAwareConfig {
  enabled?: boolean;
  projects?: string[];
  require?: FallowTypeAwareRequirePolicy;
}
export interface FallowConfigSchema {
  $schema?: string;
  minimumVersion?: string;
  entry?: string[];
  ignorePatterns?: string[];
  ignoreDependencies?: string[];
  ignoreExports?: FallowIgnoreExportEntry[];
  markupExtensions?: string[];
  rules?: Record<string, string>;
  overrides?: Array<{
    files?: string[];
    rules?: Record<string, string>;
  }>;
  typeAware?: boolean | FallowTypeAwareConfig;
  duplication?: {
    mode?: string;
    near?: boolean;
    minTokens?: number;
    minLines?: number;
    minOccurrences?: number;
  };
  duplicates?: Record<string, unknown>;
  viz?: {
    enabled?: boolean;
    outputPath?: string;
  };
  health?: {
    maxCrap?: number;
    cyclomaticPolicy?: FallowCyclomaticPolicy;
    crapCoverage?: FallowCrapCoverageMode;
  };
  architecture?: {
    sharedState?: boolean;
  };
  audit?: {
    worsened?: CanonicalRuleSeverityLevel;
  };
  baselines?: AuditFallowBaselinesConfig;
  mutation?: {
    runnerConfig?: string;
    runner?: string;
    operators?: string[];
    minScore?: number;
    concurrency?: number;
    mutantsPerLine?: number;
    functionScope?: boolean;
    timeBudget?: string;
    typecheck?: boolean;
  };
}
export declare function createDefaultFallowConfigContent(): string;
export interface FallowWorkspaceDiagnosticItem {
  readonly path?: string;
  readonly kind?: string;
  readonly pattern?: string;
  readonly message?: string;
}
export declare function pruneRedundantFallowConfigDiagnostic(diag: FallowWorkspaceDiagnosticItem, config: FallowConfigSchema | undefined): boolean;
export declare const FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS: readonly ["entry-pattern-redundant", "ignore-dependencies-entry-redundant", "ignore-patterns-entry-redundant", "ignore-exports-name-unmatched", "ignore-exports-file-unmatched", "ignore-exports-entry-redundant"];
export type FallowRedundantConfigDiagnosticKind = (typeof FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS)[number];
export interface FallowDoctorCheck {
  readonly id?: string;
  readonly name?: string;
  readonly status?: string;
  readonly message?: string;
  readonly remediation?: {
    command?: string;
    cwd?: string;
    mutating?: boolean;
  } | string;
}
export interface FallowDoctorOutput {
  readonly status?: string;
  readonly checks?: readonly FallowDoctorCheck[];
}
export declare function formatDoctorRemediation(remediation?: {
  command?: string;
  cwd?: string;
  mutating?: boolean;
} | string): string;
export declare function validateFallowDoctorResults(parsed: FallowDoctorOutput, auditor: ValidateFallowConfigAuditor): void;
export declare function validateFallowWorkspaceDiagnostics(diagnostics: readonly FallowWorkspaceDiagnosticItem[] | undefined, auditor: ValidateFallowConfigAuditor, config?: FallowConfigSchema): boolean;
export declare const FALLOW_LEGACY_V3_RULE_EXPANSIONS: {
  readonly 'boundary-violations': readonly ["boundary-violation", "boundary-coverage", "boundary-call-violation"];
};
export declare const FALLOW_LEGACY_V3_RULE_RENAMES: {
  readonly 'absent-component-props': "absent-component-prop";
  readonly 'added-dependencies': "added-dependency";
  readonly 'added-suppressions': "added-suppression";
  readonly 'circular-dependencies': "circular-dependency";
  readonly 'constant-parameters': "constant-parameter";
  readonly 'dev-dependencies-in-production': "dev-dependency-in-production";
  readonly 'diverged-clone-siblings': "diverged-clone-sibling";
  readonly 'duplicate-exports': "duplicate-export";
  readonly 'duplicate-prop-shapes': "duplicate-prop-shape";
  readonly 'dynamic-segment-name-conflicts': "dynamic-segment-name-conflict";
  readonly 'empty-catalog-groups': "empty-catalog-group";
  readonly 'feature-flags': "feature-flag";
  readonly 'introduced-clone-groups': "introduced-clone-group";
  readonly 'invalid-client-exports': "invalid-client-export";
  readonly 'low-signal-tests': "low-signal-test";
  readonly 'misconfigured-dependency-overrides': "misconfigured-dependency-override";
  readonly 'misplaced-directives': "misplaced-directive";
  readonly 'mixed-client-server-barrels': "mixed-client-server-barrel";
  readonly 'namespace-escapes': "namespace-escape";
  readonly 'package-cycles': "package-cycle";
  readonly 'policy-violations': "policy-violation";
  readonly 'private-type-leaks': "private-type-leak";
  readonly 're-export-cycles': "re-export-cycle";
  readonly 'route-collisions': "route-collision";
  readonly 'stale-suppressions': "stale-suppression";
  readonly 'test-only-dependencies': "test-only-dependency";
  readonly 'test-only-exports': "test-only-export";
  readonly 'thin-wrappers': "thin-wrapper";
  readonly 'type-only-dependencies': "type-only-dependency";
  readonly 'unlisted-binaries': "unlisted-binary";
  readonly 'unlisted-dependencies': "unlisted-dependency";
  readonly 'unproduced-catch-tags': "unproduced-catch-tag";
  readonly 'unprovided-injects': "unprovided-inject";
  readonly 'unrendered-components': "unrendered-component";
  readonly 'unresolved-catalog-references': "unresolved-catalog-reference";
  readonly 'unresolved-imports': "unresolved-import";
  readonly 'unused-catalog-entries': "unused-catalog-entry";
  readonly 'unused-class-members': "unused-class-member";
  readonly 'unused-component-emits': "unused-component-emit";
  readonly 'unused-component-inputs': "unused-component-input";
  readonly 'unused-component-outputs': "unused-component-output";
  readonly 'unused-component-props': "unused-component-prop";
  readonly 'unused-dependencies': "unused-dependency";
  readonly 'unused-dependency-overrides': "unused-dependency-override";
  readonly 'unused-dev-dependencies': "unused-dev-dependency";
  readonly 'unused-effect-layers': "unused-effect-layer";
  readonly 'unused-enum-members': "unused-enum-member";
  readonly 'unused-exports': "unused-export";
  readonly 'unused-files': "unused-file";
  readonly 'unused-load-data-keys': "unused-load-data-key";
  readonly 'unused-namespace-members': "unused-namespace-member";
  readonly 'unused-optional-dependencies': "unused-optional-dependency";
  readonly 'unused-protected-class-members': "unused-protected-class-member";
  readonly 'unused-server-actions': "unused-server-action";
  readonly 'unused-store-members': "unused-store-member";
  readonly 'unused-svelte-events': "unused-svelte-event";
  readonly 'unused-tagged-errors': "unused-tagged-error";
  readonly 'unused-types': "unused-type";
  readonly 'weakened-tests': "weakened-test";
};
export declare const FALLOW_STRICT_V4_ERROR_RULES: readonly ["duplicate-export", "dynamic-segment-name-conflict", "high-cognitive-complexity", "high-crap-score", "high-cyclomatic-complexity", "long-file", "misconfigured-dependency-override", "route-collision", "unresolved-catalog-reference", "unresolved-import", "unused-class-member", "unused-enum-member"];
export declare function projectFallowConfigFromAuditConfig(auditConfig: ReturnType<typeof getAuditConfig>): Partial<FallowConfigSchema>;
export declare function validateUndeclaredFallowEntries(config: FallowConfigSchema, auditor: ValidateFallowConfigAuditor): boolean;
export interface ValidateFallowConfigOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}
export declare const FALLOW_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<FallowConfigRuleId>;
export declare class ValidateFallowConfigAuditor extends BaseAuditor<FallowConfigRuleId> {
  static readonly cachePaths: readonly [".fallow"];
  constructor(options?: ValidateFallowConfigOptions);
  runAudit(): Promise<void>;
}