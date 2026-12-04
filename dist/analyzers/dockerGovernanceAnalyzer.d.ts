/**
 * src/analyzers/dockerGovernanceAnalyzer.ts
 *
 * PURE DOCKER & COMPOSE GOVERNANCE ANALYZER (Node.js 26+ Native)
 *
 * Static analysis for Dockerfile and Compose YAML files:
 *   - Reuses scriptCommandExtractors.ts for Dockerfile RUN / heredoc / continuation parsing.
 *   - Reuses modernDomAstUtils.ts offsets with yaml.parseDocument for Compose AST inspection.
 *   - Enforces build-stage hygiene, distroless compatibility, secret isolation, and Compose healthchecks.
 */
export declare const DOCKERFILE_GOVERNANCE_RULES: readonly ["docker-missing-buildkit-syntax", "docker-unpinned-base-image", "docker-missing-multistage", "docker-root-runtime-user", "docker-secret-in-image", "docker-missing-cache-mount", "docker-shell-form-entrypoint"];
export declare const COMPOSE_GOVERNANCE_RULES: readonly ["docker-compose-unpinned-image", "docker-compose-hardcoded-secret", "docker-compose-unhealthy-depends"];
export declare const DOCKER_GOVERNANCE_RULES: readonly ["docker-missing-buildkit-syntax", "docker-unpinned-base-image", "docker-missing-multistage", "docker-root-runtime-user", "docker-secret-in-image", "docker-missing-cache-mount", "docker-shell-form-entrypoint", "docker-compose-unpinned-image", "docker-compose-hardcoded-secret", "docker-compose-unhealthy-depends"];
export type DockerGovernanceRuleId = (typeof DOCKER_GOVERNANCE_RULES)[number];
export interface DockerGovernanceFinding {
  readonly ruleId: DockerGovernanceRuleId;
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly fixable: boolean;
}
export interface DockerGovernanceOptions {
  readonly projectRoot: string;
  readonly dockerfilePaths: readonly string[];
  readonly composePaths: readonly string[];
  readonly requireComposeHealthchecks: boolean;
}
/**
 * Idempotently prepends `# syntax=docker/dockerfile:1` at the parser-directive block top,
 * preserving UTF-8 BOM and existing `# escape=` directives.
 */
export declare function prependBuildkitSyntaxHeader(content: string): string;
export declare function analyzeDockerGovernance(options: DockerGovernanceOptions): DockerGovernanceFinding[];