/**
 * src/analyzers/agentsSizeBudgetAnalyzer.ts
 *
 * Pure Node.js 26+ analyzer for root AGENTS.md size, token budget,
 * inline @include expansion, read_file limits, and DOX modularization hints.
 */
export declare const AGENTS_SAFE_BYTES = 18000;
export declare const AGENTS_MAX_BYTES = 24000;
export declare const READ_FILE_MAX_BYTES = 46080;
export declare const AGENTS_RECOMMENDED_MAX_LINES = 150;
export declare const READ_FILE_MAX_LINES = 800;
export declare const AGENTS_ROOT_MAX_ESTIMATED_TOKENS = 5000;
export declare const MODULARIZATION_SECTION_BYTES_THRESHOLD = 6000;
export declare const MODULARIZATION_LONG_LINE_BYTES_THRESHOLD = 1000;
export declare const DEFAULT_AGENTS_SIZE_BUDGET: {
  readonly safeBytes: 18000;
  readonly maxBytes: 24000;
  readonly readFileMaxBytes: 46080;
  readonly recommendedMaxLines: 150;
  readonly readFileMaxLines: 800;
  readonly maxEstimatedTokens: 5000;
  readonly modularizationSectionBytes: 6000;
  readonly modularizationLongLineBytes: 1000;
};
interface AgentsInlineIncludeMetric {
  readonly label: string;
  readonly target: string;
  readonly line: number;
  readonly bytes: number;
  readonly resolved: boolean;
}
export interface AgentsSectionMetric {
  readonly heading: string;
  readonly startLine: number;
  readonly bytes: number;
  readonly modularizableBytes: number;
  readonly lineCount: number;
  readonly recommendation: string;
}
export interface AgentsLongLineMetric {
  readonly line: number;
  readonly bytes: number;
  readonly section: string;
  readonly preview: string;
}
export interface AgentsSizeBudgetMetrics {
  readonly exists: boolean;
  readonly rawBytes: number;
  readonly expandedBytes: number;
  readonly lineCount: number;
  readonly wordCount: number;
  readonly estimatedTokens: number;
  readonly inlineIncludeCount: number;
  readonly inlineIncludes: readonly AgentsInlineIncludeMetric[];
  readonly sections: readonly AgentsSectionMetric[];
  readonly longLines: readonly AgentsLongLineMetric[];
}
/**
 * Analyzes root `AGENTS.md` size, inline `@include` expansion, token budget,
 * and modularization opportunities.
 */
export declare function analyzeRootAgentsBudget(projectRoot: string, longLineBytesThreshold?: number): AgentsSizeBudgetMetrics;
export {};