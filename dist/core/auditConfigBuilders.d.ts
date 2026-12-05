/**
 * packages/auditor/src/core/auditConfigBuilders.ts
 *
 * Subsystem configuration builders and canonical defineAuditConfig coordinator.
 */
import { AuditAccessibilityConfig, AuditAgentPluginConfig, AuditAnimationConfig, AuditAuditorHygieneConfig, AuditBundleConfig, AuditCodeSimplificationConfig, AuditConstantsConfig, AuditCoverageConfig, AuditDependencyVulnerabilitiesConfig, AuditDocumentationConfig, AuditDomainConfig, AuditDoxConfig, AuditE2eConfig, AuditEngineConfig, AuditEnvironmentConfig, AuditFallowConfig, AuditFallowSimilarCodeConfig, AuditGitIgnoreConfig, AuditGitSafetyConfig, AuditHtmlValidateConfig, AuditOxfmtConfig, AuditOxlintConfig, AuditPackageDistributionConfig, AuditPackageHygieneConfig, AuditPackageScriptsConfig, AuditPersistenceConfig, AuditPiniaConfig, AuditQueryPerformanceConfig, AuditRatchetConfig, AuditScriptCommandsConfig, AuditScriptExtensionsConfig, AuditScssArchitectureConfig, AuditSecretLeaksConfig, AuditSecurityConfig, AuditSecurityHardeningConfig, AuditStylelintConfig, AuditStylesConfig, AuditTemplatesConfig, AuditTestCoverageConfig, AuditTypeCoverageConfig, AuditValibotConfig, AuditVersionConfig, AuditVitePlusConfig, AuditWebPerformanceConfig, BaseAuditSubsystemConfig, DeepPartial, ResolvedRatchetConfig, ResolvedTestCoverageConfig } from "./auditConfigTypes.js";
export declare function buildPathsConfig(raw?: DeepPartial<AuditEngineConfig['paths']>, persistence?: DeepPartial<AuditPersistenceConfig>): AuditEngineConfig['paths'];
export declare function buildPersistenceConfig(raw?: DeepPartial<AuditPersistenceConfig>): AuditPersistenceConfig;
export declare function buildDomainConfig(raw?: DeepPartial<AuditDomainConfig>): AuditDomainConfig;
export declare function buildTemplatesConfig(raw?: DeepPartial<AuditTemplatesConfig>): AuditTemplatesConfig;
export declare function buildStylesConfig(raw?: DeepPartial<AuditStylesConfig>, rawStylelintTop?: DeepPartial<AuditStylelintConfig>): AuditStylesConfig;
export declare function buildBundleConfig(raw?: DeepPartial<AuditBundleConfig>): AuditBundleConfig;
export declare function buildAgentAndSecurityConfig(config: DeepPartial<AuditEngineConfig>): {
  agentPlugin: AuditAgentPluginConfig;
  gitSafety: AuditGitSafetyConfig;
  security: AuditSecurityConfig;
  animation: AuditAnimationConfig;
};
export declare function buildConstantsAndDocConfig(config: DeepPartial<AuditEngineConfig>): {
  constants: AuditConstantsConfig;
  documentation: AuditDocumentationConfig;
  pinia: AuditPiniaConfig;
  e2e: AuditE2eConfig;
};
export declare function buildFallowSimilarCodeConfig(raw?: DeepPartial<AuditFallowSimilarCodeConfig>): AuditFallowSimilarCodeConfig;
export declare function buildFallowConfig(raw?: DeepPartial<AuditFallowConfig>, rootSecurity?: DeepPartial<AuditSecurityConfig>): AuditFallowConfig;
export declare function buildPackageHygieneConfig(raw?: DeepPartial<AuditPackageHygieneConfig>): AuditPackageHygieneConfig;
export declare function buildEnvironmentConfig(raw?: DeepPartial<AuditEnvironmentConfig>): AuditEnvironmentConfig;
export declare function buildAuditorHygieneConfig(raw?: DeepPartial<AuditAuditorHygieneConfig>): AuditAuditorHygieneConfig;
export declare function buildScriptExtensionsConfig(raw?: DeepPartial<AuditScriptExtensionsConfig>): AuditScriptExtensionsConfig;
export declare function buildPackageDistributionConfig(raw?: DeepPartial<AuditPackageDistributionConfig>): AuditPackageDistributionConfig;
export declare function buildPackageScriptsConfig(raw?: DeepPartial<AuditPackageScriptsConfig>): AuditPackageScriptsConfig;
export declare function buildScriptCommandsConfig(raw?: DeepPartial<AuditScriptCommandsConfig>): AuditScriptCommandsConfig;
export declare function buildRatchetConfig(raw?: DeepPartial<AuditRatchetConfig>): ResolvedRatchetConfig;
export declare function buildTestCoverageConfig(raw?: DeepPartial<AuditTestCoverageConfig>): ResolvedTestCoverageConfig;
export declare function buildAccessibilityConfig(raw?: DeepPartial<AuditAccessibilityConfig>): AuditAccessibilityConfig;
export declare function buildTypeCoverageConfig(raw?: DeepPartial<AuditTypeCoverageConfig>): AuditTypeCoverageConfig;
export declare function buildGitIgnoreConfig(raw?: DeepPartial<AuditGitIgnoreConfig>): AuditGitIgnoreConfig;
export declare function buildBaseSubsystemConfig<T extends BaseAuditSubsystemConfig>(raw?: DeepPartial<T>, defaultEnabled?: boolean): T;
export declare function buildOxlintConfig(raw?: DeepPartial<AuditOxlintConfig>): AuditOxlintConfig;
export declare function buildOxfmtConfig(raw?: DeepPartial<AuditOxfmtConfig>): AuditOxfmtConfig;
export declare function buildDoxConfig(raw?: DeepPartial<AuditDoxConfig>): AuditDoxConfig;
export declare function buildHtmlValidateConfig(raw?: DeepPartial<AuditHtmlValidateConfig>): AuditHtmlValidateConfig;
export declare function buildVitePlusConfig(raw?: DeepPartial<AuditVitePlusConfig>): AuditVitePlusConfig;
export declare function buildVersionConfig(raw?: DeepPartial<AuditVersionConfig>): AuditVersionConfig;
export declare function buildSecretLeaksConfig(raw?: DeepPartial<AuditSecretLeaksConfig>): AuditSecretLeaksConfig;
export declare function buildDependencyVulnerabilitiesConfig(raw?: DeepPartial<AuditDependencyVulnerabilitiesConfig>): AuditDependencyVulnerabilitiesConfig;
export declare function buildCoverageConfig(raw: DeepPartial<AuditCoverageConfig> | undefined, paths: AuditEngineConfig['paths']): AuditCoverageConfig;
export declare function buildValibotConfig(raw: DeepPartial<AuditValibotConfig> | undefined): AuditValibotConfig;
export declare function buildWebPerformanceConfig(raw?: DeepPartial<AuditWebPerformanceConfig>): AuditWebPerformanceConfig;
export declare function buildQueryPerformanceConfig(raw?: DeepPartial<AuditQueryPerformanceConfig>): AuditQueryPerformanceConfig;
export declare function buildSecurityHardeningConfig(raw?: DeepPartial<AuditSecurityHardeningConfig>): AuditSecurityHardeningConfig;
export declare function buildCodeSimplificationConfig(raw?: DeepPartial<AuditCodeSimplificationConfig>): AuditCodeSimplificationConfig;
export declare function buildScssArchitectureConfig(raw?: DeepPartial<AuditScssArchitectureConfig>): AuditScssArchitectureConfig;
export declare function defineAuditConfig(config: DeepPartial<AuditEngineConfig> & {
  name: string;
}): AuditEngineConfig;