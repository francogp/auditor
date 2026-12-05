/**
 * packages/auditor/src/core/auditContract.ts
 *
 * STANDARD AUDIT CONTRACT (Node.js 26+)
 * Defines the immutable data structures, family types, and standard outputs
 * required for all sub-auditors and the general audit orchestrator.
 */
import { AuditEngineConfig, CustomAuditFamilyConfig } from "./auditConfigTypes.js";
import { SharedAstContext } from "./astContext.js";
import "./auditConfig.js";
import { REMEDIATION_PHASES, REMEDIATION_PHASE_IDS, RemediationPhaseId, RemediationPhaseMetadata, getRemediationPhaseMetadata, isRemediationPhaseId } from "./remediationPhases.js";
export declare const BUILTIN_AUDIT_FAMILIES: readonly ["architecture", "domain_data", "persistence", "performance", "security", "documentation"];
export type BuiltinAuditFamily = (typeof BUILTIN_AUDIT_FAMILIES)[number];
export type AuditFamily = BuiltinAuditFamily | (string & {
  readonly __brand?: 'AuditFamily';
});
export interface FamilyMetadata {
  key: string;
  title: string;
  order: number;
  icon: string;
  description: string;
}
export declare const FAMILY_METADATA: Record<string, FamilyMetadata>;
export declare const DEFAULT_CUSTOM_FAMILY_ORDER = 90;
export declare const FALLBACK_FAMILY_ORDER = 99;
export declare function resolveFamilyMetadata(familyKey: string, customFamilies?: readonly CustomAuditFamilyConfig[]): FamilyMetadata;
export declare function getActiveFamilies(customFamilies?: readonly CustomAuditFamilyConfig[]): readonly string[];
export declare const FINDING_SEVERITIES: readonly ["error", "warning", "info"];
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
export interface AuditFinding {
  severity: FindingSeverity;
  message: string;
  file?: string;
  line?: number;
  col?: number;
  ruleId?: string;
  ruleDescription?: string;
  suiteId?: string;
  suiteName?: string;
  context?: string;
  fixable?: boolean;
  remediation?: string;
  remediationPhase?: RemediationPhaseId;
}
export declare const AUDIT_STATUSES: readonly ["passed", "failed", "skipped"];
export type AuditExecutionStatus = (typeof AUDIT_STATUSES)[number];
export declare const AUDIT_EXECUTION_SPEEDS: readonly ["light", "heavy", "full"];
/**
 * Ordered execution speed / weight scale:
 * - 'light' (🐇): Fast/instant checks (used in auditor:lint, auditor, and auditor:full).
 * - 'heavy' (🐢): Medium/heavy checks (used in default auditor and auditor:full; skipped in auditor:lint).
 * - 'full'  (🐘): Exhaustive pre-commit/release checks (used in auditor:full; skipped in auditor:lint and default auditor).
 */
export type AuditExecutionSpeed = (typeof AUDIT_EXECUTION_SPEEDS)[number];
export declare const SPEED_RANK: Readonly<Record<AuditExecutionSpeed, number>>;
export declare const AUDIT_EXECUTION_PHASES: readonly ["setup", "normal", "post-run", "post-build"];
/**
 * Mutually exclusive execution phase:
 * - 'setup': Project configuration, dependencies, package.json scripts, and runtime environment. Must be resolved first before application code.
 * - 'normal': Standard concurrent execution on source code.
 * - 'post-run': Sequential execution after all other suites finish (e.g., validate_audit_coverage).
 * - 'post-build': Exclusive execution on compiled artifacts in dist/ (auditor:post-build).
 */
export type AuditExecutionPhase = (typeof AUDIT_EXECUTION_PHASES)[number];
export declare const AUDIT_FIX_CAPABILITIES: readonly ["none", "normal", "priority"];
/**
 * Mutually exclusive auto-fix capability:
 * - 'none': No automated repair.
 * - 'normal': Standard code/rule auto-repair.
 * - 'priority': Phase-0 bootstrap auto-repair (environment, package.json, .gitignore, audit.config.ts).
 */
export type AuditFixCapability = (typeof AUDIT_FIX_CAPABILITIES)[number];
/**
 * Context provided to an executable auto-repair function.
 */
export interface RuleFixContext<TRuleId extends string = string> {
  readonly projectRoot: string;
  readonly ruleId: TRuleId;
  readonly options?: Readonly<Record<string, unknown>>;
}
/**
 * Universal auto-repair function callback contract.
 */
export type AnyRuleFixerFn = (context: RuleFixContext<never>) => Promise<boolean | void> | boolean | void;
/**
 * Executable auto-repair function for a given rule.
 * Returns true or void if repaired, false if skipped/unrepairable.
 */
export type RuleFixerFn<TRuleId extends string = string> = (context: RuleFixContext<TRuleId>) => Promise<boolean | void> | boolean | void;
/**
 * Map of executable auto-repair functions by ruleId.
 */
export type RuleFixersMap<TRuleId extends string = string> = Partial<Record<TRuleId, RuleFixerFn<TRuleId> | AnyRuleFixerFn>>;
/**
 * Orthogonal 6-field rule capability contract eliminating overlapping boolean flags.
 * Fix capability is strictly derived dynamically by BaseAuditor and MUST NOT be declared here.
 */
export interface AuditorRuleCapabilities {
  /** Execution speed level(s): 'light' (🐇), 'heavy' (🐢), or 'full' (🐘), or a tuple of supported levels e.g. ['light', 'full'] */
  readonly speed: AuditExecutionSpeed | readonly AuditExecutionSpeed[];
  /** Mutually exclusive execution phase: 'normal', 'post-run', or 'post-build' */
  readonly phase: AuditExecutionPhase;
  /** Whether the rule participates in markdown/documentation runs (preset=md / npm run auditor:md) */
  readonly md: boolean;
  /** Whether the rule requires the shared in-memory TypeScript AST context */
  readonly ast: boolean;
  /** Whether the rule supports incremental git diff scoping via --changed-since / changed-only mode */
  readonly changedOnly: boolean;
  /** Whether the rule is critical for code correctness, typing, and syntax (bypasses speed ceiling in lint) */
  readonly critical: boolean;
}
/**
 * Derived execution capabilities including dynamically resolved auto-fix classification.
 */
export interface AuditorComputedCapabilities extends AuditorRuleCapabilities {
  /** Mutually exclusive auto-fix capability derived by BaseAuditor: 'none', 'normal', or 'priority' */
  readonly fix: AuditFixCapability;
}
export type AuditorCapabilities = AuditorComputedCapabilities;
export declare function normalizeSpeeds(speed: AuditExecutionSpeed | readonly AuditExecutionSpeed[] | undefined): readonly AuditExecutionSpeed[];
/**
 * Resolves the effective speed to run for a given capability under:
 * - Ceiling mode (`maxSpeed`): picks the highest/slowest available speed <= maxSpeed. Returns null if none <= maxSpeed.
 * - Exact mode (`onlySpeed`): returns onlySpeed if explicitly declared in `declaredSpeed`, else null.
 */
export declare function resolveEffectiveSpeed(declaredSpeed: AuditExecutionSpeed | readonly AuditExecutionSpeed[] | undefined, options?: {
  maxSpeed?: AuditExecutionSpeed;
  onlySpeed?: AuditExecutionSpeed;
}): AuditExecutionSpeed | null;
export type AuditorExecutionTier = AuditExecutionSpeed | 'fix' | 'md' | 'post-build';
/**
 * Multi-tier command profile contract allowing sub-auditors and extensions to define
 * explicit arguments per execution speed ('light', 'heavy', 'full', 'fix', etc.).
 */
export interface TieredCommandProfile<TArgs = readonly string[]> {
  /** Canonical command identifier or binary name */
  readonly command: string;
  /** Specific argument profiles per execution speed or tier */
  readonly profiles: Partial<Record<AuditorExecutionTier, TArgs>>;
  /** Fallback arguments if the active tier is not explicitly declared in profiles */
  readonly defaultArgs: TArgs;
}
/**
 * Standard contract for commands with fast/light and heavy profiles.
 */
export interface DualCommandProfile<TArgs = readonly string[]> {
  /** Canonical command identifier or binary name */
  readonly command: string;
  /** Arguments for the light/lint execution tier */
  readonly fastArgs: TArgs;
  /** Arguments for the heavy/full execution tier */
  readonly heavyArgs: TArgs;
}
export interface SubAuditorStep {
  readonly id: string;
  readonly name: string;
  readonly description?: string;
  readonly capabilities?: AuditorRuleCapabilities;
  readonly durationMs?: number;
}
export declare const SUB_AUDITOR_STATUSES: readonly ["passed", "warning", "failed"];
export type SubAuditorStatus = (typeof SUB_AUDITOR_STATUSES)[number];
export interface SubAuditorReport {
  readonly id: string;
  readonly name: string;
  readonly status: SubAuditorStatus;
  readonly count: number;
  readonly errorsCount?: number;
  readonly warningsCount?: number;
  readonly durationMs?: number;
  readonly detail?: string;
  readonly capabilities?: AuditorRuleCapabilities;
  readonly speed: AuditExecutionSpeed;
}
export interface ICompositeAuditor {
  getSubAuditors(): readonly SubAuditorStep[];
}
export interface AuditorExecutable {
  audit(astContext?: SharedAstContext): Promise<StandardAuditResult>;
  fix(astContext?: SharedAstContext): Promise<StandardAuditResult>;
}
export interface StandardAuditResult {
  id: string;
  name: string;
  description: string;
  family: AuditFamily;
  status: AuditExecutionStatus;
  durationMs: number;
  metrics: Record<string, number | string>;
  findings: AuditFinding[];
  summary: {
    errors: number;
    warnings: number;
    info: number;
    fixableErrors?: number;
    fixableWarnings?: number;
    totalFilesScanned?: number;
  };
  subAuditors?: readonly SubAuditorReport[];
  isBuiltin?: boolean;
  icon?: string;
  packageName?: string;
}
export declare const COVERAGE_SOURCES: readonly ["runtime", "declared-only"];
/**
 * - `runtime`: the suite records every file it actually analyzed (`recordScanned`).
 * - `declared-only`: the suite delegates to an external engine that cannot report its analyzed file list;
 *   coverage trusts the declared `include`/`exclude` globs instead.
 */
export type CoverageSource = (typeof COVERAGE_SOURCES)[number];
/**
 * Static declaration of the files a suite is responsible for.
 * Globs are POSIX, relative to the project root, evaluated with native `path.matchesGlob`.
 */
export interface AuditorCoverageDeclaration {
  readonly include: readonly string[];
  readonly exclude?: readonly string[];
  readonly source?: CoverageSource;
  readonly allowEmpty?: boolean;
}
/**
 * Per-suite coverage ledger persisted at the end of every orchestrated run
 * (`scratch/audits/coverage/<suiteId>.json`) and consumed by `validate_audit_coverage`.
 */
export interface CoverageLedger {
  readonly runId: string;
  readonly suiteId: string;
  readonly skipped: boolean;
  readonly declared: AuditorCoverageDeclaration;
  readonly source: CoverageSource;
  /** POSIX relative paths actually analyzed (empty for `declared-only`). */
  readonly scanned: readonly string[];
  /** Full rule catalog the suite is expected to evaluate. */
  readonly ruleIds: readonly string[];
  /** Number of evaluations per rule (file-level gate passed, or tool invocation). */
  readonly ruleEvaluations: Readonly<Record<string, number>>;
  /** Rules explicitly declared non-applicable during this run, with their justification. */
  readonly notApplicable: Readonly<Record<string, string>>;
}
export interface GitIgnoreRequirement {
  readonly id: string;
  readonly pattern: string;
  readonly samplePath?: string;
  readonly reason: string;
  readonly isApplicable?: (config: AuditEngineConfig) => boolean;
  readonly resolvePattern?: (config: AuditEngineConfig) => string;
  readonly resolveSamplePath?: (config: AuditEngineConfig) => string;
}
/**
 * Requirement declaration for package.json scripts exposed by the auditor framework or sub-auditors.
 */
export interface AuditorPackageScriptRequirement {
  /** Unique script key in package.json (e.g. 'version:bump', 'audit:valibot', 'audit:package-hygiene') */
  readonly name: string;
  /** Canonical command to execute (e.g. 'auditor-version bump', 'auditor task=validate_valibot_parity') */
  readonly command: string;
  /** Human-readable description of what this command executes */
  readonly description: string;
  /** Logical category (e.g. 'core', 'versioning', 'reporting', 'suite', 'fallow', 'family', 'env', 'aliases') */
  readonly category?: string;
  /** Node.js 26 permissions required by this script (e.g. ['--allow-addons', '--allow-child-process']) */
  readonly permissions?: readonly string[];
  /** Optional source identifier registering this requirement (e.g. 'framework:core', 'suite:validate_oxlint') */
  readonly sourceId?: string;
  /** Optional predicate determining if this script is applicable in the current project */
  readonly isApplicable?: (config: AuditEngineConfig, projectRoot: string) => boolean;
}
/**
 * Context provided to configuration fix generators when auto-repairing or scaffolding files.
 */
export interface AuditorConfigFixContext {
  readonly projectRoot: string;
  readonly packageName: string;
  readonly config: AuditEngineConfig;
}
/**
 * Unified interface for sub-auditors and extensions to declare their configuration file requirements and auto-fixes.
 */
export interface AuditorConfigFileRequirement<TRuleId extends string = string> {
  /** Unique requirement identifier (e.g. 'eslint-config', 'fallow-config', 'audit-config') */
  readonly id: string;
  /** Primary canonical file path relative to projectRoot (e.g. 'eslint.config.js', '.fallowrc.json') */
  readonly file: string;
  /** Optional alternative candidate filenames if multiple naming schemes are accepted (e.g. ['eslint.config.js', 'eslint.config.mjs']) */
  readonly candidateFiles?: readonly string[];
  /** Human-readable description of what this configuration governs */
  readonly description: string;
  /** The ruleId to report as a violation if the configuration file is missing and fix mode is inactive */
  readonly ruleId: TRuleId;
  /** Function generating the canonical default/minimal configuration content when auto-repair runs */
  readonly generateDefaultContent: (context: AuditorConfigFixContext) => string | Promise<string>;
  /** Optional predicate determining if this configuration is applicable in the current project */
  readonly isApplicable?: (config: AuditEngineConfig, projectRoot: string) => boolean;
  /** Optional custom missing message or factory to tailor diagnostics (e.g. legacy migrations) */
  readonly customMissingMessage?: string | ((context: AuditorConfigFixContext, file: string) => string);
  /** Optional custom file path to report on violations (e.g. legacy file name instead of primary) */
  readonly customMissingFile?: (context: AuditorConfigFixContext, defaultFile: string) => string;
}
/**
 * Canonical Auditor Manifest DTO.
 * Minimal and structured immutable contract for tools,
 * CLIs, and AI agents to understand auditor purpose and execution.
 */
export interface AuditorManifestDTO {
  /** Unique suite identifier (e.g. 'validate_accessibility') */
  readonly id: string;
  /** Formal human-readable name (e.g. 'Web & Vue Accessibility Standards') */
  readonly name: string;
  /** Canonical auditor family ('architecture', 'domain_data', 'persistence', 'documentation', etc.) */
  readonly family: string;
  /** Mandatory thematic emoji */
  readonly icon: string;
  /**
   * Concise and mandatory summary of purpose and validations (max 60 characters).
   * Mandatory, direct, no walls of text.
   */
  readonly description: string;
  /** Supported execution capabilities */
  readonly capabilities: AuditorCapabilities;
  /** Catalog of evaluated rules with concise description */
  readonly rules: Readonly<Record<string, string>>;
  /** Catalog of on-demand diagnostic and remediation guides for each rule */
  readonly remediations?: Readonly<Record<string, string>>;
  /** Catalog of strategic remediation phases for each rule */
  readonly remediationPhases?: Readonly<Record<string, RemediationPhaseId>>;
  /** Individual capabilities declared by each sub-auditor / rule */
  readonly ruleCapabilities?: Readonly<Record<string, AuditorCapabilities>>;
  /** List of ruleIds that this suite can mechanically repair automatically */
  readonly fixableRules: readonly string[];
  /**
   * Configuration key or section in .auditor/audit.config.ts if specifically used.
   * Concise (e.g. 'styles.baseScssFile', 'fallow.security', 'testCoverage.thresholds', 'paths', 'core').
   */
  readonly configKey: string;
  /**
   * Mandatory default configuration declared by the auditor for dynamic injection into audit.config.ts.
   */
  readonly defaultConfig: Readonly<Record<string, unknown>>;
  /**
   * Critical configuration and immutable invariants declared by the auditor (mandatory by contract, can be empty object {}).
   */
  readonly criticalConfig: {
    readonly rationale?: string;
    readonly requiredMinimums?: Readonly<Record<string, readonly (string | number)[]>>;
    readonly forbiddenOverrides?: Readonly<Record<string, readonly unknown[]>>;
  };
  /**
   * Whether this suite relies on third-party binary/tool execution.
   */
  readonly usesThirdPartyTool?: boolean;
  /**
   * Declared failure policy when a third-party tool errors or its output cannot be parsed.
   */
  readonly thirdPartyToolPolicy?: ThirdPartyToolFailurePolicy;
  /**
   * Mandatory contract of package.json execution commands and scripts exposed by this auditor.
   */
  readonly scripts: readonly AuditorPackageScriptRequirement[];
}
/**
 * Contract of critical configuration and immutable invariants for an auditor.
 */
export interface AuditorCriticalConfig<TConfig = unknown> {
  /**
   * Technical and architectural rationale explaining why this minimum baseline is mandatory and non-negotiable.
   * Mandatory when critical constraints are defined.
   */
  readonly rationale?: string;
  /**
   * Dictionary of properties or lists acting as mandatory minimum baseline.
   * Host project may add more items (additive), but omitting any of these fails.
   * Example: { 'strictProperties': ['/color$/', 'font-size', 'z-index'] }
   */
  readonly requiredMinimums?: Readonly<Record<string, readonly (string | number)[]>>;
  /**
   * Strictly forbidden values or overrides.
   * Maps property paths to unauthorized values (e.g. false, 'off', 0, null).
   * Example: { 'enabled': [false], 'rules.@typescript-eslint/no-explicit-any': ['off', 0] }
   */
  readonly forbiddenOverrides?: Readonly<Record<string, readonly unknown[]>>;
  /**
   * Custom semantic validator for complex or multi-dimensional invariants.
   * Returns violation reason string if invalid, or null/undefined if valid.
   */
  readonly validate?: (config: TConfig, projectRoot: string) => string | null | undefined;
  /**
   * Optional mechanical repair generator to re-inject minimums into the corresponding file.
   */
  readonly repair?: (currentConfig: TConfig, projectRoot: string) => TConfig | Promise<TConfig>;
}
/**
 * Mandatory explanation contract for satellite tool configuration files.
 */
export interface SatelliteConfigFileExplanation {
  /** Relative path or canonical filename of the satellite configuration (e.g. '.stylelintrc.json', '.htmlvalidate.json') */
  readonly configFile: string;
  /** Section in .auditor/audit.config.ts that serves as the Single Source of Truth (SSoT) (e.g. 'stylelint', 'htmlValidate') */
  readonly ssotKey: string;
  /** Designated rule ID that flags undeclared entries or exemptions (e.g. 'stylelint-undeclared-config-entry') */
  readonly undeclaredEntryRuleId: string;
  /** ID of the companion setup-phase configuration validator suite (e.g. 'validate_stylelint_config') */
  readonly configSuiteId: string;
  /** Optional documentation or explanation of how the satellite config is derived from SSoT */
  readonly description?: string;
}
export type SatelliteConfigExplanationFn = () => SatelliteConfigFileExplanation | undefined;
/**
 * Predicate verifying that an object satisfies the mandatory SatelliteConfigFileExplanation contract.
 */
export declare function isValidSatelliteConfigExplanation(expl: unknown): expl is SatelliteConfigFileExplanation;
/**
 * Canonical SSoT satellite configuration explanations for built-in sub-auditors and tools.
 */
export declare const SATELLITE_CONFIG_EXPLANATIONS: {
  readonly fallow: {
    readonly configFile: ".fallowrc.json";
    readonly ssotKey: "fallow";
    readonly undeclaredEntryRuleId: "fallow-undeclared-config-entry";
    readonly configSuiteId: "validate_fallow_config";
  };
  readonly vitePlus: {
    readonly configFile: "vite.config.ts";
    readonly ssotKey: "vitePlus";
    readonly undeclaredEntryRuleId: "vite-plus-undeclared-config-entry";
    readonly configSuiteId: "validate_vite_plus_config";
  };
  readonly stylelint: {
    readonly configFile: ".stylelintrc.json";
    readonly ssotKey: "stylelint";
    readonly undeclaredEntryRuleId: "stylelint-undeclared-config-entry";
    readonly configSuiteId: "validate_stylelint_config";
  };
  readonly htmlValidate: {
    readonly configFile: ".htmlvalidate.json";
    readonly ssotKey: "htmlValidate";
    readonly undeclaredEntryRuleId: "html-validate-undeclared-config-entry";
    readonly configSuiteId: "validate_html_validate_config";
  };
  readonly markdownLint: {
    readonly configFile: ".markdownlint.json";
    readonly ssotKey: "documentation.markdownLint";
    readonly undeclaredEntryRuleId: "markdownlint-undeclared-config-entry";
    readonly configSuiteId: "validate_markdown_lint_config";
  };
  readonly tsconfig: {
    readonly configFile: "tsconfig.json";
    readonly ssotKey: "tsconfig";
    readonly undeclaredEntryRuleId: "tsconfig-undeclared-config-entry";
    readonly configSuiteId: "validate_tsconfig";
  };
};
export interface AuditorThirdPartyToolValidationTarget {
  readonly usesThirdPartyTool?: unknown;
  readonly thirdPartyToolPolicy?: unknown;
  readonly ruleIds?: readonly string[];
}
/**
 * Validates the thirdPartyToolPolicy contract on an auditor instance or options definition.
 * Returns an array of human-readable error messages explaining any missing or invalid contracts.
 */
export declare function collectAuditorThirdPartyToolErrors(target: AuditorThirdPartyToolValidationTarget, id: string): readonly string[];
/**
 * Declared failure policy when a sub-auditor or extension delegates to third-party tools or binaries.
 */
export interface ThirdPartyToolFailurePolicy<TRuleId extends string = string> {
  /** Canonical name of the third-party binary/tool (e.g. 'ESLint', 'Stylelint', 'html-validate', 'Fallow', 'TypeScript', 'knip') */
  readonly toolName: string;
  /**
   * Action to execute when the tool crashes, returns non-zero unexpectedly, or produces unparseable output:
   * - 'throw': Immediately throws a loud Error halting the suite (fail-loud).
   * - 'violation': Adds a canonical AuditFinding with severity 'error' under fallbackRuleId.
   */
  readonly fallbackBehavior: 'throw' | 'violation';
  /**
   * Designated ruleId to assign the failure finding when fallbackBehavior is 'violation'.
   * Mandatory when fallbackBehavior === 'violation'. Must be in the suite's ruleIds catalog.
   */
  readonly fallbackRuleId?: TRuleId;
  /**
   * Mandatory satellite configuration explanation for third-party tools.
   * Explains how the satellite configuration is linked to SSoT, its undeclared entries rule,
   * and companion setup-phase configuration suite.
   * For tools without satellite configuration files (e.g. npm audit), set explicitly to undefined.
   */
  readonly explainSatelliteConfig?: SatelliteConfigFileExplanation | SatelliteConfigExplanationFn | undefined;
}
/**
 * Derives the canonical package.json script requirement for any auditor by convention.
 */
export declare function deriveCanonicalAuditorScript(id: string, description: string, overrides?: Partial<AuditorPackageScriptRequirement>): AuditorPackageScriptRequirement;
export interface AuditTaskDefinition {
  id: string;
  name: string;
  description?: string;
  family: AuditFamily;
  scriptPath: string;
  command: string;
  args: string[];
  cwd?: string;
  fast?: boolean;
  order?: number;
  timeoutMs?: number;
  shell?: boolean;
  requiresAst?: boolean;
  usesThirdPartyTool?: boolean;
  isBuiltin?: boolean;
  icon?: string;
  capabilities?: AuditorCapabilities;
  ruleCapabilities?: Readonly<Record<string, AuditorCapabilities>>;
  gitIgnoreEntries?: readonly GitIgnoreRequirement[];
  configFiles?: readonly AuditorConfigFileRequirement[];
  scripts?: readonly AuditorPackageScriptRequirement[];
  manifest?: AuditorManifestDTO;
  configKey?: string;
  defaultConfig?: Readonly<Record<string, unknown>>;
  criticalConfig?: AuditorCriticalConfig;
  ruleDescriptions?: Readonly<Record<string, string>>;
  ruleRemediations?: Readonly<Record<string, string>>;
}
export interface AuditTaskDescriptor {
  id?: string;
  name?: string;
  family?: AuditFamily;
  fast?: boolean;
  order?: number;
  timeoutMs?: number;
  permissions?: string[];
  extraArgs?: string[];
  requiresAst?: boolean;
  capabilities?: AuditorCapabilities;
  gitIgnoreEntries?: readonly GitIgnoreRequirement[];
  configFiles?: readonly AuditorConfigFileRequirement[];
  scripts?: readonly AuditorPackageScriptRequirement[];
}
export type AuditRunMode = 'full' | 'preset' | 'family' | 'suites' | 'single';
export declare const RATCHET_STATUSES: readonly ["passed", "failed", "initialized"];
export type RatchetStatus = (typeof RATCHET_STATUSES)[number];
export interface AuditRunMetadata {
  version: string;
  timestamp: string;
  isFullAudit: boolean;
  runMode: AuditRunMode;
  preset: string | null;
  targetFamily: string | null;
  totalDiscoveredSuites: number;
  executedSuiteCount: number;
  executedSuites: string[];
  omittedSuites: string[];
  skipSimilar?: boolean;
  /** Whether the run is currently blocked by setup-phase errors, postponing application findings. */
  setupBlocking?: boolean;
  /** Total errors detected in setup suites. */
  setupErrors?: number;
  /** Total application errors postponed due to setup blocking. */
  postponedAppErrors?: number;
  /** Warning ratchet verdict (only on full default runs with `ratchet.enabled`). */
  ratchet?: {
    status: RatchetStatus;
    productionRef: string;
    newWarnings: number;
    resolvedWarnings: number;
    baselineUpdated: boolean;
    error?: string;
  };
  environment: {
    nodeVersion: string;
    platform: string;
    cwd: string;
  };
}
export interface AuditFileSummary {
  file: string;
  errors: number;
  warnings: number;
  findings: AuditFinding[];
}
export interface AuditByFileReport {
  meta: AuditRunMetadata;
  status: AuditExecutionStatus;
  summary: ConsolidatedAuditReport['summary'];
  totalAffectedFiles: number;
  files: Record<string, AuditFileSummary>;
}
export interface ConsolidatedAuditReport {
  meta: AuditRunMetadata;
  status: AuditExecutionStatus;
  summary: {
    totalViolations: number;
    errors: number;
    warnings: number;
    suitesTotal: number;
    suitesPassed: number;
    suitesFailed: number;
    durationMs: number;
    fixableErrors?: number;
    fixableWarnings?: number;
    autoFixRecommended?: boolean;
    autoFixCommand?: string;
  };
  families: Partial<Record<AuditFamily, {
    title: string;
    suites: StandardAuditResult[];
  }>>;
  allFindings: AuditFinding[];
  findingsByFile?: Record<string, AuditFinding[]>;
  remediationPhases?: Partial<Record<RemediationPhaseId, {
    title: string;
    order: number;
    errors: number;
    warnings: number;
    violations: number;
  }>>;
}
/**
 * Normalizes a file path from an AuditFinding into a clean relative POSIX path.
 */
export declare function normalizeFindingPath(filePath?: string, cwd?: string): string;
/**
 * Stably sorts an array of AuditFinding instances by:
 * 1. Normalized relative file path (case-insensitive ASC)
 * 2. Line number (ASC, missing/undefined at top = 0)
 * 3. Column number (ASC)
 * 4. Severity ('error' first, then 'warning')
 * 5. Rule ID (ASC)
 */
export declare function sortFindingsByFileAndLine(findings: readonly AuditFinding[], cwd?: string): AuditFinding[];
/**
 * Groups an array of AuditFindings into a map indexed by normalized relative file path,
 * where findings within each file are guaranteed sorted by line number ascending.
 */
export declare function groupFindingsByFileMap(findings: readonly AuditFinding[], cwd?: string): Record<string, AuditFileSummary>;
export declare const ONE_MINUTE_MS = 60000;
export declare const MAX_AUDIT_STALENESS_MS: number;
export interface AssertAuditorOptions {
  maxAgeMs?: number;
  allowStale?: boolean;
  projectRoot?: string;
}
/**
 * Asserts that a required auditor was executed in the consolidated audit report
 * and that the report is fresh (generated within the last 5 minutes).
 * Throws a fatal descriptive error if the audit is partial, the suite was omitted,
 * or the report is stale.
 */
export declare function assertAuditorExecuted(report: Partial<ConsolidatedAuditReport> | null | undefined, requiredSuiteId: string, consumerName: string, options?: AssertAuditorOptions): void;
export declare function groupResultsByFamily(results: readonly StandardAuditResult[], initialFamilies?: readonly AuditFamily[]): Map<AuditFamily, StandardAuditResult[]>;
export interface FixableFindingCounts {
  readonly fixableErrors: number;
  readonly fixableWarnings: number;
  readonly totalFixable: number;
}
/**
 * Single Source of Truth for counting fixable findings.
 * Conforms to the Zero False-Fix Mandate: only findings explicitly marked `fixable === true`
 * are counted as mechanically fixable.
 */
export declare function countFixableFindings(findings: readonly AuditFinding[]): FixableFindingCounts;
export interface FixableViolationsSummary {
  readonly fixableErrors: number;
  readonly fixableWarnings: number;
  readonly autoFixRecommended: boolean;
}
/**
 * Universal coordinator helper to evaluate fixable violations across all suite results.
 * Respects the Post-Fix Invariant: when isFixMode is true, fixableErrors is strictly 0.
 */
export declare function computeResultsFixableViolations(results: readonly StandardAuditResult[], isFixMode?: boolean): FixableViolationsSummary;
/**
 * Flavored branding helper for compile-time domain safety and ergonomic assignability.
 */
export type Brand<T, B extends string> = T & {
  readonly __brand?: B;
};
/**
 * Open, human-readable display text, UI labels, narratives, or user-facing strings.
 * Use instead of raw `string` in component props, UI interfaces, and message models.
 */
export type DisplayText = Brand<string, 'DisplayText'>;
/**
 * Localized multi-language string dictionary or translated message token.
 */
export type LocalizedText = Brand<string, 'LocalizedText'>;
/**
 * Strict CSS hexadecimal color code string (e.g. '#fff', '#1e293b', '#38bdf880').
 */
export type HexColor = Brand<string, 'HexColor'>;
/**
 * Static asset relative URI, public URL, or SVG icon identifier.
 */
export type AssetUri = Brand<string, 'AssetUri'>;
/**
 * ISO 8601 extended date-time string (e.g. '2026-10-21T18:30:00.000Z').
 */
export type IsoDateString = Brand<string, 'IsoDateString'>;
/**
 * CSS class name, BEM block/element/modifier token, or Tailwind/scoped style token.
 */
export type CssClassName = Brand<string, 'CssClassName'>;
/**
 * DOM element identifier string or testing locator selector ID (e.g. 'submit-btn').
 */
export type DomElementId = Brand<string, 'DomElementId'>;
/**
 * Canonical RFC 4122 UUID string (e.g. user IDs, session IDs, database records).
 */
export type UserUuid = Brand<string, 'UserUuid'>;
/**
 * JSON primitive scalar values.
 */
export type JsonPrimitive = string | number | boolean | null;
/**
 * Recursive JSON value representation.
 */
export type JsonValue = JsonPrimitive | JsonObject | JsonArray;
/**
 * Generic dynamic JSON key-value dictionary container for serialization boundaries.
 * Use at external JSON API, file storage, or IPC boundaries instead of raw open `Record<string, unknown>`.
 */
export type JsonObject = {
  [key: string]: JsonValue;
};
/**
 * Generic JSON array.
 */
export type JsonArray = JsonValue[];
/**
 * Canonical operation result container for loud, explicit error handling without silent catches.
 */
export type OperationResult<T, E = string> = {
  readonly ok: boolean;
  readonly value?: T;
  readonly error?: E;
  readonly message?: string;
};
export { REMEDIATION_PHASES, REMEDIATION_PHASE_IDS, type RemediationPhaseId, type RemediationPhaseMetadata, getRemediationPhaseMetadata, isRemediationPhaseId };