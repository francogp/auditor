/**
 * packages/auditor/src/core/auditConfigLoader.ts
 *
 * Config loader, in-memory cache, and child process environment serialization.
 */
import { AuditEngineConfig } from "./auditConfigTypes.js";
export declare const MAX_INLINE_ENV_CONFIG_CHARS = 16384;
export declare function sanitizePath(inputPath: string): string;
export declare function tryLoadJsonConfig(jsonConfigPath: string, projectRoot: string, logWarning?: boolean): AuditEngineConfig | null;
export declare function serializeAuditConfigToEnv(config: AuditEngineConfig, projectRoot?: string): void;
export declare function tryLoadConfigFromEnv(projectRoot: string): AuditEngineConfig | null;
export interface ResolvedConfigModuleUrl {
  readonly importUrl: string;
  readonly cleanupFilePath: string | null;
}
export declare function resolveConfigModuleUrl(configPath: string, projectRoot: string, auditorRoot?: string): ResolvedConfigModuleUrl;
export declare function loadAuditConfig(projectRoot?: string): Promise<AuditEngineConfig>;
export declare function getAuditConfig(projectRoot?: string): AuditEngineConfig;
export declare function setAuditConfig(config: AuditEngineConfig, projectRoot?: string): void;
export declare function resetAuditConfig(): void;