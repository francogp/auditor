/**
 * src/core/refactor/o1RefactorEngine.ts
 *
 * O(1) DATA STRUCTURE & LINEAR SEARCH REFACTORING ENGINE (Node.js 26+ Native)
 * Provides deterministic discovery, Dirac micro-context extraction,
 * and automated plan-based remediation for linear search anti-patterns,
 * structuredClone migration, and ReadonlySet hoists.
 */
import { O1DataStructuresAuditor } from "../../suites/domain_data/validate_o1_data_structures.js";
import { BaseRefactorEngine, RefactorEngineOptions } from "./baseRefactorEngine.js";
import { O1FindingItem, O1RefactorPlan } from "./refactorContracts.js";
export type O1RefactorEngineOptions = RefactorEngineOptions<O1DataStructuresAuditor>;
export declare class O1RefactorEngine extends BaseRefactorEngine<O1FindingItem, O1RefactorPlan, O1DataStructuresAuditor> {
  readonly toolId = "auditor-o1";
  readonly configSectionKey: "domain";
  constructor(options?: O1RefactorEngineOptions);
  discoverInFile(filePath: string): readonly O1FindingItem[];
  createPlan(o1PlanId: string, o1Findings: readonly O1FindingItem[]): O1RefactorPlan;
  applyPlan(projectRoot: string, plan: O1RefactorPlan): {
    readonly modifiedFiles: readonly string[];
  };
  /**
   * Scans a file to discover O(1) optimization opportunities.
   */
  static discoverInFile(filePath: string): readonly O1FindingItem[];
  /**
   * Builds a declarative O1RefactorPlan from findings.
   */
  static buildOptimizationPlan(planId: string, findings: readonly O1FindingItem[]): O1RefactorPlan;
  static createPlan(planId: string, findings: readonly O1FindingItem[]): O1RefactorPlan;
  private static applyHoistReplacements;
  /**
   * Applies an O1RefactorPlan deterministically onto target files.
   */
  static applyPlan(baseDir: string, plan: O1RefactorPlan): {
    readonly filesChanged: number;
    readonly changesApplied: number;
  };
}