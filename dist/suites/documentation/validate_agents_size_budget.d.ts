/**
 * src/suites/documentation/validate_agents_size_budget.ts
 *
 * ROOT AGENTS.MD SIZE, CONTEXT BUDGET & MODULARIZATION AUDITOR (Node.js 26+ Native)
 *
 * Enforces Antigravity and Context Engineering size limits on root `AGENTS.md`:
 *   1. Safe byte ceiling (18,000 B warning) and hard Antigravity cap (24,000 B error).
 *   2. Recommended line count (150 lines warning) and read_file limits (800 lines / 46,080 B error).
 *   3. Estimated token budget share (5,000 tokens warning out of 20,000 defaultRulesBudget).
 *   4. Inline @[label](path) expansion detection.
 *   5. Actionable modularization hints for dense sections and long single-line bullets.
 */
import { BaseAuditor } from "../../core/auditorBase.js";
type AgentsSizeBudgetRuleId = 'agents-root-exceeds-safe-bytes' | 'agents-root-exceeds-max-bytes' | 'agents-root-exceeds-recommended-lines' | 'agents-root-exceeds-readfile-limit' | 'agents-root-exceeds-token-budget' | 'agents-root-inline-include-expansion' | 'agents-root-modularization-opportunity';
export declare const AGENTS_SIZE_BUDGET_RULES: readonly AgentsSizeBudgetRuleId[];
interface AgentsSizeBudgetAuditorOptions {
  projectRoot?: string;
}
/**
 * Validates root `AGENTS.md` byte size, line limits, token budget, and modularization.
 */
export declare class AgentsSizeBudgetAuditor extends BaseAuditor<AgentsSizeBudgetRuleId> {
  constructor(options?: AgentsSizeBudgetAuditorOptions);
  runAudit(): Promise<void>;
  private checkByteAndReadFileLimits;
  private checkLineAndTokenBudgets;
  private checkInlineIncludes;
  private emitModularizationSuggestions;
}
export {};