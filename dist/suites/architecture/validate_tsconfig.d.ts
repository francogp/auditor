/**
 * src/suites/architecture/validate_tsconfig.ts
 *
 * TSCONFIG CONFIGURATION & MANDATORY STRICT BASELINE AUDITOR (Node.js 26+ Native)
 *
 * Enforces strict, uncompromised TypeScript compiler configuration:
 *   1. Guarantees tsconfig.json exists on disk; auto-scaffolds in --fix mode.
 *   2. Guarantees valid JSON syntax without corruption.
 *   3. Enforces the Anti-Castration Mandate: strict: true, noImplicitAny: true,
 *      noUncheckedIndexedAccess: true, and moduleResolution: "bundler" | "node16" | "nodenext".
 *   4. Barred permissive or deprecated options (suppressImplicitAnyIndexErrors, noImplicitThis: false).
 *   5. Guarantees that include covers the primary source directory (src).
 */
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const TSCONFIG_RULES: readonly ["tsconfig-missing", "tsconfig-syntax", "tsconfig-missing-strict-compiler-option", "tsconfig-banned-option", "tsconfig-missing-source-include", "tsconfig-dead-include-entry", "tsconfig-undeclared-config-entry"];
export type TsConfigRuleId = (typeof TSCONFIG_RULES)[number];
export interface TsCompilerOptionsShape {
  target?: string;
  module?: string;
  moduleResolution?: string;
  strict?: boolean;
  noImplicitAny?: boolean;
  noUncheckedIndexedAccess?: boolean;
  verbatimModuleSyntax?: boolean;
  useUnknownInCatchVariables?: boolean;
  noPropertyAccessFromIndexSignature?: boolean;
  exactOptionalPropertyTypes?: boolean;
  isolatedModules?: boolean;
  incremental?: boolean;
  tsBuildInfoFile?: string;
  skipLibCheck?: boolean;
  esModuleInterop?: boolean;
  resolveJsonModule?: boolean;
  suppressImplicitAnyIndexErrors?: boolean;
  noImplicitThis?: boolean;
  [key: string]: unknown;
}
export interface TsConfigShape {
  extends?: string | string[];
  compilerOptions?: TsCompilerOptionsShape;
  include?: string[];
  files?: string[];
  exclude?: string[];
  references?: Array<{
    path: string;
  }>;
  [key: string]: unknown;
}
export declare const CANONICAL_TSCONFIG: TsConfigShape;
export declare const MANDATORY_STRICT_OPTIONS: readonly (keyof TsCompilerOptionsShape)[];
export declare const VALID_MODULE_RESOLUTIONS: readonly ["bundler", "node16", "nodenext"];
export declare const VALID_TARGETS: readonly ["esnext"];
export declare function isTsTargetCompliant(target: unknown): boolean;
export declare function isSolutionStyleTsconfig(cfg: TsConfigShape): boolean;
export declare const BANNED_COMPILER_OPTIONS: readonly ["suppressImplicitAnyIndexErrors"];
export declare const TSCONFIG_REQUIREMENT: AuditorConfigFileRequirement<TsConfigRuleId>;
export interface ValidateTsconfigOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}
export declare class ValidateTsconfigAuditor extends BaseAuditor<TsConfigRuleId> {
  constructor(options?: ValidateTsconfigOptions);
  runAudit(): Promise<void>;
  private auditRootStrictOptions;
  private auditExtraTsconfigStrictOptions;
  private auditTsconfigTarget;
  private auditNoImplicitThisBannedOption;
  private verifyVitePlusCompilerOptions;
}