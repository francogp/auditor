/**
 * scripts/maintenance/audit_rules.ts
 *
 * Centralized audit rules and checkers for the unified audit engine.
 */
import { AuditEngineConfig } from "../../core/auditConfigTypes.js";
import "../../index.js";
import { Z_LAYERS } from "../../core/auditZLayers.js";
import { CANONICAL_Z_LAYERS } from "../../modals/modalZLayers.js";
import { AUDIT_SEVERITIES, AuditRule, AuditSeverity, RuleDescriptor, Violation, getLineAtMatch, isCommentLine, isTestOrNodeModules, matchesRule, normalizeFilePath } from "../../analyzers/auditRuleTypes.js";
import { ZLayerResolution, Z_INDEX_CONSISTENCY_DESCRIPTOR, Z_SORTED_ENTRIES, Z_VALUE_MAP, resolveZLayer, zIndexAudit, zIndexConstantDeclaration } from "../../analyzers/zIndexRules.js";
import { DEFAULT_ALLOWED_NUMERIC_CONSTANT_PREFIXES, badConstantNames, isAuditableCodeFile, isConstantNameExemptFromNumericSuffixCheck, noAliasConstants, noLiteralSuffixInConstantName } from "../../analyzers/constantRules.js";
export declare const FALLOW_SUITE_DESCRIPTORS: Record<'dupes' | 'triplets' | 'security' | 'dead-code' | 'health', RuleDescriptor>;
export declare const SASS_MIGRATOR_DESCRIPTOR: RuleDescriptor;
export declare const viewport: AuditRule;
export declare const legacyDates: AuditRule;
export declare const hardcodedTimezone: AuditRule;
export declare function getDomainIdFallbackRegex(): RegExp;
export declare function isDomainAuditTarget(filePath?: string, config?: AuditEngineConfig): filePath is string;
export declare function isAllowedDatabaseFile(filePath: string, config?: AuditEngineConfig): boolean;
export declare const noDomainIdFallbacks: AuditRule;
export declare const nodePrefix: AuditRule;
export declare const esmExtensions: AuditRule;
export declare const tsIgnore: AuditRule;
export declare const timersPromises: AuditRule;
export declare const explicitResource: AuditRule;
export declare const zeroTimerLogic: AuditRule;
export declare const jsonStringifyInWatch: AuditRule;
export declare const intersectionObserverRoot: AuditRule;
export declare const functionCallsInTemplates: AuditRule;
export declare const forbiddenFallbacks: AuditRule;
export declare const forbiddenTypeCasts: AuditRule;
export declare const noLiteralBooleanType: AuditRule;
export declare const noInlineAnonymousObjectType: AuditRule;
export declare const noFloatingPromises: AuditRule;
export declare const noLeakedGlobalState: AuditRule;
export declare const strictDomainParamTypes: AuditRule;
export declare const noInlineTypeImports: AuditRule;
export declare const noInlineLiteralUnions: AuditRule;
export declare const noRawJsonImportsOutsideData: AuditRule;
export declare const noSassAtImport: AuditRule;
export declare const auditRulesConfig: {
  viewport: AuditRule;
  hardcodedTimezone: AuditRule;
  nodePrefix: AuditRule;
  esmExtensions: AuditRule;
  timersPromises: AuditRule;
  explicitResource: AuditRule;
  zeroTimerLogic: AuditRule;
  jsonStringifyInWatch: AuditRule;
  intersectionObserverRoot: AuditRule;
  functionCallsInTemplates: AuditRule;
  forbiddenFallbacks: AuditRule;
  noDomainIdFallbacks: AuditRule;
  noInlineTypeImports: AuditRule;
  noRawJsonImportsOutsideData: AuditRule;
  noSassAtImport: AuditRule;
};
export { AUDIT_SEVERITIES, type AuditRule, type AuditSeverity, CANONICAL_Z_LAYERS, DEFAULT_ALLOWED_NUMERIC_CONSTANT_PREFIXES, type RuleDescriptor, type Violation, type ZLayerResolution, Z_INDEX_CONSISTENCY_DESCRIPTOR, Z_LAYERS, Z_SORTED_ENTRIES, Z_VALUE_MAP, badConstantNames, getLineAtMatch, isAuditableCodeFile, isCommentLine, isConstantNameExemptFromNumericSuffixCheck, isTestOrNodeModules, matchesRule, noAliasConstants, noLiteralSuffixInConstantName, normalizeFilePath, resolveZLayer, zIndexAudit, zIndexConstantDeclaration };