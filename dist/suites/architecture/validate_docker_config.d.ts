/**
 * src/suites/architecture/validate_docker_config.ts
 *
 * DOCKER CONFIGURATION & CONTAINER ISOLATION AUDITOR (Node.js 26+ Native)
 *
 * Enforces standardized Docker ignore patterns, Dockerfile build/runtime hygiene,
 * distroless compatibility, and Compose healthcheck/secret isolation:
 *   1. Conditionally active only when Dockerfile, compose files, .dockerignore, or supabaseDocker exist.
 *   2. Guarantees .dockerignore exists on disk with mandatory exclusions (including .npmrc).
 *   3. Validates Dockerfile stages, BuildKit syntax/cache mounts, non-root runtime, and exec entrypoints.
 *   4. Validates Compose YAML images, environment/build secrets, and healthcheck dependencies.
 */
import { AuditDockerConfig, AuditPathsConfig } from "../../core/auditConfigTypes.js";
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
import { SupabaseDockerConfig } from "../../supabase/supabaseConfigTypes.js";
export declare const DOCKER_SETUP_RULES: readonly ["dockerignore-missing", "dockerignore-missing-pattern", "dockerignore-missing-supabase-pattern", "docker-supabase-schema-outdated"];
export declare const DOCKER_CONFIG_RULES: readonly ["dockerignore-missing", "dockerignore-missing-pattern", "dockerignore-missing-supabase-pattern", "docker-supabase-schema-outdated", "docker-missing-buildkit-syntax", "docker-unpinned-base-image", "docker-missing-multistage", "docker-root-runtime-user", "docker-secret-in-image", "docker-missing-cache-mount", "docker-shell-form-entrypoint", "docker-compose-unpinned-image", "docker-compose-hardcoded-secret", "docker-compose-unhealthy-depends"];
export type DockerConfigRuleId = (typeof DOCKER_CONFIG_RULES)[number];
export declare const MANDATORY_DOCKER_IGNORE_PATTERNS: readonly string[];
export declare const CANONICAL_DOCKERIGNORE_LINES: readonly ["# Ignored files and dependencies for Docker image builds", "node_modules", ".git", "dist", "scratch", ".env*", "**/.npmrc", "*.log", ""];
export declare const CANONICAL_DOCKERIGNORE_CONTENT: string;
export declare const DOCKER_TRIGGER_PATTERNS: readonly string[];
export interface DiscoverDockerTriggerOptions {
  readonly ignoredDirs?: readonly string[];
  readonly testRoots?: readonly string[];
  readonly supabaseDir?: string;
  readonly exemptFiles?: readonly string[];
  readonly ignoreGlobs?: readonly string[];
  readonly exemptPaths?: readonly string[];
}
export declare function discoverDockerTriggerFiles(projectRoot: string, options?: DiscoverDockerTriggerOptions): string[];
export declare function resolveDockerTriggerContext(projectRoot: string, supabaseDocker?: SupabaseDockerConfig, dockerConfig?: AuditDockerConfig, pathsConfig?: AuditPathsConfig): {
  readonly triggerFiles: string[];
  readonly isActive: boolean;
};
export declare function isDockerProjectContext(projectRoot: string, supabaseDocker?: SupabaseDockerConfig, dockerConfig?: AuditDockerConfig, pathsConfig?: AuditPathsConfig): boolean;
export declare const DOCKER_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<DockerConfigRuleId>;
export interface DockerConfigAuditorOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}
export declare class ValidateDockerConfigAuditor extends BaseAuditor<DockerConfigRuleId> {
  constructor(options?: DockerConfigAuditorOptions);
  runAudit(): Promise<void>;
  private auditDockerignoreAndSupabase;
  private inspectDockerignoreContents;
  private auditDockerGovernanceFiles;
}