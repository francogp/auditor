/**
 * src/core/refactor/domainRefactorEngine.ts
 *
 * DOMAIN TYPE & BRANDED ID GOVERNANCE REFACTORING ENGINE (Node.js 26+ Native)
 * Provides deterministic discovery, Dirac micro-context extraction,
 * and automated plan-based remediation for naked strings, unfrozen catalogs, and unbranded IDs.
 */
import { OxlintAuditor } from "../../suites/architecture/validate_oxlint.js";
import { BaseRefactorEngine, RefactorEngineOptions } from "./baseRefactorEngine.js";
import { DomainFindingItem, DomainFindingKind, DomainRefactorPlan } from "./refactorContracts.js";
export type DomainRefactorEngineOptions = RefactorEngineOptions<OxlintAuditor>;
export interface DomainDiscoverOptions {
  readonly infraIdWhitelist?: ReadonlySet<string>;
  readonly disabledDomainRules?: ReadonlySet<DomainFindingKind>;
}
export declare class DomainRefactorEngine extends BaseRefactorEngine<DomainFindingItem, DomainRefactorPlan, OxlintAuditor> {
  readonly toolId = "auditor-domain";
  readonly configSectionKey: "domain";
  private cachedInfraIdWhitelist;
  private cachedEffectiveOverrides;
  constructor(options?: DomainRefactorEngineOptions);
  private resolveDisabledDomainRules;
  discoverInFile(filePath: string): readonly DomainFindingItem[];
  createPlan(domainPlanId: string, domainFindings: readonly DomainFindingItem[]): DomainRefactorPlan;
  applyPlan(projectRoot: string, plan: DomainRefactorPlan): {
    readonly modifiedFiles: readonly string[];
  };
  /**
   * Scans a file to discover domain type hygiene and branded ID opportunities.
   */
  static discoverInFile(filePath: string, options?: DomainDiscoverOptions): readonly DomainFindingItem[];
  static buildDomainHygienePlan(planId: string, targetFiles: readonly string[], findings: readonly DomainFindingItem[], projectRoot?: string): DomainRefactorPlan;
  static createPlan(planId: string, findings: readonly DomainFindingItem[]): DomainRefactorPlan;
  private static replaceOnce;
  private static applySnippetReplacements;
  /**
   * Deterministically applies a DomainRefactorPlan across target source files.
   */
  static applyPlan(targetDir: string, plan: DomainRefactorPlan): {
    readonly filesChanged: number;
    readonly changesApplied: number;
  };
}