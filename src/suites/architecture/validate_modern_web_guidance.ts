/**
 * src/suites/architecture/validate_modern_web_guidance.ts
 *
 * MODERN WEB LEGACY-PATTERN AUDITOR (Node.js 26+ Native)
 * Discovers the IDE-installed modern-web-guidance plugin, verifies version & CLI
 * compatibility in phase=setup, and runs legacy-scan filtered dynamically to
 * Baseline Widely available rules.
 */

import * as childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
  NODE_PERMISSION_WARNING_FLAGS,
  resolveNodeModuleBin
} from '../../cli/cliUtils.ts';
import { getAuditConfig, type AuditEngineConfig } from '../../core/auditConfig.ts';
import { DEFAULT_MODERN_WEB_GUIDANCE_CONFIG } from '../../core/auditConfigDefaults.ts';
import type { AuditModernWebGuidanceConfig } from '../../core/auditConfigTypes.ts';
import { BaseAuditor, createRuleCapabilities, isPathIgnored } from '../../core/auditorBase.ts';
import { isProductionEnvironment } from '../../core/auditorEnvironment.ts';
import { runNpmCommandSync } from '../../core/npmCommandUtils.ts';
import { isPathExempt } from '../../core/reportUtils.ts';
import { toPosixRelative } from '../../core/safePath.ts';
import { safeJsonParse, safeReadFileSync, tryOrNull } from '../../core/safeUtils.ts';

export const MIN_MODERN_WEB_GUIDANCE_VERSION = '1.0.4';

export const MODERN_WEB_GUIDANCE_RULES = [
  'modern-web-guidance-setup-check',
  'modern-web-legacy-pattern'
] as const;

export type ModernWebGuidanceRuleId = (typeof MODERN_WEB_GUIDANCE_RULES)[number];
export const BASELINE_MATURITIES = ['widely', 'newly', 'limited'] as const;
export type BaselineMaturity = (typeof BASELINE_MATURITIES)[number];
export const CLI_RUNNER_KINDS = ['node-script', 'global-bin', 'npm-exec'] as const;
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

interface LegacyScanVerifierRubric {
  readonly keepWhen?: readonly string[];
  readonly dropWhen?: readonly string[];
}

interface LegacyScanFindingItem {
  readonly file?: string;
  readonly line?: number;
  readonly message?: string;
  readonly lineContent?: string;
}

interface LegacyScanRuleEntry {
  readonly ruleId?: string;
  readonly summary?: string;
  readonly verifierRubric?: LegacyScanVerifierRubric;
  readonly findings?: readonly LegacyScanFindingItem[];
}

interface LegacyScanGuideEntry {
  readonly guideId?: string;
  readonly count?: number;
  readonly rules?: readonly LegacyScanRuleEntry[];
}

interface LegacyScanOutput {
  readonly totalFindings?: number;
  readonly scannedFileCount?: number;
  readonly truncated?: boolean;
  readonly guides?: readonly LegacyScanGuideEntry[];
}

interface FlattenedLegacyFinding {
  readonly ruleId: string;
  readonly guideId: string;
  readonly file: string;
  readonly line?: number;
  readonly message?: string;
  readonly keepWhen?: readonly string[];
  readonly dropWhen?: readonly string[];
}

interface GuideIndexEntry {
  readonly id?: string;
  readonly category?: string;
}

interface ResolvedCliRunner {
  readonly kind: CliRunnerKind;
  readonly binPath: string;
  readonly packageRoot: string | null;
  readonly version: string | null;
}

interface ReadinessEvaluation {
  readonly ready: boolean;
  readonly notApplicableReason?: string;
  readonly setupWarning?: string;
  readonly runner?: ResolvedCliRunner;
}

const SUBPROCESS_TIMEOUT_MS = 30_000;
const NPM_EXEC_TIMEOUT_MS = 90_000;
const PATH_PROBE_TIMEOUT_MS = 5_000;
const FALLBACK_MATURITY: BaselineMaturity = 'newly';

function compareSemverTuples(a: string, b: string): number {
  const parse = (v: string): readonly number[] =>
    v
      .replace(/^v/i, '')
      .split('-')[0]!
      .split('.')
      .map((part) => Number.parseInt(part, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da !== db) return da - db;
  }
  return 0;
}

function readPluginVersion(candidateRoot: string): string | null {
  for (const rel of ['plugin.json', '.claude-plugin/plugin.json']) {
    const raw = safeReadFileSync(path.join(candidateRoot, rel));
    if (!raw) continue;
    const parsed = safeJsonParse<{ version?: unknown }>(raw);
    if (typeof parsed?.version === 'string' && parsed.version.trim().length > 0) {
      return parsed.version.trim();
    }
  }
  const versionTxt =
    safeReadFileSync(path.join(candidateRoot, 'skill-version.txt')) ??
    safeReadFileSync(path.join(candidateRoot, 'skills/modern-web-guidance/skill-version.txt'));
  return versionTxt && versionTxt.trim().length > 0 ? versionTxt.trim() : null;
}

function findSkillMdInRoot(candidateRoot: string): string | null {
  for (const rel of ['skills/modern-web-guidance/SKILL.md', 'SKILL.md']) {
    const full = path.join(candidateRoot, rel);
    if (fs.existsSync(full)) return full;
  }
  return null;
}

function findBundledCliInRoot(candidateRoot: string): {
  cli: string | null;
  pkgRoot: string | null;
} {
  for (const rel of ['skills/modern-web-guidance/modern-web.mjs', 'modern-web.mjs']) {
    const full = path.join(candidateRoot, rel);
    if (fs.existsSync(full)) {
      return { cli: full, pkgRoot: path.dirname(full) };
    }
  }
  return { cli: null, pkgRoot: null };
}

/**
 * Discovers the official modern-web-guidance plugin across IDE homes and project-local skill directories.
 */
export function discoverModernWebGuidancePlugin(
  projectRoot: string,
  homeDir = os.homedir(),
  extraPluginRoots: readonly string[] = []
): DiscoveredModernWebPlugin | null {
  const candidates = [
    ...extraPluginRoots,
    path.join(homeDir, '.gemini', 'config', 'plugins', 'modern-web-guidance-plugin'),
    path.join(homeDir, '.codex', 'plugins', 'modern-web-guidance-plugin'),
    path.join(homeDir, '.codex', 'skills', 'modern-web-guidance'),
    path.join(homeDir, '.claude', 'plugins', 'modern-web-guidance-plugin'),
    path.join(homeDir, '.claude', 'skills', 'modern-web-guidance'),
    path.join(homeDir, '.cursor', 'plugins', 'modern-web-guidance-plugin'),
    path.join(homeDir, '.cursor', 'skills', 'modern-web-guidance'),
    path.join(projectRoot, '.agents', 'skills', 'modern-web-guidance'),
    path.join(projectRoot, '.gemini', 'skills', 'modern-web-guidance'),
    path.join(projectRoot, '.claude', 'skills', 'modern-web-guidance'),
    path.join(projectRoot, '.codex', 'skills', 'modern-web-guidance')
  ];

  for (const root of candidates) {
    const skillMdPath = findSkillMdInRoot(root);
    if (!skillMdPath) continue;
    const { cli, pkgRoot } = findBundledCliInRoot(root);
    return {
      pluginRoot: root,
      skillMdPath,
      version: readPluginVersion(root),
      bundledCliPath: cli,
      packageRoot: pkgRoot
    };
  }
  return null;
}

export function parseBaselineMaturityFromMarkdown(markdown: string): BaselineMaturity {
  if (/Browser support for [^:]+:\s*.*Limited availability/i.test(markdown)) {
    return 'limited';
  }
  if (/Baseline status for [^:]+:\s*Widely available/i.test(markdown)) {
    return 'widely';
  }
  if (/Baseline status for [^:]+:\s*Newly available/i.test(markdown)) {
    return 'newly';
  }
  // Clean guide markdown without Limited/Newly annotations (e.g., js.md, dark-mode-toggle.md)
  return 'widely';
}

function readGuideMarkdownFromPackageRoot(packageRoot: string, guideId: string): string | null {
  const guidesJsonRaw = safeReadFileSync(path.join(packageRoot, 'gen', 'guides.json'));
  if (!guidesJsonRaw) return null;
  const entries = safeJsonParse<readonly GuideIndexEntry[]>(guidesJsonRaw);
  if (!Array.isArray(entries)) return null;
  const match = entries.find((e) => e.id === guideId && typeof e.category === 'string');
  if (!match?.category) return null;
  return safeReadFileSync(path.join(packageRoot, 'guides', match.category, `${guideId}.md`));
}

export interface ResolveGuideMaturityOptions {
  readonly packageRoot?: string | null;
  readonly cache?: Map<string, BaselineMaturity>;
  readonly retrieveGuide?: (id: string) => string | null;
}

/**
 * Resolves a guide's Baseline maturity dynamically from local package metadata or CLI retrieve.
 */
export function resolveGuideBaselineMaturity(
  guideId: string,
  options: ResolveGuideMaturityOptions = {}
): BaselineMaturity {
  const cached = options.cache?.get(guideId);
  if (cached) return cached;

  let markdown: string | null = null;
  if (options.packageRoot) {
    markdown = readGuideMarkdownFromPackageRoot(options.packageRoot, guideId);
  }
  if (!markdown && options.retrieveGuide) {
    markdown = options.retrieveGuide(guideId);
  }

  const maturity = markdown ? parseBaselineMaturityFromMarkdown(markdown) : FALLBACK_MATURITY;
  options.cache?.set(guideId, maturity);
  return maturity;
}

function collectConfiguredWebRoots(
  projectRoot: string,
  config: AuditEngineConfig
): readonly string[] {
  const candidateRoots = [
    ...(config.paths.componentsRoots ?? []),
    ...(config.paths.viewsRoots ?? []),
    ...(config.paths.stylesRoots ?? []),
    ...(config.paths.composablesRoots ?? []),
    ...(config.paths.logicRoots ?? []),
    ...(config.paths.demoRoots ?? [])
  ];
  const uniqueExisting: string[] = [];
  const seen = new Set<string>();
  for (const rel of candidateRoots) {
    const abs = path.resolve(projectRoot, rel);
    if (!seen.has(abs) && fs.existsSync(abs)) {
      seen.add(abs);
      uniqueExisting.push(rel);
    }
  }
  const rootIndexHtml = path.join(projectRoot, 'index.html');
  if (!seen.has(rootIndexHtml) && fs.existsSync(rootIndexHtml)) {
    seen.add(rootIndexHtml);
    uniqueExisting.push('index.html');
  }
  return uniqueExisting;
}

/**
 * Builds npm exec arguments using `-c` so npm never intercepts forwarded flags such as `--help`.
 */
export function buildNpmExecArgs(pkgVersion: string, args: readonly string[]): string[] {
  const quoteIfNeeded = (arg: string): string => (/[\s"'$`]/.test(arg) ? JSON.stringify(arg) : arg);
  const callCmd = ['modern-web-guidance', ...args].map(quoteIfNeeded).join(' ');
  const wrappedCall = process.platform === 'win32' ? `"${callCmd.replace(/"/g, '\\"')}"` : callCmd;
  return ['exec', '--yes', `--package=modern-web-guidance@${pkgVersion}`, '-c', wrappedCall];
}

function runRunnerCommand(
  runner: ResolvedCliRunner,
  args: readonly string[],
  projectRoot: string
): {
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly error?: Error;
} {
  let proc: childProcess.SpawnSyncReturns<string>;
  if (runner.kind === 'node-script') {
    proc = childProcess.spawnSync(
      process.execPath,
      [...NODE_PERMISSION_WARNING_FLAGS, runner.binPath, ...args],
      {
        cwd: projectRoot,
        encoding: 'utf-8',
        shell: false,
        maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
        timeout: SUBPROCESS_TIMEOUT_MS
      }
    );
  } else if (runner.kind === 'global-bin') {
    const needsShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(runner.binPath);
    const binCommand =
      needsShell && /\s/.test(runner.binPath) ? `"${runner.binPath}"` : runner.binPath;
    const spawnArgs = needsShell
      ? args.map((arg) => (/\s/.test(arg) ? `"${arg}"` : arg))
      : [...args];
    proc = childProcess.spawnSync(binCommand, spawnArgs, {
      cwd: projectRoot,
      encoding: 'utf-8',
      shell: needsShell,
      windowsHide: true,
      maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
      timeout: SUBPROCESS_TIMEOUT_MS
    });
  } else {
    const pkgVersion = runner.version ?? MIN_MODERN_WEB_GUIDANCE_VERSION;
    proc = runNpmCommandSync(buildNpmExecArgs(pkgVersion, args), {
      cwd: projectRoot,
      encoding: 'utf-8',
      maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
      timeout: NPM_EXEC_TIMEOUT_MS
    });
  }
  return {
    status: proc.status,
    stdout: proc.stdout ?? '',
    stderr: proc.stderr ?? '',
    error: proc.error
  };
}

/**
 * Selects the best Windows-executable binary from `where` output lines,
 * ranking `.cmd` -> `.bat` -> `.exe` and excluding `.ps1` / extensionless POSIX shims.
 */
export function selectWindowsBinaryCandidate(lines: readonly string[]): string | null {
  const existing = lines
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/\.ps1$/i.test(line) && fs.existsSync(line));

  const priorityPatterns = [/\.cmd$/i, /\.bat$/i, /\.exe$/i];
  for (const pattern of priorityPatterns) {
    const match = existing.find((line) => pattern.test(line));
    if (match) return match;
  }
  return null;
}

function findBinaryOnPath(binName: string): string | null {
  const cmd = process.platform === 'win32' ? 'where' : 'which';
  const probe = tryOrNull(() =>
    childProcess.spawnSync(cmd, [binName], {
      encoding: 'utf-8',
      shell: false,
      windowsHide: true,
      timeout: PATH_PROBE_TIMEOUT_MS
    })
  );
  if (!probe || probe.status !== 0 || !probe.stdout) return null;
  const lines = probe.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (process.platform === 'win32') {
    return selectWindowsBinaryCandidate(lines);
  }
  return lines.find((line) => fs.existsSync(line)) ?? null;
}

export function collectNpxCacheRoots(homeDir: string): readonly string[] {
  const candidates: string[] = [
    path.join(homeDir, '.npm', '_npx'),
    path.join(homeDir, 'AppData', 'Local', 'npm-cache', '_npx'),
    path.join(homeDir, 'AppData', 'Roaming', 'npm-cache', '_npx')
  ];
  if (homeDir === os.homedir()) {
    const npmCacheEnv = process.env['npm_config_cache']?.trim();
    if (npmCacheEnv) candidates.push(path.join(npmCacheEnv, '_npx'));
    const localAppData = process.env['LOCALAPPDATA']?.trim();
    if (localAppData) candidates.push(path.join(localAppData, 'npm-cache', '_npx'));
    const appData = process.env['APPDATA']?.trim();
    if (appData) candidates.push(path.join(appData, 'npm-cache', '_npx'));
  }
  return Array.from(new Set(candidates));
}

export function findCachedNpxCli(
  homeDir: string,
  expectedVersion: string
): CachedNpxCliMatch | null {
  let bestFallback: CachedNpxCliMatch | null = null;
  for (const npxRoot of collectNpxCacheRoots(homeDir)) {
    const entries = tryOrNull(() =>
      fs.existsSync(npxRoot) ? fs.readdirSync(npxRoot, { withFileTypes: true }) : []
    );
    if (!entries) continue;

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const pkgBase = path.join(npxRoot, entry.name, 'node_modules', 'modern-web-guidance');
      const pkgJsonRaw = safeReadFileSync(path.join(pkgBase, 'package.json'));
      if (!pkgJsonRaw) continue;
      const pkg = safeJsonParse<{ version?: unknown }>(pkgJsonRaw);
      if (typeof pkg?.version !== 'string' || pkg.version.trim().length === 0) continue;
      const pkgVersion = pkg.version.trim();
      const pkgRoot = path.join(pkgBase, 'skills', 'modern-web-guidance');
      const cli = path.join(pkgRoot, 'modern-web.mjs');
      if (!fs.existsSync(cli)) continue;
      if (pkgVersion === expectedVersion) {
        return { cli, pkgRoot, version: pkgVersion };
      }
      if (compareSemverTuples(pkgVersion, MIN_MODERN_WEB_GUIDANCE_VERSION) >= 0) {
        if (!bestFallback || compareSemverTuples(pkgVersion, bestFallback.version) > 0) {
          bestFallback = { cli, pkgRoot, version: pkgVersion };
        }
      }
    }
  }
  return bestFallback;
}

function resolveRuntimeRunners(
  projectRoot: string,
  plugin: DiscoveredModernWebPlugin,
  homeDir: string,
  options: { readonly disableGlobalBin: boolean; readonly disableNpmExec: boolean }
): readonly ResolvedCliRunner[] {
  const runners: ResolvedCliRunner[] = [];
  const seenScriptPaths = new Set<string>();
  const addNodeScript = (
    binPath: string,
    packageRoot: string | null,
    version: string | null
  ): void => {
    const resolved = path.resolve(binPath);
    if (seenScriptPaths.has(resolved)) return;
    seenScriptPaths.add(resolved);
    runners.push({ kind: 'node-script', binPath, packageRoot, version });
  };

  if (plugin.bundledCliPath) {
    addNodeScript(plugin.bundledCliPath, plugin.packageRoot, plugin.version);
  }
  const localBin = tryOrNull(() =>
    resolveNodeModuleBin(
      projectRoot,
      'modern-web-guidance/skills/modern-web-guidance/modern-web.mjs'
    )
  );
  if (localBin && fs.existsSync(localBin) && fs.statSync(localBin).isFile()) {
    const pkgRoot = path.resolve(
      projectRoot,
      'node_modules/modern-web-guidance/skills/modern-web-guidance'
    );
    addNodeScript(localBin, fs.existsSync(pkgRoot) ? pkgRoot : null, plugin.version);
  }
  if (!options.disableGlobalBin) {
    const globalBin = findBinaryOnPath('modern-web-guidance');
    if (globalBin) {
      runners.push({
        kind: 'global-bin',
        binPath: globalBin,
        packageRoot: null,
        version: plugin.version
      });
    }
  }
  if (plugin.version !== null) {
    const cached = findCachedNpxCli(homeDir, plugin.version);
    if (cached) {
      addNodeScript(cached.cli, cached.pkgRoot, cached.version);
    }
    if (!options.disableNpmExec) {
      runners.push({
        kind: 'npm-exec',
        binPath: 'npm',
        packageRoot: null,
        version: plugin.version
      });
    }
  }
  return runners;
}

function isPathInsideDir(targetPath: string, baseDir: string): boolean {
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function extractSavedGuidePath(stdout: string): string | null {
  const match = /saved to\s+([^\s]+\.md)\b/i.exec(stdout);
  if (!match?.[1]) return null;
  const resolved = path.resolve(match[1]);
  return isPathInsideDir(resolved, os.tmpdir()) ? resolved : null;
}

function flattenLegacyFindings(
  parsed: LegacyScanOutput,
  projectRoot: string
): readonly FlattenedLegacyFinding[] {
  const results: FlattenedLegacyFinding[] = [];
  for (const guide of parsed.guides ?? []) {
    if (!guide.guideId) continue;
    for (const rule of guide.rules ?? []) {
      if (!rule.ruleId) continue;
      const keepWhen = rule.verifierRubric?.keepWhen;
      const dropWhen = rule.verifierRubric?.dropWhen;
      for (const item of rule.findings ?? []) {
        if (!item.file) continue;
        const absFile = path.isAbsolute(item.file)
          ? item.file
          : path.resolve(projectRoot, item.file);
        results.push({
          ruleId: rule.ruleId,
          guideId: guide.guideId,
          file: toPosixRelative(projectRoot, absFile),
          line: typeof item.line === 'number' && item.line >= 1 ? item.line : 1,
          message: item.message,
          keepWhen,
          dropWhen
        });
      }
    }
  }
  return results;
}

function formatLegacyPatternMessage(finding: FlattenedLegacyFinding): string {
  const base = finding.message?.trim() || 'Legacy web platform pattern detected.';
  const keepNote =
    finding.keepWhen && finding.keepWhen.length > 0 ? ` | keepWhen: ${finding.keepWhen[0]}` : '';
  const dropNote =
    finding.dropWhen && finding.dropWhen.length > 0 ? ` | dropWhen: ${finding.dropWhen[0]}` : '';
  return `[${finding.ruleId}] (guide: ${finding.guideId}) ${base}${keepNote}${dropNote}`;
}

export class ValidateModernWebGuidanceAuditor extends BaseAuditor<ModernWebGuidanceRuleId> {
  private readonly homeDir?: string;
  private readonly extraPluginRoots: readonly string[];
  private readonly disableGlobalBin: boolean;
  private readonly disableNpmExec: boolean;
  private cachedReadiness: ReadinessEvaluation | null = null;

  public constructor(options: ValidateModernWebGuidanceOptions = {}) {
    const projectRoot = options.projectRoot ?? process.cwd();
    const config = getAuditConfig(projectRoot);
    const webRoots = collectConfiguredWebRoots(projectRoot, config);
    super({
      id: 'validate_modern_web_guidance',
      name: 'Modern Web Legacy Auditor',
      description: 'Audits web roots via modern-web-guidance',
      family: 'architecture',
      packageName: 'ModernWeb',
      icon: '🧭',
      configKey: 'modernWebGuidance.enabled',
      defaultConfig: DEFAULT_MODERN_WEB_GUIDANCE_CONFIG,
      criticalConfig: {},
      usesThirdPartyTool: true,
      requiredPermissions: ['--allow-child-process', '--allow-fs-write=*', '--allow-net'],
      thirdPartyToolPolicy: {
        toolName: 'modern-web-guidance',
        fallbackBehavior: 'violation',
        fallbackRuleId: 'modern-web-guidance-setup-check',
        explainSatelliteConfig: undefined
      },
      ruleIds: MODERN_WEB_GUIDANCE_RULES,
      ruleFixers: {},
      ruleCapabilities: {
        'modern-web-guidance-setup-check': createRuleCapabilities(
          ['modern-web-guidance-setup-check'],
          {
            speed: ['heavy', 'full'],
            phase: 'setup',
            md: false,
            ast: false,
            changedOnly: false,
            critical: false
          }
        )['modern-web-guidance-setup-check'],
        'modern-web-legacy-pattern': createRuleCapabilities(['modern-web-legacy-pattern'], {
          speed: ['heavy', 'full'],
          phase: 'normal',
          md: false,
          ast: false,
          changedOnly: false,
          critical: false
        })['modern-web-legacy-pattern']
      },
      ruleRemediationPhases: {
        'modern-web-guidance-setup-check': 'behavior',
        'modern-web-legacy-pattern': 'behavior'
      },
      ruleDescriptions: {
        'modern-web-guidance-setup-check': 'Plugin & CLI readiness',
        'modern-web-legacy-pattern': 'Legacy web platform pattern'
      },
      ruleRemediations: {
        'modern-web-guidance-setup-check': [
          '1. Root Cause: The official modern-web-guidance CLI runtime is unreachable, failed the --help probe, or the local skill lacks a plugin.json version.',
          '2. Diagnosis: Check installed IDE plugin manifests (~/.gemini/config/plugins/modern-web-guidance-plugin) and _npx CLI warm-up cache.',
          '3. Canonical Solution: Warm the _npx CLI cache or install the official modern-web-guidance plugin (v1.0.4+): npm exec --yes --package=modern-web-guidance@1.0.5 -c "modern-web-guidance legacy-scan --help --telemetry=false"',
          '4. Example / Command: npm run auditor:modern-web-guidance'
        ].join('\n'),
        'modern-web-legacy-pattern': [
          '1. Root Cause: Web platform code uses a legacy pattern superseded by a Baseline Widely available API.',
          '2. Diagnosis: Inspect the reported guideId and keepWhen/dropWhen rubric via /modern-web-guidance.',
          '3. Canonical Solution: Modernize to the Baseline Widely available web standard or exempt verified intentional fallbacks in .auditor/audit.config.ts.',
          '4. Example / Command: npm run auditor:modern-web-guidance'
        ].join('\n')
      },
      coverage: {
        include: webRoots.map((r) =>
          r === 'index.html'
            ? 'index.html'
            : `${r}/**/*.{html,htm,css,scss,sass,js,mjs,cjs,ts,mts,cts,jsx,tsx,vue,svelte,astro}`
        ),
        allowEmpty: true,
        source: 'declared-only'
      },
      projectRoot: options.projectRoot
    });
    this.homeDir = options.homeDir;
    this.extraPluginRoots = options.extraPluginRoots ?? [];
    this.disableGlobalBin = options.disableGlobalBin ?? false;
    this.disableNpmExec = options.disableNpmExec ?? false;
  }

  private evaluateReadiness(config: AuditEngineConfig): ReadinessEvaluation {
    if (this.cachedReadiness) return this.cachedReadiness;

    const webRoots = collectConfiguredWebRoots(this.projectRoot, config);
    if (webRoots.length === 0) {
      this.cachedReadiness = {
        ready: false,
        notApplicableReason: 'No configured web roots exist on disk'
      };
      return this.cachedReadiness;
    }

    const plugin = discoverModernWebGuidancePlugin(
      this.projectRoot,
      this.homeDir,
      this.extraPluginRoots
    );
    if (!plugin) {
      if (isProductionEnvironment()) {
        this.cachedReadiness = {
          ready: false,
          notApplicableReason: 'IDE plugin absent in headless CI/production environment'
        };
        return this.cachedReadiness;
      }
      this.cachedReadiness = {
        ready: false,
        notApplicableReason: 'Official modern-web-guidance plugin is not installed',
        setupWarning:
          'Official modern-web-guidance plugin/skill is not installed; install it in your IDE to enable legacy web pattern checks.'
      };
      return this.cachedReadiness;
    }

    if (
      plugin.version &&
      compareSemverTuples(plugin.version, MIN_MODERN_WEB_GUIDANCE_VERSION) < 0
    ) {
      this.cachedReadiness = {
        ready: false,
        notApplicableReason: `Installed plugin version ${plugin.version} is below ${MIN_MODERN_WEB_GUIDANCE_VERSION}`,
        setupWarning: `Installed modern-web-guidance plugin (${plugin.version}) is older than required ${MIN_MODERN_WEB_GUIDANCE_VERSION}. Update the plugin in your IDE.`
      };
      return this.cachedReadiness;
    }

    const runners = resolveRuntimeRunners(this.projectRoot, plugin, this.homeDir ?? os.homedir(), {
      disableGlobalBin: this.disableGlobalBin,
      disableNpmExec: this.disableNpmExec
    });
    if (runners.length === 0) {
      this.cachedReadiness = {
        ready: false,
        notApplicableReason: 'No compatible modern-web-guidance CLI runtime found',
        setupWarning:
          'Local modern-web-guidance skill has no plugin.json version or installed CLI binary; install modern-web-guidance globally or in the IDE.'
      };
      return this.cachedReadiness;
    }

    const runnerFailures: string[] = [];
    for (const runner of runners) {
      const helpProbe = runRunnerCommand(
        runner,
        ['legacy-scan', '--help', '--telemetry=false'],
        this.projectRoot
      );
      if (!helpProbe.error && helpProbe.status === 0 && helpProbe.stdout.includes('--json')) {
        this.cachedReadiness = { ready: true, runner };
        return this.cachedReadiness;
      }
      const detail = helpProbe.error
        ? helpProbe.error.message
        : helpProbe.status !== 0
          ? `exit ${helpProbe.status}${helpProbe.stderr.trim() ? `: ${helpProbe.stderr.trim().split(/\r?\n/)[0]}` : ''}`
          : 'missing --json flag in legacy-scan help output';
      runnerFailures.push(`${runner.kind} (${detail})`);
    }

    const diagnosticVersion = plugin.version ?? MIN_MODERN_WEB_GUIDANCE_VERSION;
    const warmupCommand = `npm exec --yes --package=modern-web-guidance@${diagnosticVersion} -c "modern-web-guidance legacy-scan --help --telemetry=false"`;
    this.cachedReadiness = {
      ready: false,
      notApplicableReason: 'modern-web-guidance CLI compatibility probe failed',
      setupWarning: `modern-web-guidance CLI is unreachable or incompatible with legacy-scan --json [attempted: ${runnerFailures.join('; ')}]. Run "${warmupCommand}" to verify or warm the _npx CLI cache.`
    };
    return this.cachedReadiness;
  }

  private emitSetupWarning(message: string): void {
    this.addViolation({
      ruleId: 'modern-web-guidance-setup-check',
      severity: 'warning',
      file: '.auditor/audit.config.ts',
      line: 1,
      message
    });
  }

  private createGuideRetriever(runner: ResolvedCliRunner): (id: string) => string | null {
    return (id: string): string | null => {
      const res = runRunnerCommand(runner, ['retrieve', id, '--telemetry=false'], this.projectRoot);
      if (res.status !== 0 || !res.stdout) return null;
      const savedPath = extractSavedGuidePath(res.stdout);
      return savedPath ? safeReadFileSync(savedPath) : res.stdout;
    };
  }

  private processLegacyScanFindings(
    parsed: LegacyScanOutput,
    runner: ResolvedCliRunner,
    config: AuditEngineConfig,
    mwgConfig: AuditModernWebGuidanceConfig
  ): void {
    const exemptRules = new Set(mwgConfig.exemptRules ?? []);
    const exemptFiles = new Set(mwgConfig.exemptFiles ?? []);
    const maturityCache = new Map<string, BaselineMaturity>();
    const seenKeys = new Set<string>();
    const retrieveGuide = this.createGuideRetriever(runner);

    for (const finding of flattenLegacyFindings(parsed, this.projectRoot)) {
      const line = finding.line ?? 1;
      const dedupeKey = `${finding.file}:${line}:${finding.ruleId}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      this.recordScanned(finding.file);
      if (
        exemptRules.has(finding.ruleId) ||
        exemptFiles.has(finding.file) ||
        isPathExempt(finding.file, mwgConfig.exemptPaths ?? [], this.projectRoot) ||
        isPathIgnored(
          finding.file,
          mwgConfig.ignoreGlobs ?? [],
          config.paths.unignoreDirs,
          this.projectRoot
        )
      ) {
        continue;
      }

      const maturity = resolveGuideBaselineMaturity(finding.guideId, {
        packageRoot: runner.packageRoot,
        cache: maturityCache,
        retrieveGuide
      });
      if (maturity !== 'widely') continue;

      this.addViolation({
        ruleId: 'modern-web-legacy-pattern',
        severity: 'error',
        file: finding.file,
        line,
        message: formatLegacyPatternMessage(finding)
      });
    }
  }

  public override runAudit(): void {
    const config = getAuditConfig(this.projectRoot);
    const mwgConfig: AuditModernWebGuidanceConfig =
      config.modernWebGuidance ?? DEFAULT_MODERN_WEB_GUIDANCE_CONFIG;
    if (mwgConfig.enabled === false) {
      this.markSkipped('Disabled in config (modernWebGuidance.enabled = false)');
      return;
    }
    this.cachedReadiness = null;

    this.runSubAuditorSync('modern-web-guidance-setup-check', () => {
      const readiness = this.evaluateReadiness(config);
      if (!readiness.ready) {
        if (readiness.setupWarning) {
          this.emitSetupWarning(readiness.setupWarning);
        } else {
          this.markRuleNotApplicable(
            'modern-web-guidance-setup-check',
            readiness.notApplicableReason ?? 'Setup check not applicable'
          );
        }
      }
    });

    this.runSubAuditorSync('modern-web-legacy-pattern', () => {
      const readiness = this.evaluateReadiness(config);
      if (!readiness.ready || !readiness.runner) {
        this.markRuleNotApplicable(
          'modern-web-legacy-pattern',
          readiness.notApplicableReason ?? 'Prerequisites not met'
        );
        return;
      }

      const webRoots = collectConfiguredWebRoots(this.projectRoot, config);
      for (const root of webRoots) {
        this.recordScanned(root);
      }

      const maxFiles = mwgConfig.maxFiles ?? 5000;
      const scanRes = runRunnerCommand(
        readiness.runner,
        [
          'legacy-scan',
          ...webRoots,
          '--json',
          '--telemetry=false',
          '--max-files',
          String(maxFiles)
        ],
        this.projectRoot
      );
      if (scanRes.error || scanRes.status !== 0) {
        this.emitSetupWarning(
          `modern-web-guidance legacy-scan failed (status ${scanRes.status ?? 'error'}); update or verify the IDE plugin.`
        );
        this.markRuleNotApplicable('modern-web-legacy-pattern', 'legacy-scan execution failed');
        return;
      }

      const parsed = safeJsonParse<LegacyScanOutput>(scanRes.stdout);
      if (!parsed || !Array.isArray(parsed.guides)) {
        this.emitSetupWarning(
          'modern-web-guidance legacy-scan returned invalid JSON; update or verify the IDE plugin.'
        );
        this.markRuleNotApplicable('modern-web-legacy-pattern', 'legacy-scan output incompatible');
        return;
      }

      if (parsed.truncated) {
        this.emitSetupWarning(
          `modern-web-guidance legacy-scan reached --max-files (${maxFiles}); some files were skipped.`
        );
      }

      this.processLegacyScanFindings(parsed, readiness.runner, config, mwgConfig);
    });
  }
}

// Canonical CLI Entrypoint
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateModernWebGuidanceAuditor());
