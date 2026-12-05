/**
 * src/cli/guideRenderer.ts
 *
 * ON-DEMAND EXTENSIVE AUDIT REMEDIATION & DIAGNOSTIC GUIDE RENDERER (Node.js 26+ Native)
 * Provides detailed, unbounded troubleshooting manuals for individual rules, suites, or families.
 * Formatted with Unicode Box-Drawing (≤ 80 cols) and Markdown support.
 */
import { AuditTaskDefinition } from "../core/auditContract.js";
export interface GuideQueryMatch {
  readonly ruleId: string;
  readonly ruleDescription: string;
  readonly remediation: string;
  readonly task: AuditTaskDefinition;
}
export declare function findRuleGuide(allTasks: readonly AuditTaskDefinition[], ruleIdOrName: string): GuideQueryMatch | undefined;
export declare function renderRuleGuideCard(match: GuideQueryMatch, isVerbose?: boolean): string;
export declare function renderSuiteGuideCards(task: AuditTaskDefinition, isVerbose?: boolean): string;
export declare function renderFamilyGuideIndex(family: string, tasksInFamily: readonly AuditTaskDefinition[]): string;
export declare function renderGlobalGuideIndex(allTasks: readonly AuditTaskDefinition[]): string;