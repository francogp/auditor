/**
 * packages/auditor/src/core/auditorEnvironment.ts
 *
 * Single Source of Truth for auditor runtime environment detection (Node.js 26+ Native).
 * Governs whether the auditor is running under production mode via AUDITOR_ENV=production.
 */
/**
 * Checks whether the auditor is executing in a production deployment or container build.
 * When true, development-only suites/checks (similar-code Candle ML embeddings, test coverage,
 * git config, and Playwright Chromium binary presence) are cleanly omitted, while all other
 * architectural and quality gates run with full rigor.
 */
export declare function isProductionEnvironment(): boolean;
interface SmartAppControlBlockInfo {
  readonly blocked: boolean;
  readonly blockedBinary?: string;
  readonly diagnosticMessage?: string;
}
/**
 * Detects Windows Smart App Control (SAC / Code Integrity) blocks on unsigned native .node addons
 * (such as Vite+, Oxlint, Oxfmt, or Rolldown bindings) and returns an actionable diagnosis.
 */
export declare function detectWindowsSmartAppControlBlock(rawOutput: string): SmartAppControlBlockInfo;
interface SmartAppControlViolationFields {
  readonly severity: 'error';
  readonly file: 'vite.config.ts';
  readonly line: 1;
  readonly col: 1;
  readonly context: 'windows-smart-app-control-block';
  readonly message: string;
  readonly fixable: boolean;
}
export declare function buildSmartAppControlViolationFields(diagnosticMessage: string): SmartAppControlViolationFields;
export {};