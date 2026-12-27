import { AuditEngineConfig } from "./auditConfigTypes.js";
import { isCliPath, isInCodeRoots, isScriptPath, isSrcPath } from "./auditCodeRoots.js";
import { matchesAnyRoot } from "./auditRootMatcher.js";
import { isTestFileForCodeAudit, isTestPath } from "./auditTestPredicates.js";
import { AUDITOR_PACKAGE_NAME, isAuditorPackageName, isSelfProviderProject, resolveAuditorPackageRoot } from "./auditProjectIdentity.js";
import { ZLayersResolutionResult, ZLayersTsError, ZLayersTsErrorReason, Z_LAYERS, getEffectiveZLayers, parseZLayersFromSource, resolveEffectiveZLayersWithStatus, resolveZLayersScssPath } from "./auditZLayers.js";
/**
 * packages/auditor/src/core/auditPathPredicates.ts
 *
 * Path categorization predicates, root matchers, and Z-Layers resolution helpers.
 */
/**
 * Determines whether a file path belongs to a data catalog directory (e.g. static game data,
 * catalogs, domain fixtures) configured in paths.dataRoots.
 */
export declare function isDataPath(filePath: string, config?: AuditEngineConfig): boolean;
/**
 * Determines whether a file path belongs to a demo/showcase/mock directory
 * configured in paths.demoRoots.
 */
export declare function isDemoPath(filePath: string, config?: AuditEngineConfig): boolean;
/**
 * Checks whether a file path belongs to an explicitly exempt file in paths.exemptFiles.
 */
export declare function isExemptFile(filePath: string, config?: AuditEngineConfig): boolean;
export { AUDITOR_PACKAGE_NAME, ZLayersResolutionResult, ZLayersTsError, ZLayersTsErrorReason, Z_LAYERS, getEffectiveZLayers, isAuditorPackageName, isCliPath, isInCodeRoots, isScriptPath, isSelfProviderProject, isSrcPath, isTestFileForCodeAudit, isTestPath, matchesAnyRoot, parseZLayersFromSource, resolveAuditorPackageRoot, resolveEffectiveZLayersWithStatus, resolveZLayersScssPath };