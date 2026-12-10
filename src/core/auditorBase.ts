/**
 * scripts/lib/auditorBase.ts
 *
 * BASE AUDITOR FRAMEWORK (Node.js 26+ Native)
 * Mandatory base orchestrator for all sub-auditors in scripts/auditors/.
 * Enforces the StandardAuditResult contract:
 *   1. Always outputs the clean Box-Drawing summary table to console.
 *   2. Always writes 100% complete structured JSON to scratch/audits/<family>/<id>.json.
 */

import nodeFs from 'node:fs';
import fs from 'node:fs/promises';
import { enableCompileCache } from 'node:module';
import path from 'node:path';
import { styleText } from 'node:util';

import {
  type AuditFamily,
  type AuditFinding,
  type FindingSeverity,
  type StandardAuditResult,
  type ICompositeAuditor,
  type AuditorExecutable,
  type SubAuditorStep,
  type SubAuditorReport,
  type SubAuditorStatus,
  type AuditExecutionSpeed,
  type AuditExecutionPhase,
  type AuditFixCapability,
  type AuditorRuleCapabilities,
  type AuditorComputedCapabilities,
  type AuditorCoverageDeclaration,
  type GitIgnoreRequirement,
  type AuditorConfigFileRequirement,
  type AuditorPackageScriptRequirement,
  type AuditorConfigFixContext,
  type AuditorManifestDTO,
  type AuditorCriticalConfig,
  type FixableFindingCounts,
  type FixableViolationsSummary,
  type AuditorExecutionTier,
  type DualCommandProfile,
  type TieredCommandProfile,
  type ThirdPartyToolFailurePolicy,
  type SatelliteConfigFileExplanation,
  type SatelliteConfigExplanationFn,
  type RuleFixContext,
  type RuleFixerFn,
  type AnyRuleFixerFn,
  type RuleFixersMap,
  AUDIT_EXECUTION_SPEEDS,
  AUDIT_EXECUTION_PHASES,
  SPEED_RANK,
  normalizeSpeeds,
  resolveEffectiveSpeed,
  deriveCanonicalAuditorScript,
  collectAuditorThirdPartyToolErrors,
  countFixableFindings,
  computeResultsFixableViolations
} from './auditContract.ts';

export type { SatelliteConfigFileExplanation, SatelliteConfigExplanationFn };
import {
  COMMON_CLI_ARGS,
  getProcessCliArgs,
  parseCittyArgs,
  type CittyArgsDef
} from './cli/cittyHarness.ts';
import './permissionGuard.ts';
import { ConfigFileRegistry } from './configFileRegistry.ts';
import { GitIgnoreMatcher } from './gitignoreMatcher.ts';
import { GitIgnoreRegistry } from './gitIgnoreRegistry.ts';
import { PackageScriptRegistry } from './packageScriptRegistry.ts';
import {
  type RemediationPhaseId,
  REMEDIATION_PHASE_IDS,
  isRemediationPhaseId
} from './remediationPhases.ts';
import { safeStatSync, safeReadFileSync, tryOrDefault, tryOrNull } from './safeUtils.ts';

export {
  deriveCanonicalAuditorScript,
  normalizeSpeeds,
  resolveEffectiveSpeed,
  type RemediationPhaseId,
  REMEDIATION_PHASE_IDS
};
import ts from 'typescript';

import { isMainModule } from '../cli/cliUtils.ts';
import type { SharedAstContext } from './astContext.ts';
import {
  type AuditConfig,
  type AuditEngineConfig,
  type BaseAuditSubsystemConfig,
  getAuditConfig,
  loadAuditConfig,
  AUDIT_CONFIG_FILE,
  AUDITOR_DIR,
  isTestPath,
  isExemptFile,
  resolveZLayersScssPath,
  getEffectiveZLayers,
  Z_LAYERS
} from './auditConfig.ts';
import { DEFAULT_AUDIT_CONFIG } from './auditConfigDefaults.ts';
import {
  CoverageRecorder,
  deriveCoverageFromRoots,
  deriveCoverageFromRequiredFiles,
  isDeclaredByCoverage,
  resolveActiveCoverageRunId,
  toPosixRelative,
  validateCoverageDeclaration,
  writeCoverageLedger
} from './auditCoverage.ts';
import {
  AuditedDocument,
  type DocumentReplacement,
  type LineColumnPosition
} from './auditedDocument.ts';
import { isTestFileForCodeAudit } from './auditTestPredicates.ts';
import { formatDurationMs } from './durationFormatter.ts';
import { isPathExempt, normalizePosixPath } from './reportUtils.ts';
import { isPathContained } from './safePath.ts';
import { formatFindingCountBadge } from './streamingFormat.ts';
import { evaluateSuiteStatus } from './suiteGating.ts';
import {
  renderBanner,
  renderAuditTaskRow,
  renderFindingsDetail,
  renderSimilarCodeWarningBanner
} from './unifiedTheme.ts';

export interface FixableAuditorInstance {
  fix(...args: readonly unknown[]): Promise<unknown>;
}

export type FixableAuditorConstructor = new (
  options?: Readonly<Record<string, unknown>>
) => FixableAuditorInstance;

export type AuditorConstructor<TRuleId extends string = string> = new (
  options?: Readonly<Record<string, unknown>>
) => BaseAuditor<TRuleId>;

export {
  AuditedDocument,
  type DocumentReplacement,
  type LineColumnPosition,
  type RuleFixContext,
  type RuleFixerFn,
  type AnyRuleFixerFn,
  type RuleFixersMap,
  type AuditorComputedCapabilities,
  type FindingSeverity,
  type GitIgnoreRequirement,
  type AuditConfig,
  type AuditEngineConfig,
  getAuditConfig,
  loadAuditConfig,
  DEFAULT_AUDIT_CONFIG,
  AUDIT_CONFIG_FILE,
  AUDITOR_DIR,
  isTestPath,
  isExemptFile,
  resolveZLayersScssPath,
  getEffectiveZLayers,
  Z_LAYERS,
  deriveCoverageFromRoots,
  normalizePosixPath,
  toPosixRelative,
  COMMON_CLI_ARGS,
  getProcessCliArgs,
  parseCittyArgs,
  type CittyArgsDef,
  safeReadFileSync,
  tryOrDefault,
  tryOrNull
};

enableCompileCache();

import {
  ALWAYS_IGNORE_DIRS,
  getDynamicCachePaths,
  getEffectiveUnignoreDirs,
  registerDynamicCachePath,
  SuiteIgnoreRegistry
} from './canonicalIgnoreRegistry.ts';

export const SCANNABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.ts',
  '.js',
  '.vue',
  '.cjs',
  '.mjs'
]); // runtime-set: Fast O(1) membership lookup set

export const CANONICAL_SCANNABLE_ROOTS = ['scripts', 'src', 'tests'] as const;
export type CanonicalScannableRoot = (typeof CANONICAL_SCANNABLE_ROOTS)[number];

function resolvePersistenceExtraRoots(config: ReturnType<typeof getAuditConfig>): string[] {
  if (config.persistence?.engine === 'none') return [];
  const extra: string[] = []; // no-domain: Dynamic filesystem root paths
  if (config.persistence?.supabaseDir) extra.push(config.persistence.supabaseDir);
  if (config.paths?.migrationsDir) extra.push(config.paths.migrationsDir);
  return extra;
}

function resolveDeclaredPathRoots(paths: AuditEngineConfig['paths']): string[] {
  return [
    ...paths.codeRoots,
    ...paths.testRoots,
    ...paths.integrationRoots,
    ...paths.e2eRoots,
    ...paths.demoRoots,
    ...paths.dataRoots,
    ...paths.cliRoots
  ];
}

export function getEffectiveScannableRoots(config = getAuditConfig()): readonly string[] {
  return Array.from(
    new Set([...resolveDeclaredPathRoots(config.paths), ...resolvePersistenceExtraRoots(config)])
  );
}

/**
 * Validates that a path component is safe against path traversal.
 */
export function assertSafePathComponent(component: string): void {
  const resolved = path.resolve(process.cwd(), component);
  const rel = path.relative(process.cwd(), resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Path traversal attempt detected in path component: ${component}`);
  }
}

/**
 * Resolves the subsystem configuration section from AuditEngineConfig
 * given a declared configKey (supporting direct keys like 'paths', 'constants',
 * or dotted keys like 'htmlValidate.enabled', 'styles.zLayersEnabled', 'fallow.similarCode.enabled').
 */
export function resolveSubsystemConfig(
  config: AuditEngineConfig,
  configKey?: string
): BaseAuditSubsystemConfig | undefined {
  if (!configKey || configKey === 'core' || configKey === 'none') {
    return undefined;
  }
  if (configKey === 'paths') {
    return config.paths;
  }
  const direct = Reflect.get(config, configKey);
  if (direct && typeof direct === 'object') {
    return direct as BaseAuditSubsystemConfig;
  }
  const parts = configKey.split('.');
  const topSection = Reflect.get(config, parts[0]!);
  if (topSection && typeof topSection === 'object') {
    if (parts.length > 2) {
      let current: unknown = topSection;
      for (let i = 1; i < parts.length - 1; i++) {
        if (current && typeof current === 'object' && parts[i]! in current) {
          current = Reflect.get(current, parts[i]!);
        } else {
          break;
        }
      }
      if (
        current &&
        typeof current === 'object' &&
        ('ignoreGlobs' in current || 'exemptPaths' in current || 'enabled' in current)
      ) {
        return current as BaseAuditSubsystemConfig;
      }
    }
    return topSection as BaseAuditSubsystemConfig;
  }
  return undefined;
}

import {
  clearLockedSkillsCache,
  SKILLS_LOCK_CANDIDATE_PATHS,
  loadLockedSkills,
  isLockedSkillPath
} from './lockedSkills.ts';

export { clearLockedSkillsCache, SKILLS_LOCK_CANDIDATE_PATHS, loadLockedSkills, isLockedSkillPath };

function matchesDirectorySegments(
  normalized: string,
  segments: readonly string[],
  unignoreSet: ReadonlySet<string>,
  configIgnoredDirs: readonly string[]
): boolean {
  let hasUnignoredAncestor = false;
  const hasConfigIgnored = configIgnoredDirs.length > 0;

  for (const seg of segments) {
    if (unignoreSet.has(seg)) {
      hasUnignoredAncestor = true;
      continue;
    }

    if (ALWAYS_IGNORE_DIRS.has(seg) || getDynamicCachePaths().has(seg)) {
      return true;
    }

    if (!hasUnignoredAncestor) {
      const isIgnored =
        hasConfigIgnored &&
        configIgnoredDirs.some(
          (d) =>
            d === seg ||
            normalized === d ||
            normalized.startsWith(d + '/') ||
            normalized.includes('/' + d + '/')
        );
      if (isIgnored) {
        return true;
      }
    }
  }

  return false;
}

export function matchesSinglePattern(normalized: string, pattern: string): boolean {
  const normPattern = normalizePosixPath(pattern).toLowerCase();
  if (path.posix.matchesGlob(normalized, normPattern)) {
    return true;
  }
  let cleanPattern = normPattern; // no-domain: Non-domain utility collection or data structure
  const matchesAnywhere = cleanPattern.startsWith('**/');
  if (matchesAnywhere) {
    cleanPattern = cleanPattern.slice(3);
    if (path.posix.matchesGlob(normalized, `**/${cleanPattern}`)) {
      return true;
    }
  }
  cleanPattern = cleanPattern.replace(/\/\*\*$/, '').replace(/\/\*$/, '');

  if (!cleanPattern) return false;

  if (matchesAnywhere) {
    return (
      normalized === cleanPattern ||
      normalized.startsWith(cleanPattern + '/') ||
      normalized.endsWith('/' + cleanPattern) ||
      normalized.includes('/' + cleanPattern + '/')
    );
  }

  return normalized === cleanPattern || normalized.startsWith(cleanPattern + '/');
}

/**
 * Determines whether a relative POSIX path belongs to an ignored directory or matches directory ignore patterns.
 */
export function isPathIgnored(
  relPath: string,
  extraIgnorePatterns: readonly string[] = [],
  unignoreDirs: ReadonlySet<string> | readonly string[] = [],
  projectRoot = process.cwd()
): boolean {
  if (isLockedSkillPath(relPath, projectRoot)) {
    return true;
  }

  const effectiveRelPath = path.isAbsolute(relPath) ? path.relative(projectRoot, relPath) : relPath;

  const normalized = normalizePosixPath(effectiveRelPath).toLowerCase();
  const segments = normalized.split('/');
  const unignoreSet = unignoreDirs instanceof Set ? unignoreDirs : new Set(unignoreDirs);

  const rawConfigIgnoredDirs = getAuditConfig(projectRoot)?.paths?.ignoredDirs ?? [];
  const configIgnoredDirs = rawConfigIgnoredDirs.map((d) =>
    toPosixRelative(projectRoot, d).toLowerCase()
  );

  if (matchesDirectorySegments(normalized, segments, unignoreSet, configIgnoredDirs)) {
    return true;
  }

  const configPatterns = getAuditConfig(projectRoot)?.paths?.ignoredPatterns ?? [];
  const configGlobs = getAuditConfig(projectRoot)?.paths?.ignoreGlobs ?? [];
  const allPatterns = [...extraIgnorePatterns, ...configPatterns, ...configGlobs];

  for (const pattern of allPatterns) {
    if (matchesSinglePattern(normalized, pattern)) {
      if (segments.some((seg) => unignoreSet.has(seg))) {
        continue;
      }
      return true;
    }
  }

  return false;
}

interface RepositoryTraversalContext {
  readonly projectRoot: string;
  readonly extraIgnorePatterns: readonly string[];
  readonly allowedExtensions: ReadonlySet<string>;
  readonly unignoreSet: ReadonlySet<string>;
  readonly resolvedUnignores: readonly string[];
  readonly gitIgnoreMatcher: GitIgnoreMatcher | null;
}

function isGitIgnoredTraversalEntry(
  fullPath: string,
  relPath: string,
  isDirectory: boolean,
  ctx: RepositoryTraversalContext
): boolean {
  if (!ctx.gitIgnoreMatcher || !ctx.gitIgnoreMatcher.isIgnored(fullPath)) {
    return false;
  }
  const relSegments = relPath.toLowerCase().split('/');
  if (relSegments.some((seg) => ctx.unignoreSet.has(seg))) {
    return false;
  }
  const absTarget = path.resolve(fullPath);
  return !ctx.resolvedUnignores.some(
    (unignoreAbs) =>
      isPathContained(unignoreAbs, absTarget) ||
      (isDirectory && isPathContained(absTarget, unignoreAbs))
  );
}

function isTraversalEntryExcluded(
  fullPath: string,
  isDirectory: boolean,
  ctx: RepositoryTraversalContext
): boolean {
  const relPath = normalizePosixPath(path.relative(ctx.projectRoot, fullPath));
  return (
    isPathIgnored(relPath, ctx.extraIgnorePatterns, ctx.unignoreSet, ctx.projectRoot) ||
    isGitIgnoredTraversalEntry(fullPath, relPath, isDirectory, ctx)
  );
}

function collectAllowedSingleFile(filePath: string, ctx: RepositoryTraversalContext): string[] {
  if (isTraversalEntryExcluded(filePath, false, ctx)) {
    return [];
  }
  const ext = path.extname(filePath).toLowerCase();
  return ctx.allowedExtensions.size === 0 || ctx.allowedExtensions.has(ext) ? [filePath] : [];
}

function processDirentEntry(
  entry: nodeFs.Dirent,
  dir: string,
  ctx: RepositoryTraversalContext
): string[] {
  const fullPath = path.resolve(dir, entry.name);
  if (entry.isDirectory()) {
    return isTraversalEntryExcluded(fullPath, true, ctx) ? [] : walkRepositoryFiles(fullPath, ctx);
  }
  if (entry.isFile()) {
    return collectAllowedSingleFile(fullPath, ctx);
  }
  return [];
}

function walkRepositoryFiles(dir: string, ctx: RepositoryTraversalContext): string[] {
  if (!nodeFs.existsSync(dir)) return [];

  const stat = nodeFs.statSync(dir);
  if (stat.isFile()) {
    return collectAllowedSingleFile(dir, ctx);
  }

  let entries: nodeFs.Dirent[];
  try {
    entries = nodeFs.readdirSync(dir, { withFileTypes: true });
  } catch {
    // directory unreadable or permission denied
    return [];
  }

  const results: string[] = [];
  for (const entry of entries) {
    results.push(...processDirentEntry(entry, dir, ctx));
  }
  return results;
}

const PLACEHOLDER_FILENAMES: ReadonlySet<string> = new Set(['.gitkeep', '.ds_store', 'thumbs.db']);

function isPlaceholderFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return PLACEHOLDER_FILENAMES.has(lower) || lower.endsWith('.sample');
}

function isIgnoredSubdir(entryName: string, fullPath: string, projectRoot?: string): boolean {
  if (ALWAYS_IGNORE_DIRS.has(entryName)) return true;
  if (!projectRoot) return false;
  const relPath = normalizePosixPath(path.relative(projectRoot, fullPath));
  return isPathIgnored(relPath, [], undefined, projectRoot);
}

/**
 * Returns true if targetPath is a non-placeholder file or a directory containing
 * at least one non-placeholder file (skipping symlinks and ignored directories).
 */
export function hasNonPlaceholderFile(targetPath: string, projectRoot?: string): boolean {
  const stat = tryOrNull(() => nodeFs.lstatSync(targetPath));
  if (!stat || stat.isSymbolicLink()) return false;
  if (stat.isFile()) return !isPlaceholderFile(path.basename(targetPath));
  if (!stat.isDirectory()) return false;

  const stack: string[] = [targetPath];
  while (stack.length > 0) {
    const currentDir = stack.pop()!;
    const entries = tryOrNull(() => nodeFs.readdirSync(currentDir, { withFileTypes: true }));
    if (!entries) continue;

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      if (entry.isFile() && !isPlaceholderFile(entry.name)) return true;
      if (entry.isDirectory()) {
        const fullPath = path.resolve(currentDir, entry.name);
        if (!isIgnoredSubdir(entry.name, fullPath, projectRoot)) {
          stack.push(fullPath);
        }
      }
    }
  }
  return false;
}

function createTraversalContext(
  projectRoot: string,
  extraIgnorePatterns: readonly string[],
  allowedExtensions: ReadonlySet<string>,
  unignoreDirs: ReadonlySet<string> | readonly string[],
  respectGitIgnore: boolean
): RepositoryTraversalContext {
  const unignoreList = Array.from(unignoreDirs);
  return {
    projectRoot,
    extraIgnorePatterns,
    allowedExtensions,
    unignoreSet: new Set(unignoreList.map((d) => d.toLowerCase())),
    resolvedUnignores: unignoreList.map((d) => path.resolve(projectRoot, d)),
    gitIgnoreMatcher: respectGitIgnore ? new GitIgnoreMatcher(projectRoot) : null
  };
}

/**
 * Recursively collects scannable files from a directory, applying ignore filters.
 */
export function collectRepositoryFiles(
  dir: string,
  projectRoot = process.cwd(),
  extraIgnorePatterns: readonly string[] = [],
  allowedExtensions: ReadonlySet<string> = SCANNABLE_EXTENSIONS,
  unignoreDirs: ReadonlySet<string> | readonly string[] = []
): string[] {
  return walkRepositoryFiles(
    dir,
    createTraversalContext(projectRoot, extraIgnorePatterns, allowedExtensions, unignoreDirs, false)
  );
}

/**
 * Recursively collects documentation files, pruning `.gitignore` entries at the traversal level
 * while honoring configured `unignoreDirs` (single-segment or multi-segment).
 */
export function collectDocumentationFiles(
  dir: string,
  projectRoot = process.cwd(),
  extraIgnorePatterns: readonly string[] = [],
  allowedExtensions: ReadonlySet<string> = new Set(['.md']),
  unignoreDirs: ReadonlySet<string> | readonly string[] = getEffectiveUnignoreDirs(projectRoot)
): string[] {
  return walkRepositoryFiles(
    dir,
    createTraversalContext(projectRoot, extraIgnorePatterns, allowedExtensions, unignoreDirs, true)
  );
}

export interface AuditorConfig {
  id: string;
  name: string;
  description: string;
  family: AuditFamily;
  requiredFiles?: string[];
  extraIgnorePatterns?: string[];
  unignoreDirs?: string[];
  projectRoot?: string;
  onFilesCollected?: (files: readonly string[]) => void;
}

export interface AuditorContext {
  values: {
    output?: string;
    'errors-only'?: boolean;
  };
  ignorePatterns: readonly string[];
  unignoreDirs: readonly string[];
  isPathIgnored: (relPath: string) => boolean;
  collectFiles: (roots?: readonly string[], allowedExtensions?: ReadonlySet<string>) => string[];
  logProgress: (msg: string) => void;
  logStep: (stepNumber: number, totalSteps: number, description: string, icon?: string) => void;
  addFinding: (finding: AuditFinding) => void;
  addError: (
    message: string,
    file?: string,
    line?: number,
    context?: string,
    ruleId?: string,
    ruleDescription?: string,
    suiteId?: string,
    suiteName?: string
  ) => void;
  addWarning: (
    message: string,
    file?: string,
    line?: number,
    context?: string,
    ruleId?: string,
    ruleDescription?: string,
    suiteId?: string,
    suiteName?: string
  ) => void;
  setMetric: (key: string, value: number | string) => void;
  getAst: (relPath: string, content?: string) => ts.SourceFile;
  checkFiles: () => Promise<void>;
  finish: (
    finalMetrics?: Record<string, number | string>,
    extra?: Partial<StandardAuditResult>
  ) => Promise<StandardAuditResult>;
  getFindings: () => readonly AuditFinding[];
  setStepLogger?: (
    logger: (stepNumber: number, totalSteps: number, description: string, icon?: string) => void
  ) => void;
  setProgressLogger?: (logger: (msg: string) => void) => void;
}

async function persistAuditJsonReport(
  result: StandardAuditResult,
  config: AuditorConfig,
  outputOption?: string
): Promise<string> {
  const scratchFamilyDir = path.resolve(process.cwd(), 'scratch/audits', config.family);
  const targetJsonPath = path.join(scratchFamilyDir, `${config.id}.json`);
  const latestJsonPath = path.resolve(process.cwd(), 'scratch/audits', `latest_${config.id}.json`);

  try {
    await fs.mkdir(scratchFamilyDir, { recursive: true });
    const jsonString = JSON.stringify(result, null, 2);
    await fs.writeFile(targetJsonPath, jsonString, 'utf-8');
    await fs.writeFile(latestJsonPath, jsonString, 'utf-8');

    if (typeof outputOption === 'string' && outputOption) {
      const relOut = path.relative(process.cwd(), path.resolve(process.cwd(), outputOption));
      if (!relOut.startsWith('..') && !path.isAbsolute(relOut)) {
        const outPath = path.resolve(process.cwd(), outputOption);
        await fs.writeFile(outPath, jsonString, 'utf-8');
      }
    }
  } catch (err: unknown) {
    // Gracefully handle write permissions when running in read-only sandbox mode (--allow-fs-read)
    if (process.env.DEBUG === 'true') {
      console.warn(`[AuditorBase] Could not persist audit json: ${(err as Error).message}`);
    }
  }

  return targetJsonPath;
}

function renderConsoleSummary(
  result: StandardAuditResult,
  config: AuditorConfig,
  targetJsonPath: string
): void {
  console.log(
    renderBanner(config.name, `Familia: ${config.family.toUpperCase()}  |  ID: ${config.id}`)
  );
  console.log(renderAuditTaskRow(result));

  if (result.findings.length > 0) {
    console.log(renderFindingsDetail(result.findings));
  }

  if (
    result.findings.some(
      (f) =>
        f.ruleId === 'fallow-similar-code-failed' &&
        (f.context === 'manual-setup-required' || f.context === 'model-not-ready')
    )
  ) {
    console.log('\n' + renderSimilarCodeWarningBanner() + '\n');
  }

  if (result.status === 'skipped') {
    const reason = (result.metrics?.['Skip-Reason'] as string) || 'Skipped';
    console.log(styleText('cyan', `\n⏭️ Audit skipped: ${reason}\n`));
    return;
  }

  const relPath = path.relative(process.cwd(), targetJsonPath);
  console.log(
    `\n${result.status === 'passed' ? styleText('green', '✨ Audit completed successfully.') : styleText('red', '🚨 Audit finished with errors.')}`
  );
  console.log(styleText('dim', `💾 Detailed report saved at: ${relPath}\n`));
}

function normalizeAuditorFilePath(
  file: string | undefined,
  projectRoot: string
): string | undefined | null {
  if (!file) return file;
  const normFile = toPosixRelative(projectRoot, file);
  if (isLockedSkillPath(normFile, projectRoot)) {
    return null;
  }
  return normFile;
}

const globalWorkspaceFileRamCache = new Map<string, string[]>();

/**
 * Clears the in-memory RAM cache for workspace discovered files.
 */
export function clearWorkspaceFileCache(): void {
  globalWorkspaceFileRamCache.clear();
}

const SUB_AUDITOR_CLI_ARGS = {
  ...COMMON_CLI_ARGS,
  output: { type: 'string', alias: 'o', description: 'Output JSON file path' },
  'errors-only': {
    type: 'boolean',
    default: false,
    description: 'Report only error-severity findings'
  },
  speed: { type: 'string', description: 'Execution speed tier ceiling' },
  'only-speed': { type: 'string', description: 'Exact execution speed tier' },
  fix: { type: 'boolean', default: false, description: 'Run in automatic repair mode' },
  rule: { type: 'string', alias: 'r', description: 'Filter by rule ID' },
  top: { type: 'string', alias: 't', description: 'Maximum findings to display' },
  'changed-since': { type: 'string', description: 'Git ref for differential scan' }
} as const satisfies CittyArgsDef;

export function setupAuditor(config: AuditorConfig): AuditorContext {
  const fileRamCache = new Map<string, string[]>();

  const startTime = performance.now();
  const parsed = parseCittyArgs(SUB_AUDITOR_CLI_ARGS, getProcessCliArgs());
  const values: Record<string, unknown> = { ...parsed };

  const projectRoot = config.projectRoot || process.cwd();
  const combinedIgnores = [...(config.extraIgnorePatterns || [])];
  const unignoreDirs =
    config.unignoreDirs ??
    (config.family === 'documentation' ? getEffectiveUnignoreDirs(projectRoot) : []);

  const isSubprocess = process.env.AUDIT_SUBPROCESS === 'true';
  const findings: AuditFinding[] = [];
  const metrics: Record<string, number | string> = {};

  let customLogProgress: ((msg: string) => void) | undefined;
  let customLogStep:
    | ((stepNumber: number, totalSteps: number, description: string, icon?: string) => void)
    | undefined;

  return {
    values: values,
    ignorePatterns: combinedIgnores,
    unignoreDirs,
    isPathIgnored: (relPath: string) =>
      isPathIgnored(relPath, combinedIgnores, unignoreDirs, projectRoot),
    collectFiles: (
      roots: readonly string[] = getEffectiveScannableRoots(),
      allowedExtensions = SCANNABLE_EXTENSIONS
    ) => {
      const isDocMarkdownScan =
        config.family === 'documentation' &&
        allowedExtensions.size === 1 &&
        allowedExtensions.has('.md');
      const cacheKey = [
        projectRoot,
        isDocMarkdownScan ? 'doc-gitignore' : 'std',
        [...roots].sort().join('|'),
        Array.from(allowedExtensions).sort().join('|'),
        combinedIgnores.join('|'),
        [...unignoreDirs].sort().join('|')
      ].join(':::');

      const cached = fileRamCache.get(cacheKey) ?? globalWorkspaceFileRamCache.get(cacheKey);
      if (cached) {
        config.onFilesCollected?.(cached);
        return cached;
      }

      const seen = new Set<string>();
      const all: string[] = []; // no-domain: Non-domain utility collection or data structure
      const collectFn = isDocMarkdownScan ? collectDocumentationFiles : collectRepositoryFiles;
      for (const root of roots) {
        const fullRoot = path.resolve(projectRoot, root);
        for (const file of collectFn(
          fullRoot,
          projectRoot,
          combinedIgnores,
          allowedExtensions,
          unignoreDirs
        )) {
          if (!seen.has(file)) {
            seen.add(file);
            all.push(file);
          }
        }
      }
      fileRamCache.set(cacheKey, all);
      config.onFilesCollected?.(all);
      return all;
    },
    logProgress: (msg: string) => {
      if (customLogProgress) {
        customLogProgress(msg);
      } else {
        console.log(msg);
      }
    },
    logStep: (stepNumber: number, totalSteps: number, description: string, icon?: string) => {
      if (customLogStep) {
        customLogStep(stepNumber, totalSteps, description, icon);
      } else {
        const isHuman =
          process.env.AUDITOR_CONSOLE_MODE === 'human' ||
          Boolean(values.human) ||
          values.format === 'human';
        if (isHuman) {
          const stepIcon = icon ?? '🔍';
          console.log(`${stepIcon} [${stepNumber}/${totalSteps}] ${description}`);
        }
      }
    },
    setStepLogger: (
      logger: (stepNumber: number, totalSteps: number, description: string, icon?: string) => void
    ) => {
      customLogStep = logger;
    },
    setProgressLogger: (logger: (msg: string) => void) => {
      customLogProgress = logger;
    },
    addFinding: (f: AuditFinding) => {
      const normFile = normalizeAuditorFilePath(f.file, projectRoot);
      if (normFile === null) {
        return;
      }
      findings.push({ ...f, file: normFile });
    },
    addError: (
      message: string,
      file?: string,
      line?: number,
      context?: string,
      ruleId?: string,
      ruleDescription?: string,
      suiteId?: string,
      suiteName?: string
    ) => {
      const normFile = normalizeAuditorFilePath(file, projectRoot);
      if (normFile === null) {
        return;
      }
      findings.push({
        severity: 'error',
        message,
        file: normFile,
        line,
        context,
        ruleId,
        ruleDescription,
        suiteId,
        suiteName
      });
    },
    addWarning: (
      message: string,
      file?: string,
      line?: number,
      context?: string,
      ruleId?: string,
      ruleDescription?: string,
      suiteId?: string,
      suiteName?: string
    ) => {
      if (!values['errors-only']) {
        const normFile = normalizeAuditorFilePath(file, projectRoot);
        if (normFile === null) {
          return;
        }
        findings.push({
          severity: 'warning',
          message,
          file: normFile,
          line,
          context,
          ruleId,
          ruleDescription,
          suiteId,
          suiteName
        });
      }
    },
    setMetric: (key: string, value: number | string) => {
      metrics[key] = value;
    },
    getAst: (relPath: string, content?: string): ts.SourceFile => {
      const fullPath = path.isAbsolute(relPath) ? relPath : path.resolve(projectRoot, relPath);
      const raw =
        content !== undefined
          ? content
          : nodeFs.existsSync(fullPath)
            ? nodeFs.readFileSync(fullPath, 'utf-8')
            : '';
      const doc = new AuditedDocument(fullPath, raw, relPath);
      const sf = doc.getAst();
      if (sf) return sf;
      return ts.createSourceFile(path.basename(fullPath), raw, ts.ScriptTarget.Latest, true);
    },
    checkFiles: async () => {
      if (!config.requiredFiles || config.requiredFiles.length === 0) return;
      try {
        for (const file of config.requiredFiles) {
          await fs.access(file);
        }
      } catch (_err) {
        console.error(
          styleText(
            'red',
            `❌ Required files not found or inaccessible:\n${config.requiredFiles.map((f) => `   - ${f}`).join('\n')}`
          )
        );
        if (isSubprocess) {
          throw new Error(`Required files not found: ${config.requiredFiles.join(', ')}`, {
            cause: _err
          });
        }
        process.exit(1);
      }
    },
    finish: async (
      finalMetrics?: Record<string, number | string>,
      extra?: Partial<StandardAuditResult>
    ) => {
      if (finalMetrics) {
        Object.assign(metrics, finalMetrics);
      }

      const durationMs = Math.round(performance.now() - startTime);
      const errorsCount = findings.filter((f) => f.severity === 'error').length;
      const warningsCount = findings.filter((f) => f.severity === 'warning').length;
      const infoCount = findings.filter((f) => f.severity === 'info').length;
      const { fixableErrors, fixableWarnings } = countFixableFindings(findings);

      const result: StandardAuditResult = {
        id: config.id,
        name: config.name,
        description: config.description,
        family: config.family,
        status: errorsCount === 0 ? 'passed' : 'failed',
        durationMs,
        metrics,
        findings,
        summary: {
          errors: errorsCount,
          warnings: warningsCount,
          info: infoCount,
          fixableErrors,
          fixableWarnings
        },
        ...extra
      };

      const targetJsonPath = await persistAuditJsonReport(
        result,
        config,
        values.output as string | undefined
      );

      if (!isSubprocess) {
        renderConsoleSummary(result, config, targetJsonPath);
        if (errorsCount > 0) {
          process.exit(1);
        }
      }

      return result;
    },
    getFindings: () => [...findings]
  };
}

export const DEFAULT_AUDITOR_CAPABILITIES: AuditorRuleCapabilities = Object.freeze({
  speed: 'light',
  phase: 'normal',
  md: false,
  ast: false,
  changedOnly: false,
  critical: false
});

export const MAX_AUDITOR_DESCRIPTION_LENGTH = 50;
export const MAX_AUDITOR_SUITE_DESCRIPTION_LENGTH = 60;

/**
 * Derives aggregate suite-level capabilities from the logical union of all its sub-auditor ruleCapabilities.
 */
export function deriveSuiteCapabilities(
  ruleCapabilities: Readonly<Record<string, AuditorRuleCapabilities>> | undefined,
  fixableRuleIds?: ReadonlySet<string>
): AuditorComputedCapabilities {
  if (!ruleCapabilities || typeof ruleCapabilities !== 'object') {
    return { ...DEFAULT_AUDITOR_CAPABILITIES, fix: 'none' };
  }
  const entries = Object.values(ruleCapabilities);
  if (entries.length === 0) return { ...DEFAULT_AUDITOR_CAPABILITIES, fix: 'none' };

  const distinctSpeeds: AuditExecutionSpeed[] = [];
  for (const s of AUDIT_EXECUTION_SPEEDS) {
    if (entries.some((c) => normalizeSpeeds(c.speed).includes(s))) {
      distinctSpeeds.push(s);
    }
  }
  const effectiveSpeed: AuditExecutionSpeed | readonly AuditExecutionSpeed[] =
    distinctSpeeds.length === 0
      ? 'light'
      : distinctSpeeds.length === 1
        ? distinctSpeeds[0]!
        : distinctSpeeds;

  const effectivePhase: AuditExecutionPhase = entries.some((c) => c.phase === 'post-build')
    ? 'post-build'
    : entries.some((c) => c.phase === 'post-run')
      ? 'post-run'
      : entries.some((c) => c.phase === 'setup')
        ? 'setup'
        : 'normal';

  const isFixable = fixableRuleIds ? fixableRuleIds.size > 0 : false;
  const effectiveFix: AuditFixCapability = isFixable
    ? effectivePhase === 'setup'
      ? 'priority'
      : 'normal'
    : 'none';

  return {
    speed: effectiveSpeed,
    phase: effectivePhase,
    fix: effectiveFix,
    md: entries.some((c) => c.md),
    ast: entries.some((c) => c.ast),
    changedOnly: entries.some((c) => c.changedOnly),
    critical: entries.some((c) => c.critical)
  };
}

/**
 * Creates individual rule capabilities for suites. Manual fix booleans are strictly forbidden.
 */
export function createRuleCapabilities<TRuleId extends string>(
  ruleIds: readonly TRuleId[],
  baseCapabilities: AuditorRuleCapabilities
): Record<TRuleId, AuditorRuleCapabilities> {
  if (baseCapabilities && 'fix' in (baseCapabilities as object)) {
    throw new Error(
      `[Auditor Contract Violation] Manual 'fix' passed to createRuleCapabilities. ` +
        `Manual fix capabilities are strictly prohibited under the Zero Manual Fix Booleans Mandate (/architecture). ` +
        `BaseAuditor derives fixability dynamically from registered fixer functions; remove 'fix' from your capability declaration.`
    );
  }
  const result: Partial<Record<TRuleId, AuditorRuleCapabilities>> = {};
  for (const id of ruleIds) {
    result[id] = baseCapabilities;
  }
  return result as Record<TRuleId, AuditorRuleCapabilities>;
}

/**
 * Creates uniform rule capabilities for suites where every declared rule
 * shares the same operational capabilities.
 */
export function createUniformRuleCapabilities<TRuleId extends string>(
  ruleIds: readonly TRuleId[],
  capabilities: AuditorRuleCapabilities
): Record<TRuleId, AuditorRuleCapabilities> {
  return createRuleCapabilities(ruleIds, capabilities);
}

/**
 * Creates uniform strategic remediation phases for suites where every declared rule
 * shares the same remediation phase.
 */
export function createUniformRemediationPhases<TRuleId extends string>(
  ruleIds: readonly TRuleId[],
  phase: RemediationPhaseId
): Record<TRuleId, RemediationPhaseId> {
  const result: Partial<Record<TRuleId, RemediationPhaseId>> = {};
  for (const id of ruleIds) {
    result[id] = phase;
  }
  return result as Record<TRuleId, RemediationPhaseId>;
}

/**
 * Canonical capability template for standard fast/light rules (speed: 'light', phase: 'normal').
 */
export const LIGHT_RULE_CAPABILITIES: Readonly<AuditorRuleCapabilities> = Object.freeze({
  ...DEFAULT_AUDITOR_CAPABILITIES,
  speed: 'light',
  phase: 'normal'
});

/**
 * Canonical capability template for rules requiring TypeScript AST context (speed: 'light', ast: true).
 */
export const AST_RULE_CAPABILITIES: Readonly<AuditorRuleCapabilities> = Object.freeze({
  ...DEFAULT_AUDITOR_CAPABILITIES,
  speed: 'light',
  phase: 'normal',
  ast: true
});

export interface FileScanRootsOptions {
  readonly projectRoot?: string;
  readonly roots?: readonly string[];
}

/**
 * Resolves effective roots for file scan auditors, dynamically consulting configured srcRoots.
 */
export function resolveFileScanRoots(
  options: FileScanRootsOptions = {},
  defaultRootsResolver?: readonly string[] | ((config: AuditEngineConfig) => readonly string[])
): { effectiveRoot: string; targetRoots: readonly string[] } {
  const effectiveRoot = options.projectRoot ?? process.cwd();
  const config = getAuditConfig(effectiveRoot);
  let resolvedDefaultRoots: readonly string[] | undefined;
  if (typeof defaultRootsResolver === 'function') {
    resolvedDefaultRoots = defaultRootsResolver(config);
  } else if (Array.isArray(defaultRootsResolver)) {
    resolvedDefaultRoots = defaultRootsResolver;
  }
  const targetRoots = options.roots ?? resolvedDefaultRoots ?? config.paths.srcRoots;
  return { effectiveRoot, targetRoots };
}

export interface AuditorOptions<TRuleId extends string = string> {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly family: AuditFamily;
  readonly packageName: string;
  readonly icon: string;
  readonly ruleCapabilities: Readonly<Record<TRuleId, AuditorRuleCapabilities>>;
  /**
   * Mandatory map of executable auto-repair functions by ruleId.
   * If a rule defines a fixer here, the framework automatically derives capabilities.fix
   * and registers the rule as auto-fixable. Pass an empty object `{}` if the suite has no automated fixers.
   */
  readonly ruleFixers: Partial<Record<TRuleId, RuleFixerFn<TRuleId> | AnyRuleFixerFn>>;
  /**
   * Optional list of rule IDs that are mechanically repaired by the suite itself during fix mode
   * (e.g. inside `runAudit()` when `isFixActive()` is true, or by overriding `fix()`).
   * When declared, the framework automatically derives capabilities.fix for these rules
   * without requiring fine-grained ruleFixers micro-functions.
   */
  readonly fixableRuleIds?: readonly TRuleId[];
  readonly gitIgnoreEntries?: readonly GitIgnoreRequirement[];
  /**
   * Custom cache or temporary directories/files produced by this suite or underlying tool
   * when `scratch/` cannot be utilized (e.g. `['.fallow', '.oxlintcache']`).
   * Automatically registered into gitIgnoreEntries (for auto-injection into .gitignore)
   * and added to canonical ignore patterns so analyzers do not scan them.
   */
  readonly cachePaths?: readonly string[];
  /**
   * Suggested directory ignore defaults declared by this suite or extension (e.g. `['.agents']`).
   * Automatically collected by the configuration scaffolding engine and injected into
   * `paths.ignoredDirs` when generating new audit.config.ts files.
   */
  readonly defaultIgnoredDirs?: readonly string[];
  /**
   * Suggested glob ignore patterns declared by this suite or extension.
   * Automatically collected and injected into `paths.ignoreGlobs`.
   */
  readonly defaultIgnoreGlobs?: readonly string[];
  readonly configFiles?: readonly AuditorConfigFileRequirement<TRuleId>[];
  readonly scripts?: readonly AuditorPackageScriptRequirement[];
  readonly ruleIds: readonly TRuleId[];
  readonly ruleDescriptions: Readonly<Record<TRuleId, string>>;
  /**
   * Mandatory on-demand diagnostic and remediation guide for every declared rule.
   * Explains root causes, what code patterns trigger the violation, and step-by-step resolution.
   */
  readonly ruleRemediations: Readonly<Record<TRuleId, string>>;
  /**
   * Strategic remediation phase for the entire suite. When specified, rules without an explicit
   * entry in ruleRemediationPhases inherit this phase automatically.
   */
  readonly remediationPhase?: RemediationPhaseId;
  /**
   * Mandatory strategic remediation phase for declared rules.
   * Classifies each rule into the canonical 7-tier resolution workflow:
   * 'setup' | 'prune' | 'dedup' | 'contracts' | 'behavior' | 'hygiene' | 'polish'.
   */
  readonly ruleRemediationPhases?: Readonly<Record<TRuleId, RemediationPhaseId>>;
  readonly roots?: readonly string[];
  readonly allowedExtensions?: ReadonlySet<string>;
  readonly extraIgnorePatterns?: readonly string[];
  readonly unignoreDirs?: readonly string[];
  readonly requiredFiles?: readonly string[];
  readonly requiresAst?: boolean;
  readonly projectRoot?: string;
  /** Section in .auditor/audit.config.ts utilized specifically by this suite (concise key, e.g. 'styles.baseScssFile', 'fallow.security', 'paths', 'core') */
  readonly configKey: string;
  /** Mandatory default configuration object for this suite to be injected into .auditor/audit.config.ts by auditor fix */
  readonly defaultConfig: Readonly<Record<string, unknown>>;
  /**
   * Mandatory minimum baseline or immutable aspects that host projects CANNOT alter, omit, or degrade.
   * Mandatory by contract for all sub-auditors and host extensions (can be empty object {} if no critical constraints).
   */
  readonly criticalConfig: AuditorCriticalConfig;
  /**
   * Whether this suite relies on third-party binary/tool execution.
   * Mandatory boolean across all sub-auditors and extensions.
   */
  readonly usesThirdPartyTool: boolean;
  /**
   * Node.js 26 permissions required by this suite, CLI tool or underlying binaries.
   * Mandatory contract across all sub-auditors and extensions (pass [] if no special permissions needed).
   */
  readonly requiredPermissions: readonly string[];
  /**
   * Mandatory failure policy when usesThirdPartyTool is true.
   * Prohibited when usesThirdPartyTool is false.
   */
  readonly thirdPartyToolPolicy?: ThirdPartyToolFailurePolicy<TRuleId>;
  /**
   * Files this suite is responsible for. Mandatory for direct BaseAuditor subclasses;
   * FileScanAuditor derives it from `roots` + `allowedExtensions` when omitted.
   */
  readonly coverage?: AuditorCoverageDeclaration;
  /** Relative POSIX path globs or paths exempt from being analyzed by this suite. */
  readonly exemptPaths?: readonly string[];
}

export interface ViolationInput<TRuleId extends string = string> {
  readonly ruleId: TRuleId;
  readonly ruleDescription?: string;
  readonly severity: FindingSeverity;
  readonly file?: string;
  readonly line?: number;
  readonly col?: number;
  readonly message: string;
  readonly context?: string;
  readonly fixable?: boolean;
  readonly remediation?: string;
  readonly remediationPhase?: RemediationPhaseId;
}

/**
 * Base Object-Oriented Auditor class validation helpers.
 */
function validateAuditorIdentity<TRuleId extends string>(options: AuditorOptions<TRuleId>): void {
  if (typeof options.id !== 'string' || options.id.trim() === '') {
    throw new Error('Auditor must define an id');
  }
  if (typeof options.name !== 'string' || options.name.trim() === '') {
    throw new Error(`Auditor [${options.id}] must define a name`);
  }
  if (!options.packageName || options.packageName.trim().length === 0) {
    throw new Error(`Auditor [${options.id}] must define a packageName`);
  }
  if (!options.icon || typeof options.icon !== 'string' || options.icon.trim().length === 0) {
    throw new Error(`Auditor [${options.id}] must define a mandatory thematic icon/emoji`);
  }
  if (!options.description || options.description.trim().length === 0) {
    throw new Error(`Auditor [${options.id}] must define a human-friendly description`);
  }
  if (
    options.description.length > MAX_AUDITOR_SUITE_DESCRIPTION_LENGTH ||
    options.description.includes('\n')
  ) {
    throw new Error(
      `Auditor [${options.id}] description exceeds ${MAX_AUDITOR_SUITE_DESCRIPTION_LENGTH} characters or contains newlines.`
    );
  }
}

function validateAuditorConfigKey<TRuleId extends string>(options: AuditorOptions<TRuleId>): void {
  if (typeof options.configKey !== 'string' || options.configKey.trim() === '') {
    throw new Error(
      `Auditor [${options.id}] must define a mandatory 'configKey' (e.g. 'secretLeaks.enabled', 'packageDistribution.enabled', 'paths', 'core') to ensure zero hardcoded gating in the orchestrator.`
    );
  }
}

function validateAuditorDefaultConfig<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  if (!options.defaultConfig || typeof options.defaultConfig !== 'object') {
    throw new Error(
      `Auditor [${options.id}] must define a mandatory 'defaultConfig' (object). Zero-configuration or optional configurations are prohibited; every suite must self-declare its defaults.`
    );
  }
  if (options.configKey !== 'paths' && options.configKey !== 'core') {
    const defaultCfg = options.defaultConfig as Record<string, unknown>; // open-record: Generic key-value data dictionary container
    if (typeof defaultCfg.enabled !== 'boolean') {
      throw new Error(
        `Auditor [${options.id}] must explicitly define 'defaultConfig.enabled' as a boolean (true or false). Ambiguous or optional activation states are strictly prohibited.`
      );
    }
  }
}

function validateCriticalRationale(auditorId: string, criticalConfig: AuditorCriticalConfig): void {
  const { rationale, requiredMinimums, forbiddenOverrides, validate } = criticalConfig;
  const hasConstraints =
    (requiredMinimums !== undefined && Object.keys(requiredMinimums).length > 0) ||
    (forbiddenOverrides !== undefined && Object.keys(forbiddenOverrides).length > 0) ||
    typeof validate === 'function';

  if (hasConstraints && (typeof rationale !== 'string' || rationale.trim() === '')) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${auditorId}] must define a non-empty 'rationale' in 'criticalConfig' when critical constraints are declared.`
    );
  }
}

function validateCriticalMinimums(
  auditorId: string,
  requiredMinimums?: Record<string, readonly unknown[]>
): void {
  if (requiredMinimums === undefined) return;
  if (typeof requiredMinimums !== 'object' || requiredMinimums === null) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${auditorId}] 'criticalConfig.requiredMinimums' must be an object.`
    );
  }
  for (const [key, list] of Object.entries(requiredMinimums)) {
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${auditorId}] 'criticalConfig.requiredMinimums.${key}' must be a non-empty array.`
      );
    }
  }
}

function validateCriticalOverrides(
  auditorId: string,
  forbiddenOverrides?: Record<string, readonly unknown[]>
): void {
  if (forbiddenOverrides === undefined) return;
  if (typeof forbiddenOverrides !== 'object' || forbiddenOverrides === null) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${auditorId}] 'criticalConfig.forbiddenOverrides' must be an object.`
    );
  }
  for (const [key, list] of Object.entries(forbiddenOverrides)) {
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${auditorId}] 'criticalConfig.forbiddenOverrides.${key}' must be a non-empty array of disallowed values.`
      );
    }
  }
}

function validateCriticalCallbacks(auditorId: string, validate?: unknown, repair?: unknown): void {
  if (validate !== undefined && typeof validate !== 'function') {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${auditorId}] 'criticalConfig.validate' must be a function.`
    );
  }
  if (repair !== undefined && typeof repair !== 'function') {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${auditorId}] 'criticalConfig.repair' must be a function.`
    );
  }
}

function validateAuditorCriticalConfig<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  if (options.criticalConfig === undefined) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must define mandatory 'criticalConfig' in its constructor (can be empty object {}, but cannot be undefined).`
    );
  }
  if (typeof options.criticalConfig !== 'object' || options.criticalConfig === null) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] 'criticalConfig' must be an object.`
    );
  }
  validateCriticalRationale(options.id, options.criticalConfig);
  validateCriticalMinimums(options.id, options.criticalConfig.requiredMinimums);
  validateCriticalOverrides(options.id, options.criticalConfig.forbiddenOverrides);
  validateCriticalCallbacks(
    options.id,
    options.criticalConfig.validate,
    options.criticalConfig.repair
  );
}

export const MANDATORY_AUDITOR_CAPABILITY_KEYS = [
  'speed',
  'phase',
  'md',
  'ast',
  'changedOnly',
  'critical'
] as const;

export const MANDATORY_BOOLEAN_CAPABILITY_KEYS = ['md', 'ast', 'changedOnly', 'critical'] as const;

function isValidRuleSpeed(speed: unknown): boolean {
  if (typeof speed === 'string') {
    return AUDIT_EXECUTION_SPEEDS.some((s) => s === speed);
  }
  if (Array.isArray(speed) && speed.length > 0) {
    return speed.every((s) => typeof s === 'string' && AUDIT_EXECUTION_SPEEDS.some((x) => x === s));
  }
  return false;
}

function validateAuditorRuleCapabilities<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  if (
    options.ruleCapabilities === undefined ||
    typeof options.ruleCapabilities !== 'object' ||
    options.ruleCapabilities === null
  ) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must define mandatory 'ruleCapabilities' in its constructor. ` +
        `Every sub-auditor / rule must declare individual capabilities.`
    );
  }
  for (const ruleId of options.ruleIds) {
    const caps = options.ruleCapabilities[ruleId];
    if (!caps || typeof caps !== 'object') {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] is missing 'ruleCapabilities' for declared rule '${ruleId}'. ` +
          `Every sub-auditor must declare its individual capabilities.`
      );
    }
    if (!isValidRuleSpeed(caps.speed)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] must explicitly define 'ruleCapabilities.${ruleId}.speed' as ${AUDIT_EXECUTION_SPEEDS.map((s) => `'${s}'`).join(' | ')} (or a non-empty array of them).`
      );
    }
    if (typeof caps.phase !== 'string' || !AUDIT_EXECUTION_PHASES.some((p) => p === caps.phase)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] must explicitly define 'ruleCapabilities.${ruleId}.phase' as ${AUDIT_EXECUTION_PHASES.map((p) => `'${p}'`).join(' | ')}.`
      );
    }
    if ('fix' in caps) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] declared manual 'fix' in 'ruleCapabilities.${ruleId}'. ` +
          `Declaring manual fix booleans in rule capabilities is strictly prohibited under the Zero Manual Fix Booleans Mandate (/architecture). ` +
          `Remove 'fix' from ruleCapabilities; BaseAuditor derives fixability dynamically from registered fixer functions.`
      );
    }
    for (const key of MANDATORY_BOOLEAN_CAPABILITY_KEYS) {
      if (typeof caps[key] !== 'boolean') {
        throw new Error(
          `[Auditor Contract Violation] Auditor [${options.id}] must explicitly define sub-capability 'ruleCapabilities.${ruleId}.${key}' as a boolean (true or false).`
        );
      }
    }
    for (const key of Object.keys(caps)) {
      if (
        !MANDATORY_AUDITOR_CAPABILITY_KEYS.includes(
          key as (typeof MANDATORY_AUDITOR_CAPABILITY_KEYS)[number]
        )
      ) {
        throw new Error(
          `[Auditor Contract Violation] Auditor [${options.id}] declared unknown capability '${key}' in rule '${ruleId}'.`
        );
      }
    }
  }
  for (const ruleId of Object.keys(options.ruleCapabilities)) {
    if (!options.ruleIds.includes(ruleId as TRuleId)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] declares 'ruleCapabilities' for rule '${ruleId}' which is not in 'ruleIds'.`
      );
    }
  }
}

function validateAuditorFixContract<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  if (
    options.ruleFixers === undefined ||
    typeof options.ruleFixers !== 'object' ||
    options.ruleFixers === null
  ) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must explicitly define mandatory 'ruleFixers' object in constructor options (pass {} if no automated repair algorithms exist).`
    );
  }
  const rawFix = (options as { fix?: unknown }).fix;
  if (typeof rawFix === 'string' || typeof rawFix === 'boolean') {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] declared manual fix capabilities ('fix: ${String(rawFix)}') in constructor options. ` +
        `Manual fix declarations are strictly prohibited under the Contract-Driven Auto-Fix Protocol (/architecture). ` +
        `Register executable repair functions via 'ruleFixers', 'fixableRuleIds', 'configFiles', or sub-auditor fix handlers.`
    );
  }
  if (options.fixableRuleIds !== undefined) {
    if (!Array.isArray(options.fixableRuleIds)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] declared 'fixableRuleIds' but it is not an array.`
      );
    }
    for (const ruleId of options.fixableRuleIds) {
      if (!options.ruleIds.includes(ruleId)) {
        throw new Error(
          `[Auditor Contract Violation] Auditor [${options.id}] declared 'fixableRuleIds' for '${ruleId}', but that rule is not declared in 'ruleIds'.`
        );
      }
    }
  }
  if ('_allowDeferredFixers' in (options as object)) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] declared forbidden internal property '_allowDeferredFixers'.`
    );
  }
  const fixerRules = Object.keys(options.ruleFixers ?? {}) as TRuleId[];
  for (const ruleId of fixerRules) {
    if (!options.ruleIds.includes(ruleId)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] registered a ruleFixer for '${ruleId}', but that rule is not declared in 'ruleIds'.`
      );
    }
  }
  for (const cfg of options.configFiles ?? []) {
    if (cfg.ruleId && !options.ruleIds.includes(cfg.ruleId)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] configured configFile requirement for '${String(cfg.ruleId)}', but that rule is not declared in 'ruleIds'.`
      );
    }
  }
}

function validateAuditorRules<TRuleId extends string>(options: AuditorOptions<TRuleId>): void {
  if (!Array.isArray(options.ruleIds) || options.ruleIds.length === 0) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must define a mandatory 'ruleIds' array containing at least one ruleId. Zero-rule suites or omitted rule catalogs are strictly prohibited.`
    );
  }
  if (
    !options.ruleDescriptions ||
    typeof options.ruleDescriptions !== 'object' ||
    Object.keys(options.ruleDescriptions).length === 0
  ) {
    throw new Error(
      `Auditor [${options.id}] must define mandatory 'ruleDescriptions' covering all its declared rules.`
    );
  }
  const descriptions = options.ruleDescriptions as Record<string, string | undefined>;
  for (const ruleId of options.ruleIds) {
    if (!descriptions[ruleId]) {
      throw new Error(
        `Auditor [${options.id}] is missing a rule description in 'ruleDescriptions' for declared rule '${ruleId}'.`
      );
    }
  }
  for (const ruleId of Object.keys(options.ruleDescriptions)) {
    if (!options.ruleIds.includes(ruleId)) {
      throw new Error(
        `Auditor [${options.id}] defines description for rule '${ruleId}' in 'ruleDescriptions' that is not declared in 'ruleIds'.`
      );
    }
  }
}

function validateAuditorRuleRemediations<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  if (
    !options.ruleRemediations ||
    typeof options.ruleRemediations !== 'object' ||
    Object.keys(options.ruleRemediations).length === 0
  ) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must define mandatory 'ruleRemediations' covering all its declared rules. ` +
        `Every sub-auditor and host extension is strictly required to expose on-demand diagnostic and remediation guides.`
    );
  }
  const remediations = options.ruleRemediations as Record<string, string | undefined>;
  for (const ruleId of options.ruleIds) {
    const guide = remediations[ruleId];
    if (!guide || typeof guide !== 'string' || guide.trim() === '') {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] is missing a mandatory remediation guide in 'ruleRemediations' for declared rule '${ruleId}'. ` +
          `Every rule must provide actionable guidance on root cause and steps to resolve.`
      );
    }
    if (/^Guía de diagnóstico y remediación para/i.test(guide.trim())) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] contains a placeholder remediation guide for rule '${ruleId}'. ` +
          `Every rule must provide actionable guidance on root cause, diagnosis, and steps to resolve.`
      );
    }
  }
  for (const ruleId of Object.keys(options.ruleRemediations)) {
    if (!options.ruleIds.includes(ruleId as TRuleId)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] defines remediation guide for rule '${ruleId}' in 'ruleRemediations' that is not declared in 'ruleIds'.`
      );
    }
  }
}

function validateAuditorRuleRemediationPhases<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  const hasSuitePhase = Boolean(
    options.remediationPhase && isRemediationPhaseId(options.remediationPhase)
  );
  const hasRulePhases = Boolean(
    options.ruleRemediationPhases &&
    typeof options.ruleRemediationPhases === 'object' &&
    Object.keys(options.ruleRemediationPhases).length > 0
  );

  if (!hasSuitePhase && !hasRulePhases) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must define mandatory 'remediationPhase' or 'ruleRemediationPhases' in its constructor options. ` +
        `Every sub-auditor and host extension is strictly required to declare how it is classified in the strategic remediation order.`
    );
  }

  if (options.remediationPhase && !isRemediationPhaseId(options.remediationPhase)) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] defines invalid 'remediationPhase': '${String(options.remediationPhase)}'. ` +
        `Must be one of: ${REMEDIATION_PHASE_IDS.join(', ')}.`
    );
  }

  const phases = (options.ruleRemediationPhases ?? {}) as Record<
    string,
    RemediationPhaseId | undefined
  >;
  for (const ruleId of options.ruleIds) {
    const phase = phases[ruleId] ?? options.remediationPhase;
    if (!phase || !isRemediationPhaseId(phase)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] is missing a valid remediation phase for declared rule '${ruleId}'. ` +
          `Declare 'remediationPhase' or 'ruleRemediationPhases' with one of: ${REMEDIATION_PHASE_IDS.join(', ')}.`
      );
    }
  }

  if (options.ruleRemediationPhases) {
    for (const ruleId of Object.keys(options.ruleRemediationPhases)) {
      if (!options.ruleIds.includes(ruleId as TRuleId)) {
        throw new Error(
          `[Auditor Contract Violation] Auditor [${options.id}] defines remediation phase for rule '${ruleId}' in 'ruleRemediationPhases' that is not declared in 'ruleIds'.`
        );
      }
    }
  }
}

function validateAuditorScripts<TRuleId extends string>(options: AuditorOptions<TRuleId>): void {
  if (!Array.isArray(options.scripts) || options.scripts.length === 0) {
    throw new Error(
      `Auditor [${options.id}] must define a mandatory 'scripts' contract (array of AuditorPackageScriptRequirement). ` +
        `Every sub-auditor and host extension must explicitly declare the canonical package.json script and CLI command used to execute it.`
    );
  }
  for (const script of options.scripts) {
    if (!script.name || typeof script.name !== 'string' || script.name.trim() === '') {
      throw new Error(
        `Auditor [${options.id}] defines an invalid script requirement: 'name' must be a non-empty string.`
      );
    }
    if (!script.command || typeof script.command !== 'string' || script.command.trim() === '') {
      throw new Error(
        `Auditor [${options.id}] defines an invalid script requirement for '${script.name}': 'command' must be a non-empty string.`
      );
    }
    if (
      !script.description ||
      typeof script.description !== 'string' ||
      script.description.trim() === ''
    ) {
      throw new Error(
        `Auditor [${options.id}] defines an invalid script requirement for '${script.name}': 'description' must be a non-empty string.`
      );
    }
  }
}

function validateAuditorThirdPartyToolContract<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  const errors = collectAuditorThirdPartyToolErrors(options, options.id);
  if (errors.length > 0) {
    throw new Error(`[Auditor Contract Violation] ${errors.join('\n')}`);
  }
}

function validateAuditorRequiredPermissions<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): void {
  if (options.requiredPermissions === undefined || !Array.isArray(options.requiredPermissions)) {
    throw new Error(
      `[Auditor Contract Violation] Auditor [${options.id}] must define mandatory 'requiredPermissions' array in its constructor options (pass [] if no special permissions are needed).`
    );
  }
}

function validateAuditorOptions<TRuleId extends string>(options: AuditorOptions<TRuleId>): void {
  validateAuditorIdentity(options);
  validateAuditorConfigKey(options);
  validateAuditorDefaultConfig(options);
  validateAuditorCriticalConfig(options);
  validateAuditorThirdPartyToolContract(options);
  validateAuditorRequiredPermissions(options);
  validateAuditorRules(options);
  validateAuditorRuleCapabilities(options);
  validateAuditorFixContract(options);
  validateAuditorRuleRemediations(options);
  validateAuditorRuleRemediationPhases(options);
  validateAuditorScripts(options);
  if (options.gitIgnoreEntries !== undefined && !Array.isArray(options.gitIgnoreEntries)) {
    throw new Error(`Auditor [${options.id}] 'gitIgnoreEntries' must be an array if defined.`);
  }
  validateCoverageDeclaration(options.id, options.coverage, {
    allowEmptyInclude: options.roots !== undefined && options.roots.length === 0
  });
}

function validateAuditorRuleDescriptions<TRuleId extends string>(
  options: AuditorOptions<TRuleId>,
  formatFn: (ruleId: TRuleId, desc: string) => string
): void {
  if (!options.ruleDescriptions) return;

  const declaredRules: readonly string[] =
    options.ruleIds && options.ruleIds.length > 0
      ? options.ruleIds
      : Object.keys(options.ruleDescriptions);
  for (const rawRuleId of declaredRules) {
    const ruleId = rawRuleId as TRuleId;
    const desc = options.ruleDescriptions[ruleId];
    if (!desc || typeof desc !== 'string' || !desc.trim()) {
      throw new Error(
        `Auditor [${options.id}] is missing a rule description for rule '${ruleId}'.`
      );
    }
    const formatted = formatFn(ruleId, desc);
    if (formatted.length > MAX_AUDITOR_DESCRIPTION_LENGTH || formatted.includes('\n')) {
      throw new Error(
        `Auditor [${options.id}] rule description for '${ruleId}' ('${formatted}', length: ${formatted.length}) exceeds ${MAX_AUDITOR_DESCRIPTION_LENGTH} characters or contains newlines.`
      );
    }
  }
}

function extractStringList(candidate: unknown): readonly string[] {
  return Array.isArray(candidate)
    ? candidate.filter((item): item is string => typeof item === 'string')
    : [];
}

function resolveSubsystemIgnoresAndExemptions(
  options: AuditorOptions,
  config: AuditEngineConfig
): { extraIgnorePatterns: readonly string[]; exemptPaths: readonly string[] } {
  const section = resolveSubsystemConfig(config, options.configKey);
  const effectiveSection = section && typeof section === 'object' ? section : options.defaultConfig;
  const sectionObj =
    effectiveSection && typeof effectiveSection === 'object'
      ? (effectiveSection as Record<string, unknown>)
      : {};
  const ignoreGlobs = [
    ...extractStringList(sectionObj.ignoreGlobs),
    ...extractStringList(sectionObj.ignorePatterns)
  ];
  const exemptPaths = [
    ...extractStringList(sectionObj.exemptPaths),
    ...extractStringList(sectionObj.exemptFiles),
    ...extractStringList(sectionObj.exemptCssFiles),
    ...extractStringList(sectionObj.exemptGlobs)
  ];
  return {
    extraIgnorePatterns: Array.from(
      new Set([...(options.extraIgnorePatterns ?? []), ...ignoreGlobs])
    ),
    exemptPaths: Array.from(new Set([...(options.exemptPaths ?? []), ...exemptPaths]))
  };
}

function resolveRulePhases<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): Readonly<Record<TRuleId, RemediationPhaseId>> {
  const entries = options.ruleIds.map(
    (ruleId) =>
      [ruleId, options.ruleRemediationPhases?.[ruleId] ?? options.remediationPhase!] as const
  );
  return Object.freeze(Object.fromEntries(entries) as Record<TRuleId, RemediationPhaseId>);
}

function resolveFixableRuleIds<TRuleId extends string>(
  options: AuditorOptions<TRuleId>
): Set<TRuleId> {
  const fixerRules = Object.keys(options.ruleFixers ?? {}) as TRuleId[];
  const configFixableRules = (options.configFiles ?? [])
    .filter((c) => Boolean(c.ruleId && c.generateDefaultContent))
    .map((c) => c.ruleId);
  const suiteFixableRules = (options.fixableRuleIds ?? []) as TRuleId[];
  return new Set<TRuleId>([...fixerRules, ...configFixableRules, ...suiteFixableRules]);
}

export abstract class BaseAuditor<TRuleId extends string = string>
  implements ICompositeAuditor, AuditorExecutable
{
  public readonly id: string;
  public readonly name: string;
  public readonly description: string;
  public readonly family: AuditFamily;
  public readonly packageName: string;
  public readonly icon: string;
  public capabilities: AuditorComputedCapabilities;
  public readonly ruleCapabilities: Readonly<Record<TRuleId, AuditorComputedCapabilities>>;
  public readonly gitIgnoreEntries: readonly GitIgnoreRequirement[];
  public readonly cachePaths: readonly string[];
  public readonly configFiles: readonly AuditorConfigFileRequirement<TRuleId>[];
  public readonly scripts: readonly AuditorPackageScriptRequirement[];
  public readonly requiredPermissions: readonly string[];
  public readonly ruleIds: readonly TRuleId[];
  public readonly ruleDescriptions: Readonly<Record<TRuleId, string>>;
  public readonly ruleRemediations: Readonly<Record<TRuleId, string>>;
  public readonly ruleRemediationPhases: Readonly<Record<TRuleId, RemediationPhaseId>>;
  public readonly roots: readonly string[];
  public readonly allowedExtensions: ReadonlySet<string>;
  public readonly extraIgnorePatterns: readonly string[];
  public readonly exemptPaths: readonly string[];
  public readonly unignoreDirs: readonly string[];
  public readonly requiredFiles: readonly string[];
  protected readonly allowConfigLoadFailure: boolean = false;
  public readonly requiresAst: boolean;
  public readonly projectRoot: string;
  public readonly configKey: string;
  public readonly defaultConfig: Readonly<Record<string, unknown>>;
  public readonly criticalConfig: AuditorCriticalConfig;
  public readonly usesThirdPartyTool: boolean;
  public readonly thirdPartyToolPolicy?: ThirdPartyToolFailurePolicy<TRuleId>;
  public readonly satelliteConfig?: SatelliteConfigFileExplanation;
  public readonly ruleFixers?: Readonly<Partial<Record<string, RuleFixerFn | AnyRuleFixerFn>>>;
  protected readonly fixableRuleIds: Set<TRuleId>;
  protected readonly durationsByRule: Map<TRuleId, number> = new Map();
  protected auditExecutionDurationMs?: number;
  protected readonly instanceStartTime: number = performance.now();
  protected readonly declaredSubAuditors: Map<TRuleId, () => Promise<void> | void> = new Map();

  protected readonly context: AuditorContext;
  protected readonly countsByRule: Map<TRuleId, number> = new Map();
  protected readonly errorsByRule: Map<TRuleId, number> = new Map();
  protected readonly warningsByRule: Map<TRuleId, number> = new Map();
  protected readonly fixableErrorsByRule: Map<TRuleId, number> = new Map();
  protected readonly fixableWarningsByRule: Map<TRuleId, number> = new Map();
  protected readonly subAuditorReports: SubAuditorReport[] = [];
  protected readonly coverageRecorder: CoverageRecorder;
  private currentFixActive = false;
  protected isSkipped = false;
  protected skipReason?: string;

  public getFixableRuleIds(): readonly TRuleId[] {
    return Array.from(this.fixableRuleIds);
  }

  public explainSatelliteConfig(): SatelliteConfigFileExplanation | undefined {
    return this.satelliteConfig;
  }

  /**
   * Executes registered rule fixers for this suite in deterministic order.
   * If multiple rules share the exact same fixer function reference, the function
   * is executed strictly once (deduplicated via Set<Function>).
   */
  public async executeRuleFixers(
    context: Readonly<{ readonly projectRoot: string }> = { projectRoot: this.projectRoot }
  ): Promise<void> {
    if (!this.ruleFixers) return;
    const executedFixers = new Set<AnyRuleFixerFn>();
    for (const [ruleId, fixer] of Object.entries(this.ruleFixers)) {
      if (!fixer || typeof fixer !== 'function') continue;
      if (executedFixers.has(fixer)) continue;
      executedFixers.add(fixer);
      await fixer({
        ...context,
        ruleId: ruleId as never
      });
    }
  }

  public recordRuleDuration(ruleId: TRuleId, durationMs: number): void {
    const current = this.durationsByRule.get(ruleId) ?? 0;
    this.durationsByRule.set(ruleId, current + Math.max(0, durationMs));
  }

  /**
   * Allows an external subprogram with its own telemetry (such as Fallow elapsed_ms)
   * or extension to report or override its net internally measured execution time.
   */
  public reportRuleDuration(ruleId: TRuleId, durationMs: number): void {
    this.durationsByRule.set(ruleId, Math.max(0, durationMs));
  }

  /**
   * Formally declares a sub-tool or sub-auditor bound to a declared rule.
   * The superclass automatically orchestrates its execution and empirically measures
   * its execution runtime homogeneously and transparently.
   */
  public declareSubAuditor(ruleId: TRuleId, action: () => Promise<void> | void): void {
    if (!this.ruleIds.includes(ruleId)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${this.id}] attempted to declare sub-auditor for '${ruleId}', but that rule is not registered in 'ruleIds'.`
      );
    }
    this.declaredSubAuditors.set(ruleId, action);
  }

  /**
   * Executes a sub-auditor or rule block empirically measuring its start and end
   * completely transparently.
   */
  public async runSubAuditor<T = void>(ruleId: TRuleId, action: () => Promise<T> | T): Promise<T> {
    this.markRuleEvaluated(ruleId);
    const start = performance.now();
    try {
      return await action();
    } finally {
      this.recordRuleDuration(ruleId, performance.now() - start);
    }
  }

  public runSubAuditorSync<T = void>(ruleId: TRuleId, action: () => T): T {
    this.markRuleEvaluated(ruleId);
    const start = performance.now();
    try {
      return action();
    } finally {
      this.recordRuleDuration(ruleId, performance.now() - start);
    }
  }

  public getRuleDuration(ruleId: TRuleId): number | undefined {
    return this.durationsByRule.get(ruleId);
  }

  public getDurationsByRule(): ReadonlyMap<TRuleId, number> {
    return this.durationsByRule;
  }

  private readonly executedCommandTiers: Map<string, string> = new Map();

  /**
   * Resolves the active speed ceiling (`maxSpeed`) and optional exact speed filter (`onlySpeed`)
   * from environment variables or CLI arguments.
   */
  public getExecutionSpeedOptions(): {
    maxSpeed: AuditExecutionSpeed;
    onlySpeed?: AuditExecutionSpeed;
    isSpeedSpecified?: boolean;
  } {
    const rawValues = this.context.values as Record<string, unknown> | undefined;
    const rawOnly =
      (rawValues?.['only-speed'] as string | undefined) || process.env.AUDITOR_ONLY_SPEED;
    const onlySpeed =
      rawOnly && AUDIT_EXECUTION_SPEEDS.some((s) => s === rawOnly)
        ? (rawOnly as AuditExecutionSpeed)
        : undefined;

    const rawSpeed = (rawValues?.speed as string | undefined) || process.env.AUDITOR_SPEED;
    if (rawSpeed && AUDIT_EXECUTION_SPEEDS.some((s) => s === rawSpeed)) {
      return { maxSpeed: rawSpeed as AuditExecutionSpeed, onlySpeed, isSpeedSpecified: true };
    }

    const preset = process.env.AUDITOR_PRESET;
    if (preset === 'lint') return { maxSpeed: 'light', onlySpeed, isSpeedSpecified: true };
    if (preset === 'full' || preset === 'precommit')
      return { maxSpeed: 'full', onlySpeed, isSpeedSpecified: true };
    if (preset === 'critical') return { maxSpeed: 'light', onlySpeed, isSpeedSpecified: true };
    return { maxSpeed: 'heavy', onlySpeed, isSpeedSpecified: Boolean(onlySpeed) };
  }

  /**
   * Resolves the effective speed ('light' | 'heavy' | 'full') for a specific ruleId in the current run,
   * or null if the rule should be skipped under the current speed ceiling or exact speed filter.
   */
  public resolveRuleEffectiveSpeed(ruleId: TRuleId): AuditExecutionSpeed | null {
    const caps = this.ruleCapabilities[ruleId];
    if (!caps) return null;
    const speedOpts = this.getExecutionSpeedOptions();

    // Mandate: if critical=true and speed has 2+, always select fastest when speed is unspecified
    if (caps.critical && !speedOpts.isSpeedSpecified) {
      const speeds = normalizeSpeeds(caps.speed);
      if (speeds.length >= 2) {
        return speeds.reduce((fastest, current) =>
          SPEED_RANK[current] < SPEED_RANK[fastest] ? current : fastest
        );
      }
    }

    return resolveEffectiveSpeed(caps.speed, speedOpts);
  }

  /**
   * Returns the active execution tier ('light', 'heavy', 'full', 'md', 'fix', or 'post-build').
   */
  public getExecutionTier(): AuditorExecutionTier {
    if (this.isFixActive()) return 'fix';
    if (process.env.AUDITOR_PRESET === 'md') return 'md';
    if (
      process.env.AUDITOR_PHASE === 'post-build' ||
      process.env.AUDITOR_PRESET === 'post-build' ||
      process.env.AUDITOR_PRESET === 'build'
    ) {
      return 'post-build';
    }
    if (process.env.AUDITOR_PRESET === 'critical') {
      const speeds = normalizeSpeeds(this.capabilities.speed);
      if (speeds.includes('light')) {
        return 'light';
      }
    }
    const speedOpts = this.getExecutionSpeedOptions();

    // Mandate: if critical=true and speed has 2+, always select fastest when speed is unspecified
    if (this.capabilities.critical && !speedOpts.isSpeedSpecified) {
      const speeds = normalizeSpeeds(this.capabilities.speed);
      if (speeds.length >= 2) {
        return speeds.reduce((fastest, current) =>
          SPEED_RANK[current] < SPEED_RANK[fastest] ? current : fastest
        );
      }
    }

    return (
      resolveEffectiveSpeed(this.capabilities.speed, speedOpts) ??
      speedOpts.onlySpeed ??
      speedOpts.maxSpeed
    );
  }

  /**
   * Returns true when the active run is a lightweight run ('light' or 'md').
   */
  public isFastMode(): boolean {
    const tier = this.getExecutionTier();
    return tier === 'light' || tier === 'md';
  }

  /**
   * Checks whether a specific declared ruleId is active for the current execution tier/speed.
   */
  public isRuleActiveForCurrentRun(ruleId: TRuleId): boolean {
    const caps = this.ruleCapabilities[ruleId];
    if (!caps) return false;
    const tier = this.getExecutionTier();
    if (tier === 'fix') return caps.fix !== 'none';
    if (tier === 'md') return caps.md;
    if (tier === 'post-build') return caps.phase === 'post-build';
    return this.resolveRuleEffectiveSpeed(ruleId) !== null;
  }

  private isDualOrTieredProfile<TArgs>(
    val: unknown
  ): val is DualCommandProfile<TArgs> | TieredCommandProfile<TArgs> {
    return typeof val === 'object' && val !== null && 'command' in val;
  }

  /**
   * Resolves arguments for a tiered or dual command profile,
   * enforcing the Anti-Repetition Invariant: a command cannot be resolved in multiple tiers in the same run.
   */
  public resolveCommandArgs<TArgs = readonly string[]>(
    profile: DualCommandProfile<TArgs> | TieredCommandProfile<TArgs> | (TArgs & readonly unknown[])
  ): TArgs {
    if (!this.isDualOrTieredProfile<TArgs>(profile)) {
      return profile;
    }
    const tier = this.getExecutionTier();
    const previousTier = this.executedCommandTiers.get(profile.command);
    if (previousTier !== undefined) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${this.id}]: Command '${profile.command}' was already resolved/executed with profile '${previousTier}'. ` +
          `Executing or resolving multiple speed variants of the SAME command in the same run is strictly prohibited.`
      );
    }
    this.executedCommandTiers.set(profile.command, tier);

    // Multi-tier command profile
    if ('profiles' in profile) {
      return profile.profiles[tier] ?? profile.defaultArgs;
    }

    // Dual command profile compatibility
    const profileTier = this.isFastMode() ? 'fast' : 'heavy';
    return profileTier === 'fast' ? profile.fastArgs : profile.heavyArgs;
  }

  /** Derived from the coverage recorder: record real files with `recordScanned()` instead of counting. */
  protected get filesScannedCount(): number {
    return this.coverageRecorder.scannedCount;
  }

  protected set filesScannedCount(count: number) {
    this.coverageRecorder.recordExternalScanCount(count);
  }

  public markSkipped(reason: string): void {
    this.isSkipped = true;
    this.skipReason = reason;
  }

  private resolveEffectiveCoverage(
    options: AuditorOptions<TRuleId>,
    effectiveProjectRoot: string
  ): AuditorCoverageDeclaration | undefined {
    if (options.coverage) return options.coverage;
    if (options.roots !== undefined) {
      return deriveCoverageFromRoots(
        options.roots,
        options.allowedExtensions ?? SCANNABLE_EXTENSIONS,
        effectiveProjectRoot
      );
    }
    if (options.requiredFiles && options.requiredFiles.length > 0) {
      return deriveCoverageFromRequiredFiles(
        options.requiredFiles,
        effectiveProjectRoot,
        options.allowedExtensions
      );
    }
    return undefined;
  }

  private resolveEffectiveScripts(
    options: AuditorOptions<TRuleId>
  ): readonly AuditorPackageScriptRequirement[] {
    if (options.scripts && options.scripts.length > 0) {
      return options.scripts;
    }
    return [
      deriveCanonicalAuditorScript(options.id, options.description, {
        category: options.family,
        permissions: options.requiredPermissions ?? [],
        isApplicable: (config) =>
          evaluateSuiteStatus(options.id, config, options.configKey).enabled !== false
      })
    ];
  }

  private registerAuditorDependencies(
    options: AuditorOptions<TRuleId>,
    effectiveScripts: readonly AuditorPackageScriptRequirement[]
  ): void {
    if (options.gitIgnoreEntries && options.gitIgnoreEntries.length > 0) {
      GitIgnoreRegistry.registerMany(options.gitIgnoreEntries);
    }
    if (options.cachePaths && options.cachePaths.length > 0) {
      for (const cp of options.cachePaths) {
        registerDynamicCachePath(cp);
        const trimmed = cp.endsWith('/') ? cp.slice(0, -1) : cp;
        const normPattern = cp.endsWith('/') || !cp.includes('.') ? `${trimmed}/` : cp;
        GitIgnoreRegistry.register({
          id: `${options.id}-${cp}`,
          pattern: normPattern,
          reason: `Cache or temporary artifacts generated by [${options.id}]`,
          isApplicable: (config) => {
            if (
              (trimmed === 'dist' || trimmed.startsWith('dist/')) &&
              config.packageDistribution?.enabled === true
            ) {
              return false;
            }
            return evaluateSuiteStatus(options.id, config, options.configKey).enabled !== false;
          }
        });
      }
    }
    if (options.configFiles && options.configFiles.length > 0) {
      ConfigFileRegistry.registerMany(options.configFiles);
    }
    if (effectiveScripts && effectiveScripts.length > 0) {
      PackageScriptRegistry.registerMany(effectiveScripts, options.id);
    }
    if (
      (options.defaultIgnoredDirs && options.defaultIgnoredDirs.length > 0) ||
      (options.defaultIgnoreGlobs && options.defaultIgnoreGlobs.length > 0)
    ) {
      SuiteIgnoreRegistry.register({
        suiteId: options.id,
        ignoredDirs: options.defaultIgnoredDirs,
        ignoreGlobs: options.defaultIgnoreGlobs,
        reason: `Suggested ignore patterns declared by [${options.id}]`
      });
    }
  }

  private initExecutionContext(coverageDeclaration: AuditorCoverageDeclaration): AuditorContext {
    return setupAuditor({
      id: this.id,
      name: this.name,
      description: this.description,
      family: this.family,
      requiredFiles: [...this.requiredFiles],
      extraIgnorePatterns: [...this.extraIgnorePatterns],
      unignoreDirs: [...this.unignoreDirs],
      projectRoot: this.projectRoot,
      onFilesCollected: (files) => {
        for (const f of files) {
          const rel = toPosixRelative(this.projectRoot, f);
          if (isDeclaredByCoverage(rel, coverageDeclaration)) {
            this.recordScanned(rel);
          }
        }
      }
    });
  }

  private initRuleLedger(): void {
    for (const ruleId of this.ruleIds) {
      this.countsByRule.set(ruleId, 0);
      this.errorsByRule.set(ruleId, 0);
      this.warningsByRule.set(ruleId, 0);
      this.fixableErrorsByRule.set(ruleId, 0);
      this.fixableWarningsByRule.set(ruleId, 0);
    }
  }

  public constructor(options: AuditorOptions<TRuleId>) {
    if (Object.hasOwn(options, 'capabilities')) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${options.id}] passed redundant 'capabilities' to constructor options. ` +
          `Suite-level capabilities must NOT be passed directly; define individual 'ruleCapabilities' for each sub-auditor/rule and BaseAuditor will automatically derive suite capabilities.`
      );
    }
    validateAuditorRuleCapabilities(options);
    const effectiveProjectRoot = options.projectRoot || process.cwd();
    const effectiveCoverage = this.resolveEffectiveCoverage(options, effectiveProjectRoot);
    const effectiveScripts = this.resolveEffectiveScripts(options);
    const effectiveCapabilities = deriveSuiteCapabilities(options.ruleCapabilities);
    validateAuditorOptions({ ...options, coverage: effectiveCoverage, scripts: effectiveScripts });

    this.requiresAst = effectiveCapabilities.ast;
    this.packageName = options.packageName;
    this.icon = options.icon;
    this.id = options.id;
    this.name = options.name;
    this.description = options.description;
    this.family = options.family;
    this.configKey = options.configKey;
    this.defaultConfig = options.defaultConfig;
    this.criticalConfig = options.criticalConfig;
    this.usesThirdPartyTool = options.usesThirdPartyTool;
    this.thirdPartyToolPolicy = options.thirdPartyToolPolicy;
    const rawSatelliteExpl = options.thirdPartyToolPolicy?.explainSatelliteConfig;
    this.satelliteConfig =
      typeof rawSatelliteExpl === 'function' ? rawSatelliteExpl() : rawSatelliteExpl;
    this.gitIgnoreEntries = options.gitIgnoreEntries ?? [];
    this.cachePaths = options.cachePaths ?? [];
    this.configFiles = options.configFiles ?? [];
    this.scripts = effectiveScripts;
    this.requiredPermissions = options.requiredPermissions ?? [];
    this.registerAuditorDependencies(options, effectiveScripts);
    this.ruleIds = options.ruleIds;
    this.ruleDescriptions = options.ruleDescriptions;
    this.ruleRemediations = options.ruleRemediations;
    this.ruleRemediationPhases = resolveRulePhases(options);
    const config = getAuditConfig(effectiveProjectRoot);
    this.roots = options.roots ?? getEffectiveScannableRoots(config);
    this.allowedExtensions = options.allowedExtensions ?? SCANNABLE_EXTENSIONS;
    const { extraIgnorePatterns, exemptPaths } = resolveSubsystemIgnoresAndExemptions(
      options,
      config
    );
    this.extraIgnorePatterns = extraIgnorePatterns;
    this.exemptPaths = exemptPaths;
    this.unignoreDirs =
      options.unignoreDirs ??
      (options.family === 'documentation' ? getEffectiveUnignoreDirs(effectiveProjectRoot) : []);
    this.requiredFiles = options.requiredFiles ?? [];
    this.projectRoot = effectiveProjectRoot;
    this.coverageRecorder = new CoverageRecorder(this.projectRoot, effectiveCoverage!);
    this.ruleFixers = options.ruleFixers;
    this.fixableRuleIds = resolveFixableRuleIds(options);

    // Synchronize suite-level and rule-level capabilities with computed fixableRuleIds
    const fixableList = Array.from(this.fixableRuleIds);
    const hasFixables = fixableList.length > 0;
    const defaultFixTier: AuditFixCapability =
      effectiveCapabilities.phase === 'setup' ? 'priority' : 'normal';

    const updatedRuleCaps: Record<string, AuditorComputedCapabilities> = {};
    for (const ruleId of this.ruleIds) {
      const existing = options.ruleCapabilities[ruleId];
      if (existing) {
        const isRuleFixable = this.fixableRuleIds.has(ruleId);
        updatedRuleCaps[ruleId] = {
          ...existing,
          fix: isRuleFixable ? defaultFixTier : 'none'
        };
      }
    }
    this.ruleCapabilities = updatedRuleCaps as Readonly<
      Record<TRuleId, AuditorComputedCapabilities>
    >;

    const effectiveSuiteFix: AuditFixCapability = hasFixables ? defaultFixTier : 'none';

    this.capabilities = {
      ...effectiveCapabilities,
      fix: effectiveSuiteFix
    };

    validateAuditorRuleDescriptions(options, (r, d) => this.formatRuleDescription(r, d));
    this.initRuleLedger();
    this.context = this.initExecutionContext(this.coverageRecorder.declaration);
  }

  /**
   * Checks whether the given relative path is exempt according to suite options and configuration.
   */
  public isPathExempt(relPath: string): boolean {
    return isPathExempt(relPath, this.exemptPaths);
  }

  /**
   * Determines whether a given project-relative path is scannable by this auditor,
   * taking into account its extraIgnorePatterns, unignoreDirs, exemptPaths, and global project ignores.
   */
  public isPathScannable(relPath: string): boolean {
    const norm = toPosixRelative(this.projectRoot, relPath);
    if (isPathIgnored(norm, this.extraIgnorePatterns, this.unignoreDirs, this.projectRoot)) {
      return false;
    }
    if (this.isPathExempt(norm)) {
      return false;
    }
    if (this.family !== 'testing' && isTestFileForCodeAudit(norm, this.projectRoot)) {
      return false;
    }
    return true;
  }

  /**
   * Resolves all target project-relative files that this auditor intends to scan,
   * applying declared roots, allowedExtensions, global ignores, and extraIgnorePatterns.
   */
  public getScannableFiles(): readonly string[] {
    const rawFiles = this.context.collectFiles(this.roots, this.allowedExtensions);
    return rawFiles
      .map((f) => toPosixRelative(this.projectRoot, f))
      .filter((rel) => this.isPathScannable(rel));
  }

  /** Full rule catalog used for dormancy detection (declared ruleIds, else ruleDescriptions keys). */
  public getRuleCatalog(): readonly TRuleId[] {
    if (this.ruleIds.length > 0) return this.ruleIds;
    return Object.keys(this.ruleDescriptions ?? {}) as TRuleId[];
  }

  /** Returns the on-demand diagnostic and remediation guide for a declared rule. */
  public getRuleRemediation(ruleId: TRuleId): string | undefined {
    return this.ruleRemediations?.[ruleId];
  }

  /** Records a file that this suite actually analyzed (absolute or project-relative path). */
  protected recordScanned(filePath: string): void {
    this.coverageRecorder.recordScanned(filePath);
  }

  protected unrecordScanned(filePath: string): void {
    this.coverageRecorder.unrecordScanned(filePath);
  }

  protected recordScannedMany(filePaths: Iterable<string>): void {
    for (const f of filePaths) this.coverageRecorder.recordScanned(f);
  }

  /**
   * Evaluates an assertion or check block for a declared rule.
   * Automatically marks the rule as evaluated in the coverage ledger.
   */
  public async evaluateRule(
    ruleId: TRuleId,
    evaluateFn: () => void | Promise<void>
  ): Promise<void> {
    this.markRuleEvaluated(ruleId);
    const start = performance.now();
    try {
      await evaluateFn();
    } finally {
      this.recordRuleDuration(ruleId, performance.now() - start);
    }
  }

  /** Synchronous variant for inline invariant evaluation. */
  public evaluateRuleSync(ruleId: TRuleId, evaluateFn: () => void): void {
    this.markRuleEvaluated(ruleId);
    const start = performance.now();
    try {
      evaluateFn();
    } finally {
      this.recordRuleDuration(ruleId, performance.now() - start);
    }
  }

  /**
   * Asserts a condition for a rule. Automatically marks the rule as evaluated.
   * If condition is false, adds a violation.
   */
  public assertRule(
    ruleId: TRuleId,
    condition: boolean,
    violation: Omit<ViolationInput<TRuleId>, 'ruleId'>
  ): void {
    this.markRuleEvaluated(ruleId);
    if (!condition) {
      this.addViolation({ ruleId, ...violation });
    }
  }

  /** Refines the coverage declaration at runtime (e.g. from config-driven roots loaded after construction). */
  protected redeclareCoverage(declaration: AuditorCoverageDeclaration): void {
    this.coverageRecorder.redeclare(this.id, declaration);
  }

  /**
   * Checks whether the suite is gated by configuration and redeclares root coverage as 'declared-only'.
   */
  protected isDomainSuiteGated(
    reason: string,
    roots: readonly string[],
    extensions: ReadonlySet<string>
  ): boolean {
    if (!this.isSuiteGatingDisabled(reason)) {
      return false;
    }
    this.redeclareCoverage({
      include: deriveCoverageFromRoots(roots, extensions, this.projectRoot).include,
      source: 'declared-only'
    });
    return true;
  }

  /** For `declared-only` suites whose external engine reports a file count but no file list. */
  protected recordExternalScanCount(count: number): void {
    this.coverageRecorder.recordExternalScanCount(count);
  }

  /** Adds dynamically discovered rule ids (rule engines without static ruleIds) to the dormancy catalog. */
  protected declareRuleCatalog(ruleIds: readonly string[]): void {
    this.coverageRecorder.declareRuleCatalog(ruleIds);
  }

  /** Records that a rule passed its activation gates and was evaluated (per file, or per tool invocation). */
  protected markRuleEvaluated(ruleId: TRuleId, count = 1): void {
    this.coverageRecorder.markRuleEvaluated(ruleId, count);
  }

  /** Explicitly declares a rule as non-applicable for this run; never silent, always justified. */
  public markRuleNotApplicable(ruleId: TRuleId, reason: string): void {
    this.coverageRecorder.markRuleNotApplicable(ruleId, reason);
    if (!this.durationsByRule.has(ruleId)) {
      this.recordRuleDuration(ruleId, 0);
    }
  }

  /**
   * Evaluates suite gating against configuration and marks rules not applicable and suite skipped if disabled.
   * Returns true if the suite is disabled, allowing an immediate clean early return.
   */
  protected isSuiteGatingDisabled(defaultReason = 'Suite disabled in config'): boolean {
    const config = getAuditConfig(this.projectRoot);
    const gating = evaluateSuiteStatus(this.id, config, this.configKey);
    if (!gating.enabled) {
      const reason = gating.reason ?? defaultReason;
      for (const ruleId of this.ruleIds) {
        this.markRuleNotApplicable(ruleId, reason);
      }
      this.markSkipped(reason);
      return true;
    }
    return false;
  }

  /** Gets evaluation count recorded so far for a given rule. */
  protected getEvaluations(ruleId: TRuleId): number {
    return this.coverageRecorder.getEvaluations(ruleId);
  }

  public getCoverageRecorder(): CoverageRecorder {
    return this.coverageRecorder;
  }

  private async persistCoverageLedger(): Promise<void> {
    const runId = resolveActiveCoverageRunId();
    if (!runId) return;
    for (const [ruleId, count] of this.countsByRule) {
      if (count > 0 && this.coverageRecorder.getEvaluations(ruleId) === 0) {
        this.coverageRecorder.markRuleEvaluated(ruleId);
      }
    }
    await writeCoverageLedger(
      this.projectRoot,
      this.coverageRecorder.toLedger({
        runId,
        suiteId: this.id,
        skipped: this.isSkipped,
        ruleIds: this.getRuleCatalog()
      })
    );
  }

  public getSubAuditors(): readonly SubAuditorStep[] {
    return this.ruleIds.map((ruleId) => ({
      id: ruleId,
      name: this.formatRuleDescription(ruleId),
      description: this.ruleDescriptions?.[ruleId]
    }));
  }

  private resolveSubAuditorStatus(
    result: number | string,
    count: number,
    errorsCount: number,
    warningsCount: number
  ): SubAuditorStatus {
    if (errorsCount > 0 || result === 'failed') return 'failed';
    if (count > 0 || warningsCount > 0 || result === 'warning') return 'warning';
    return 'passed';
  }

  private formatSubAuditorBadge(
    result: number | string,
    errorsCount = 0,
    warningsCount = 0
  ): string {
    if (typeof result === 'number') {
      const effectiveErrors = errorsCount > 0 ? errorsCount : warningsCount === 0 ? result : 0;
      const effectiveWarnings = Math.max(0, warningsCount);
      return formatFindingCountBadge(effectiveErrors, effectiveWarnings);
    }
    return result !== 'passed' ? ` [${result}]` : '';
  }

  public logSubAudit(
    stepNumber: number,
    totalSteps: number,
    name: string,
    result: number | string,
    detail?: string,
    counts?: { errors?: number; warnings?: number },
    durationMs?: number,
    speed?: AuditExecutionSpeed
  ): void {
    if (!speed || !AUDIT_EXECUTION_SPEEDS.some((s) => s === speed)) {
      throw new Error(
        `[${this.id}] Sub-auditor step ${stepNumber} ('${name}') logged without mandatory execution speed (${AUDIT_EXECUTION_SPEEDS.map((s) => `'${s}'`).join(' | ')}). ` +
          `All sub-auditors must strictly declare their speed.`
      );
    }
    const count = typeof result === 'number' ? result : 0;
    const errorsCount =
      counts?.errors ??
      (typeof result === 'number' && result > 0
        ? counts?.warnings !== undefined
          ? 0
          : result
        : 0);
    const warningsCount = counts?.warnings ?? 0;
    const badge = this.formatSubAuditorBadge(result, errorsCount, warningsCount);
    const speedBadge = speed === 'light' ? ' 🐇' : speed === 'heavy' ? ' 🐢' : ' 🐘';
    const extra = detail ? ` (${detail})` : '';
    const status = this.resolveSubAuditorStatus(result, count, errorsCount, warningsCount);
    const icon = status === 'failed' ? '❌' : status === 'warning' ? '⚠️' : '🔍';
    this.context.logStep(stepNumber, totalSteps, `${name}${badge}${speedBadge}${extra}`, icon);
    this.subAuditorReports.push({
      id: `${this.id}_step_${stepNumber}`,
      name,
      status,
      count,
      errorsCount,
      warningsCount,
      detail,
      durationMs,
      speed
    });
  }

  public getCountsByRule(): ReadonlyMap<TRuleId, number> {
    return this.countsByRule;
  }

  public getErrorsByRule(): ReadonlyMap<TRuleId, number> {
    return this.errorsByRule;
  }

  public getWarningsByRule(): ReadonlyMap<TRuleId, number> {
    return this.warningsByRule;
  }

  public getFixableErrorsByRule(): ReadonlyMap<TRuleId, number> {
    return this.fixableErrorsByRule;
  }

  public getFixableWarningsByRule(): ReadonlyMap<TRuleId, number> {
    return this.fixableWarningsByRule;
  }

  public getFindings(): readonly AuditFinding[] {
    return this.context.getFindings();
  }

  public getFixableFindings(): readonly AuditFinding[] {
    return this.context.getFindings().filter((f) => f.fixable === true);
  }

  public getFixableErrors(): number {
    return this.context.getFindings().filter((f) => f.severity === 'error' && f.fixable === true)
      .length;
  }

  public getFixableWarnings(): number {
    return this.context.getFindings().filter((f) => f.severity === 'warning' && f.fixable === true)
      .length;
  }

  public static countFixableFindings(findings: readonly AuditFinding[]): FixableFindingCounts {
    return countFixableFindings(findings);
  }

  public static computeFixableViolations(
    results: readonly StandardAuditResult[],
    isFixMode = false
  ): FixableViolationsSummary {
    return computeResultsFixableViolations(results, isFixMode);
  }

  public formatRuleDescription(ruleId: TRuleId, rawDescription?: string): string {
    const raw = rawDescription || this.ruleDescriptions?.[ruleId] || ruleId;
    if (this.packageName && !raw.toLowerCase().startsWith(this.packageName.toLowerCase() + ':')) {
      return `${this.packageName}: ${raw}`;
    }
    return raw;
  }

  public getRuleLabel(ruleId: string): string {
    return this.formatRuleDescription(ruleId as TRuleId);
  }

  public getFilesScanned(): number {
    return this.filesScannedCount;
  }

  public addViolation(v: ViolationInput<TRuleId>): void {
    if (!(v.ruleId in this.ruleDescriptions)) {
      throw new Error(
        `[Auditor Contract Violation] Rule '${v.ruleId}' emitted in '${this.id}' is NOT registered in 'ruleDescriptions'. All emitted rules must be registered in the constructor.`
      );
    }

    const targetFile = v.file;
    const normalizedFile = targetFile ? toPosixRelative(this.projectRoot, targetFile) : targetFile;

    if (normalizedFile && this.isViolationSuppressed(normalizedFile)) {
      return;
    }

    const current = this.countsByRule.get(v.ruleId) ?? 0;
    this.countsByRule.set(v.ruleId, current + 1);
    const hasFixer = this.fixableRuleIds.has(v.ruleId);
    const isFixable = hasFixer && (v.fixable !== undefined ? Boolean(v.fixable) : true);

    if (v.severity === 'error') {
      const errCurrent = this.errorsByRule.get(v.ruleId) ?? 0;
      this.errorsByRule.set(v.ruleId, errCurrent + 1);
      if (isFixable) {
        const fixErrCurrent = this.fixableErrorsByRule.get(v.ruleId) ?? 0;
        this.fixableErrorsByRule.set(v.ruleId, fixErrCurrent + 1);
      }
    } else {
      const warnCurrent = this.warningsByRule.get(v.ruleId) ?? 0;
      this.warningsByRule.set(v.ruleId, warnCurrent + 1);
      if (isFixable) {
        const fixWarnCurrent = this.fixableWarningsByRule.get(v.ruleId) ?? 0;
        this.fixableWarningsByRule.set(v.ruleId, fixWarnCurrent + 1);
      }
    }

    const ruleDesc = this.formatRuleDescription(v.ruleId, v.ruleDescription);
    const targetCol = v.col;

    const effectiveRemediation = v.remediation ?? this.ruleRemediations?.[v.ruleId];
    const effectiveRemediationPhase = v.remediationPhase ?? this.ruleRemediationPhases?.[v.ruleId];

    if (v.severity === 'error') {
      this.context.addFinding({
        severity: 'error',
        message: v.message,
        file: normalizedFile,
        line: v.line,
        col: targetCol,
        context: v.context,
        ruleId: v.ruleId,
        ruleDescription: ruleDesc,
        suiteId: this.id,
        suiteName: this.name,
        fixable: isFixable,
        remediation: effectiveRemediation,
        remediationPhase: effectiveRemediationPhase
      });
    } else {
      if (!this.context.values['errors-only']) {
        this.context.addFinding({
          severity: 'warning',
          message: v.message,
          file: normalizedFile,
          line: v.line,
          col: targetCol,
          context: v.context,
          ruleId: v.ruleId,
          ruleDescription: ruleDesc,
          suiteId: this.id,
          suiteName: this.name,
          fixable: isFixable,
          remediation: effectiveRemediation,
          remediationPhase: effectiveRemediationPhase
        });
      }
    }
  }

  public isFixActive(): boolean {
    return this.currentFixActive;
  }

  /**
   * Resolves whether any declared file or candidate file for this requirement exists on disk.
   * Returns the absolute path of the first existing candidate, or null if none exist.
   */
  public resolveConfigFile(requirement: AuditorConfigFileRequirement<TRuleId>): string | null {
    const candidates =
      requirement.candidateFiles && requirement.candidateFiles.length > 0
        ? requirement.candidateFiles
        : [requirement.file];

    for (const candidate of candidates) {
      const fullPath = path.resolve(this.projectRoot, candidate);
      if (nodeFs.existsSync(fullPath)) {
        this.recordScanned(toPosixRelative(this.projectRoot, fullPath));
        return fullPath;
      }
    }
    return null;
  }

  private async scaffoldDefaultConfigFile(
    requirement: AuditorConfigFileRequirement<TRuleId>,
    config: AuditEngineConfig
  ): Promise<{ resolvedPath: string; created: boolean }> {
    if (requirement.ruleId) {
      this.markRuleEvaluated(requirement.ruleId);
    }
    const targetPath = path.resolve(this.projectRoot, requirement.file);
    nodeFs.mkdirSync(path.dirname(targetPath), { recursive: true });
    const content = await requirement.generateDefaultContent({
      projectRoot: this.projectRoot,
      packageName: this.packageName,
      config
    });
    if (!nodeFs.existsSync(targetPath)) {
      nodeFs.writeFileSync(targetPath, content, 'utf-8');
    }
    this.recordScanned(toPosixRelative(this.projectRoot, targetPath));
    return { resolvedPath: targetPath, created: true };
  }

  private reportMissingConfigFileViolation(
    requirement: AuditorConfigFileRequirement<TRuleId>,
    config: AuditEngineConfig
  ): void {
    if (!requirement.ruleId) return;
    this.markRuleEvaluated(requirement.ruleId);
    const fixCtx: AuditorConfigFixContext = {
      projectRoot: this.projectRoot,
      packageName: this.packageName,
      config
    };
    const message =
      typeof requirement.customMissingMessage === 'function'
        ? requirement.customMissingMessage(fixCtx, requirement.file)
        : (requirement.customMissingMessage ??
          `Required configuration file '${requirement.file}' not found (${requirement.description}). Run with --fix to initialize it.`);
    const reportedFile = requirement.customMissingFile
      ? requirement.customMissingFile(fixCtx, requirement.file)
      : requirement.file;

    this.addViolation({
      ruleId: requirement.ruleId,
      severity: 'error',
      file: reportedFile,
      line: 1,
      col: 1,
      context: requirement.file,
      message
    });
  }

  public async ensureConfigFile(
    requirement: AuditorConfigFileRequirement<TRuleId>
  ): Promise<{ resolvedPath: string; created: boolean } | null> {
    const config = getAuditConfig(this.projectRoot);
    if (requirement.isApplicable && !requirement.isApplicable(config, this.projectRoot)) {
      return null;
    }

    const existingPath = this.resolveConfigFile(requirement);
    if (existingPath) {
      if (requirement.ruleId) {
        this.markRuleEvaluated(requirement.ruleId);
      }
      return { resolvedPath: existingPath, created: false };
    }

    if (this.isFixActive()) {
      return this.scaffoldDefaultConfigFile(requirement, config);
    }

    this.reportMissingConfigFileViolation(requirement, config);
    return null;
  }

  /**
   * Iterates through all declared `configFiles`, ensuring that every applicable requirement
   * is satisfied or scaffolded. Returns true if all applicable requirements are met, false otherwise.
   */
  public async verifyAndFixConfigFiles(): Promise<boolean> {
    let allSatisfied = true;
    for (const requirement of this.configFiles) {
      const result = await this.ensureConfigFile(requirement);
      if (result === null) {
        const config = getAuditConfig(this.projectRoot);
        const isApp = requirement.isApplicable
          ? requirement.isApplicable(config, this.projectRoot)
          : true;
        if (isApp) {
          allSatisfied = false;
        }
      }
    }
    return allSatisfied;
  }

  public isPathIgnored(relPath: string): boolean {
    return this.context.isPathIgnored(relPath);
  }

  /**
   * Determines whether a violation on the given relative path should be suppressed
   * due to locked skill protection, subsystem exemptions, subsystem ignore globs,
   * or user-configured paths.ignoreGlobs / paths.ignoredPatterns.
   */
  public isViolationSuppressed(relPath: string): boolean {
    const effectiveRel = path.isAbsolute(relPath)
      ? path.relative(this.projectRoot, relPath)
      : relPath;
    if (isLockedSkillPath(effectiveRel, this.projectRoot)) {
      return true;
    }
    if (this.isPathExempt(effectiveRel)) {
      return true;
    }
    const norm = toPosixRelative(this.projectRoot, effectiveRel);
    for (const pattern of this.extraIgnorePatterns) {
      if (matchesSinglePattern(norm, pattern)) {
        return true;
      }
    }
    const config = getAuditConfig(this.projectRoot);
    const userGlobs = config?.paths?.ignoreGlobs ?? [];
    const userPatterns = config?.paths?.ignoredPatterns ?? [];
    for (const pattern of [...userGlobs, ...userPatterns]) {
      if (matchesSinglePattern(norm, pattern)) {
        return true;
      }
    }
    const userIgnoredDirs = config?.paths?.ignoredDirs ?? [];
    if (userIgnoredDirs.length > 0) {
      const segments = norm.toLowerCase().split('/');
      for (const d of userIgnoredDirs) {
        const cleanD = toPosixRelative(this.projectRoot, d).toLowerCase();
        if (cleanD && (segments.includes(cleanD) || segments.some((s) => s === cleanD))) {
          return true;
        }
      }
    }
    return false;
  }

  protected getLineNumber(content: string, charIndex: number): number {
    return content.slice(0, charIndex).split('\n').length;
  }

  protected getLineAt(content: string, lineIndex: number): string {
    const lines = content.split('\n');
    return lines[lineIndex - 1] ?? '';
  }

  protected scanRegexMatches(
    content: string,
    regex: RegExp,
    relPath: string,
    ruleId: TRuleId,
    message: string,
    filter?: (lineContent: string, match: RegExpExecArray) => boolean,
    sourceForLines: string = content,
    charOffset: number = 0
  ): void {
    const start = performance.now();
    try {
      let match: RegExpExecArray | null;
      const re = new RegExp(regex.source, regex.flags);
      this.markRuleEvaluated(ruleId);
      while ((match = re.exec(content)) !== null) {
        const line = this.getLineNumber(sourceForLines, charOffset + match.index);
        const lineContent = this.getLineAt(sourceForLines, line);
        if (filter && !filter(lineContent, match)) continue;
        this.addViolation({
          ruleId,
          severity: 'error',
          file: relPath,
          line,
          message,
          context: lineContent.trim()
        });
      }
    } finally {
      this.recordRuleDuration(ruleId, performance.now() - start);
    }
  }

  public abstract runAudit(astContext?: SharedAstContext): Promise<void> | void;

  /**
   * Applies per-task CLI arguments (e.g. --rule, --changed-since, --fix) when executing in-process.
   */
  public applyTaskCliArgs(cliArgs: readonly string[]): void {
    if (cliArgs.length === 0) return;
    const parsed = parseCittyArgs(SUB_AUDITOR_CLI_ARGS, [...cliArgs]);
    Object.assign(this.context.values, parsed);
  }

  public async audit(astContext?: SharedAstContext): Promise<StandardAuditResult> {
    return this.executeCore(astContext, false);
  }

  public async fix(astContext?: SharedAstContext): Promise<StandardAuditResult> {
    return this.executeCore(astContext, true);
  }

  protected async executeCore(
    astContext?: SharedAstContext,
    isFix = false
  ): Promise<StandardAuditResult> {
    this.currentFixActive = isFix;
    try {
      try {
        await loadAuditConfig(this.projectRoot);
      } catch (err: unknown) {
        if (!this.allowConfigLoadFailure) {
          throw err;
        }
      }
      if (isFix) {
        await this.executeRuleFixers();
      }
      await this.context.checkFiles();
      for (const rf of this.requiredFiles) {
        const abs = path.isAbsolute(rf) ? rf : path.resolve(this.projectRoot, rf);
        const stats = safeStatSync(abs);
        if (stats && !stats.isDirectory()) {
          this.recordScanned(toPosixRelative(this.projectRoot, rf));
        }
      }
      let effectiveAst = astContext;
      if (!effectiveAst && this.requiresAst) {
        const { SharedAstContext } = await import('./astContext.ts');
        effectiveAst = new SharedAstContext();
      }
      const auditExecutionStart = performance.now();
      await this.runAudit(effectiveAst);
      this.auditExecutionDurationMs = Math.max(0, performance.now() - auditExecutionStart);
      if (this.ruleIds.length === 1) {
        const singleRuleId = this.ruleIds[0]!;
        if (!this.durationsByRule.has(singleRuleId)) {
          this.durationsByRule.set(singleRuleId, this.auditExecutionDurationMs);
        }
      }

      this.context.setMetric('Files Scanned', this.filesScannedCount);
      for (const [ruleId, count] of this.countsByRule.entries()) {
        this.context.setMetric(`Rule: ${ruleId}`, count);
      }

      return await this.finishAudit();
    } finally {
      this.currentFixActive = false;
    }
  }

  public execute(_astContext?: SharedAstContext): Promise<StandardAuditResult> {
    throw new Error(
      `[BaseAuditor]: Method 'execute' was eradicated in favor of dedicated methods. Use 'await auditor.audit()' for inspection or 'await auditor.fix()' for auto-repair.`
    );
  }

  public async finishAudit(): Promise<StandardAuditResult> {
    await this.persistCoverageLedger();
    if (this.isSkipped) {
      const skipMessage = this.skipReason || 'Skipped';
      this.context.logProgress(`⏭️  ${skipMessage}`);
      this.context.setMetric('Status', 'SKIPPED ⏭️');
      if (this.skipReason) {
        this.context.setMetric('Skip-Reason', this.skipReason);
      }
      return this.context.finish(
        {
          'Files Scanned': 0
        },
        {
          status: 'skipped',
          icon: this.icon,
          subAuditors: [
            {
              id: `${this.id}_skipped`,
              name: skipMessage,
              status: 'passed',
              count: 0,
              detail: 'skipped',
              speed: 'light'
            }
          ]
        }
      );
    }

    this.ensureSubAuditorsLogged();
    return this.context.finish(
      {
        'Files Scanned': this.filesScannedCount
      },
      {
        icon: this.icon,
        subAuditors: this.subAuditorReports.length > 0 ? [...this.subAuditorReports] : undefined
      }
    );
  }

  protected ensureSubAuditorsLogged(): void {
    if (this.subAuditorReports.length > 0) return;
    const subAuditors = this.getSubAuditors();
    const totalSteps = Math.max(1, subAuditors.length);

    for (let i = 0; i < subAuditors.length; i++) {
      const sub = subAuditors[i]!;
      const count = this.countsByRule.get(sub.id as TRuleId) ?? 0;
      const errorsCount = this.errorsByRule.get(sub.id as TRuleId) ?? 0;
      const warningsCount = this.warningsByRule.get(sub.id as TRuleId) ?? 0;
      let durationMs = this.durationsByRule.get(sub.id as TRuleId);
      if (
        durationMs === undefined &&
        this.ruleIds.length === 1 &&
        this.auditExecutionDurationMs !== undefined
      ) {
        durationMs = this.auditExecutionDurationMs;
      }
      const empiricalDurationMs = durationMs ?? 0;
      const formattedDuration = formatDurationMs(empiricalDurationMs);

      const ruleCap = this.ruleCapabilities[sub.id as TRuleId];
      if (!ruleCap || !ruleCap.speed) {
        throw new Error(
          `[${this.id}] Missing rule capability or undefined 'speed' for sub-auditor '${sub.id}'. ` +
            `All sub-auditors and rules must strictly declare their execution speed contract.`
        );
      }
      const speed: AuditExecutionSpeed =
        this.resolveRuleEffectiveSpeed(sub.id as TRuleId) ??
        normalizeSpeeds(ruleCap.speed)[0] ??
        'light';

      this.logSubAudit(
        i + 1,
        totalSteps,
        sub.name,
        count,
        formattedDuration,
        { errors: errorsCount, warnings: warningsCount },
        empiricalDurationMs,
        speed
      );
    }
  }

  public importAuditFindings(
    findings: readonly AuditFinding[],
    fallbackRuleId: TRuleId,
    fallbackContext: string = this.id
  ): void {
    for (const f of findings) {
      this.addViolation({
        ruleId: (f.ruleId as TRuleId) || fallbackRuleId,
        severity: f.severity === 'warning' ? 'warning' : 'error',
        file: f.file || '',
        line: f.line || 1,
        context: f.context || fallbackContext,
        message: f.message,
        fixable: f.fixable
      });
    }
  }

  public setStepLogger(
    logger: (stepNumber: number, totalSteps: number, description: string, icon?: string) => void
  ): void {
    this.context.setStepLogger?.(logger);
  }

  public setProgressLogger(logger: (msg: string) => void): void {
    this.context.setProgressLogger?.(logger);
  }

  /**
   * Generates the canonical AuditorManifestDTO for clean and typed introspection,
   * allowing external tools and AI agents to dynamically inspect capabilities and rules.
   */
  public toManifest(): AuditorManifestDTO {
    const rulesRecord: Record<string, string> = {};
    if (this.ruleDescriptions) {
      for (const [k, v] of Object.entries(this.ruleDescriptions)) {
        if (typeof v === 'string') {
          rulesRecord[k] = v;
        }
      }
    }
    return {
      id: this.id,
      name: this.name,
      family: this.family,
      icon: this.icon,
      description: this.description,
      capabilities: {
        speed: Array.isArray(this.capabilities.speed)
          ? [...this.capabilities.speed]
          : this.capabilities.speed,
        phase: this.capabilities.phase,
        fix: this.capabilities.fix,
        md: this.capabilities.md,
        ast: this.capabilities.ast,
        changedOnly: this.capabilities.changedOnly,
        critical: this.capabilities.critical
      },
      rules: rulesRecord,
      remediations: this.ruleRemediations ? { ...this.ruleRemediations } : undefined,
      remediationPhases: this.ruleRemediationPhases ? { ...this.ruleRemediationPhases } : undefined,
      fixableRules: this.getFixableRuleIds().map((r) => String(r)),
      configKey: this.configKey,
      defaultConfig: { ...this.defaultConfig },
      criticalConfig: {
        ...(this.criticalConfig.rationale ? { rationale: this.criticalConfig.rationale } : {}),
        ...(this.criticalConfig.requiredMinimums
          ? { requiredMinimums: this.criticalConfig.requiredMinimums }
          : {}),
        ...(this.criticalConfig.forbiddenOverrides
          ? { forbiddenOverrides: this.criticalConfig.forbiddenOverrides }
          : {})
      },
      usesThirdPartyTool: this.usesThirdPartyTool,
      thirdPartyToolPolicy: this.thirdPartyToolPolicy
        ? { ...this.thirdPartyToolPolicy }
        : undefined,
      scripts: [...this.scripts]
    };
  }

  /**
   * Scans a collection of files in a single pass in memory (RAM).
   * Reads each file from disk exactly once, splits into lines, and evaluates each
   * declared rule handler while automatically measuring empirical rule durations.
   */
  public async scanFilesSinglePass(
    files: readonly string[],
    handlers: ReadonlyArray<{
      ruleId: TRuleId;
      scan: (
        file: string,
        content: string,
        lines: readonly string[],
        doc: AuditedDocument
      ) => void | Promise<void>;
    }>
  ): Promise<void> {
    if (files.length === 0 || handlers.length === 0) return;

    const exempts = this.exemptPaths;

    for (const file of files) {
      const relPath = path.isAbsolute(file)
        ? normalizePosixPath(path.relative(this.projectRoot, file))
        : normalizePosixPath(file);

      if (isPathExempt(relPath, exempts)) continue;

      let content: string;
      try {
        content = nodeFs.readFileSync(file, 'utf-8');
      } catch {
        // unreadable files are skipped
        this.unrecordScanned(relPath);
        continue;
      }

      const lines = content.split('\n');
      const doc = new AuditedDocument(file, content, relPath);

      for (const handler of handlers) {
        const start = performance.now();
        try {
          const res = handler.scan(file, content, lines, doc);
          if (res instanceof Promise) {
            await res;
          }
        } finally {
          this.recordRuleDuration(handler.ruleId, performance.now() - start);
        }
      }

      this.recordScanned(relPath);
    }
  }

  private static isExecutingCli = false;

  public static async runCli(auditor: BaseAuditor): Promise<void> {
    if (BaseAuditor.isExecutingCli) return;
    BaseAuditor.isExecutingCli = true;
    try {
      const cliTokens = getProcessCliArgs();
      const rawValues = auditor.context?.values as Record<string, unknown> | undefined;
      const isFix =
        cliTokens.includes('fix') ||
        cliTokens.includes('--fix') ||
        process.env.AUDIT_FIX === 'true' ||
        Boolean(rawValues?.fix);
      const result = isFix ? await auditor.fix() : await auditor.audit();
      process.exit(result.summary.errors > 0 ? 1 : 0);
    } finally {
      BaseAuditor.isExecutingCli = false;
    }
  }

  public static async runCliIfMain(metaUrl: string, auditor: BaseAuditor): Promise<void> {
    if (isMainModule(metaUrl)) {
      // Decouple CLI execution from synchronous ESM evaluation graph
      // prevents unsettled top-level await deadlock cycles in Node.js 26+
      setImmediate(async () => {
        await BaseAuditor.runCli(auditor);
      });
    }
  }
}

export interface PatternSubAuditorOptions {
  readonly regex: RegExp;
  readonly message: string | ((match: RegExpExecArray, pos: LineColumnPosition) => string);
  readonly severity?: FindingSeverity;
  readonly skipComments?: boolean;
  readonly skipStrings?: boolean;
  readonly replace?: string | ((match: RegExpExecArray, pos: LineColumnPosition) => string);
  readonly onMatch?: (match: RegExpExecArray, pos: LineColumnPosition) => boolean | void;
}

interface DeclaredFileSubAuditorEntry<TRuleId extends string> {
  ruleId: TRuleId;
  audit: (doc: AuditedDocument) => void | Promise<void>;
  fix?: (doc: AuditedDocument) => void | Promise<void>;
}

/**
 * Specialized File-Scanning Auditor.
 * Automates recursive file discovery, ignore filtering, reading, and line-by-line scanning dispatch.
 */
export abstract class FileScanAuditor<
  TRuleId extends string = string
> extends BaseAuditor<TRuleId> {
  protected readonly declaredFileSubAuditorsList: DeclaredFileSubAuditorEntry<TRuleId>[] = [];

  private executeDocumentPass(
    ruleId: TRuleId,
    fn: (doc: AuditedDocument) => void | Promise<void>,
    doc: AuditedDocument,
    pending: Promise<void>[]
  ): void {
    const start = performance.now();
    try {
      const res = fn(doc);
      if (res instanceof Promise) {
        pending.push(
          res.finally(() => {
            this.recordRuleDuration(ruleId, performance.now() - start);
          })
        );
      } else {
        this.recordRuleDuration(ruleId, performance.now() - start);
      }
    } catch (err) {
      this.recordRuleDuration(ruleId, performance.now() - start);
      throw err;
    }
  }

  private dispatchDeclaredSubAuditors(
    doc: AuditedDocument,
    isFixing: boolean,
    pending: Promise<void>[]
  ): void {
    if (this.declaredFileSubAuditorsList.length === 0) return;
    const executedAuditFns = new Set<Function>();
    const executedFixFns = new Set<Function>();

    for (const entry of this.declaredFileSubAuditorsList) {
      this.markRuleEvaluated(entry.ruleId);

      // 1. Audit pass (deduplicated by function identity)
      if (!executedAuditFns.has(entry.audit)) {
        executedAuditFns.add(entry.audit);
        if (isFixing && entry.fix && entry.audit === entry.fix) {
          executedFixFns.add(entry.fix);
        }
        this.executeDocumentPass(entry.ruleId, entry.audit, doc, pending);
      }

      // 2. Fix pass (deduplicated by function identity)
      if (isFixing && entry.fix && !executedFixFns.has(entry.fix)) {
        executedFixFns.add(entry.fix);
        this.executeDocumentPass(entry.ruleId, entry.fix, doc, pending);
      }
    }
  }

  private dispatchDirectScanFile(doc: AuditedDocument, pending: Promise<void>[]): void {
    const singleRuleId =
      this.declaredFileSubAuditorsList.length === 0 && this.ruleIds.length === 1
        ? this.ruleIds[0]
        : undefined;

    const startScan = singleRuleId ? performance.now() : 0;
    const scanFileRes = this.scanFile(
      doc.relPath,
      doc.rawContent,
      this.requiresAst ? doc.getAst() : undefined,
      doc
    );
    if (singleRuleId) {
      if (scanFileRes instanceof Promise) {
        pending.push(
          scanFileRes.finally(() => {
            this.recordRuleDuration(singleRuleId, performance.now() - startScan);
          })
        );
      } else {
        this.recordRuleDuration(singleRuleId, performance.now() - startScan);
      }
    } else if (scanFileRes instanceof Promise) {
      pending.push(scanFileRes);
    }
  }

  /**
   * Primary file scanning entry point receiving an immutable AuditedDocument.
   * Automatically executes declared file sub-auditors measuring runtimes and
   * deduplicating shared audit and fix functions (Set<Function>) to run them strictly once per document.
   */
  protected scanDocument(doc: AuditedDocument): void | Promise<void> {
    if (isPathExempt(doc.relPath, this.exemptPaths)) {
      return;
    }
    const pending: Promise<void>[] = [];
    const isFixing = this.isFixActive();

    this.dispatchDeclaredSubAuditors(doc, isFixing, pending);
    this.dispatchDirectScanFile(doc, pending);

    if (pending.length > 0) {
      return Promise.all(pending).then(() => {});
    }
  }

  /**
   * Helper for in-memory testing of file scanning logic without touching the filesystem.
   */
  public testScanFile(
    relPath: string,
    content: string,
    _sourceFile?: ts.SourceFile
  ): void | Promise<void> {
    const doc = new AuditedDocument(path.resolve(this.projectRoot, relPath), content, relPath);
    const prevTotalEvals = this.getRuleCatalog().reduce(
      (acc, r) => acc + this.getEvaluations(r),
      0
    );
    const finishScan = (): void => {
      if (this.isFixActive() && doc.hasFixes()) {
        doc.applyFixesToFile();
      }
      this.recordScanned(relPath);
      const newTotalEvals = this.getRuleCatalog().reduce(
        (acc, r) => acc + this.getEvaluations(r),
        0
      );
      if (newTotalEvals === prevTotalEvals) {
        for (const ruleId of this.getRuleCatalog()) {
          this.markRuleEvaluated(ruleId);
        }
      }
    };
    const res = this.scanDocument(doc);
    if (res instanceof Promise) {
      return res.then(finishScan);
    }
    finishScan();
  }

  /**
   * Declares a file-scoped sub-auditor tied to a declared rule.
   * If a handler object with `fix` is provided, the rule is automatically marked as fixable.
   * Otherwise, the rule is classified as unfixable (fixable: false).
   */
  private syncDynamicRuleFixability(ruleId: TRuleId, isFixable: boolean): void {
    const curCap = this.ruleCapabilities[ruleId];
    if (isFixable) {
      this.fixableRuleIds.add(ruleId);
      if (curCap) {
        (this.ruleCapabilities as Record<string, AuditorComputedCapabilities>)[ruleId] = {
          ...curCap,
          fix: curCap.fix && curCap.fix !== 'none' ? curCap.fix : 'normal'
        };
      }
      if (this.capabilities.fix === 'none') {
        this.capabilities = { ...this.capabilities, fix: 'normal' };
      }
    } else {
      this.fixableRuleIds.delete(ruleId);
      if (curCap) {
        (this.ruleCapabilities as Record<string, AuditorComputedCapabilities>)[ruleId] = {
          ...curCap,
          fix: 'none'
        };
      }
      if (this.fixableRuleIds.size === 0) {
        this.capabilities = { ...this.capabilities, fix: 'none' };
      }
    }
  }

  public declareFileSubAuditor(
    ruleId: TRuleId,
    handlerOrSpec:
      | ((doc: AuditedDocument) => void | Promise<void>)
      | {
          audit: (doc: AuditedDocument) => void | Promise<void>;
          fix?: (doc: AuditedDocument) => void | Promise<void>;
        }
  ): void {
    if (!this.ruleIds.includes(ruleId)) {
      throw new Error(
        `[Auditor Contract Violation] Auditor [${this.id}] attempted to declare file sub-auditor for '${ruleId}', but that rule is not registered in 'ruleIds'.`
      );
    }
    const auditFn = typeof handlerOrSpec === 'function' ? handlerOrSpec : handlerOrSpec.audit;
    const fixFn =
      typeof handlerOrSpec !== 'function' && typeof handlerOrSpec.fix === 'function'
        ? handlerOrSpec.fix
        : undefined;

    this.syncDynamicRuleFixability(ruleId, fixFn !== undefined);

    this.declaredFileSubAuditorsList.push({
      ruleId,
      audit: auditFn,
      fix: fixFn
    });
  }

  /**
   * Declares a regex pattern sub-auditor tied to a declared rule.
   * Scans safe patterns skipping comments and strings automatically.
   * If `replace` is provided, the rule is automatically marked as fixable and registers replacements.
   */
  public declarePatternSubAuditor(ruleId: TRuleId, options: PatternSubAuditorOptions): void {
    const hasReplace = Boolean(options.replace);
    if (hasReplace) {
      this.fixableRuleIds.add(ruleId);
    } else {
      this.fixableRuleIds.delete(ruleId);
    }
    const auditHandler = (doc: AuditedDocument): void => {
      this.scanSafePattern(
        doc,
        {
          ruleId,
          regex: options.regex,
          message: options.message,
          severity: options.severity,
          skipComments: options.skipComments,
          skipStrings: options.skipStrings,
          replace: options.replace
        },
        options.onMatch
      );
    };

    if (hasReplace) {
      this.declareFileSubAuditor(ruleId, {
        audit: auditHandler,
        fix: auditHandler
      });
    } else {
      this.declareFileSubAuditor(ruleId, auditHandler);
    }
  }

  /**
   * Overridable file scanning method for sub-auditors.
   */
  protected scanFile(
    _relPath: string,
    _content: string,
    _sourceFile?: ts.SourceFile,
    _doc?: AuditedDocument
  ): void | Promise<void> {
    // Can be overridden by subclasses
  }

  public constructor(options: AuditorOptions<TRuleId>) {
    const config = getAuditConfig(options.projectRoot);
    super(
      options.coverage || options.roots !== undefined
        ? options
        : {
            ...options,
            roots: getEffectiveScannableRoots(config)
          }
    );
  }

  /**
   * Determines whether a given project-relative path is scannable by this file-scan auditor.
   */
  public override isPathScannable(relPath: string): boolean {
    return super.isPathScannable(relPath);
  }

  /**
   * Checks whether the given relative path is exempt according to suite options.
   */
  public isCurrentPathExempt(relPath: string): boolean {
    return this.isPathExempt(relPath);
  }

  /**
   * Adds a violation calculating 1-indexed line and column numbers from a string offset.
   */
  protected addViolationAtMatch(params: {
    ruleId: TRuleId;
    file: string;
    content: string;
    matchIndex: number;
    message: string;
    severity?: FindingSeverity;
    context?: string;
    doc?: AuditedDocument;
    fixable?: boolean;
  }): void {
    const pos = params.doc
      ? params.doc.getLineAndColumn(params.matchIndex)
      : ((): { line: number; column: number; col: number; lineText: string } => {
          const preceding = params.content.slice(0, params.matchIndex);
          const line = preceding.split('\n').length;
          const col = (preceding.split('\n').pop()?.length ?? 0) + 1;
          return { line, column: col, col, lineText: params.context ?? '' };
        })();

    this.addViolation({
      ruleId: params.ruleId,
      severity: params.severity ?? 'error',
      file: params.file,
      line: pos.line,
      col: pos.col,
      message: params.message,
      context: params.context ?? pos.lineText.trim(),
      fixable: params.fixable
    });
  }

  /**
   * High-level pattern scanner that skips comments and strings automatically
   * and verifies escape hatches before registering violations.
   */
  protected scanSafePattern(
    doc: AuditedDocument,
    options: PatternSubAuditorOptions & { ruleId: TRuleId },
    onMatch?: (match: RegExpExecArray, pos: LineColumnPosition) => boolean | void
  ): void {
    const start = performance.now();
    try {
      const skipComments = options.skipComments ?? true;
      const skipStrings = options.skipStrings ?? true;
      const regex = new RegExp(
        options.regex.source,
        options.regex.flags.includes('g') ? options.regex.flags : options.regex.flags + 'g'
      );
      let m: RegExpExecArray | null;

      while ((m = regex.exec(doc.rawContent)) !== null) {
        const matchIdx = m.index;

        if (skipComments && doc.isInsideComment(matchIdx)) {
          continue;
        }
        if (skipStrings && doc.isInsideString(matchIdx)) {
          continue;
        }

        const pos = doc.getLineAndColumn(matchIdx);

        if (onMatch) {
          const shouldContinue = onMatch(m, pos);
          if (shouldContinue === false) continue;
        }

        const msg =
          typeof options.message === 'function' ? options.message(m, pos) : options.message;

        if (options.replace !== undefined && this.isFixActive()) {
          const repText =
            typeof options.replace === 'function' ? options.replace(m, pos) : options.replace;
          doc.registerFix({
            start: matchIdx,
            end: matchIdx + m[0].length,
            newText: repText,
            ruleId: options.ruleId,
            description: msg
          });
        }

        this.addViolation({
          ruleId: options.ruleId,
          file: doc.relPath,
          line: pos.line,
          col: pos.col,
          message: msg,
          severity: options.severity ?? 'error',
          context: pos.lineText.trim(),
          fixable: options.replace !== undefined
        });
      }
    } finally {
      this.recordRuleDuration(options.ruleId, performance.now() - start);
    }
  }

  /**
   * Superclass pattern scanner that executes a regex search over content or file lines,
   * skips comments, evaluates filters, records violations, and automatically measures
   * and records the empirical rule duration in the superclass.
   */
  public scanPattern(
    content: string,
    lines: readonly string[],
    file: string,
    regex: RegExp,
    ruleId: TRuleId,
    filter?: (match: RegExpExecArray, line: string) => boolean,
    message?: string | ((match: RegExpExecArray, line: string) => string),
    severity: FindingSeverity = 'error'
  ): void {
    const start = performance.now();
    try {
      regex.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = regex.exec(content)) !== null) {
        const matchIndex = match.index;
        const before = content.slice(0, matchIndex);
        const lineNum = (before.match(/\n/g) ?? []).length + 1;
        const col = matchIndex - before.lastIndexOf('\n');
        const line = lines[lineNum - 1] ?? '';
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) {
          continue;
        }
        if (filter && !filter(match, line)) {
          continue;
        }
        const msg =
          typeof message === 'function'
            ? message(match, line)
            : (message ?? `Violation of rule ${ruleId}`);
        this.addViolation({
          ruleId,
          severity,
          file,
          line: lineNum,
          col,
          message: msg,
          context: match[0].trim()
        });
      }
    } finally {
      this.recordRuleDuration(ruleId, performance.now() - start);
    }
  }

  private async resolveEffectiveAst(
    astContext?: SharedAstContext
  ): Promise<SharedAstContext | undefined> {
    if (astContext || !this.requiresAst) return astContext;
    const { SharedAstContext } = await import('./astContext.ts');
    return new SharedAstContext();
  }

  private async scanSingleDiscoveredFile(
    file: string,
    effectiveAst: SharedAstContext | undefined,
    catalog: readonly TRuleId[]
  ): Promise<void> {
    const relPath = normalizePosixPath(path.relative(this.projectRoot, file));
    let content: string;
    try {
      content = nodeFs.readFileSync(file, 'utf-8');
    } catch {
      // unreadable files are not recorded as scanned, so coverage reports them as uncovered
      this.unrecordScanned(relPath);
      return;
    }
    const doc = new AuditedDocument(file, content, relPath, effectiveAst);
    const prevTotalEvals = catalog.reduce((acc, r) => acc + this.getEvaluations(r), 0);
    await this.scanDocument(doc);
    if (this.isFixActive() && doc.hasFixes()) {
      doc.applyFixesToFile();
    }
    this.recordScanned(relPath);
    const newTotalEvals = catalog.reduce((acc, r) => acc + this.getEvaluations(r), 0);
    if (newTotalEvals === prevTotalEvals) {
      for (const ruleId of catalog) {
        this.markRuleEvaluated(ruleId);
      }
    }
  }

  public override async runAudit(astContext?: SharedAstContext): Promise<void> {
    if (this.isSuiteGatingDisabled()) {
      return;
    }
    const files = this.context.collectFiles(this.roots, this.allowedExtensions);
    const effectiveAst = await this.resolveEffectiveAst(astContext);
    const catalog = this.getRuleCatalog();

    if (files.length === 0) {
      for (const ruleId of catalog) {
        this.runSubAuditorSync(ruleId, () => {
          this.markRuleNotApplicable(ruleId, 'No matching files found in scanned roots');
        });
      }
      this.ensureSubAuditorsLogged();
      return;
    }

    for (const file of files) {
      await this.scanSingleDiscoveredFile(file, effectiveAst, catalog);
    }
  }
}
