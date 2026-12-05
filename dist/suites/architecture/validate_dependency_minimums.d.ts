/**
 * src/suites/architecture/validate_dependency_minimums.ts
 *
 * CONDITIONAL MINIMUM LIBRARY VERSION AUDITOR (Node.js 26+ Native)
 *
 * For every library listed in the `peerDependencies` of @francogp/auditor, if the host
 * project declares it (dependencies / devDependencies / optionalDependencies), both the
 * declared range floor and the version locked in package-lock.json must be >= the
 * auditor floor. Libraries the host does not declare are ignored. Lint-only: never mutates.
 */
import { AuditorOptions, BaseAuditor } from "../../core/auditorBase.js";
import { DependencyMaximumSpec, LockfileShape, LockfileSyncCheckResult } from "../../core/auditorMinimums.js";
import { PackageJsonDTO } from "../../core/packageJson.js";
export declare const DEPENDENCY_MINIMUMS_RULES: readonly ["dependency-below-minimum-range", "dependency-below-minimum-installed", "dependency-exact-version-pinned", "dependency-exceeds-maximum-range", "dependency-exceeds-maximum-installed", "dependency-conflicting-override", "dependency-lockfile-out-of-sync", "dependency-superseded-by-node-builtin"];
export type DependencyMinimumsRuleId = (typeof DEPENDENCY_MINIMUMS_RULES)[number];
export type LockfileSyncChecker = (projectRoot: string, pkg: PackageJsonDTO, lock: LockfileShape | null) => LockfileSyncCheckResult;
export type LockfileInstaller = (projectRoot: string) => void;
export interface ValidateDependencyMinimumsOptions extends Partial<AuditorOptions<DependencyMinimumsRuleId>> {
  readonly lockfileSyncChecker?: LockfileSyncChecker;
  readonly lockfileInstaller?: LockfileInstaller;
}
export declare class ValidateDependencyMinimumsAuditor extends BaseAuditor<DependencyMinimumsRuleId> {
  private readonly lockfileSyncChecker;
  private readonly lockfileInstaller;
  constructor(options?: ValidateDependencyMinimumsOptions);
  private readInstalledVersions;
  private installCommand;
  private auditDeclaredExactVersion;
  private auditDeclaredRange;
  private auditDeclaredRangeMaximum;
  private auditInstalledVersion;
  private auditInstalledVersionMaximum;
  private needsLockfileResync;
  repairDeclaredRangesInPackageJson(pkg: PackageJsonDTO, minimums: Readonly<Record<string, string>>, maximums: Readonly<Record<string, DependencyMaximumSpec>>): PackageJsonDTO;
  runAudit(): Promise<void>;
}