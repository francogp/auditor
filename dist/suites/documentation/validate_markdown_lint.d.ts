/**
 * scripts/auditors/documentation/validate_markdown_lint.ts
 *
 * MARKDOWN LINT AUDITOR & HYGIENE VALIDATOR (Node.js 26+ Native)
 *
 * Runs `markdownlint` across all project documentation and skills,
 * parses structured JSON findings, maps them to StandardAuditResult with severity 'error',
 * and persists reports to scratch/audits/documentation/validate_markdown_lint.json.
 * Supports auto-fix when `fix` is passed.
 *
 * Usage:
 *   node --permission --experimental-strip-types --allow-fs-read=* --allow-fs-write=* --allow-child-process scripts/auditors/documentation/validate_markdown_lint.ts
 *   npm run lint:md
 */
import { AuditFinding } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export type MarkdownLintRuleId = 'markdownlint-issue';
export declare const MARKDOWN_LINT_RULES: readonly MarkdownLintRuleId[];
export declare const DEFAULT_MARKDOWN_IGNORE_GLOBS: readonly ["node_modules/**", ".git/**", "dist/**", "dev-dist/**", "scratch/**", "test-results/**"];
export declare function getMarkdownIgnoreGlobs(projectRoot?: string): readonly string[];
export interface RawMarkdownLintIssue {
  fileName?: string;
  lineNumber?: number;
  ruleNames?: string[];
  ruleDescription?: string;
  errorDetail?: string | null;
  errorContext?: string | null;
  fixInfo?: Record<string, unknown> | null;
}
export declare const MARKDOWNLINT_FIXABLE_RULE_LIST: readonly ["MD004", "MD005", "MD007", "MD009", "MD010", "MD011", "MD012", "MD014", "MD018", "MD019", "MD020", "MD021", "MD022", "MD023", "MD026", "MD027", "MD030", "MD031", "MD032", "MD034", "MD037", "MD038", "MD039", "MD044", "MD047", "MD049", "MD050", "MD053"];
export type MarkdownlintFixableRule = (typeof MARKDOWNLINT_FIXABLE_RULE_LIST)[number];
export declare const MARKDOWNLINT_FIXABLE_RULES: ReadonlySet<string>;
/**
 * Parses raw JSON output or an array of issues from markdownlint into canonical AuditFindings.
 */
export declare function parseMarkdownLintIssues(input: string | object[], cwd?: string): AuditFinding[];
export interface MarkdownLintAuditorOptions {
  readonly projectRoot?: string;
}
export declare class MarkdownLintAuditor extends BaseAuditor<MarkdownLintRuleId> {
  constructor(options?: MarkdownLintAuditorOptions);
  runAudit(): Promise<void>;
  /**
   * Automatically repairs .markdownlint.json in --fix mode to ensure "br" is allowed
   * in MD033 (inline HTML elements), standardizing GFM linebreaks in table cells.
   */
  repairMarkdownLintConfig(configPath: string): void;
}