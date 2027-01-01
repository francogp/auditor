/**
 * packages/auditor/src/cli/report_review.ts
 *
 * CLI TOOL: CHANGE REVIEW AND PR RISK (Fallow Review)
 *
 * Runs graph-grounded change review via fallow audit --brief, displaying structural
 * decisions, blast radius, public API changes, and code risk.
 */
export declare function runReviewReport(projectRoot?: string): void;