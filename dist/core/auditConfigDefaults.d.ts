/**
 * packages/auditor/src/core/auditConfigDefaults.ts
 *
 * Canonical default configuration schema and subsystem key collectors.
 */
import { AuditDockerConfig, AuditEngineConfig, AuditModernWebGuidanceConfig, AuditPathsConfig, AuditVitePlusConfig, DeepPartial } from "./auditConfigTypes.js";
import { GsapDomMigrationRuleId } from "./gsapMigrationGuides.js";
export declare const DEFAULT_DOCKER_AUDIT_CONFIG: AuditDockerConfig;
export declare const DEFAULT_MODERN_WEB_GUIDANCE_CONFIG: AuditModernWebGuidanceConfig;
export declare const DEFAULT_SIMILAR_CODE_THRESHOLD = 0.95;
export declare const DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES = 300;
export declare const DEFAULT_TEST_COVERAGE_PERCENTAGE = 80;
export declare const DEFAULT_TYPE_COVERAGE_AT_LEAST = 95;
export declare const DEFAULT_PRECOMPRESS_THRESHOLD_BYTES = 512;
export declare const CANONICAL_ES_TARGET_YEAR = 2025;
export declare const CANONICAL_ES_TARGET: "es2025";
export declare const CANONICAL_TS_TARGET: "ESNext";
export declare const CANONICAL_NODE_TARGET_MAJOR = 26;
export declare const AUXILIARY_VITE_CONFIG_EXTENSIONS: readonly ["ts", "mts", "js", "mjs"];
export declare function isEsTargetYearCompliant(token: string): boolean;
export declare const DEFAULT_FALLOW_DUPLICATES_SETTINGS: {
  readonly nearMiss: false;
  readonly mode: "exact";
};
export declare const CANONICAL_GSAP_DOM_RULES: Readonly<Record<GsapDomMigrationRuleId, "error">>;
export declare const CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES: Readonly<Record<GsapDomMigrationRuleId, "off">>;
export declare const DEFAULT_CANONICAL_LINT_RULES: Readonly<Record<string, 'error' | 'warn' | 'off' | readonly unknown[]>>;
export declare const CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES: Readonly<Record<string, 'off'>>;
export declare const CANONICAL_DYNAMIC_TOOLING_OVERRIDE_RULES: Readonly<Record<string, 'off'>>;
export declare const CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES: Readonly<Record<string, 'off'>>;
export declare const CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES: Readonly<Record<string, 'off'>>;
export declare const DEFAULT_VITE_PLUS_AUDIT_CONFIG: Readonly<AuditVitePlusConfig>;
export declare const DEFAULT_SQLITE_MIGRATIONS_DIR = "database/migrations";
export declare function isConfigurableSectionEntry(key: string, val: unknown): val is Record<string, unknown>;
export declare const DEFAULT_AUDIT_PATHS_CONFIG: AuditPathsConfig;
export declare const DEFAULT_AUDIT_CONFIG: AuditEngineConfig;
export declare function collectDeclaredSubsystems(config: DeepPartial<AuditEngineConfig>): Set<string>;