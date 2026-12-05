/**
 * src/cli/build_deploy.ts
 *
 * CI/CD DEPLOYMENT BUILD RUNNER CLI (Node.js 26+ Native)
 * Executes npm run build under AUDITOR_ENV=production, cleanly omitting
 * development-only suites (similar-code Candle ML embeddings, test coverage, and git config)
 * while maintaining strict 100% enforcement across all architectural, linting,
 * styles, and post-build bundle budget verification gates.
 */
export declare function runBuildDeploy(extraArgs?: readonly string[]): number;