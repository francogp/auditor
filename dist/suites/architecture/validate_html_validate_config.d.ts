/**
 * src/suites/architecture/validate_html_validate_config.ts
 *
 * HTML-VALIDATE CONFIGURATION INTEGRITY VALIDATOR (Node.js 26+ Native)
 *
 * Enforces the presence and mandatory baseline integrity of .htmlvalidate.json:
 *   1. Guarantees .htmlvalidate.json exists in the project root.
 *   2. Validates JSON syntax.
 *   3. Enforces the mandatory minimum strict baseline rules:
 *      - no-deprecated-attr: "error"
 *      - deprecated: "error"
 *      - element-permitted-content: "error"
 *      - element-required-attributes: "error"
 *      - attribute-allowed-values: "error"
 *      - doctype-style: ["error", { style: "lowercase" }] (for Vite+ oxfmt harmonization)
 *   4. Enforces required plugins ('html-validate-vue') and transforms for Vue projects.
 *   5. Automatically scaffolds or non-destructively repairs .htmlvalidate.json in --fix mode.
 */
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export type HtmlValidateConfigRuleId = 'html-validate-config-missing' | 'html-validate-config-syntax' | 'html-validate-config-missing-strict-rule' | 'html-validate-config-missing-plugin' | 'html-validate-config-missing-transform' | 'html-validate-config-missing-doctype-style' | 'html-validate-undeclared-config-entry';
export declare const HTML_VALIDATE_CONFIG_RULES: readonly HtmlValidateConfigRuleId[];
export declare const MANDATORY_STRICT_HTML_RULES: readonly ["no-deprecated-attr", "deprecated", "element-permitted-content", "element-required-attributes", "attribute-allowed-values"];
export declare const CANONICAL_HTML_VALIDATE_CONFIG: {
  elements: string[];
  plugins: string[];
  extends: string[];
  transform: {
    '^.*\\.vue$': string;
  };
  rules: {
    'no-deprecated-attr': string;
    deprecated: string;
    'element-permitted-content': string;
    'element-required-attributes': string;
    'attribute-allowed-values': string;
    'doctype-style': (string | {
      style: string;
    })[];
    'element-case': string;
    'element-name': string;
    'no-inline-style': string;
    'text-content': string;
    'void-style': string;
    'no-implicit-button-type': string;
    'prefer-native-element': string;
    'unique-landmark': string;
    'wcag/h63': string;
  };
};
export declare const CANONICAL_HTML_VALIDATE_CONFIG_CONTENT: string;
export declare const HTML_VALIDATE_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<HtmlValidateConfigRuleId>;
export declare function isVueProjectContext(projectRoot: string): boolean;
export interface HtmlValidateConfigAuditorOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}
export declare class ValidateHtmlValidateConfigAuditor extends BaseAuditor<HtmlValidateConfigRuleId> {
  constructor(options?: HtmlValidateConfigAuditorOptions);
  runAudit(): Promise<void>;
}