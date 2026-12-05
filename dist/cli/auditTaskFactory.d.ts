/**
 * packages/auditor/src/cli/auditTaskFactory.ts
 *
 * Task definition construction, permission resolution, and execution filtering
 * for auditor auto-discovery.
 */
import { loadAuditConfig } from "../core/auditConfigLoader.js";
import "../core/auditConfig.js";
import { AuditExecutionPhase, AuditExecutionSpeed, AuditFamily, AuditTaskDefinition, AuditorCapabilities } from "../core/auditContract.js";
import { DEFAULT_PERMISSIONS } from "../core/permissionGuard.js";
export interface DiscoveryOptions {
  baseDir?: string;
  projectRoot?: string;
  family?: string;
  task?: string;
  suites?: string[];
  preset?: string;
  speed?: AuditExecutionSpeed;
  onlySpeed?: AuditExecutionSpeed;
  phase?: AuditExecutionPhase;
  fastOnly?: boolean;
  skipSimilar?: boolean;
  fixOnly?: boolean;
  lintOnly?: boolean;
  criticalOnly?: boolean;
  onlyCritical?: boolean;
  precommitOnly?: boolean;
  mdOnly?: boolean;
  buildOnly?: boolean;
  withBuild?: boolean;
  includeHeavy?: boolean;
}
export declare function getTimeoutForTask(_filename: string, configRunnerTimeout?: number): number;
interface GetPermissionsForTaskOptions {
  readonly isFixMode?: boolean;
  readonly requiredPermissions?: readonly string[];
}
export declare function getPermissionsForTask(filename: string, options?: GetPermissionsForTaskOptions): string[];
/** Convert snake_case or kebab-case filename to Title Case */
export declare function formatTaskTitle(filename: string): string;
export declare function shouldSkipTaskByFilters(id: string, filename: string, family: AuditFamily, isFast: boolean, options: DiscoveryOptions, targetSuiteIds: Set<string> | null): boolean;
export declare function shouldSkipTaskByCapabilities(capabilities: Partial<AuditorCapabilities> | undefined, options: DiscoveryOptions): boolean;
export interface BuildTaskCliArgsOptions {
  readonly filename: string;
  readonly fullPath: string;
  readonly id: string;
  readonly isBuiltin: boolean;
  readonly options: DiscoveryOptions;
  readonly timeoutMs?: number;
  readonly requiredPermissions?: readonly string[];
}
export declare function buildTaskCliArguments({ filename, fullPath, id, isBuiltin, options, timeoutMs, requiredPermissions }: BuildTaskCliArgsOptions): string[];
export declare function createAuditTaskDefinition(fullPath: string, filename: string, family: AuditFamily, config: Awaited<ReturnType<typeof loadAuditConfig>>, options: DiscoveryOptions, isBuiltin: boolean, targetSuiteIds: Set<string> | null): Promise<AuditTaskDefinition | null>;
export { DEFAULT_PERMISSIONS };