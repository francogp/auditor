/**
 * src/suites/architecture/validate_npmrc_config.ts
 *
 * NPMRC CONFIGURATION & REPRODUCIBILITY BASELINE AUDITOR (Node.js 26+ Native)
 *
 * Enforces standardized npm package manager runtime configuration across .npmrc:
 *   1. Guarantees .npmrc exists on disk; auto-scaffolds in --fix mode.
 *   2. Guarantees mandatory reproducibility directives:
 *      - engine-strict=true (enforces package.json engines)
 *      - package-lock=true (ensures deterministic tree resolution)
 *   3. Preserves existing private tokens, custom registries, and comments without destruction.
 */
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const NPMRC_CONFIG_RULES: readonly ["npmrc-config-missing", "npmrc-config-missing-setting"];
export type NpmrcConfigRuleId = (typeof NPMRC_CONFIG_RULES)[number];
export declare const CANONICAL_NPMRC_LINES: readonly ["# Package reproducibility standards (francogp/auditor)", "engine-strict=true", "package-lock=true", ""];
export declare const CANONICAL_NPMRC_CONTENT: string;
export declare const MANDATORY_NPMRC_SETTINGS: readonly {
  key: string;
  expected: string;
}[];
export declare const NPMRC_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<NpmrcConfigRuleId>;
export interface NpmrcConfigAuditorOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}
export declare class ValidateNpmrcConfigAuditor extends BaseAuditor<NpmrcConfigRuleId> {
  constructor(options?: NpmrcConfigAuditorOptions);
  runAudit(): Promise<void>;
}