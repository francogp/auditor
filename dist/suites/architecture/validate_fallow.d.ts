/**
 * packages/auditor/src/suites/architecture/validate_fallow.ts
 *
 * OFFICIAL FALLOW STATIC INTELLIGENCE & REFACTORING TARGETS AUDITOR
 *
 * Dedicated standalone auditor for Fallow intelligence engine:
 *   1. Duplicate and triplicate code detection.
 *   2. Static security vulnerability analysis (CWE sinks).
 *   3. Dead code, unused exports, files, dependencies, and circular dependencies.
 *   4. Structural complexity and refactoring targets enforcement.
 */
import { AuditFindingAttribution } from "fallow/types";
import { AuditFallowDuplicatesConfig, FallowTargetPriority, FallowTargetPriorityNamed } from "../../core/auditConfigTypes.js";
import { RemediationPhaseId } from "../../core/remediationPhases.js";
import { AuditorRuleCapabilities, FindingSeverity } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const DEFAULT_FALLOW_HEALTH_MAX_COGNITIVE = 20;
export declare const DEFAULT_FALLOW_HEALTH_MAX_CYCLOMATIC = 25;
export declare const FALLOW_RULES: readonly ["fallow-refactoring-targets", "fallow-duplicate-code", "fallow-triplicate-code", "fallow-unused-exports", "fallow-unused-files", "fallow-unused-dependencies", "fallow-circular-dependencies", "fallow-boundary-violations", "fallow-stale-suppressions", "fallow-workspace-diagnostic", "fallow-security-cwe"];
export type FallowRuleId = (typeof FALLOW_RULES)[number];
export declare const FALLOW_RULE_CAPABILITIES: Record<FallowRuleId, AuditorRuleCapabilities>;
export declare const FALLOW_RULE_DESCRIPTIONS: Record<FallowRuleId, string>;
export declare const FALLOW_RULE_REMEDIATIONS: Record<FallowRuleId, string>;
export declare const FALLOW_RULE_REMEDIATION_PHASES: Record<FallowRuleId, RemediationPhaseId>;
export declare const FALLOW_CRITICAL_PRIORITY_THRESHOLD = 30;
export declare const FALLOW_HIGH_PRIORITY_THRESHOLD = 20;
export declare const FALLOW_MEDIUM_PRIORITY_THRESHOLD = 10;
export declare const FALLOW_MODERATE_PRIORITY_THRESHOLD = 10;
export declare const FALLOW_LOW_PRIORITY_THRESHOLD = 5;
export declare const FALLOW_ALL_PRIORITY_THRESHOLD = 1;
export declare const FALLOW_PRIORITY_MIN_THRESHOLDS: Record<FallowTargetPriorityNamed, number>;
export declare function resolveFallowTargetMinThreshold(priority: FallowTargetPriority | undefined): number;
export interface FallowCloneGroup {
  readonly instances: Array<{
    file: string;
    start_line: number;
  }>;
  readonly duplicated_tokens?: number;
  readonly token_count?: number;
  readonly location?: 'source' | 'test' | 'mixed';
}
export interface FallowComplexityFinding {
  readonly path: string;
  readonly name?: string;
  readonly line: number;
  readonly cyclomatic?: number;
  readonly cognitive?: number;
  readonly line_count?: number;
  readonly exceeded?: string;
  readonly rule_id?: string;
  readonly message?: string;
  readonly attribution?: AuditFindingAttribution;
  readonly worsened_metrics?: readonly string[];
}
export interface FallowTarget {
  readonly path: string;
  readonly priority?: number;
  readonly efficiency?: number;
  readonly recommendation?: string;
  readonly category?: string;
}
export interface FallowDeadCodeData {
  readonly unused_files?: Array<{
    path: string;
  }>;
  readonly unused_exports?: Array<{
    path: string;
    export_name: string;
    line: number;
  }>;
  readonly unused_dependencies?: Array<{
    path?: string;
    package_name: string;
    line?: number;
  }>;
  readonly unused_dev_dependencies?: Array<{
    path?: string;
    package_name: string;
    line?: number;
  }>;
  readonly circular_dependencies?: Array<{
    files?: string[];
    cycle?: string[];
    path?: string;
    line?: number;
    message?: string;
  }>;
  readonly stale_suppressions?: Array<{
    path?: string;
    file?: string;
    line?: number;
    message?: string;
    kind?: string;
    origin?: {
      issue_kind?: string;
      kind_known?: boolean;
    };
  }>;
  readonly duplicate_exports?: Array<{
    export_name?: string;
    name?: string;
    locations?: Array<{
      path?: string;
      file?: string;
      line?: number;
    }>;
    path?: string;
    file?: string;
    line?: number;
  }>;
  readonly workspace_diagnostics?: Array<{
    kind?: string;
    message?: string;
    path?: string;
  }>;
  readonly unlisted_dependencies?: Array<{
    path: string;
    package_name: string;
    line: number;
  }>;
  readonly unresolved_imports?: Array<{
    path: string;
    specifier: string;
    line: number;
  }>;
}
export interface FallowAuditData extends FallowDeadCodeData {
  readonly clone_groups?: FallowCloneGroup[];
  readonly findings?: FallowComplexityFinding[];
  readonly dead_code?: FallowDeadCodeData;
  readonly boundary_violations?: Array<{
    path: string;
    line: number;
    message: string;
  }>;
  readonly targets?: FallowTarget[];
  readonly complexity?: {
    findings?: FallowComplexityFinding[];
  };
}
export interface FallowFindingItem {
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly context: string;
  readonly ruleId: FallowRuleId;
  readonly severity: FindingSeverity;
}
export declare const FALLOW_RUNTIME_COMPANIONS: ReadonlySet<string>;
export declare function mapFallowJson(command: string, data: FallowAuditData, projectRoot?: string): FallowFindingItem[];
export type FallowDuplicationMode = NonNullable<AuditFallowDuplicatesConfig['mode']>;
/**
 * Translates Fallow v4 config mode names to the CLI `--mode` flags accepted by fallow 3.59.1
 * (`strict | mild | weak | semantic`; passing `exact`/`loose` exits with FALLOW_INVALID_CLI_ARGUMENTS).
 */
export declare function toFallowCliDuplicationMode(mode: FallowDuplicationMode): 'strict' | 'mild' | 'weak' | 'semantic';
/**
 * Builds deterministic CLI arguments for Fallow 3.55+ subcommands using `--format json`
 * and `--no-baseline` (on baseline-capable subcommands).
 */
export declare function buildFallowCliArgs(command: string, extraArgs: readonly string[]): string[];
export interface FallowArchitectureAuditorOptions {
  readonly projectRoot?: string;
}
export declare class FallowArchitectureAuditor extends BaseAuditor<FallowRuleId> {
  constructor(options?: FallowArchitectureAuditorOptions);
  private handleParsedFallowOutput;
  private runFallowSubCommand;
  runAudit(): Promise<void>;
}