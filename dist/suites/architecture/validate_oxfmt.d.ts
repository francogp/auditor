/**
 * src/suites/architecture/validate_oxfmt.ts
 *
 * OXFMT & VITE+ CODE FORMATTING HYGIENE AUDITOR (Node.js 26+ Native)
 *
 * Validates project-wide source code formatting hygiene using Oxfmt via Vite+ (`vp fmt`).
 * In check mode, detects files with formatting deviations.
 * In fix mode (`auditor fix` or `auditor:fix`), automatically formats the files according
 * to the canonical format options configured in `audit.config.ts` and `vite.config.ts`.
 *
 * Usage:
 *   node src/suites/architecture/validate_oxfmt.ts
 *   vp fmt --check
 */
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const OXFMT_RULES: readonly ["oxfmt-violation"];
export type OxfmtRuleId = (typeof OXFMT_RULES)[number];
export interface OxfmtAuditOptions {
  readonly projectRoot?: string;
}
interface ParseOxfmtOptions {
  readonly isFixMode?: boolean;
  readonly isExcluded?: (cleanFile: string) => boolean;
}
interface OxfmtParsedViolation {
  readonly ruleId: OxfmtRuleId;
  readonly severity: 'error';
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly context: string;
  readonly message: string;
  readonly fixable: boolean;
}
export declare function parseOxfmtResults(checkOutput: string, projectRoot: string, options?: ParseOxfmtOptions): OxfmtParsedViolation[];
export declare class OxfmtAuditor extends BaseAuditor<OxfmtRuleId> {
  constructor(options?: OxfmtAuditOptions);
  runAudit(): Promise<void>;
}
export {};