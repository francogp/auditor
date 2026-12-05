/**
 * packages/auditor/src/suites/architecture/validate_audit_config.ts
 *
 * AUDIT CONFIGURATION INTEGRITY VALIDATOR (Node.js 26+)
 *
 * Validates that 100% of files, paths, directories, modules, and extensions
 * declared in audit.config.ts physically exist on disk.
 * Emits severity: 'error' if any referenced path is missing.
 */
import { AuditEngineConfig } from "../../core/auditConfigTypes.js";
import "../../core/auditConfig.js";
import { AuditTaskDefinition, AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare function deepMergeDefaultsObject(target: Record<string, unknown>, defaults: Record<string, unknown>): void;
export declare function buildTaskExpectedConfigTree(tasks: readonly AuditTaskDefinition[]): Map<string, {
  tasks: AuditTaskDefinition[];
  expectedTree: Record<string, unknown>;
}>;
export declare function collectConfigSectionsFromTasks(tasks: readonly AuditTaskDefinition[]): Record<string, Record<string, unknown>>;
export declare function buildUnifiedExpectedConfigTree(tasks: readonly AuditTaskDefinition[]): Record<string, Record<string, unknown>>;
export declare function applyFilesystemConstraintsToExpectedTree(unified: Record<string, Record<string, unknown>>, rawConfig: unknown, projectRoot?: string): void;
export declare function syncAuditorVersionInConfigFile(configFilePath: string, version: string): boolean;
export declare function createDefaultAuditConfigContent(packageName?: string, tasks?: readonly AuditTaskDefinition[], projectRoot?: string): string;
export interface MissingSectionEntry {
  tasks: AuditTaskDefinition[];
  defaultConfig: Record<string, unknown>;
  missingTree: Record<string, unknown>;
  missingPaths: string[];
}
export declare function computeMissingConfigDiff(expected: unknown, current: unknown, _isRootLevel?: boolean, rootKey?: string): unknown;
export declare function extractMissingConfigPaths(prefix: string, missingTree: Record<string, unknown>, currentVal?: unknown): string[];
export declare function collectMissingSections(tasks: readonly AuditTaskDefinition[], rawConfig: unknown, projectRoot?: string): Map<string, MissingSectionEntry>;
export type AuditConfigRuleId = 'audit-config-missing-path' | 'audit-config-missing-file' | 'audit-config-invalid-extension' | 'audit-config-missing-gitignore-entry' | 'audit-config-missing-section' | 'audit-config-unknown-field' | 'audit-config-critical-violation' | 'audit-config-unacknowledged-degradation' | 'audit-config-ratchet-relaxation' | 'audit-config-duplicate-key' | 'audit-config-duplicate-entry' | 'audit-config-missing-enabled' | 'audit-config-untracked-style-root' | 'audit-config-invalid-supabase-docker';
export declare const AUDIT_CONFIG_RULES: readonly AuditConfigRuleId[];
export declare const PATH_ROOT_KEYS: readonly (keyof AuditEngineConfig['paths'])[];
export interface ValidateAuditConfigOptions {
  readonly projectRoot?: string;
  readonly tasks?: readonly AuditTaskDefinition[];
}
export declare const AUDIT_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<AuditConfigRuleId>;
export declare class ValidateAuditConfigAuditor extends BaseAuditor<AuditConfigRuleId> {
  protected readonly allowConfigLoadFailure = true;
  private readonly providedTasks?;
  constructor(options?: ValidateAuditConfigOptions);
  runAudit(): Promise<void>;
  private cachedAstViolations;
  private getAstViolations;
  private verifyAstDuplicateKeys;
  private processFixableAstViolations;
  private verifyAstDuplicateEntries;
  private verifyAstMissingEnabled;
  private verifyConfigRatchet;
  private verifyUnknownFields;
  private verifyUnknownBundleFields;
  private verifyUnknownTopLevelSections;
  private verifyUnknownSubSectionFields;
  private verifyRequiredSections;
  private applyMissingSectionsFix;
  private reportMissingSectionViolations;
  private resolveTaskSectionContext;
  private repairCriticalMinimum;
  private verifyTaskMinimumProperty;
  private verifyTaskCriticalMinimums;
  private verifyTaskForbiddenOverrides;
  private verifyTaskCustomValidation;
  private verifyTaskCriticalConfig;
  verifyCriticalConfigurations(config: AuditEngineConfig, tasks: readonly AuditTaskDefinition[]): Promise<void>;
  private handleMissingGitIgnoreFile;
  private appendMissingGitIgnoreEntries;
  private verifyGitIgnore;
  private verifyUnacknowledgedDegradations;
  private checkPathExists;
  private verifyPathRoots;
  private verifyPersistencePaths;
  private verifyDomainPaths;
  private verifyStylesPaths;
  private verifyDomainAndStylePaths;
  private verifyUntrackedStyleRoots;
  private resolveExtensionFiles;
  private reportInvalidExtension;
  private validateConstructorParams;
  private inspectSuperObjectLiteral;
  private extractSuperCallProperties;
  private validateConstructorSuperCall;
  private isAuditorClassDeclaration;
  private checkExtensionStaticContract;
  private isAuditorConstructor;
  private verifyExtensionRuntime;
  private verifySingleExtensionFile;
  private verifyExtensionPaths;
}
export declare function enforceCriticalConfigurations(projectRoot: string, tasks: readonly AuditTaskDefinition[]): Promise<boolean>;