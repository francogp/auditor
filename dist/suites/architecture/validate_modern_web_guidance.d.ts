/**
 * src/suites/architecture/validate_modern_web_guidance.ts
 *
 * MODERN WEB LEGACY-PATTERN AUDITOR (Node.js 26+ Native)
 * Discovers the IDE-installed modern-web-guidance plugin, verifies version & CLI
 * compatibility in phase=setup, and runs legacy-scan filtered dynamically to
 * Baseline Widely available rules.
 */
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const MIN_MODERN_WEB_GUIDANCE_VERSION = "1.0.4";
export declare const MODERN_WEB_GUIDANCE_RULES: readonly ["modern-web-guidance-setup-check", "modern-web-legacy-pattern"];
export type ModernWebGuidanceRuleId = (typeof MODERN_WEB_GUIDANCE_RULES)[number];
export declare const BASELINE_MATURITIES: readonly ["widely", "newly", "limited"];
export type BaselineMaturity = (typeof BASELINE_MATURITIES)[number];
export declare const CLI_RUNNER_KINDS: readonly ["node-script", "global-bin", "npm-exec"];
export type CliRunnerKind = (typeof CLI_RUNNER_KINDS)[number];
export interface DiscoveredModernWebPlugin {
  readonly pluginRoot: string;
  readonly skillMdPath: string;
  readonly version: string | null;
  readonly bundledCliPath: string | null;
  readonly packageRoot: string | null;
}
export interface ValidateModernWebGuidanceOptions {
  readonly projectRoot?: string;
  readonly homeDir?: string;
  readonly extraPluginRoots?: readonly string[];
  readonly disableGlobalBin?: boolean;
  readonly disableNpmExec?: boolean;
}
export interface CachedNpxCliMatch {
  readonly cli: string;
  readonly pkgRoot: string;
  readonly version: string;
}
/**
 * Discovers the official modern-web-guidance plugin across IDE homes and project-local skill directories.
 */
export declare function discoverModernWebGuidancePlugin(projectRoot: string, homeDir?: string, extraPluginRoots?: readonly string[]): DiscoveredModernWebPlugin | null;
export declare function parseBaselineMaturityFromMarkdown(markdown: string): BaselineMaturity;
export interface ResolveGuideMaturityOptions {
  readonly packageRoot?: string | null;
  readonly cache?: Map<string, BaselineMaturity>;
  readonly retrieveGuide?: (id: string) => string | null;
}
/**
 * Resolves a guide's Baseline maturity dynamically from local package metadata or CLI retrieve.
 */
export declare function resolveGuideBaselineMaturity(guideId: string, options?: ResolveGuideMaturityOptions): BaselineMaturity;
/**
 * Builds npm exec arguments using `-c` so npm never intercepts forwarded flags such as `--help`.
 */
export declare function buildNpmExecArgs(pkgVersion: string, args: readonly string[]): string[];
/**
 * Selects the best Windows-executable binary from `where` output lines,
 * ranking `.cmd` -> `.bat` -> `.exe` and excluding `.ps1` / extensionless POSIX shims.
 */
export declare function selectWindowsBinaryCandidate(lines: readonly string[]): string | null;
export declare function collectNpxCacheRoots(homeDir: string): readonly string[];
export declare function findCachedNpxCli(homeDir: string, expectedVersion: string): CachedNpxCliMatch | null;
export declare class ValidateModernWebGuidanceAuditor extends BaseAuditor<ModernWebGuidanceRuleId> {
  private readonly homeDir?;
  private readonly extraPluginRoots;
  private readonly disableGlobalBin;
  private readonly disableNpmExec;
  private cachedReadiness;
  constructor(options?: ValidateModernWebGuidanceOptions);
  private evaluateReadiness;
  private emitSetupWarning;
  private createGuideRetriever;
  private processLegacyScanFindings;
  runAudit(): void;
}