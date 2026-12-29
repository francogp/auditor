/**
 * src/core/auditorMinimums.ts
 *
 * SSoT for mandatory minimum library versions exposed to host projects.
 * The floor of every library is the range declared in the `peerDependencies`
 * of `@francogp/auditor/package.json`. Zero hardcoded versions in code.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DependencyLocation } from 'fallow/types';
import semver from 'semver';

import { runNpmCommandSync } from './npmCommandUtils.ts';
import { getPackageJson, writePackageJson, type PackageJsonDTO } from './packageJson.ts';
import { safeJsonParse, safeReadFileSync } from './safeUtils.ts';

export type AuditorMinimumVersions = Readonly<Record<string, string>>;

export interface DependencyMaximumSpec {
  readonly ceiling: string;
  readonly prohibitedRange: string;
  readonly reason: string;
}

export type AuditorMaximumVersions = Readonly<Record<string, DependencyMaximumSpec>>;

export const AUDITOR_MAXIMUM_VERSIONS: AuditorMaximumVersions = Object.freeze({
  typescript: {
    ceiling: '<7.0.0',
    prohibitedRange: '>=7.0.0',
    reason:
      'TypeScript 7+ is not permitted due to incompatibilities with the Vue component compiler.'
  }
});

/**
 * Temporary scoped npm overrides required to resolve strict upstream peer ranges
 * without allowing legacy majors (e.g. vite@8.4.4 peerOptional sass@"^1.70.0" vs Dart Sass 2).
 */
export const AUDITOR_REQUIRED_OVERRIDES: Readonly<Record<string, string>> = Object.freeze({
  sass: '$sass'
});

export interface RequiredOverridesResult {
  readonly modified: boolean;
  readonly pkg: PackageJsonDTO | null;
  readonly injected: readonly string[];
  readonly upgradedRanges: readonly string[];
}

/**
 * Ensures required scoped npm overrides (e.g. `"sass": "$sass"`) are present in `package.json`
 * ONLY when the host already declares the package, and bumps its declared floor if below `minimums`.
 * Never touches projects that do not declare the package.
 */
export function ensureRequiredPeerOverrides(
  projectRoot: string,
  minimums: AuditorMinimumVersions = getAuditorMinimumVersions()
): RequiredOverridesResult {
  const pkg = getPackageJson(projectRoot, true);
  if (!pkg) {
    return { modified: false, pkg: null, injected: [], upgradedRanges: [] };
  }

  const currentOverrides = pkg.overrides ?? {};
  const nextOverrides: Record<string, string> = { ...currentOverrides };
  const injected: string[] = [];
  const upgradedRanges: string[] = [];
  let nextPkg: PackageJsonDTO = pkg;

  for (const [pkgName, overrideValue] of Object.entries(AUDITOR_REQUIRED_OVERRIDES)) {
    const declared = findDeclaredDependency(nextPkg, pkgName);
    if (!declared) continue;

    if (currentOverrides[pkgName] !== overrideValue) {
      nextOverrides[pkgName] = overrideValue;
      injected.push(pkgName);
    }

    const requiredFloor = minimums[pkgName];
    if (requiredFloor) {
      const declaredMin = parseRangeMinVersion(declared.range);
      const requiredMin = parseRangeMinVersion(requiredFloor);
      if (declaredMin && requiredMin && semver.lt(declaredMin, requiredMin)) {
        const nextSection = {
          ...nextPkg[declared.section],
          [pkgName]: normalizeToCaretRange(requiredFloor)
        };
        nextPkg = { ...nextPkg, [declared.section]: nextSection };
        upgradedRanges.push(pkgName);
      }
    }
  }

  if (injected.length === 0 && upgradedRanges.length === 0) {
    return { modified: false, pkg, injected: [], upgradedRanges: [] };
  }

  if (injected.length > 0) {
    nextPkg = { ...nextPkg, overrides: nextOverrides };
  }

  writePackageJson(projectRoot, nextPkg);
  return { modified: true, pkg: nextPkg, injected, upgradedRanges };
}

export function getAuditorMaximumVersions(): AuditorMaximumVersions {
  return AUDITOR_MAXIMUM_VERSIONS;
}

export function normalizeToCaretRange(range: string): string {
  const trimmed = range.trim();
  if (trimmed.startsWith('>=')) {
    const versionPart = trimmed.slice(2).trim();
    if (semver.valid(versionPart)) {
      return `^${versionPart}`;
    }
  }
  return trimmed;
}

function readAuditorPackageJsonSection(
  sectionKey: 'dependencies' | 'peerDependencies'
): Readonly<Record<string, string>> | null {
  const auditorPackageJsonPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../package.json'
  );
  if (!fs.existsSync(auditorPackageJsonPath)) {
    return null;
  }
  const data = JSON.parse(fs.readFileSync(auditorPackageJsonPath, 'utf8')) as Record<
    string,
    Record<string, string> | undefined
  >;
  const section = data[sectionKey];
  return section && Object.keys(section).length > 0 ? section : null;
}

export function getAuditorMinimumVersions(): AuditorMinimumVersions {
  const peers = readAuditorPackageJsonSection('peerDependencies');
  if (peers) {
    return peers;
  }
  throw new Error(
    '[getAuditorMinimumVersions] Could not read peerDependencies from @francogp/auditor package.json. Hardcoded fallbacks are strictly prohibited.'
  );
}

export function getAuditorManagedDependencyFloors(): AuditorMinimumVersions {
  const deps = readAuditorPackageJsonSection('dependencies') ?? {};
  const peers = readAuditorPackageJsonSection('peerDependencies') ?? {};
  return { ...deps, ...peers };
}

export interface ConflictingOverrideFinding {
  readonly name: string;
  readonly declaredOverride: string;
  readonly reason: string;
}

function parseRangeMinVersion(range: string): semver.SemVer | null {
  const alias = splitNpmAliasRange(range);
  const target = alias ? alias.versionPart : range;
  if (!semver.validRange(target)) return null;
  return semver.minVersion(target);
}

function resolveOverrideRangeReference(projectRoot: string, rawRange: string): string {
  const trimmed = rawRange.trim();
  if (!trimmed.startsWith('$') || trimmed.length <= 1) {
    return trimmed;
  }
  const hostPkg = getPackageJson(projectRoot);
  if (!hostPkg) return trimmed;
  const declared = findDeclaredDependency(hostPkg, trimmed.slice(1));
  return declared ? declared.range : trimmed;
}

function checkDirectOverrideFloorConflict(
  overrideName: string,
  overrideRange: string,
  managedFloors: AuditorMinimumVersions
): ConflictingOverrideFinding | null {
  const requiredFloor = managedFloors[overrideName];
  if (!requiredFloor) return null;

  const overrideMin = parseRangeMinVersion(overrideRange);
  const requiredMin = parseRangeMinVersion(requiredFloor);
  if (!overrideMin || !requiredMin || !semver.lt(overrideMin, requiredMin)) {
    return null;
  }

  return {
    name: overrideName,
    declaredOverride: overrideRange,
    reason: `Override "${overrideName}: ${overrideRange}" is below @francogp/auditor's required minimum "${requiredFloor}". Remove or update this override manually in package.json.`
  };
}

function checkInstalledOverridePeerConflict(
  projectRoot: string,
  overrideName: string,
  overrideRange: string,
  managedFloors: AuditorMinimumVersions
): ConflictingOverrideFinding | null {
  const installedPkgPath = path.join(
    path.resolve(projectRoot),
    'node_modules',
    ...overrideName.split('/'),
    'package.json'
  );
  if (!fs.existsSync(installedPkgPath)) return null;

  const raw = safeReadFileSync(installedPkgPath);
  const parsed = raw
    ? safeJsonParse<{ readonly peerDependencies?: Readonly<Record<string, string>> }>(raw)
    : null;
  const peers = parsed?.peerDependencies;
  if (!peers) return null;

  for (const [peerName, peerRange] of Object.entries(peers)) {
    const requiredFloor = managedFloors[peerName];
    if (!requiredFloor) continue;
    const requiredMin = parseRangeMinVersion(requiredFloor);
    if (requiredMin && !semver.satisfies(requiredMin, peerRange, { includePrerelease: true })) {
      return {
        name: overrideName,
        declaredOverride: overrideRange,
        reason: `Override "${overrideName}: ${overrideRange}" forces installed peer requirement "${peerName}: ${peerRange}", which conflicts with @francogp/auditor's "${peerName}: ${requiredFloor}". Remove or update this override manually in package.json.`
      };
    }
  }
  return null;
}

export function evaluateConflictingOverrides(
  projectRoot: string,
  pkgOverrides: Readonly<Record<string, string>> | undefined
): readonly ConflictingOverrideFinding[] {
  if (!pkgOverrides || Object.keys(pkgOverrides).length === 0) return [];
  const managedFloors = getAuditorManagedDependencyFloors();
  const findings: ConflictingOverrideFinding[] = [];

  for (const [overrideName, overrideRange] of Object.entries(pkgOverrides)) {
    if (typeof overrideRange !== 'string') continue;
    const resolvedRange = resolveOverrideRangeReference(projectRoot, overrideRange);
    const direct = checkDirectOverrideFloorConflict(overrideName, resolvedRange, managedFloors);
    if (direct) {
      findings.push(direct);
      continue;
    }
    const peerConflict = checkInstalledOverridePeerConflict(
      projectRoot,
      overrideName,
      overrideRange,
      managedFloors
    );
    if (peerConflict) {
      findings.push(peerConflict);
    }
  }

  return findings;
}

export function readHostInstalledAuditorMinimums(
  projectRoot: string
): AuditorMinimumVersions | null {
  const hostAuditorPkgPath = path.join(
    path.resolve(projectRoot),
    'node_modules/@francogp/auditor/package.json'
  );
  if (!fs.existsSync(hostAuditorPkgPath)) {
    return null;
  }
  try {
    const data = JSON.parse(fs.readFileSync(hostAuditorPkgPath, 'utf8')) as {
      readonly peerDependencies?: Readonly<Record<string, string>>;
    };
    return data.peerDependencies && Object.keys(data.peerDependencies).length > 0
      ? data.peerDependencies
      : null;
  } catch {
    return null;
  }
}

function splitNpmAliasRange(
  range: string
): { readonly prefix: string; readonly versionPart: string } | null {
  if (!range.startsWith('npm:')) return null;
  const lastAt = range.lastIndexOf('@');
  if (lastAt <= 4) return null;
  return {
    prefix: range.slice(0, lastAt + 1),
    versionPart: range.slice(lastAt + 1)
  };
}

export function extractExactPinnedVersion(range: string): string | null {
  if (semver.valid(range)) {
    return range;
  }
  const alias = splitNpmAliasRange(range);
  if (alias && semver.valid(alias.versionPart)) {
    return alias.versionPart;
  }
  return null;
}

function normalizePinnedVersionToCaret(range: string): string | null {
  const exact = extractExactPinnedVersion(range);
  if (!exact) return null;
  const alias = splitNpmAliasRange(range);
  return alias ? `${alias.prefix}^${exact}` : `^${exact}`;
}

export type DependencyDeclarationSection = DependencyLocation;

export interface DeclaredDependency {
  readonly range: string;
  readonly isProduction: boolean;
  readonly section: DependencyDeclarationSection;
}

const DECLARATION_SECTIONS: Record<
  DependencyDeclarationSection,
  { readonly isProduction: boolean }
> = {
  dependencies: { isProduction: true },
  devDependencies: { isProduction: false },
  optionalDependencies: { isProduction: true }
};

export function findDeclaredDependency(
  pkg: Readonly<Record<string, unknown>>,
  name: string
): DeclaredDependency | null {
  for (const [section, { isProduction }] of Object.entries(DECLARATION_SECTIONS) as [
    DependencyDeclarationSection,
    { readonly isProduction: boolean }
  ][]) {
    const entries = pkg[section] as Record<string, string> | undefined;
    const range = entries?.[name];
    if (typeof range === 'string') {
      return { range, isProduction, section };
    }
  }
  return null;
}

interface LockfileRootEntry {
  readonly version?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

export interface LockfileShape {
  packages?: Record<string, LockfileRootEntry>;
  dependencies?: Record<string, { readonly version?: string }>;
}

export interface LockfileSyncCheckResult {
  readonly inSync: boolean;
  readonly reason: string | null;
}

const LOCKFILE_SYNC_SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;
const NPM_CI_DRY_RUN_TIMEOUT_MS = 30_000;
const NPM_INSTALL_TIMEOUT_MS = 120_000;

function findRootSectionMismatch(pkg: PackageJsonDTO, lockRoot: LockfileRootEntry): string | null {
  const pkgRecord = pkg as Readonly<Record<string, Readonly<Record<string, string>> | undefined>>;
  for (const section of LOCKFILE_SYNC_SECTIONS) {
    const pkgMap = pkgRecord[section] ?? {};
    const lockMap = lockRoot[section] ?? {};
    const allKeys = new Set([...Object.keys(pkgMap), ...Object.keys(lockMap)]);
    for (const key of allKeys) {
      if (pkgMap[key] !== lockMap[key]) {
        return `package.json and package-lock.json root declarations differ (${section}.${key}: "${pkgMap[key] ?? '<missing>'}" vs "${lockMap[key] ?? '<missing>'}")`;
      }
    }
  }
  return null;
}

function extractNpmCiDryRunError(err: unknown): string {
  const errObj = err as { stderr?: string; stdout?: string; message?: string };
  const raw = `${errObj.stderr ?? ''}\n${errObj.stdout ?? ''}\n${errObj.message ?? ''}`;
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.replace(/^npm error\s+/i, '').trim())
    .filter((line) => line.length > 0 && !line.startsWith('Command failed:'));
  const detail =
    lines.find((line) => /^(Missing:|Invalid:|EUSAGE|ERESOLVE)/i.test(line)) ??
    lines[0] ??
    'npm ci --dry-run failed';
  return `package-lock.json is out of sync with package.json (${detail})`;
}

/**
 * Verifies whether package-lock.json is synchronized with package.json (root sections + overrides).
 * Skips gracefully when package-lock.json lacks a root `""` entry (e.g. minimal synthetic fixtures).
 */
export function evaluateLockfileSync(
  projectRoot: string,
  pkg: PackageJsonDTO,
  lock: LockfileShape | null
): LockfileSyncCheckResult {
  const lockRoot = lock?.packages?.[''];
  if (!lockRoot) {
    return { inSync: true, reason: null };
  }
  const mismatch = findRootSectionMismatch(pkg, lockRoot);
  if (mismatch) {
    return { inSync: false, reason: mismatch };
  }
  const res = runNpmCommandSync(['ci', '--dry-run', '--ignore-scripts'], {
    cwd: path.resolve(projectRoot),
    stdio: 'pipe',
    encoding: 'utf8',
    timeout: NPM_CI_DRY_RUN_TIMEOUT_MS
  });
  if (res.error || res.status !== 0) {
    return {
      inSync: false,
      reason: extractNpmCiDryRunError({
        stderr: res.stderr,
        stdout: res.stdout,
        message: res.error?.message
      })
    };
  }
  return { inSync: true, reason: null };
}

/**
 * Runs `npm install --no-audit --no-fund` to resynchronize package-lock.json and node_modules.
 */
export function defaultLockfileInstaller(projectRoot: string): void {
  const res = runNpmCommandSync(['install', '--no-audit', '--no-fund'], {
    cwd: path.resolve(projectRoot),
    stdio: 'pipe',
    encoding: 'utf8',
    timeout: NPM_INSTALL_TIMEOUT_MS
  });
  if (res.error) {
    throw res.error;
  }
  if (res.status !== 0) {
    const detail = (res.stderr || res.stdout || '').trim();
    throw new Error(
      `npm install --no-audit --no-fund exited with status ${String(res.status)}${detail ? `: ${detail}` : ''}`
    );
  }
}

function readLockfileInstalledVersion(projectRoot: string, name: string): string | null {
  const lockPath = path.resolve(projectRoot, 'package-lock.json');
  if (!fs.existsSync(lockPath)) return null;
  const raw = safeReadFileSync(lockPath);
  if (!raw) return null;
  const lock = safeJsonParse<LockfileShape>(raw);
  if (!lock) return null;
  const pkgVersion = lock.packages?.[`node_modules/${name}`]?.version;
  if (pkgVersion) return pkgVersion;
  const legacyDepVersion = lock.dependencies?.[name]?.version;
  if (legacyDepVersion) return legacyDepVersion;
  return null;
}

export type DependencyEvaluationStatus =
  | 'satisfied'
  | 'outdated_range'
  | 'outdated_installed'
  | 'exceeds_max_range'
  | 'exceeds_max_installed'
  | 'undeclared';

export interface DependencyEvaluation {
  readonly name: string;
  readonly requiredFloor: string;
  readonly declaredRange: string | null;
  readonly declaredFloor: string | null;
  readonly installedVersion: string | null;
  readonly isProduction: boolean;
  readonly section: DependencyDeclarationSection | null;
  readonly status: DependencyEvaluationStatus;
  readonly installCommand?: string;
}

export interface SupersededPackageSpec {
  readonly package: string;
  readonly builtinModule: string;
  readonly builtinApi: string;
  readonly sinceNode: string;
  readonly reason: string;
}

export interface SupersededDependencyEvaluation extends Omit<SupersededPackageSpec, 'package'> {
  readonly name: string;
  readonly declaredRange: string;
  readonly section: DependencyDeclarationSection;
}

export const NODE_BUILTIN_SUPERSEDED_PACKAGES: readonly SupersededPackageSpec[] = [
  {
    package: 'better-sqlite3',
    builtinModule: 'node:sqlite',
    builtinApi: 'Database / Statement',
    sinceNode: '26.11.0',
    reason:
      'Native synchronous SQLite driver built into Node.js (DatabaseSync renamed to Database in 26.11).'
  },
  {
    package: 'sqlite3',
    builtinModule: 'node:sqlite',
    builtinApi: 'Database / Statement',
    sinceNode: '26.11.0',
    reason: 'Superseded by native node:sqlite Database / Statement with built-in resource disposal.'
  },
  {
    package: 'lodash.debounce',
    builtinModule: 'node:util',
    builtinApi: 'util.debounce()',
    sinceNode: '26.10.0',
    reason: 'Native util.debounce() is built into node:util since Node.js 26.10.0.'
  },
  {
    package: 'lodash.throttle',
    builtinModule: 'node:util',
    builtinApi: 'util.throttle()',
    sinceNode: '26.10.0',
    reason: 'Native util.throttle() is built into node:util since Node.js 26.10.0.'
  },
  {
    package: 'uuidv7',
    builtinModule: 'node:crypto',
    builtinApi: 'crypto.randomUUIDv7()',
    sinceNode: '26.1.0',
    reason: 'Native crypto.randomUUIDv7() is built into node:crypto since Node.js 26.1.0.'
  },
  {
    package: 'adm-zip',
    builtinModule: 'node:zlib',
    builtinApi: 'ZipFile / ZipEntry / ZipBuffer',
    sinceNode: '26.8.0',
    reason:
      'Native ZIP inspection/extraction classes are built into node:zlib since Node.js 26.8.0.'
  },
  {
    package: 'yauzl',
    builtinModule: 'node:zlib',
    builtinApi: 'ZipFile / ZipEntry / ZipBuffer',
    sinceNode: '26.8.0',
    reason: 'Native ZIP reading classes are built into node:zlib since Node.js 26.8.0.'
  },
  {
    package: 'fast-crc32c',
    builtinModule: 'node:zlib',
    builtinApi: 'zlib.crc32c()',
    sinceNode: '26.14.0',
    reason: 'Hardware-accelerated crc32c() is built into node:zlib since Node.js 26.14.0.'
  },
  {
    package: '@node-rs/crc32',
    builtinModule: 'node:zlib',
    builtinApi: 'zlib.crc32c()',
    sinceNode: '26.14.0',
    reason: 'Hardware-accelerated crc32c() is built into node:zlib since Node.js 26.14.0.'
  },
  {
    package: 'pkcs12',
    builtinModule: 'node:crypto',
    builtinApi: 'crypto.parsePKCS12()',
    sinceNode: '26.10.0',
    reason: 'Native PKCS#12 parsing is built into node:crypto since Node.js 26.10.0.'
  }
];

export function evaluateSupersededDependencies(
  pkg: PackageJsonDTO | null,
  exemptPackages: readonly string[] = []
): SupersededDependencyEvaluation[] {
  if (!pkg) return [];
  const exemptSet = new Set(exemptPackages.map((name) => name.trim()).filter(Boolean));
  const findings: SupersededDependencyEvaluation[] = [];

  for (const spec of NODE_BUILTIN_SUPERSEDED_PACKAGES) {
    if (exemptSet.has(spec.package)) continue;
    const declared = findDeclaredDependency(pkg, spec.package);
    if (!declared) continue;
    findings.push({
      name: spec.package,
      declaredRange: declared.range,
      section: declared.section,
      builtinModule: spec.builtinModule,
      builtinApi: spec.builtinApi,
      sinceNode: spec.sinceNode,
      reason: spec.reason
    });
  }

  return findings;
}

export interface ProjectDependenciesReport {
  readonly projectRoot: string;
  readonly evaluated: readonly DependencyEvaluation[];
  readonly superseded: readonly SupersededDependencyEvaluation[];
  readonly totalGoverned: number;
  readonly declaredCount: number;
  readonly satisfiedCount: number;
  readonly outdatedCount: number;
  readonly undeclaredCount: number;
  readonly prodUpdates: readonly string[];
  readonly devUpdates: readonly string[];
  readonly prodInstallCommand?: string;
  readonly devInstallCommand?: string;
}

export function repairPackageJsonMinimumRanges(
  projectRoot: string,
  pkg: PackageJsonDTO,
  minimums: AuditorMinimumVersions = getAuditorMinimumVersions(),
  maximums: AuditorMaximumVersions = getAuditorMaximumVersions()
): { readonly modified: boolean; readonly pkg: PackageJsonDTO } {
  let modified = false;
  const nextDeps = pkg.dependencies ? { ...pkg.dependencies } : undefined;
  const nextDevDeps = pkg.devDependencies ? { ...pkg.devDependencies } : undefined;
  const nextOptDeps = pkg.optionalDependencies ? { ...pkg.optionalDependencies } : undefined;

  const sectionMap: Record<DependencyDeclarationSection, Record<string, string> | undefined> = {
    dependencies: nextDeps,
    devDependencies: nextDevDeps,
    optionalDependencies: nextOptDeps
  };

  for (const [name, floor] of Object.entries(minimums)) {
    const declared = findDeclaredDependency(pkg, name);
    if (!declared) continue;
    const targetSection = sectionMap[declared.section];
    if (!targetSection) continue;

    const declaredMin = semver.validRange(declared.range)
      ? semver.minVersion(declared.range)
      : null;
    const requiredMin = semver.minVersion(floor);
    const belowMin = Boolean(declaredMin && requiredMin && semver.lt(declaredMin, requiredMin));
    const maxSpec = maximums[name];
    const exceedsMax = Boolean(
      maxSpec &&
      semver.validRange(declared.range) &&
      semver.intersects(declared.range, maxSpec.prohibitedRange)
    );

    if (belowMin || exceedsMax) {
      targetSection[name] = normalizeToCaretRange(floor);
      modified = true;
    } else {
      const normalizedCaret = normalizePinnedVersionToCaret(declared.range);
      if (normalizedCaret) {
        targetSection[name] = normalizedCaret;
        modified = true;
      }
    }
  }

  if (!modified) {
    return { modified: false, pkg };
  }

  const updatedPkg: PackageJsonDTO = {
    ...pkg,
    ...(nextDeps ? { dependencies: nextDeps } : {}),
    ...(nextDevDeps ? { devDependencies: nextDevDeps } : {}),
    ...(nextOptDeps ? { optionalDependencies: nextOptDeps } : {})
  };
  writePackageJson(projectRoot, updatedPkg);
  return { modified: true, pkg: updatedPkg };
}

function isLockedVersionBelowRange(
  lockedVersion: string | undefined,
  declaredRange: string | undefined
): boolean {
  if (!lockedVersion || !declaredRange || !semver.valid(lockedVersion)) return false;
  if (!semver.validRange(declaredRange)) return false;
  const minRequired = semver.minVersion(declaredRange);
  return Boolean(minRequired && semver.lt(lockedVersion, minRequired));
}

function isVitestClusterPackageName(pkgName: string): boolean {
  const cleanName = pkgName.replace(/\/$/, '');
  return (
    cleanName === 'vite-plus' ||
    cleanName.startsWith('vite-plus/') ||
    cleanName === 'vitest' ||
    cleanName.startsWith('vitest/') ||
    cleanName.startsWith('@vitest/')
  );
}

function isVitestClusterLockKey(lockKey: string): boolean {
  const normalized = lockKey.replaceAll('\\', '/');
  const segments = normalized.split('node_modules/').slice(1);
  return segments.some((seg) => isVitestClusterPackageName(seg));
}

/**
 * Prunes coupled vite-plus / vitest / @vitest/* entries from package-lock.json when
 * their locked versions fall below the floors declared in package.json, preventing
 * npm Arborist ERESOLVE peer conflicts caused by exact peerDependencies across @vitest/*.
 */
export function pruneStaleVitestClusterFromLockfile(projectRoot: string): boolean {
  const root = path.resolve(projectRoot);
  const lockPath = path.join(root, 'package-lock.json');
  if (!fs.existsSync(lockPath)) return false;

  const pkg = getPackageJson(root, true);
  if (!pkg) return false;

  const rawText = safeReadFileSync(lockPath);
  if (!rawText) return false;
  const rawLock = safeJsonParse<LockfileShape & Record<string, unknown>>(rawText);
  if (!rawLock) return false;

  const packages = rawLock.packages;
  const legacyDeps = rawLock.dependencies;
  if (!packages && !legacyDeps) return false;

  const vitePlusRange = findDeclaredDependency(pkg, 'vite-plus')?.range;
  const coverageRange = findDeclaredDependency(pkg, '@vitest/coverage-v8')?.range;
  const vitestRange = findDeclaredDependency(pkg, 'vitest')?.range;

  const lockedVitePlus =
    packages?.['node_modules/vite-plus']?.version ?? legacyDeps?.['vite-plus']?.version;
  const lockedVitest = packages?.['node_modules/vitest']?.version ?? legacyDeps?.vitest?.version;
  const lockedCoverage =
    packages?.['node_modules/@vitest/coverage-v8']?.version ??
    legacyDeps?.['@vitest/coverage-v8']?.version;

  const needsClusterPrune =
    isLockedVersionBelowRange(lockedVitePlus, vitePlusRange) ||
    isLockedVersionBelowRange(lockedCoverage, coverageRange) ||
    isLockedVersionBelowRange(lockedVitest, coverageRange) ||
    isLockedVersionBelowRange(lockedVitest, vitestRange);

  if (!needsClusterPrune) return false;

  let removed = false;
  if (packages && typeof packages === 'object') {
    const nextPackages: Record<string, { readonly version?: string }> = {};
    for (const [key, val] of Object.entries(packages)) {
      if (isVitestClusterLockKey(key)) {
        removed = true;
      } else {
        nextPackages[key] = val;
      }
    }
    rawLock.packages = nextPackages;
  }

  if (legacyDeps && typeof legacyDeps === 'object') {
    const nextDeps: Record<string, { readonly version?: string }> = {};
    for (const [key, val] of Object.entries(legacyDeps)) {
      if (isVitestClusterPackageName(key)) {
        removed = true;
      } else {
        nextDeps[key] = val;
      }
    }
    rawLock.dependencies = nextDeps;
  }

  if (!removed) return false;
  fs.writeFileSync(lockPath, JSON.stringify(rawLock, null, 2) + '\n', 'utf8');
  return true;
}

function classifyDependencyStatus(
  declaredRange: string,
  declaredMin: semver.SemVer | null,
  requiredMin: semver.SemVer | null,
  installedVersion: string | null,
  maxSpec?: DependencyMaximumSpec
): DependencyEvaluationStatus {
  if (maxSpec && semver.intersects(declaredRange, maxSpec.prohibitedRange)) {
    return 'exceeds_max_range';
  }
  if (
    maxSpec &&
    installedVersion &&
    semver.valid(installedVersion) &&
    semver.satisfies(installedVersion, maxSpec.prohibitedRange)
  ) {
    return 'exceeds_max_installed';
  }
  if (declaredMin && requiredMin && semver.lt(declaredMin, requiredMin)) {
    return 'outdated_range';
  }
  if (
    installedVersion &&
    semver.valid(installedVersion) &&
    requiredMin &&
    semver.lt(installedVersion, requiredMin)
  ) {
    return 'outdated_installed';
  }
  return 'satisfied';
}

export function evaluateProjectDependencies(
  projectRoot: string = process.cwd(),
  minimumsOverride?: AuditorMinimumVersions,
  exemptSupersededPackages: readonly string[] = []
): ProjectDependenciesReport {
  const root = path.resolve(projectRoot);
  const minimums = minimumsOverride ?? getAuditorMinimumVersions();
  const maximums = getAuditorMaximumVersions();
  const pkg = getPackageJson(root, true);

  const evaluated: DependencyEvaluation[] = [];
  const prodUpdates: string[] = [];
  const devUpdates: string[] = [];

  for (const [name, floor] of Object.entries(minimums)) {
    const declared = pkg ? findDeclaredDependency(pkg, name) : null;
    const requiredMin = semver.minVersion(floor);
    const installedVersion = readLockfileInstalledVersion(root, name);

    if (!declared) {
      evaluated.push({
        name,
        requiredFloor: floor,
        declaredRange: null,
        declaredFloor: null,
        installedVersion,
        isProduction: false,
        section: null,
        status: 'undeclared'
      });
      continue;
    }

    const declaredMin = semver.validRange(declared.range)
      ? semver.minVersion(declared.range)
      : null;
    const declaredFloor = declaredMin ? declaredMin.version : null;
    const isProd = declared.isProduction;
    const status = classifyDependencyStatus(
      declared.range,
      declaredMin,
      requiredMin,
      installedVersion,
      maximums[name]
    );

    const installCommand =
      status !== 'satisfied' ? `npm install ${isProd ? '' : '-D '}${name}@${floor}` : undefined;

    if (status !== 'satisfied') {
      (isProd ? prodUpdates : devUpdates).push(`${name}@${floor}`);
    }

    evaluated.push({
      name,
      requiredFloor: floor,
      declaredRange: declared.range,
      declaredFloor,
      installedVersion,
      isProduction: isProd,
      section: declared.section,
      status,
      installCommand
    });
  }

  const declaredItems = evaluated.filter((e) => e.status !== 'undeclared');
  const satisfiedCount = declaredItems.filter((e) => e.status === 'satisfied').length;
  const outdatedCount = declaredItems.filter((e) => e.status !== 'satisfied').length;
  const undeclaredCount = evaluated.filter((e) => e.status === 'undeclared').length;
  const superseded = evaluateSupersededDependencies(pkg, exemptSupersededPackages);

  return {
    projectRoot: root,
    evaluated,
    superseded,
    totalGoverned: Object.keys(minimums).length,
    declaredCount: declaredItems.length,
    satisfiedCount,
    outdatedCount,
    undeclaredCount,
    prodUpdates,
    devUpdates,
    prodInstallCommand: prodUpdates.length > 0 ? `npm install ${prodUpdates.join(' ')}` : undefined,
    devInstallCommand: devUpdates.length > 0 ? `npm install -D ${devUpdates.join(' ')}` : undefined
  };
}
