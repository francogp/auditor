/**
 * scripts/auditors/architecture/validate_fallow_config.ts
 *
 * FALLOW CONFIGURATION & EXPORTS HYGIENE AUDITOR (Node.js 26+)
 *
 * Enforces the integrity of .fallowrc.json:
 *   1. Prohibits banned blanket entry globs (e.g. src/components/**) that suppress dead code.
 *   2. Guarantees that 100% of files listed in ignoreExports actually exist on disk.
 *   3. Guarantees that 100% of symbols in ignoreExports are legitimately exported in their files.
 *   4. Flags duplicate entries and empty export lists.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';

import { ensureMandatoryDirectoriesExist } from '../../core/auditBootstrap.ts';
import { getAuditConfig } from '../../core/auditConfig.ts';
import {
  DEFAULT_FALLOW_DUPLICATES_SETTINGS,
  DEFAULT_SIMILAR_CODE_THRESHOLD
} from '../../core/auditConfigDefaults.ts';
import {
  type AuditFallowBaselinesConfig,
  type CanonicalRuleSeverityLevel,
  type FallowCrapCoverageMode,
  type FallowTypeAwareRequirePolicy,
  CANONICAL_RULE_SEVERITY_LEVELS,
  FALLOW_CRAP_COVERAGE_MODES
} from '../../core/auditConfigTypes.ts';
import {
  type AuditorConfigFileRequirement,
  SATELLITE_CONFIG_EXPLANATIONS
} from '../../core/auditContract.ts';
import {
  type AnyRuleFixerFn,
  BaseAuditor,
  createUniformRemediationPhases,
  createRuleCapabilities
} from '../../core/auditorBase.ts';
import { getEffectiveIgnoreGlobs } from '../../core/canonicalIgnoreRegistry.ts';
import { isPathContained, toPosixRelative, normalizePosixPath } from '../../core/safePath.ts';
import { tryCatchSync, safeJsonParse, safeReadFileSync } from '../../core/safeUtils.ts';
import {
  deepCompareSatelliteConfig,
  mergeSatelliteConfigProjection
} from '../../core/satelliteConfigParity.ts';
import {
  validateSatelliteUndeclaredEntries,
  getAllowedSatellitePathExcludes
} from '../../core/satelliteGlobMatcher.ts';
import {
  DEFAULT_FALLOW_HEALTH_MAX_COGNITIVE,
  DEFAULT_FALLOW_HEALTH_MAX_CYCLOMATIC
} from './validate_fallow.ts';

enableCompileCache();

export type FallowConfigRuleId =
  | 'fallow-config-missing'
  | 'fallow-config-syntax'
  | 'fallow-banned-entry-glob'
  | 'fallow-stale-file'
  | 'fallow-stale-export'
  | 'fallow-empty-export-list'
  | 'fallow-duplicate-entry'
  | 'fallow-config-workspace-diagnostic'
  | 'fallow-undeclared-config-entry'
  | 'fallow-config-doctor';

export const FALLOW_CONFIG_RULES: readonly FallowConfigRuleId[] = [
  'fallow-config-missing',
  'fallow-config-syntax',
  'fallow-banned-entry-glob',
  'fallow-stale-file',
  'fallow-stale-export',
  'fallow-empty-export-list',
  'fallow-duplicate-entry',
  'fallow-config-workspace-diagnostic',
  'fallow-undeclared-config-entry',
  'fallow-config-doctor'
] as const;

const FALLOW_CONFIG_EXECUTION_TIMEOUT_MS = 30000 as const;

export function getBannedEntryGlobs(projectRoot?: string): readonly string[] {
  const config = getAuditConfig(projectRoot);
  const globs: string[] = [];
  const compRoots = config.paths.componentsRoots ?? [];
  const viewRoots = config.paths.viewsRoots ?? [];
  for (const c of compRoots) {
    globs.push(`${c}/**/*.vue`, `${c}/**`);
  }
  for (const v of viewRoots) {
    globs.push(`${v}/**/*.vue`, `${v}/**`);
  }
  return globs;
}

export const BANNED_ENTRY_GLOBS: readonly string[] = getBannedEntryGlobs();

export const escapeRegExp = (s: string): string => RegExp.escape(s);

/**
 * Checks whether a symbol is exported from file content.
 */
export function isSymbolExportedInContent(content: string, symbol: string, isVue = false): boolean {
  if (symbol === 'default') {
    return /export\s+default\b/.test(content) || isVue;
  }

  const escaped = escapeRegExp(symbol);
  const wordRegex = new RegExp(`\\b${escaped}\\b`);
  if (!wordRegex.test(content)) return false;

  const exportRegex = new RegExp(
    `export\\s+(?:const|let|var|function|async\\s+function|type|interface|enum|class|abstract\\s+class)\\s+${escaped}\\b|` +
      `export\\s+(?:const|let|var)\\s+\\{[^}]*\\b${escaped}\\b|` +
      `export\\s+(?:const|let|var)\\s+\\[[^\\]]*\\b${escaped}\\b|` +
      `export\\s+(?:type\\s+)?\\{[^}]*\\b${escaped}\\b|` +
      `export\\s+\\*\\s+as\\s+${escaped}\\b`
  );
  return exportRegex.test(content);
}

export interface FallowIgnoreExportEntry {
  file: string;
  exports: string[];
}

export const FALLOW_CYCLOMATIC_POLICIES = ['standard', 'literal-membership'] as const;
export type FallowCyclomaticPolicy = (typeof FALLOW_CYCLOMATIC_POLICIES)[number];
const VALID_CYCLOMATIC_POLICIES: ReadonlySet<string> = new Set<string>(FALLOW_CYCLOMATIC_POLICIES);
const VALID_CRAP_COVERAGE_MODES: ReadonlySet<string> = new Set<string>(FALLOW_CRAP_COVERAGE_MODES);

export interface FallowTypeAwareConfig {
  enabled?: boolean;
  projects?: string[];
  require?: FallowTypeAwareRequirePolicy;
}

const FALLOW_BASELINE_KEYS = [
  'deadCode',
  'health',
  'dupes'
] as const satisfies readonly (keyof AuditFallowBaselinesConfig)[];

export interface FallowConfigSchema {
  $schema?: string;
  minimumVersion?: string;
  entry?: string[];
  ignorePatterns?: string[];
  ignoreDependencies?: string[];
  ignoreExports?: FallowIgnoreExportEntry[];
  markupExtensions?: string[];
  rules?: Record<string, string>;
  overrides?: Array<{
    files?: string[];
    rules?: Record<string, string>;
  }>;
  typeAware?: boolean | FallowTypeAwareConfig;
  duplication?: {
    mode?: string;
    near?: boolean;
    minTokens?: number;
    minLines?: number;
    minOccurrences?: number;
  };
  duplicates?: Record<string, unknown>; // legacy v3 key detected and rejected in phase=setup
  viz?: {
    enabled?: boolean;
    outputPath?: string;
  };
  health?: {
    maxCrap?: number;
    cyclomaticPolicy?: FallowCyclomaticPolicy;
    crapCoverage?: FallowCrapCoverageMode;
  };
  architecture?: {
    sharedState?: boolean;
  };
  audit?: {
    worsened?: CanonicalRuleSeverityLevel;
  };
  baselines?: AuditFallowBaselinesConfig;
  mutation?: {
    runnerConfig?: string;
    runner?: string;
    operators?: string[];
    minScore?: number;
    concurrency?: number;
    mutantsPerLine?: number;
    functionScope?: boolean;
    timeBudget?: string;
    typecheck?: boolean;
  };
}

export function createDefaultFallowConfigContent(): string {
  return (
    JSON.stringify(
      {
        $schema: 'https://fallow.tools/schema/config.json',
        entry: ['src/index.ts'],
        ignorePatterns: ['dist/**', 'scratch/**', 'tests/**'],
        duplication: {
          near: DEFAULT_FALLOW_DUPLICATES_SETTINGS.nearMiss,
          mode: DEFAULT_FALLOW_DUPLICATES_SETTINGS.mode
        },
        health: {
          maxCrap: 0
        }
      },
      null,
      2
    ) + '\n'
  );
}

const VALID_SEVERITIES: ReadonlySet<string> = new Set<string>(CANONICAL_RULE_SEVERITY_LEVELS);

function validateRelativeProjectPathField(
  fieldLabel: string,
  value: unknown,
  auditor: ValidateFallowConfigAuditor
): void {
  const isValid =
    typeof value === 'string' &&
    value.trim().length > 0 &&
    !path.isAbsolute(value) &&
    isPathContained(auditor.projectRoot, value, auditor.projectRoot);
  if (!isValid) {
    auditor.addViolation({
      ruleId: 'fallow-config-syntax',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: `Invalid value for ${fieldLabel} in .fallowrc.json: must be a non-empty relative file path string within the project root.`,
      context: '.fallowrc.json'
    });
  }
}

function validateBaselinesSchemaField(
  baselines: unknown,
  auditor: ValidateFallowConfigAuditor
): void {
  if (baselines === undefined) return;
  if (baselines === null || typeof baselines !== 'object' || Array.isArray(baselines)) {
    auditor.addViolation({
      ruleId: 'fallow-config-syntax',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: `Invalid value for baselines in .fallowrc.json: must be an object with relative file path strings.`,
      context: '.fallowrc.json'
    });
    return;
  }
  const baselinesObj = baselines as AuditFallowBaselinesConfig;
  for (const key of FALLOW_BASELINE_KEYS) {
    const val = baselinesObj[key];
    if (val !== undefined) {
      validateRelativeProjectPathField(`baselines.${key}`, val, auditor);
    }
  }
}

function validateFallowSchemaFields(
  parsed: FallowConfigSchema,
  auditor: ValidateFallowConfigAuditor
): void {
  if (parsed.audit?.worsened && !VALID_SEVERITIES.has(parsed.audit.worsened)) {
    auditor.addViolation({
      ruleId: 'fallow-config-syntax',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: `Invalid value for audit.worsened in .fallowrc.json: '${parsed.audit.worsened}'. Must be one of: 'error', 'warn', 'off'.`,
      context: '.fallowrc.json'
    });
  }

  if (parsed.health?.cyclomaticPolicy !== undefined) {
    if (
      typeof parsed.health.cyclomaticPolicy !== 'string' ||
      !VALID_CYCLOMATIC_POLICIES.has(parsed.health.cyclomaticPolicy)
    ) {
      auditor.addViolation({
        ruleId: 'fallow-config-syntax',
        severity: 'error',
        file: '.fallowrc.json',
        line: 1,
        message: `Invalid value for health.cyclomaticPolicy in .fallowrc.json: '${String(parsed.health.cyclomaticPolicy)}'. Must be one of: 'standard', 'literal-membership'.`,
        context: '.fallowrc.json'
      });
    }
  }

  if (parsed.health?.crapCoverage !== undefined) {
    if (
      typeof parsed.health.crapCoverage !== 'string' ||
      !VALID_CRAP_COVERAGE_MODES.has(parsed.health.crapCoverage)
    ) {
      auditor.addViolation({
        ruleId: 'fallow-config-syntax',
        severity: 'error',
        file: '.fallowrc.json',
        line: 1,
        message: `Invalid value for health.crapCoverage in .fallowrc.json: '${String(parsed.health.crapCoverage)}'. Must be one of: 'estimate', 'measured'.`,
        context: '.fallowrc.json'
      });
    }
  }

  validateBaselinesSchemaField(parsed.baselines, auditor);

  if (parsed.markupExtensions !== undefined) {
    const isStringArray =
      Array.isArray(parsed.markupExtensions) &&
      parsed.markupExtensions.every((item) => typeof item === 'string' && item.trim().length > 0);
    if (!isStringArray) {
      auditor.addViolation({
        ruleId: 'fallow-config-syntax',
        severity: 'error',
        file: '.fallowrc.json',
        line: 1,
        message: `Invalid value for markupExtensions in .fallowrc.json: must be an array of non-empty extension strings.`,
        context: '.fallowrc.json'
      });
    }
  }

  if (parsed.mutation?.runnerConfig !== undefined) {
    validateRelativeProjectPathField(
      'mutation.runnerConfig',
      parsed.mutation.runnerConfig,
      auditor
    );
  }
}

function loadFallowConfig(
  configPath: string,
  auditor: ValidateFallowConfigAuditor
): FallowConfigSchema | null {
  if (!fs.existsSync(configPath)) {
    return null;
  }

  try {
    const raw = fs.readFileSync(configPath, 'utf-8');
    const parsed = JSON.parse(raw) as FallowConfigSchema;
    validateFallowSchemaFields(parsed, auditor);
    return parsed;
  } catch (err) {
    auditor.addViolation({
      ruleId: 'fallow-config-syntax',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: `Error parsing .fallowrc.json: ${(err as Error).message}`,
      context: '.fallowrc.json'
    });
    return null;
  }
}

function validateFallowEntries(
  config: FallowConfigSchema,
  bannedGlobs: readonly string[],
  auditor: ValidateFallowConfigAuditor
): boolean {
  if (!Array.isArray(config.entry)) return false;
  let modified = false;
  const keptEntries: string[] = [];
  for (let i = 0; i < config.entry.length; i++) {
    const pattern = config.entry[i]!;
    let isBanned = false;
    for (const banned of bannedGlobs) {
      if (pattern === banned || pattern.startsWith(banned.replace(/\*.*$/, ''))) {
        isBanned = true;
        if (auditor.isFixActive()) {
          modified = true;
        } else {
          auditor.addViolation({
            ruleId: 'fallow-banned-entry-glob',
            severity: 'error',
            file: '.fallowrc.json',
            line: i + 1,
            message: `Banned entry pattern '${pattern}' detected. Masks dead components or views.`,
            context: pattern,
            fixable: true
          });
        }
      }
    }
    if (!isBanned) {
      keptEntries.push(pattern);
    }
  }
  if (modified) {
    config.entry = keptEntries.length > 0 ? keptEntries : ['src/index.ts'];
  }
  return modified;
}

function validateExportSymbols(params: {
  entry: FallowIgnoreExportEntry;
  content: string;
  relFile: string;
  isVue: boolean;
  lineNum: number;
  auditor: ValidateFallowConfigAuditor;
}): { exportCount: number; modified: boolean } {
  const seenExportsInFile = new Set<string>();
  const keptExports: string[] = []; // no-domain: Dynamic AST exported identifier list
  let exportCount = 0;
  let modified = false;

  for (const exp of params.entry.exports) {
    exportCount++;
    const isDup = seenExportsInFile.has(exp);
    if (isDup) {
      if (params.auditor.isFixActive()) {
        modified = true;
      } else {
        params.auditor.addViolation({
          ruleId: 'fallow-duplicate-entry',
          severity: 'error',
          file: '.fallowrc.json',
          line: params.lineNum,
          message: `Duplicate export '${exp}' in '${params.relFile}'.`,
          context: `${params.relFile} -> ${exp}`,
          fixable: true
        });
      }
    }
    seenExportsInFile.add(exp);

    const isStale = !isSymbolExportedInContent(params.content, exp, params.isVue);
    if (isStale) {
      if (params.auditor.isFixActive()) {
        modified = true;
      } else {
        params.auditor.addViolation({
          ruleId: 'fallow-stale-export',
          severity: 'error',
          file: '.fallowrc.json',
          line: params.lineNum,
          message: `Symbol '${exp}' is not exported in real file '${params.relFile}'.`,
          context: `${params.relFile} -> ${exp}`,
          fixable: true
        });
      }
    }

    if (!isDup && !isStale) {
      keptExports.push(exp);
    }
  }

  if (modified) {
    params.entry.exports = keptExports;
  }

  return { exportCount: modified ? keptExports.length : exportCount, modified };
}

function validateSingleIgnoreEntry(params: {
  entry: FallowIgnoreExportEntry;
  lineNum: number;
  projectRoot: string;
  seenFiles: Set<string>;
  auditor: ValidateFallowConfigAuditor;
}): { symbolCount: number; keepEntry: boolean; modified: boolean } {
  const { entry, lineNum, projectRoot, seenFiles, auditor } = params;
  const relFile = entry.file;
  let isDuplicateFile = false;
  let modified = false;

  auditor.runSubAuditorSync('fallow-duplicate-entry', () => {
    if (seenFiles.has(relFile)) {
      isDuplicateFile = true;
      if (auditor.isFixActive()) {
        modified = true;
      } else {
        auditor.addViolation({
          ruleId: 'fallow-duplicate-entry',
          severity: 'error',
          file: '.fallowrc.json',
          line: lineNum,
          message: `Duplicate file in ignoreExports: '${relFile}'.`,
          context: relFile,
          fixable: true
        });
      }
    }
  });
  seenFiles.add(relFile);
  if (isDuplicateFile && auditor.isFixActive()) {
    return { symbolCount: 0, keepEntry: false, modified: true };
  }

  let hasEmptyList = false;
  auditor.runSubAuditorSync('fallow-empty-export-list', () => {
    if (!Array.isArray(entry.exports) || entry.exports.length === 0) {
      hasEmptyList = true;
      if (auditor.isFixActive()) {
        modified = true;
      } else {
        auditor.addViolation({
          ruleId: 'fallow-empty-export-list',
          severity: 'error',
          file: '.fallowrc.json',
          line: lineNum,
          message: `Entry for '${relFile}' does not declare any exports in its exports array.`,
          context: relFile,
          fixable: true
        });
      }
    }
  });
  if (hasEmptyList) {
    return { symbolCount: 0, keepEntry: !auditor.isFixActive(), modified };
  }

  const fullFilePath = path.resolve(projectRoot, relFile);
  let isStale = false;
  auditor.runSubAuditorSync('fallow-stale-file', () => {
    if (!fs.existsSync(fullFilePath)) {
      isStale = true;
      if (auditor.isFixActive()) {
        modified = true;
      } else {
        auditor.addViolation({
          ruleId: 'fallow-stale-file',
          severity: 'error',
          file: '.fallowrc.json',
          line: lineNum,
          message: `File '${relFile}' declared in ignoreExports does not exist on disk.`,
          context: relFile,
          fixable: true
        });
      }
    }
  });
  if (isStale) {
    return { symbolCount: 0, keepEntry: !auditor.isFixActive(), modified };
  }

  let symbolCount = 0;
  let keepEntry = true;
  auditor.runSubAuditorSync('fallow-stale-export', () => {
    let content: string;
    try {
      content = fs.readFileSync(fullFilePath, 'utf-8');
    } catch (err) {
      if (auditor.isFixActive()) {
        modified = true;
        keepEntry = false;
      } else {
        auditor.addViolation({
          ruleId: 'fallow-stale-file',
          severity: 'error',
          file: '.fallowrc.json',
          line: lineNum,
          message: `Could not read file '${relFile}': ${(err as Error).message}`,
          context: relFile,
          fixable: true
        });
      }
      return;
    }

    const res = validateExportSymbols({
      entry,
      content,
      relFile,
      isVue: relFile.endsWith('.vue'),
      lineNum,
      auditor
    });
    symbolCount = res.exportCount;
    if (res.modified) {
      modified = true;
      if (entry.exports.length === 0) {
        keepEntry = false;
      }
    }
  });

  return { symbolCount, keepEntry, modified };
}

function validateFallowIgnoreExports(
  config: FallowConfigSchema,
  projectRoot: string,
  auditor: ValidateFallowConfigAuditor
): { fileCount: number; exportCount: number; modified: boolean } {
  if (!Array.isArray(config.ignoreExports)) {
    return { fileCount: 0, exportCount: 0, modified: false };
  }

  const seenFiles = new Set<string>();
  const keptEntries: FallowIgnoreExportEntry[] = [];
  let totalExports = 0;
  let modified = false;

  for (let entryIdx = 0; entryIdx < config.ignoreExports.length; entryIdx++) {
    const entry = config.ignoreExports[entryIdx]!;
    const res = validateSingleIgnoreEntry({
      entry,
      lineNum: entryIdx + 1,
      projectRoot,
      seenFiles,
      auditor
    });
    totalExports += res.symbolCount;
    if (res.modified) modified = true;
    if (res.keepEntry) {
      keptEntries.push(entry);
    }
  }

  if (modified) {
    if (keptEntries.length > 0) {
      config.ignoreExports = keptEntries;
    } else {
      delete config.ignoreExports;
    }
  }

  return {
    fileCount: modified ? keptEntries.length : seenFiles.size,
    exportCount: totalExports,
    modified
  };
}

export interface FallowWorkspaceDiagnosticItem {
  readonly path?: string;
  readonly kind?: string;
  readonly pattern?: string;
  readonly message?: string;
}

const UNMATCHED_EXPORT_IN_FILE_REGEX = /['"]?([^'"]+?)\s+in\s+([^'"]+)['"]?/u;

function extractUnmatchedExportPair(
  diag: FallowWorkspaceDiagnosticItem
): { readonly exportName: string; readonly fileGlob: string } | null {
  for (const source of [diag.pattern, diag.message]) {
    if (!source) continue;
    const match = UNMATCHED_EXPORT_IN_FILE_REGEX.exec(source);
    if (match?.[1] && match?.[2]) {
      return { exportName: match[1].trim(), fileGlob: match[2].trim() };
    }
  }
  return null;
}

function pruneIgnoreExportsDiagnostic(
  diag: FallowWorkspaceDiagnosticItem,
  config: FallowConfigSchema
): boolean {
  if (!Array.isArray(config.ignoreExports) || config.ignoreExports.length === 0) return false;
  if (diag.kind === 'ignore-exports-name-unmatched') {
    const pair = extractUnmatchedExportPair(diag);
    if (!pair) return false;
    let mutated = false;
    const nextEntries: FallowIgnoreExportEntry[] = [];
    for (const entry of config.ignoreExports) {
      if (normalizePosixPath(entry.file) !== normalizePosixPath(pair.fileGlob)) {
        nextEntries.push(entry);
        continue;
      }
      const nextExports = entry.exports.filter((exp) => exp !== pair.exportName);
      if (nextExports.length !== entry.exports.length) mutated = true;
      if (nextExports.length > 0) nextEntries.push({ ...entry, exports: nextExports });
    }
    if (!mutated) return false;
    if (nextEntries.length === 0) delete config.ignoreExports;
    else config.ignoreExports = nextEntries;
    return true;
  }

  const targetFile = diag.pattern
    ? normalizePosixPath(diag.pattern)
    : /'([^']+)'/u.exec(diag.message ?? '')?.[1];
  if (!targetFile) return false;
  const normalizedTarget = normalizePosixPath(targetFile);
  const before = config.ignoreExports.length;
  config.ignoreExports = config.ignoreExports.filter(
    (entry) => normalizePosixPath(entry.file) !== normalizedTarget
  );
  if (config.ignoreExports.length === 0) delete config.ignoreExports;
  return (config.ignoreExports?.length ?? 0) !== before;
}

export function pruneRedundantFallowConfigDiagnostic(
  diag: FallowWorkspaceDiagnosticItem,
  config: FallowConfigSchema | undefined
): boolean {
  if (!config) return false;
  if (IGNORE_EXPORTS_DIAGNOSTIC_SET.has(diag.kind ?? '')) {
    return pruneIgnoreExportsDiagnostic(diag, config);
  }
  if (!diag.pattern) return false;
  if (diag.kind === 'entry-pattern-redundant' && Array.isArray(config.entry)) {
    const before = config.entry.length;
    config.entry = config.entry.filter((p) => p !== diag.pattern);
    if (config.entry.length === 0) delete config.entry;
    return (config.entry?.length ?? 0) !== before;
  }
  if (
    diag.kind === 'ignore-dependencies-entry-redundant' &&
    Array.isArray(config.ignoreDependencies)
  ) {
    const before = config.ignoreDependencies.length;
    config.ignoreDependencies = config.ignoreDependencies.filter((p) => p !== diag.pattern);
    if (config.ignoreDependencies.length === 0) delete config.ignoreDependencies;
    return (config.ignoreDependencies?.length ?? 0) !== before;
  }
  if (diag.kind === 'ignore-patterns-entry-redundant' && Array.isArray(config.ignorePatterns)) {
    const before = config.ignorePatterns.length;
    config.ignorePatterns = config.ignorePatterns.filter((p) => p !== diag.pattern);
    if (config.ignorePatterns.length === 0) delete config.ignorePatterns;
    return (config.ignorePatterns?.length ?? 0) !== before;
  }
  return false;
}

const FALLOW_IGNORE_EXPORTS_DIAGNOSTIC_KINDS = [
  'ignore-exports-name-unmatched',
  'ignore-exports-file-unmatched',
  'ignore-exports-entry-redundant'
] as const;
const IGNORE_EXPORTS_DIAGNOSTIC_SET: ReadonlySet<string> = new Set<string>(
  FALLOW_IGNORE_EXPORTS_DIAGNOSTIC_KINDS
);

export const FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS = [
  'entry-pattern-redundant',
  'ignore-dependencies-entry-redundant',
  'ignore-patterns-entry-redundant',
  ...FALLOW_IGNORE_EXPORTS_DIAGNOSTIC_KINDS
] as const;
export type FallowRedundantConfigDiagnosticKind =
  (typeof FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS)[number];
const REDUNDANT_CONFIG_DIAGNOSTIC_SET: ReadonlySet<string> = new Set<string>(
  FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS
);

const ALWAYS_IGNORED_WORKSPACE_DIAGNOSTIC_KINDS = [
  'boundaries-not-configured',
  'rule-packs-not-configured'
] as const;
const ALWAYS_IGNORED_WORKSPACE_DIAGNOSTIC_SET: ReadonlySet<string> = new Set<string>(
  ALWAYS_IGNORED_WORKSPACE_DIAGNOSTIC_KINDS
);
const NODE_MODULES_MISSING_DIAGNOSTIC_KIND = 'node-modules-missing' as const;

interface FallowExecutionResult<T> {
  readonly data: T | null;
  readonly skipped?: 'env' | 'binary_not_found';
}

function executeFallowJsonCommand<T>(
  projectRoot: string,
  subcmdArgs: readonly string[],
  timeoutMs = FALLOW_CONFIG_EXECUTION_TIMEOUT_MS
): FallowExecutionResult<T> {
  if (
    process.env.FALLOW_SKIP_BINARY_VERIFY === '1' ||
    process.env.FALLOW_SKIP_BINARY_VERIFY === 'true'
  ) {
    return { data: null, skipped: 'env' };
  }
  const candidates = [
    path.resolve(projectRoot, 'node_modules/fallow/bin/fallow'),
    path.resolve(process.cwd(), 'node_modules/fallow/bin/fallow')
  ];
  const fallowBin = candidates.find((c) => fs.existsSync(c));
  if (!fallowBin) {
    return { data: null, skipped: 'binary_not_found' };
  }
  let stdout: string | undefined;
  try {
    const res = spawnSync(
      process.execPath,
      [fallowBin, ...subcmdArgs, '--format', 'json', '--root', projectRoot],
      {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
        timeout: timeoutMs
      }
    );
    stdout = res.stdout;
  } catch (err: unknown) {
    stdout = (err as { stdout?: string | Buffer })?.stdout?.toString();
  }
  return { data: safeJsonParse<T>(stdout ?? '') ?? null };
}

export interface FallowDoctorCheck {
  readonly id?: string;
  readonly name?: string;
  readonly status?: string;
  readonly message?: string;
  readonly remediation?: { command?: string; cwd?: string; mutating?: boolean } | string;
}

export interface FallowDoctorOutput {
  readonly status?: string;
  readonly checks?: readonly FallowDoctorCheck[];
}

export function formatDoctorRemediation(
  remediation?: { command?: string; cwd?: string; mutating?: boolean } | string
): string {
  if (typeof remediation === 'string' && remediation) {
    return ` | Remediation: ${remediation}`;
  }
  if (remediation && typeof remediation === 'object' && remediation.command) {
    return ` | Remediation: ${remediation.command}`;
  }
  return '';
}

export function validateFallowDoctorResults(
  parsed: FallowDoctorOutput,
  auditor: ValidateFallowConfigAuditor
): void {
  if (parsed.status !== 'fail' && parsed.status !== 'warn') {
    return;
  }
  const checks = Array.isArray(parsed.checks) ? parsed.checks : [];
  const defectiveChecks = checks.filter((c) => c.status === 'fail' || c.status === 'warn');
  if (defectiveChecks.length === 0) {
    const severity: 'error' | 'warning' = parsed.status === 'fail' ? 'error' : 'warning';
    auditor.addViolation({
      ruleId: 'fallow-config-doctor',
      severity,
      file: '.fallowrc.json',
      line: 1,
      message: `Fallow doctor reported ${parsed.status} status. Run 'npm run auditor:fallow:doctor' to inspect.`,
      context: 'doctor'
    });
    return;
  }
  for (const check of defectiveChecks) {
    const severity: 'error' | 'warning' = check.status === 'fail' ? 'error' : 'warning';
    const remediation = formatDoctorRemediation(check.remediation);
    const checkId = check.id ?? check.name ?? 'check';
    auditor.addViolation({
      ruleId: 'fallow-config-doctor',
      severity,
      file: '.fallowrc.json',
      line: 1,
      message: `[doctor:${checkId}] ${check.message ?? 'Fallow health check failed'}${remediation}`,
      context: checkId
    });
  }
}

function repairSkippedSourceDotdir(
  d: FallowWorkspaceDiagnosticItem,
  config: FallowConfigSchema
): boolean {
  const cleanPath = d.path ? normalizePosixPath(d.path) : '.auditor';
  const baseDir = cleanPath.startsWith('!') ? cleanPath.slice(1) : cleanPath;
  const dotdir = `${baseDir}/**`;
  const patterns = Array.isArray(config.ignorePatterns) ? [...config.ignorePatterns] : [];
  let modified = false;
  const invertedDotdir = `!${dotdir}`;
  const invertedIdx = patterns.indexOf(invertedDotdir);
  if (invertedIdx !== -1) {
    patterns.splice(invertedIdx, 1);
    modified = true;
  }
  if (!patterns.includes(dotdir)) {
    patterns.push(dotdir);
    config.ignorePatterns = patterns;
    modified = true;
  }
  return modified;
}

function isSsotDeclaredRedundantEntry(
  diag: FallowWorkspaceDiagnosticItem,
  auditConfig: ReturnType<typeof getAuditConfig>
): boolean {
  if (!diag.pattern) return false;
  if (diag.kind === 'ignore-patterns-entry-redundant') {
    return collectDeclaredFallowIgnorePatterns(auditConfig).includes(
      normalizePosixPath(diag.pattern)
    );
  }
  if (diag.kind === 'ignore-dependencies-entry-redundant') {
    return collectDeclaredFallowIgnoreDependencies(auditConfig).includes(diag.pattern);
  }
  if (diag.kind === 'entry-pattern-redundant') {
    return (projectFallowConfigFromAuditConfig(auditConfig).entry ?? []).includes(diag.pattern);
  }
  return false;
}

function isIgnoredWorkspaceDiagnostic(
  diagnostic: FallowWorkspaceDiagnosticItem,
  hasPackageJson: boolean
): boolean {
  if (!diagnostic.kind) return false;
  if (ALWAYS_IGNORED_WORKSPACE_DIAGNOSTIC_SET.has(diagnostic.kind)) {
    return true;
  }
  return diagnostic.kind === NODE_MODULES_MISSING_DIAGNOSTIC_KIND && !hasPackageJson;
}

function tryAutoFixWorkspaceDiagnostic(
  diagnostic: FallowWorkspaceDiagnosticItem,
  isRedundantConfigEntry: boolean,
  config?: FallowConfigSchema
): boolean {
  if (isRedundantConfigEntry && pruneRedundantFallowConfigDiagnostic(diagnostic, config)) {
    return true;
  }
  return Boolean(
    diagnostic.kind === 'skipped-source-dotdir' &&
    config &&
    repairSkippedSourceDotdir(diagnostic, config)
  );
}

export function validateFallowWorkspaceDiagnostics(
  diagnostics: readonly FallowWorkspaceDiagnosticItem[] | undefined,
  auditor: ValidateFallowConfigAuditor,
  config?: FallowConfigSchema
): boolean {
  if (!Array.isArray(diagnostics)) return false;
  const auditConfig = getAuditConfig(auditor.projectRoot);
  const hasPackageJson = fs.existsSync(path.join(auditor.projectRoot, 'package.json'));
  const fixActive = auditor.isFixActive();
  let modified = false;
  for (const diagnostic of diagnostics) {
    if (isIgnoredWorkspaceDiagnostic(diagnostic, hasPackageJson)) continue;
    const isRedundantConfigEntry = Boolean(
      diagnostic.kind && REDUNDANT_CONFIG_DIAGNOSTIC_SET.has(diagnostic.kind)
    );

    if (isRedundantConfigEntry && isSsotDeclaredRedundantEntry(diagnostic, auditConfig)) continue;
    if (fixActive && tryAutoFixWorkspaceDiagnostic(diagnostic, isRedundantConfigEntry, config)) {
      modified = true;
      continue;
    }

    auditor.addViolation({
      ruleId: 'fallow-config-workspace-diagnostic',
      severity: 'error',
      file: diagnostic.path && diagnostic.path !== '.' ? diagnostic.path : '.fallowrc.json',
      line: 1,
      message: `Workspace diagnostic (Fallow): [${diagnostic.kind || 'diagnostic'}] ${diagnostic.message || ''}`,
      context: diagnostic.kind || 'workspace_diagnostic',
      fixable:
        isRedundantConfigEntry &&
        (Boolean(diagnostic.pattern) || IGNORE_EXPORTS_DIAGNOSTIC_SET.has(diagnostic.kind ?? ''))
    });
  }
  return modified;
}

function projectDuplicatesConfig(
  fallow?: NonNullable<ReturnType<typeof getAuditConfig>['fallow']>
): Record<string, unknown> {
  const duplicatesCfg: Record<string, unknown> = {
    near: fallow?.duplicates?.nearMiss ?? DEFAULT_FALLOW_DUPLICATES_SETTINGS.nearMiss,
    mode: fallow?.duplicates?.mode ?? DEFAULT_FALLOW_DUPLICATES_SETTINGS.mode
  };
  if (fallow?.duplicates?.minLines !== undefined) {
    duplicatesCfg['minLines'] = fallow.duplicates.minLines;
  }
  if (fallow?.duplicates?.minTokens !== undefined) {
    duplicatesCfg['minTokens'] = fallow.duplicates.minTokens;
  }
  if (fallow?.duplicates?.minOccurrences !== undefined) {
    duplicatesCfg['minOccurrences'] = fallow.duplicates.minOccurrences;
  }
  return duplicatesCfg;
}

function projectHealthConfig(
  fallow?: NonNullable<ReturnType<typeof getAuditConfig>['fallow']>
): Record<string, unknown> {
  const healthCfg: Record<string, unknown> = {
    maxCrap: fallow?.health?.maxCrap ?? 0
  };
  if (fallow?.health?.maxCyclomatic !== undefined) {
    healthCfg['maxCyclomatic'] = fallow.health.maxCyclomatic;
  }
  if (fallow?.health?.maxCognitive !== undefined) {
    healthCfg['maxCognitive'] = fallow.health.maxCognitive;
  }
  if (fallow?.health?.cyclomaticPolicy !== undefined) {
    healthCfg['cyclomaticPolicy'] = fallow.health.cyclomaticPolicy;
  }
  if (fallow?.health?.crapCoverage !== undefined) {
    healthCfg['crapCoverage'] = fallow.health.crapCoverage;
  }
  return healthCfg;
}

function projectMutationConfig(
  mutation?: NonNullable<ReturnType<typeof getAuditConfig>['fallow']>['mutation']
): Record<string, unknown> | undefined {
  if (!mutation?.enabled) return undefined;

  const mutationCfg: Record<string, unknown> = {};
  if (mutation.runner) mutationCfg['runner'] = mutation.runner;
  if (mutation.mutantsPerLine !== undefined)
    mutationCfg['mutantsPerLine'] = mutation.mutantsPerLine;
  if (mutation.functionScope !== undefined) mutationCfg['functionScope'] = mutation.functionScope;
  if (mutation.typecheck !== undefined) mutationCfg['typecheck'] = mutation.typecheck;
  if (mutation.runnerConfig) mutationCfg['runnerConfig'] = mutation.runnerConfig;
  if (mutation.minScore !== undefined) mutationCfg['minScore'] = mutation.minScore;
  if (mutation.concurrency !== undefined) mutationCfg['concurrency'] = mutation.concurrency;
  if (mutation.timeBudget) mutationCfg['timeBudget'] = mutation.timeBudget;
  if (mutation.operators) mutationCfg['operators'] = [...mutation.operators];

  return mutationCfg;
}

function projectBaselinesConfig(
  baselines?: AuditFallowBaselinesConfig
): AuditFallowBaselinesConfig | undefined {
  if (!baselines) return undefined;
  const projectedBaselines: { -readonly [K in keyof AuditFallowBaselinesConfig]?: string } = {};
  for (const key of FALLOW_BASELINE_KEYS) {
    const val = baselines[key];
    if (val) projectedBaselines[key] = val;
  }
  return Object.keys(projectedBaselines).length > 0 ? projectedBaselines : undefined;
}

export const FALLOW_LEGACY_V3_RULE_EXPANSIONS = {
  'boundary-violations': ['boundary-violation', 'boundary-coverage', 'boundary-call-violation']
} as const satisfies Record<string, readonly string[]>;

export const FALLOW_LEGACY_V3_RULE_RENAMES = {
  'absent-component-props': 'absent-component-prop',
  'added-dependencies': 'added-dependency',
  'added-suppressions': 'added-suppression',
  'circular-dependencies': 'circular-dependency',
  'constant-parameters': 'constant-parameter',
  'dev-dependencies-in-production': 'dev-dependency-in-production',
  'diverged-clone-siblings': 'diverged-clone-sibling',
  'duplicate-exports': 'duplicate-export',
  'duplicate-prop-shapes': 'duplicate-prop-shape',
  'dynamic-segment-name-conflicts': 'dynamic-segment-name-conflict',
  'empty-catalog-groups': 'empty-catalog-group',
  'feature-flags': 'feature-flag',
  'introduced-clone-groups': 'introduced-clone-group',
  'invalid-client-exports': 'invalid-client-export',
  'low-signal-tests': 'low-signal-test',
  'misconfigured-dependency-overrides': 'misconfigured-dependency-override',
  'misplaced-directives': 'misplaced-directive',
  'mixed-client-server-barrels': 'mixed-client-server-barrel',
  'namespace-escapes': 'namespace-escape',
  'package-cycles': 'package-cycle',
  'policy-violations': 'policy-violation',
  'private-type-leaks': 'private-type-leak',
  're-export-cycles': 're-export-cycle',
  'route-collisions': 'route-collision',
  'stale-suppressions': 'stale-suppression',
  'test-only-dependencies': 'test-only-dependency',
  'test-only-exports': 'test-only-export',
  'thin-wrappers': 'thin-wrapper',
  'type-only-dependencies': 'type-only-dependency',
  'unlisted-binaries': 'unlisted-binary',
  'unlisted-dependencies': 'unlisted-dependency',
  'unproduced-catch-tags': 'unproduced-catch-tag',
  'unprovided-injects': 'unprovided-inject',
  'unrendered-components': 'unrendered-component',
  'unresolved-catalog-references': 'unresolved-catalog-reference',
  'unresolved-imports': 'unresolved-import',
  'unused-catalog-entries': 'unused-catalog-entry',
  'unused-class-members': 'unused-class-member',
  'unused-component-emits': 'unused-component-emit',
  'unused-component-inputs': 'unused-component-input',
  'unused-component-outputs': 'unused-component-output',
  'unused-component-props': 'unused-component-prop',
  'unused-dependencies': 'unused-dependency',
  'unused-dependency-overrides': 'unused-dependency-override',
  'unused-dev-dependencies': 'unused-dev-dependency',
  'unused-effect-layers': 'unused-effect-layer',
  'unused-enum-members': 'unused-enum-member',
  'unused-exports': 'unused-export',
  'unused-files': 'unused-file',
  'unused-load-data-keys': 'unused-load-data-key',
  'unused-namespace-members': 'unused-namespace-member',
  'unused-optional-dependencies': 'unused-optional-dependency',
  'unused-protected-class-members': 'unused-protected-class-member',
  'unused-server-actions': 'unused-server-action',
  'unused-store-members': 'unused-store-member',
  'unused-svelte-events': 'unused-svelte-event',
  'unused-tagged-errors': 'unused-tagged-error',
  'unused-types': 'unused-type',
  'weakened-tests': 'weakened-test'
} as const satisfies Record<string, string>;

export function projectFallowConfigFromAuditConfig(
  auditConfig: ReturnType<typeof getAuditConfig>
): Partial<FallowConfigSchema> {
  const fallow = auditConfig.fallow;
  const projected: Partial<FallowConfigSchema> = {
    duplication: projectDuplicatesConfig(fallow),
    health: projectHealthConfig(fallow)
  };

  if (fallow?.entry && fallow.entry.length > 0) {
    projected.entry = [...fallow.entry];
  }

  if (fallow?.ignoreExports && fallow.ignoreExports.length > 0) {
    projected.ignoreExports = fallow.ignoreExports.map((item) => ({
      file: item.file,
      exports: [...item.exports]
    }));
  }

  const mutationCfg = projectMutationConfig(fallow?.mutation);
  if (mutationCfg) {
    projected.mutation = mutationCfg;
  }

  const baselinesCfg = projectBaselinesConfig(fallow?.baselines);
  if (baselinesCfg) {
    projected.baselines = baselinesCfg;
  }

  return projected;
}

function collectDeclaredFallowIgnoreDependencies(
  auditConfig: ReturnType<typeof getAuditConfig>
): string[] {
  const raw = [
    ...(auditConfig.fallow?.ignoreDependencies ?? []),
    ...(auditConfig.fallow?.exemptDependencies ?? [])
  ];
  return Array.from(new Set(raw));
}

function collectDeclaredFallowIgnorePatterns(
  auditConfig: ReturnType<typeof getAuditConfig>
): string[] {
  const raw = [
    ...(auditConfig.fallow?.ignoreGlobs ?? []),
    ...(auditConfig.fallow?.ignorePatterns ?? []),
    ...(auditConfig.fallow?.exemptPaths ?? [])
  ].map((p) => normalizePosixPath(p));
  return Array.from(new Set(raw));
}

function appendMissingStringEntries(
  existing: readonly string[] | undefined,
  declared: readonly string[]
): { next: string[]; changed: boolean } {
  const current = Array.isArray(existing) ? [...existing] : [];
  const existingSet = new Set(current);
  let changed = false;
  for (const item of declared) {
    if (!existingSet.has(item)) {
      current.push(item);
      existingSet.add(item);
      changed = true;
    }
  }
  return { next: current, changed };
}

const LEGACY_INJECTED_V4_STRICT_RULES = [
  'duplicate-export',
  'dynamic-segment-name-conflict',
  'high-cognitive-complexity',
  'high-crap-score',
  'high-cyclomatic-complexity',
  'long-file',
  'misconfigured-dependency-override',
  'route-collision',
  'unresolved-catalog-reference',
  'unresolved-import',
  'unused-class-member',
  'unused-enum-member'
] as const;

const LEGACY_INJECTED_V4_STRICT_RULES_SET: ReadonlySet<string> = new Set<string>(
  LEGACY_INJECTED_V4_STRICT_RULES
);

function hasLegacyInjectedV4StrictRulesBlock(
  rules: Record<string, string> | undefined
): rules is Record<string, string> {
  return Boolean(
    rules &&
    typeof rules === 'object' &&
    !Array.isArray(rules) &&
    LEGACY_INJECTED_V4_STRICT_RULES.every(
      (rule) => Object.hasOwn(rules, rule) && rules[rule] === 'error'
    )
  );
}

function pruneLegacyInjectedV4StrictRules(rules: Record<string, string> | undefined): {
  next: Record<string, string> | undefined;
  changed: boolean;
} {
  if (!hasLegacyInjectedV4StrictRulesBlock(rules)) {
    return { next: rules, changed: false };
  }
  const next = Object.create(null) as Record<string, string>;
  for (const [key, value] of Object.entries(rules)) {
    if (!LEGACY_INJECTED_V4_STRICT_RULES_SET.has(key)) {
      next[key] = value;
    }
  }
  return { next: Object.keys(next).length > 0 ? next : undefined, changed: true };
}

function resolveLegacyV3RuleTargets(key: string): readonly string[] | undefined {
  if (Object.hasOwn(FALLOW_LEGACY_V3_RULE_EXPANSIONS, key)) {
    return FALLOW_LEGACY_V3_RULE_EXPANSIONS[key as keyof typeof FALLOW_LEGACY_V3_RULE_EXPANSIONS];
  }
  if (Object.hasOwn(FALLOW_LEGACY_V3_RULE_RENAMES, key)) {
    return [FALLOW_LEGACY_V3_RULE_RENAMES[key as keyof typeof FALLOW_LEGACY_V3_RULE_RENAMES]];
  }
  return undefined;
}

function migrateLegacyV3RulesObject(existing: Record<string, string> | undefined): {
  next: Record<string, string>;
  changed: boolean;
} {
  const next = Object.create(null) as Record<string, string>;
  let changed = false;
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
    return { next, changed };
  }

  for (const [key, value] of Object.entries(existing)) {
    const v4Targets = resolveLegacyV3RuleTargets(key);
    if (v4Targets !== undefined) {
      changed = true;
      for (const target of v4Targets) {
        if (!Object.hasOwn(existing, target) && !Object.hasOwn(next, target)) {
          next[target] = value;
        }
      }
      continue;
    }
    next[key] = value;
  }

  return { next, changed };
}

function migrateOverrideLegacyV3Rules(overrides: FallowConfigSchema['overrides']): boolean {
  if (!Array.isArray(overrides)) return false;
  let changed = false;
  for (const override of overrides) {
    if (!override || typeof override !== 'object' || !override.rules) continue;
    const migratedOverride = migrateLegacyV3RulesObject(override.rules);
    if (migratedOverride.changed) {
      override.rules = migratedOverride.next;
      changed = true;
    }
  }
  return changed;
}

function reconcileFallowRules(config: FallowConfigSchema): boolean {
  let changed = false;
  const prunedStrict12 = pruneLegacyInjectedV4StrictRules(config.rules);
  const migratedRules = migrateLegacyV3RulesObject(prunedStrict12.next);
  if (prunedStrict12.changed || migratedRules.changed) {
    if (Object.keys(migratedRules.next).length > 0) {
      config.rules = migratedRules.next;
    } else {
      delete config.rules;
    }
    changed = true;
  }
  if (migrateOverrideLegacyV3Rules(config.overrides)) {
    changed = true;
  }
  return changed;
}

function applyFallowConfigFixes(
  config: FallowConfigSchema,
  projected: Partial<FallowConfigSchema>,
  auditConfig: ReturnType<typeof getAuditConfig>
): boolean {
  const patch: Record<string, unknown> = {};
  if (projected.duplication && !isFallowV3Mode(auditConfig.fallow?.duplicates?.mode)) {
    patch['duplication'] = projected.duplication;
  }
  if (projected.health) patch['health'] = projected.health;
  let pruned = reconcileFallowRules(config);
  if (projected.entry) patch['entry'] = projected.entry;
  if (projected.mutation) patch['mutation'] = projected.mutation;
  if (projected.baselines) patch['baselines'] = projected.baselines;
  if (
    projected.ignoreExports &&
    JSON.stringify(config.ignoreExports ?? []) !== JSON.stringify(projected.ignoreExports)
  ) {
    config.ignoreExports = structuredClone(projected.ignoreExports);
    pruned = true;
  }

  const declaredDeps = collectDeclaredFallowIgnoreDependencies(auditConfig);
  if (declaredDeps.length > 0) {
    const { next, changed } = appendMissingStringEntries(config.ignoreDependencies, declaredDeps);
    if (changed) {
      config.ignoreDependencies = next;
      pruned = true;
    }
  }

  const declaredPatterns = collectDeclaredFallowIgnorePatterns(auditConfig);
  if (declaredPatterns.length > 0) {
    const { next, changed } = appendMissingStringEntries(config.ignorePatterns, declaredPatterns);
    if (changed) {
      config.ignorePatterns = next;
      pruned = true;
    }
  }
  if ('typeAware' in config) {
    delete (config as Record<string, unknown>)['typeAware'];
    pruned = true;
  }
  if (!projected.mutation && 'mutation' in config) {
    delete (config as Record<string, unknown>)['mutation'];
    pruned = true;
  }
  if (!projected.baselines && 'baselines' in config) {
    delete config.baselines;
    pruned = true;
  }
  if ('architecture' in config) {
    delete (config as Record<string, unknown>)['architecture'];
    pruned = true;
  }
  if ('minimumVersion' in config) {
    delete (config as Record<string, unknown>)['minimumVersion'];
    pruned = true;
  }
  if ('duplicates' in config && !isFallowV3Mode(auditConfig.fallow?.duplicates?.mode)) {
    delete (config as Record<string, unknown>)['duplicates'];
    pruned = true;
  }

  const merged = mergeSatelliteConfigProjection(config as Record<string, unknown>, patch);
  return merged || pruned;
}

function validateUndeclaredTypeAware(
  config: FallowConfigSchema,
  auditor: ValidateFallowConfigAuditor
): void {
  if (config.typeAware !== undefined) {
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message:
        'Prohibited typeAware in .fallowrc.json. Fallow semantic graph type-aware analysis is governed exclusively by .auditor/audit.config.ts (fallow.typeAware, applied only in speed=full to keep daily audits fast). Remove typeAware from .fallowrc.json.',
      context: 'typeAware',
      fixable: true
    });
  }
}

const FALLOW_V3_MODE_RENAMES = {
  mild: 'exact',
  semantic: 'loose'
} as const;

type FallowV3Mode = keyof typeof FALLOW_V3_MODE_RENAMES;

function isFallowV3Mode(mode: unknown): mode is FallowV3Mode {
  return typeof mode === 'string' && Object.hasOwn(FALLOW_V3_MODE_RENAMES, mode);
}

function validateLegacyAuditConfigMode(
  auditConfig: ReturnType<typeof getAuditConfig>,
  auditor: ValidateFallowConfigAuditor
): void {
  const configuredMode: unknown = auditConfig.fallow?.duplicates?.mode;
  if (isFallowV3Mode(configuredMode)) {
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.auditor/audit.config.ts',
      line: 1,
      message: `Legacy Fallow v3 fallow.duplicates.mode '${configuredMode}' detected in .auditor/audit.config.ts. Update it to Fallow v4 mode '${FALLOW_V3_MODE_RENAMES[configuredMode]}'.`,
      context: 'fallow.duplicates.mode',
      fixable: false
    });
  }
}

function validateLegacyFallowV3Duplication(
  config: FallowConfigSchema,
  auditConfig: ReturnType<typeof getAuditConfig>,
  auditor: ValidateFallowConfigAuditor
): void {
  const canAutoFix = !isFallowV3Mode(auditConfig.fallow?.duplicates?.mode);
  if ('duplicates' in config && config.duplicates !== undefined) {
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message:
        "Legacy Fallow v3 key 'duplicates' detected in .fallowrc.json. Migrate to Fallow v4 ('duplication' with mode 'exact'/'loose') via 'npm run auditor:fix' or 'node node_modules/fallow/bin/fallow migrate v4 --write'.",
      context: 'duplicates',
      fixable: canAutoFix
    });
  }
  const mode = config.duplication?.mode;
  if (isFallowV3Mode(mode)) {
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: `Legacy Fallow v3 duplication.mode '${mode}' detected in .fallowrc.json. Migrate to Fallow v4 mode '${FALLOW_V3_MODE_RENAMES[mode]}' via 'npm run auditor:fix' or 'node node_modules/fallow/bin/fallow migrate v4 --write'.`,
      context: 'duplication.mode',
      fixable: canAutoFix
    });
  }
}

function validateUndeclaredDuplication(
  config: FallowConfigSchema,
  projected: Partial<FallowConfigSchema>,
  auditConfig: ReturnType<typeof getAuditConfig>,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!config.duplication) return;

  const canAutoFix = !isFallowV3Mode(auditConfig.fallow?.duplicates?.mode);
  const dupDiffs = deepCompareSatelliteConfig({
    ssotProjection: projected.duplication,
    actualConfig: config.duplication,
    pathPrefix: 'duplication'
  });
  for (const diff of dupDiffs) {
    if (diff.path === 'duplication.mode' && isFallowV3Mode(config.duplication.mode)) {
      continue;
    }
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: diff.message,
      context: diff.path,
      fixable: canAutoFix
    });
  }
}

function validateLegacyV3RuleKeys(
  rules: Record<string, string> | undefined,
  contextPrefix: string,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!rules || typeof rules !== 'object') return;
  for (const key of Object.keys(rules)) {
    const v4Targets = resolveLegacyV3RuleTargets(key);
    if (v4Targets === undefined) continue;
    const formattedTargets = v4Targets.map((t) => `'${t}'`).join(', ');
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: `Legacy Fallow v3 plural rule '${key}' detected in ${contextPrefix}. Migrate it to Fallow v4 ${formattedTargets} (or remove if already configured). Run 'npm run auditor:fix' to synchronize.`,
      context: `${contextPrefix}.${key}`,
      fixable: true
    });
  }
}

function validateObsoleteFallowRules(
  config: FallowConfigSchema,
  auditor: ValidateFallowConfigAuditor
): void {
  if (hasLegacyInjectedV4StrictRulesBlock(config.rules)) {
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message:
        "Obsolete 12-rule Fallow v4 strict block injected by @francogp/auditor v10.26-v10.27.8 detected in .fallowrc.json. Run 'npm run auditor:fix' to prune it cleanly.",
      context: 'rules',
      fixable: true
    });
  }
  validateLegacyV3RuleKeys(config.rules, 'rules', auditor);
  if (Array.isArray(config.overrides)) {
    for (let i = 0; i < config.overrides.length; i++) {
      validateLegacyV3RuleKeys(config.overrides[i]?.rules, `overrides[${i}].rules`, auditor);
    }
  }
}

function validateUndeclaredHealth(
  config: FallowConfigSchema,
  projected: Partial<FallowConfigSchema>,
  auditConfig: ReturnType<typeof getAuditConfig>,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!config.health) return;

  const allowedHealthKeys = new Set<string>();
  if (
    config.health.cyclomaticPolicy &&
    VALID_CYCLOMATIC_POLICIES.has(config.health.cyclomaticPolicy) &&
    auditConfig.fallow?.health?.cyclomaticPolicy === undefined
  ) {
    allowedHealthKeys.add('cyclomaticPolicy');
  }
  if (
    config.health.crapCoverage &&
    VALID_CRAP_COVERAGE_MODES.has(config.health.crapCoverage) &&
    auditConfig.fallow?.health?.crapCoverage === undefined
  ) {
    allowedHealthKeys.add('crapCoverage');
  }

  const healthDiffs = deepCompareSatelliteConfig({
    ssotProjection: projected.health,
    actualConfig: config.health,
    allowedExtraKeys: allowedHealthKeys,
    pathPrefix: 'health'
  });
  for (const diff of healthDiffs) {
    auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: diff.message,
      context: diff.path,
      fixable: true
    });
  }
}

function validateUndeclaredIgnorePatterns(
  config: FallowConfigSchema,
  auditConfig: ReturnType<typeof getAuditConfig>,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!Array.isArray(config.ignorePatterns)) return;

  const testGlobs = (auditConfig.paths?.testRoots ?? []).map((t) => `${normalizePosixPath(t)}/**`);
  const effectiveGlobs = getEffectiveIgnoreGlobs(auditor.projectRoot, {
    extraGlobs: testGlobs
  });
  const allowedGlobs = new Set<string>([
    ...getAllowedSatellitePathExcludes(auditConfig, auditor.projectRoot),
    ...(auditConfig.fallow?.ignoreGlobs ?? []).map((p) => normalizePosixPath(p)),
    ...(auditConfig.fallow?.ignorePatterns ?? []).map((p) => normalizePosixPath(p)),
    ...(auditConfig.fallow?.exemptPaths ?? []).map((p) => normalizePosixPath(p))
  ]);

  validateSatelliteUndeclaredEntries(
    config.ignorePatterns,
    allowedGlobs,
    effectiveGlobs,
    (pattern, index) => {
      auditor.addViolation({
        ruleId: 'fallow-undeclared-config-entry',
        severity: 'error',
        file: '.fallowrc.json',
        line: index + 1,
        message: `Undeclared ignore pattern '${pattern}' in .fallowrc.json. To legitimize this exemption, declare it in .auditor/audit.config.ts under 'fallow.ignoreGlobs' or 'paths.ignoreGlobs', or remove it from .fallowrc.json.`,
        context: pattern,
        fixable: false
      });
    }
  );
}

function validateUndeclaredIgnoreDependencies(
  config: FallowConfigSchema,
  auditConfig: ReturnType<typeof getAuditConfig>,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!Array.isArray(config.ignoreDependencies)) return;

  const allowedDeps = new Set<string>([
    ...(auditConfig.fallow?.ignoreDependencies ?? []),
    ...(auditConfig.fallow?.exemptDependencies ?? [])
  ]);

  for (let i = 0; i < config.ignoreDependencies.length; i++) {
    const dep = config.ignoreDependencies[i]!;
    if (!allowedDeps.has(dep)) {
      auditor.addViolation({
        ruleId: 'fallow-undeclared-config-entry',
        severity: 'error',
        file: '.fallowrc.json',
        line: i + 1,
        message: `Undeclared dependency exemption '${dep}' in .fallowrc.json. To legitimize this exemption, declare it in .auditor/audit.config.ts under 'fallow.ignoreDependencies', or remove it from .fallowrc.json.`,
        context: dep,
        fixable: false
      });
    }
  }
}

const FALLOW_UNDECLARED_SECTION_KEYS = ['architecture', 'baselines', 'mutation'] as const;
type FallowUndeclaredSectionKey = (typeof FALLOW_UNDECLARED_SECTION_KEYS)[number];
type FallowSectionValue = FallowConfigSchema[FallowUndeclaredSectionKey];

interface ValidateUndeclaredSectionParams {
  readonly pathPrefix: FallowUndeclaredSectionKey;
  readonly actualConfig: FallowSectionValue;
  readonly ssotProjection: FallowSectionValue;
  readonly auditor: ValidateFallowConfigAuditor;
}

function validateUndeclaredConfigSection(params: ValidateUndeclaredSectionParams): void {
  if (!params.actualConfig) return;

  const diffs = deepCompareSatelliteConfig({
    ssotProjection: params.ssotProjection ?? {},
    actualConfig: params.actualConfig,
    pathPrefix: params.pathPrefix
  });
  for (const diff of diffs) {
    params.auditor.addViolation({
      ruleId: 'fallow-undeclared-config-entry',
      severity: 'error',
      file: '.fallowrc.json',
      line: 1,
      message: diff.message,
      context: diff.path,
      fixable: true
    });
  }
}

function validateUndeclaredMinimumVersion(
  config: FallowConfigSchema,
  auditor: ValidateFallowConfigAuditor
): void {
  if (config.minimumVersion === undefined) return;
  auditor.addViolation({
    ruleId: 'fallow-undeclared-config-entry',
    severity: 'error',
    file: '.fallowrc.json',
    line: 1,
    message:
      'Redundant minimumVersion in .fallowrc.json. Fallow version is governed by @francogp/auditor dependencies. Remove minimumVersion from .fallowrc.json.',
    context: 'minimumVersion',
    fixable: true
  });
}

function validateUndeclaredEntry(
  config: FallowConfigSchema,
  projected: Partial<FallowConfigSchema>,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!projected.entry) return;
  if (JSON.stringify(config.entry ?? []) === JSON.stringify(projected.entry)) return;
  auditor.addViolation({
    ruleId: 'fallow-undeclared-config-entry',
    severity: 'error',
    file: '.fallowrc.json',
    line: 1,
    message: `Divergent entry points in .fallowrc.json vs .auditor/audit.config.ts (fallow.entry). Run 'npm run auditor:fix' to synchronize.`,
    context: 'entry',
    fixable: true
  });
}

function validateUndeclaredIgnoreExports(
  config: FallowConfigSchema,
  projected: Partial<FallowConfigSchema>,
  auditor: ValidateFallowConfigAuditor
): void {
  if (!projected.ignoreExports) return;
  if (JSON.stringify(config.ignoreExports ?? []) === JSON.stringify(projected.ignoreExports))
    return;
  auditor.addViolation({
    ruleId: 'fallow-undeclared-config-entry',
    severity: 'error',
    file: '.fallowrc.json',
    line: 1,
    message: `Divergent ignoreExports in .fallowrc.json vs .auditor/audit.config.ts (fallow.ignoreExports). Run 'npm run auditor:fix' to synchronize.`,
    context: 'ignoreExports',
    fixable: true
  });
}

function validateMissingDeclaredEntries(params: {
  actual: readonly string[] | undefined;
  declared: readonly string[];
  ssotField: string;
  auditor: ValidateFallowConfigAuditor;
}): void {
  if (params.declared.length === 0) return;
  const actualSet = new Set(params.actual ?? []);
  const missing = params.declared.filter((item) => !actualSet.has(item));
  if (missing.length === 0) return;
  params.auditor.addViolation({
    ruleId: 'fallow-undeclared-config-entry',
    severity: 'error',
    file: '.fallowrc.json',
    line: 1,
    message: `Missing declared ${params.ssotField} [${missing.join(', ')}] in .fallowrc.json. Run 'npm run auditor:fix' to synchronize from .auditor/audit.config.ts.`,
    context: params.ssotField,
    fixable: true
  });
}

export function validateUndeclaredFallowEntries(
  config: FallowConfigSchema,
  auditor: ValidateFallowConfigAuditor
): boolean {
  const auditConfig = getAuditConfig(auditor.projectRoot);
  const projected = projectFallowConfigFromAuditConfig(auditConfig);
  let modified = false;

  validateLegacyAuditConfigMode(auditConfig, auditor);

  if (auditor.isFixActive()) {
    modified = applyFallowConfigFixes(config, projected, auditConfig);
  } else {
    validateUndeclaredTypeAware(config, auditor);
    validateLegacyFallowV3Duplication(config, auditConfig, auditor);
    validateUndeclaredDuplication(config, projected, auditConfig, auditor);
    validateUndeclaredHealth(config, projected, auditConfig, auditor);
    validateObsoleteFallowRules(config, auditor);
    for (const section of FALLOW_UNDECLARED_SECTION_KEYS) {
      validateUndeclaredConfigSection({
        pathPrefix: section,
        actualConfig: config[section],
        ssotProjection: projected[section],
        auditor
      });
    }
    validateUndeclaredMinimumVersion(config, auditor);
    validateUndeclaredEntry(config, projected, auditor);
    validateUndeclaredIgnoreExports(config, projected, auditor);
    validateMissingDeclaredEntries({
      actual: config.ignoreDependencies,
      declared: collectDeclaredFallowIgnoreDependencies(auditConfig),
      ssotField: 'fallow.ignoreDependencies',
      auditor
    });
    validateMissingDeclaredEntries({
      actual: config.ignorePatterns,
      declared: collectDeclaredFallowIgnorePatterns(auditConfig),
      ssotField: 'fallow.ignorePatterns',
      auditor
    });
  }

  validateUndeclaredIgnorePatterns(config, auditConfig, auditor);
  validateUndeclaredIgnoreDependencies(config, auditConfig, auditor);

  return modified;
}

export interface ValidateFallowConfigOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}

export const FALLOW_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<FallowConfigRuleId> = {
  id: 'fallow-config',
  file: '.fallowrc.json',
  description: 'Fallow configuration and exports control',
  ruleId: 'fallow-config-missing',
  generateDefaultContent: () => createDefaultFallowConfigContent()
};

const syncProjectedFallowConfigFixer: AnyRuleFixerFn = ({ projectRoot }): void => {
  const configPath = path.resolve(projectRoot, '.fallowrc.json');
  const parsed = safeJsonParse<FallowConfigSchema>(safeReadFileSync(configPath) ?? '');
  if (!parsed) return;
  const auditConfig = getAuditConfig(projectRoot);
  const projected = projectFallowConfigFromAuditConfig(auditConfig);
  if (applyFallowConfigFixes(parsed, projected, auditConfig)) {
    fs.writeFileSync(configPath, JSON.stringify(parsed, null, 2) + '\n', 'utf-8');
  }
};

const FALLOW_CONFIG_FIXERS: Partial<Record<FallowConfigRuleId, AnyRuleFixerFn>> = {
  'fallow-config-workspace-diagnostic': syncProjectedFallowConfigFixer,
  'fallow-undeclared-config-entry': syncProjectedFallowConfigFixer
};

export class ValidateFallowConfigAuditor extends BaseAuditor<FallowConfigRuleId> {
  public static readonly cachePaths = ['.fallow'] as const;

  public constructor(options: ValidateFallowConfigOptions = {}) {
    const projectRoot = options.projectRoot ?? process.cwd();
    const configPath = options.configFile
      ? path.resolve(projectRoot, options.configFile)
      : path.resolve(projectRoot, '.fallowrc.json');

    const relConfig = toPosixRelative(projectRoot, configPath) || '.fallowrc.json';
    const configRequirement: AuditorConfigFileRequirement<FallowConfigRuleId> = {
      ...FALLOW_CONFIG_REQUIREMENT,
      file: relConfig,
      candidateFiles: [relConfig]
    };

    super({
      ruleFixers: FALLOW_CONFIG_FIXERS,
      usesThirdPartyTool: true,
      requiredPermissions: ['--allow-child-process'],
      thirdPartyToolPolicy: {
        toolName: 'Fallow',
        fallbackBehavior: 'violation',
        fallbackRuleId: 'fallow-config-workspace-diagnostic',
        explainSatelliteConfig: SATELLITE_CONFIG_EXPLANATIONS.fallow
      },
      ruleCapabilities: {
        ...createRuleCapabilities(
          FALLOW_CONFIG_RULES.filter((r) => r !== 'fallow-config-doctor'),
          {
            speed: 'light',
            phase: 'setup',
            md: false,
            ast: false,
            changedOnly: false,
            critical: false
          }
        ),
        'fallow-config-doctor': {
          speed: 'full',
          phase: 'setup',
          md: false,
          ast: false,
          changedOnly: false,
          critical: false
        }
      },
      configFiles: [configRequirement],
      cachePaths: ValidateFallowConfigAuditor.cachePaths,
      id: 'validate_fallow_config',
      name: 'Fallow Configuration & Exports Hygiene Validator',
      description: 'Validates .fallowrc.json integrity and ignoreExports',
      family: 'architecture',
      ruleIds: FALLOW_CONFIG_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(FALLOW_CONFIG_RULES, 'setup'),
      packageName: 'Fallow',
      configKey: 'fallow.enabled',
      defaultConfig: {
        enabled: true,
        health: {
          maxCognitive: DEFAULT_FALLOW_HEALTH_MAX_COGNITIVE,
          maxCyclomatic: DEFAULT_FALLOW_HEALTH_MAX_CYCLOMATIC,
          cyclomaticPolicy: 'standard'
        },
        enforceTargets: true,
        maxTargetPriority: 'high',
        typeAware: false,
        showCascade: true,
        duplicates: {
          enabled: true,
          ...DEFAULT_FALLOW_DUPLICATES_SETTINGS
        },
        similarCode: {
          enabled: true,
          threshold: DEFAULT_SIMILAR_CODE_THRESHOLD,
          ignoreSameFile: true,
          minLines: 3
        },
        flags: {
          enabled: true,
          trackRetirement: true
        },
        coverage: {
          enabled: true
        },
        security: {
          enabled: true
        },
        viz: {
          enabled: true,
          outputPath: 'scratch/fallow_map.html'
        }
      },
      criticalConfig: {},
      icon: '🌾',
      ruleDescriptions: {
        'fallow-config-missing': 'Missing .fallowrc.json file',
        'fallow-config-syntax': 'Invalid JSON in .fallowrc.json',
        'fallow-banned-entry-glob': 'Banned glob in entry',
        'fallow-stale-file': 'Non-existent file in config',
        'fallow-stale-export': 'Non-existent export in config',
        'fallow-empty-export-list': 'Empty entry in ignoreExports',
        'fallow-duplicate-entry': 'Duplicate entry or export',
        'fallow-config-workspace-diagnostic': 'Workspace diagnostic',
        'fallow-undeclared-config-entry': 'Undeclared entry in config',
        'fallow-config-doctor': 'Health and cache integrity'
      },
      ruleRemediations: {
        'fallow-config-missing':
          '📖 REMEDIATION GUIDE: fallow-config-missing\n' +
          '1. Root Cause: The .fallowrc.json configuration file does not exist in the project root. Fallow requires this file to map canonical entry points and exceptions.\n' +
          '2. Diagnosis: Check if the .fallowrc.json file exists in the repository root directory.\n' +
          '3. Canonical Solution: Run npm run auditor:fix or auditor fix to generate the default configuration automatically.\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-config-syntax':
          '📖 REMEDIATION GUIDE: fallow-config-syntax\n' +
          '1. Root Cause: The .fallowrc.json file contains a JSON syntax error (trailing commas, unclosed quotes, or invalid tokens).\n' +
          '2. Diagnosis: Inspect the JSON parser error message to locate the defective line.\n' +
          '3. Canonical Solution: Open .fallowrc.json and correct the syntax error using a JSON linter or code formatter.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Format .fallowrc.json with a valid JSON schema.',
        'fallow-banned-entry-glob':
          '📖 REMEDIATION GUIDE: fallow-banned-entry-glob\n' +
          '1. Root Cause: A banned entry pattern was declared in .fallowrc.json (such as wildcard components or views). This masks dead components.\n' +
          '2. Diagnosis: Inspect the entry array in .fallowrc.json for broad component globs.\n' +
          '3. Canonical Solution: Run npm run auditor:fix to purge banned globs and retain only genuine root entry points (e.g. src/main.ts, src/index.ts).\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-stale-file':
          '📖 REMEDIATION GUIDE: fallow-stale-file\n' +
          '1. Root Cause: An entry in ignoreExports references a file that has been deleted, moved, or renamed on disk.\n' +
          '2. Diagnosis: The warning message specifies the file path that is missing from the filesystem.\n' +
          '3. Canonical Solution: Run npm run auditor:fix or auditor fix to automatically remove obsolete entries from .fallowrc.json.\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-stale-export':
          '📖 REMEDIATION GUIDE: fallow-stale-export\n' +
          '1. Root Cause: A symbol declared in the exports array of an ignoreExports entry is no longer exported in the source file.\n' +
          '2. Diagnosis: Check the source file to verify that the symbol was renamed or deleted.\n' +
          '3. Canonical Solution: Run npm run auditor:fix to synchronize and purge obsolete symbol names.\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-empty-export-list':
          '📖 REMEDIATION GUIDE: fallow-empty-export-list\n' +
          '1. Root Cause: A file entry in ignoreExports has an empty exports array (exports: []).\n' +
          '2. Diagnosis: Review entries in .fallowrc.json where no symbols are declared.\n' +
          '3. Canonical Solution: Run npm run auditor:fix to remove the redundant entry.\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-duplicate-entry':
          '📖 REMEDIATION GUIDE: fallow-duplicate-entry\n' +
          '1. Root Cause: The same file or symbol is repeated more than once within .fallowrc.json.\n' +
          '2. Diagnosis: The message indicates the duplicate entry.\n' +
          '3. Canonical Solution: Run npm run auditor:fix to deduplicate entries and symbols automatically.\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-config-workspace-diagnostic':
          '📖 REMEDIATION GUIDE: fallow-config-workspace-diagnostic\n' +
          '1. Root Cause: The Fallow engine emitted a workspace-level diagnostic, redundant config entry warning, or boundary configuration warning.\n' +
          '2. Diagnosis: Inspect the diagnostic message emitted by the Fallow engine in the report.\n' +
          '3. Canonical Solution: Run npm run auditor:fix to automatically prune redundant config entries (entry-pattern-redundant, ignore-dependencies-entry-redundant, ignore-patterns-entry-redundant, ignore-exports-name-unmatched), or adjust package/boundary settings in .fallowrc.json.\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fix',
        'fallow-undeclared-config-entry':
          '📖 REMEDIATION GUIDE: fallow-undeclared-config-entry\n' +
          '1. Root Cause: .fallowrc.json declares ignorePatterns or ignoreDependencies that are not authorized in .auditor/audit.config.ts (SSoT violation).\n' +
          '2. Diagnosis: Inspect the diagnostic message to identify the undeclared pattern or dependency.\n' +
          '3. Canonical Solution: If the exemption is genuine, declare it in .auditor/audit.config.ts (under fallow.ignoreGlobs, paths.ignoreGlobs, or fallow.ignoreDependencies). Otherwise, remove it from .fallowrc.json.\n' +
          '4. Example / Auto-fix command:\n' +
          "   Declare in .auditor/audit.config.ts: fallow: { ignoreGlobs: ['path/**'] }",
        'fallow-config-doctor':
          '📖 REMEDIATION GUIDE: fallow-config-doctor\n' +
          '1. Root Cause: Fallow doctor preflight check detected health, cache, or configuration issues.\n' +
          '2. Diagnosis: Run npm run auditor:fallow:doctor to view detailed diagnostic output.\n' +
          '3. Canonical Solution: Follow the recommended remediation commands emitted by fallow doctor (e.g. "fallow dead-code --quiet" to refresh cache).\n' +
          '4. Example / Auto-fix command:\n' +
          '   npm run auditor:fallow:doctor'
      },
      coverage: {
        include: ['.fallowrc.json']
      },
      projectRoot
    });
  }

  public override async runAudit(): Promise<void> {
    if (this.isSuiteGatingDisabled('Fallow config validation disabled in config')) {
      return;
    }

    ensureMandatoryDirectoriesExist(this.projectRoot);
    const requirement = this.configFiles[0] ?? FALLOW_CONFIG_REQUIREMENT;
    const ensured = await this.runSubAuditor('fallow-config-missing', async () => {
      return await this.ensureConfigFile(requirement);
    });
    if (!ensured) return;

    const resolvedPath = ensured.resolvedPath;
    const config = this.runSubAuditorSync('fallow-config-syntax', () => {
      return loadFallowConfig(resolvedPath, this);
    });
    if (!config) return;

    const validConfig: FallowConfigSchema = config;
    this.recordScanned('.fallowrc.json');
    let modified = false;

    this.runSubAuditorSync('fallow-banned-entry-glob', () => {
      const bannedGlobs = getBannedEntryGlobs(this.projectRoot);
      if (validateFallowEntries(validConfig, bannedGlobs, this)) {
        modified = true;
      }
    });

    this.runSubAuditorSync('fallow-undeclared-config-entry', () => {
      if (validateUndeclaredFallowEntries(validConfig, this)) {
        modified = true;
      }
    });

    if (!Array.isArray(validConfig.ignoreExports) || validConfig.ignoreExports.length === 0) {
      this.markRuleNotApplicable('fallow-duplicate-entry', 'No ignoreExports in .fallowrc.json');
      this.markRuleNotApplicable('fallow-empty-export-list', 'No ignoreExports in .fallowrc.json');
      this.markRuleNotApplicable('fallow-stale-file', 'No ignoreExports in .fallowrc.json');
      this.markRuleNotApplicable('fallow-stale-export', 'No ignoreExports in .fallowrc.json');
    } else {
      const {
        fileCount,
        exportCount,
        modified: ignoreModified
      } = validateFallowIgnoreExports(validConfig, this.projectRoot, this);
      if (ignoreModified) modified = true;

      this.context.setMetric('Files in ignoreExports', fileCount);
      this.context.setMetric('Validated Exports', exportCount);
    }

    if (modified && this.isFixActive()) {
      fs.writeFileSync(resolvedPath, JSON.stringify(validConfig, null, 2) + '\n', 'utf-8');
    }

    this.runSubAuditorSync('fallow-config-workspace-diagnostic', () => {
      tryCatchSync(() => {
        const hasPackageJson = fs.existsSync(path.join(this.projectRoot, 'package.json'));
        const subcmdArgs = hasPackageJson
          ? (['dead-code', '--no-type-aware', '--report-only'] as const)
          : (['list', '--workspaces', '--no-type-aware'] as const);
        const result = executeFallowJsonCommand<{
          workspace_diagnostics?: FallowWorkspaceDiagnosticItem[];
        }>(this.projectRoot, subcmdArgs);
        if (result.data?.workspace_diagnostics) {
          const diagModified = validateFallowWorkspaceDiagnostics(
            result.data.workspace_diagnostics,
            this,
            validConfig
          );
          if (diagModified && this.isFixActive()) {
            fs.writeFileSync(resolvedPath, JSON.stringify(validConfig, null, 2) + '\n', 'utf-8');
          }
        }
      });
    });

    this.runSubAuditorSync('fallow-config-doctor', () => {
      if (!this.isRuleActiveForCurrentRun('fallow-config-doctor')) {
        this.markRuleNotApplicable('fallow-config-doctor', 'Requires full speed mode');
        return;
      }
      tryCatchSync(() => {
        const result = executeFallowJsonCommand<FallowDoctorOutput>(this.projectRoot, ['doctor']);

        if (result.skipped === 'env') {
          this.markRuleNotApplicable('fallow-config-doctor', 'Fallow binary verification skipped');
          return;
        }
        if (result.skipped === 'binary_not_found') {
          this.markRuleNotApplicable('fallow-config-doctor', 'Fallow binary not found');
          return;
        }

        if (result.data?.status) {
          validateFallowDoctorResults(result.data, this);
        }
      });
    });
  }
}

// ─── CLI Entrypoint ─────────────────────────────────────────────────────────
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateFallowConfigAuditor());
