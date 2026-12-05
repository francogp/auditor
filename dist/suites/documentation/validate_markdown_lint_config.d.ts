/**
 * src/suites/documentation/validate_markdown_lint_config.ts
 *
 * MARKDOWNLINT CONFIGURATION & MANDATORY BASELINE AUDITOR (Node.js 26+ Native)
 *
 * Enforces standardized documentation hygiene rules across .markdownlint.json:
 *   1. Guarantees .markdownlint.json exists on disk; auto-scaffolds in --fix mode.
 *   2. Guarantees valid JSON syntax without corruption.
 *   3. Enforces standard documentation baseline:
 *      - default: true
 *      - MD033 allowed_elements: ["br"]
 *      - MD024 siblings_only: true
 *      - MD007 indent: 2
 *      - MD013: false (no hard line length wrapping)
 */
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const MARKDOWNLINT_CONFIG_RULES: readonly ["markdownlint-config-missing", "markdownlint-config-syntax", "markdownlint-config-missing-strict-rule", "markdownlint-undeclared-config-entry"];
export type MarkdownLintConfigRuleId = (typeof MARKDOWNLINT_CONFIG_RULES)[number];
export interface MarkdownLintConfigShape {
  default?: boolean;
  MD013?: boolean;
  MD060?: boolean;
  MD033?: boolean | {
    allowed_elements?: string[];
  };
  MD024?: boolean | {
    siblings_only?: boolean;
  };
  MD007?: boolean | {
    indent?: number;
  };
  [key: string]: unknown;
}
export declare const CANONICAL_MARKDOWNLINT_CONFIG: MarkdownLintConfigShape;
export declare const MARKDOWNLINT_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<MarkdownLintConfigRuleId>;
export interface MarkdownLintConfigAuditorOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}
export declare class ValidateMarkdownLintConfigAuditor extends BaseAuditor<MarkdownLintConfigRuleId> {
  constructor(options?: MarkdownLintConfigAuditorOptions);
  runAudit(): Promise<void>;
}