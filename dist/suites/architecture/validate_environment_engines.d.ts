/**
 * src/suites/architecture/validate_environment_engines.ts
 *
 * SSoT ENVIRONMENT ENGINES & RUNTIME AUDITOR (Node.js 26+ Native)
 *
 * Verifies that package.json declares engines.node and engines.npm satisfying or
 * exceeding the @francogp/auditor engine floor, and that the active runtime matches.
 * In --fix mode, automatically repairs package.json engines or invokes the canonical
 * setup script (setup-windows.ps1 / setup-linux.sh) to align the environment.
 */
import { AuditorEngineSpecs, SemverVersion } from "../../cli/check_environment.js";
import { AuditorOptions, BaseAuditor } from "../../core/auditorBase.js";
import { PackageJsonDTO } from "../../core/packageJson.js";
export declare const ENVIRONMENT_ENGINES_RULES: readonly ["environment-engines-missing", "environment-engines-below-floor", "environment-runtime-mismatch"];
export type EnvironmentEnginesRuleId = (typeof ENVIRONMENT_ENGINES_RULES)[number];
export interface EnvironmentEnginesConfig {
  readonly enabled?: boolean;
}
export interface EngineAvailability {
  readonly hasNodeEngine: boolean;
  readonly hasNpmEngine: boolean;
}
export interface EngineFloorCheckResult {
  readonly nodeReq: SemverVersion;
  readonly npmReq: SemverVersion;
}
export declare function detectNpmVersion(): string;
export declare function extractBaseNodeVersion(engineStr: string): string;
export declare function syncNodeVersion(projectRoot: string, targetNodeEngine: string): boolean;
export declare class ValidateEnvironmentEnginesAuditor extends BaseAuditor<EnvironmentEnginesRuleId> {
  constructor(options?: Partial<AuditorOptions<EnvironmentEnginesRuleId>>);
  private validatePackageJson;
  private auditMissingEngines;
  private auditEnginesBelowFloor;
  private auditRuntimeMismatch;
  repairEnginesInPackageJson(pkg: PackageJsonDTO, auditorEngines: AuditorEngineSpecs, minNodeReq: SemverVersion, minNpmReq: SemverVersion): PackageJsonDTO;
  runAudit(): Promise<void>;
}