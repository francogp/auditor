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
import { CheckFinding, ContributingFactor, DuplicationFinding, ErrorOutput, FileHealthScore, HealthReportFinding, SecurityReportFinding, TargetEvidence, WorkspaceDiagnostic } from "fallow/types";
import { AuditEngineConfig, AuditFallowDuplicatesConfig, FallowTargetPriority, FallowTargetPriorityNamed } from "../../core/auditConfigTypes.js";
import { RemediationPhaseId } from "../../core/remediationPhases.js";
import { AuditorRuleCapabilities, FindingSeverity } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const DEFAULT_FALLOW_HEALTH_MAX_COGNITIVE = 20;
export declare const DEFAULT_FALLOW_HEALTH_MAX_CYCLOMATIC = 25;
export declare const FALLOW_RULES: readonly ["fallow-refactoring-targets", "fallow-duplicate-code", "fallow-triplicate-code", "fallow-unused-exports", "fallow-duplicate-export-alias", "fallow-unused-files", "fallow-unused-dependencies", "fallow-circular-dependencies", "fallow-boundary-violations", "fallow-stale-suppressions", "fallow-workspace-diagnostic", "fallow-security-cwe"];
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
export type FallowFileScoreSummary = Pick<FileHealthScore, 'path' | 'lines' | 'maintainability_index' | 'crap_above_threshold' | 'crap_exempted' | 'crap_suppressed' | 'dead_code_ratio'>;
export interface FallowTarget {
  readonly path: string;
  readonly priority?: number;
  readonly efficiency?: number;
  readonly recommendation?: string;
  readonly category?: string;
  readonly factors?: readonly ContributingFactor[];
  readonly evidence?: TargetEvidence | null;
}
export interface FallowAuditData {
  readonly kind?: string;
  readonly elapsed_ms?: number;
  readonly findings?: ReadonlyArray<CheckFinding | DuplicationFinding | HealthReportFinding | SecurityReportFinding>;
  readonly dead_code?: {
    readonly findings?: readonly CheckFinding[];
    readonly workspace_diagnostics?: readonly WorkspaceDiagnostic[];
  };
  readonly architecture?: {
    readonly findings?: readonly CheckFinding[];
    readonly workspace_diagnostics?: readonly WorkspaceDiagnostic[];
  };
  readonly workspace_diagnostics?: readonly WorkspaceDiagnostic[];
  readonly targets?: readonly FallowTarget[];
  readonly file_scores?: readonly FallowFileScoreSummary[];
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
export interface SplitTargetGuardContext {
  readonly fileScore: FallowFileScoreSummary | undefined;
  readonly hasComplexityFinding: boolean;
  readonly minSplitLines: number;
}
export declare function isHealthyCompactSplitTarget(target: FallowTarget, context: SplitTargetGuardContext): boolean;
export declare function resolveFallowHealthCoverageArgs(projectRoot: string, config: AuditEngineConfig): string[];
export declare function mapFallowJson(command: string, data: FallowAuditData | ErrorOutput, projectRoot?: string): FallowFindingItem[];
export type FallowDuplicationMode = NonNullable<AuditFallowDuplicatesConfig['mode']>;
/**
 * Translates auditor config mode names to the CLI `--mode` flags accepted by Fallow 4.x
 * (`exact | structural | loose`).
 */
export declare function toFallowCliDuplicationMode(mode: FallowDuplicationMode): 'exact' | 'structural' | 'loose';
/**
 * Builds deterministic CLI arguments for Fallow 4+ subcommands using `--format json`,
 * `--no-baseline` (on baseline-capable subcommands), and `--report-only`.
 */
export declare function buildFallowCliArgs(command: string, extraArgs: readonly string[]): string[];
export interface FallowArchitectureAuditorOptions {
  readonly projectRoot?: string;
}
export declare class FallowArchitectureAuditor extends BaseAuditor<FallowRuleId> {
  constructor(options?: FallowArchitectureAuditorOptions);
  private handleParsedFallowOutput;
  private addFallowDiagnostic;
  private parseAndMapFallowOutput;
  private runFallowSubCommand;
  runAudit(): Promise<void>;
}