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