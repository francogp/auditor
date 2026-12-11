/**
 * packages/auditor/src/suites/architecture/validate_audit_config.ts
 *
 * AUDIT CONFIGURATION INTEGRITY VALIDATOR (Node.js 26+)
 *
 * Validates that 100% of files, paths, directories, modules, and extensions
 * declared in audit.config.ts physically exist on disk.
 * Emits severity: 'error' if any referenced path is missing.
 */

import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import ts from 'typescript';

import { discoverAuditors, collectAllGitIgnoreRequirements } from '../../cli/auditScanner.ts';
import { migrateLegacyAuditConfig } from '../../cli/migrateAuditConfig.ts';
import { dtoValueToTsExpression, formatTsNodeTwoSpaceIndent } from '../../core/astContext.ts';
import {
  loadAuditConfig,
  resetAuditConfig,
  AUDITOR_DIR,
  AUDIT_CONFIG_FILE,
  LEGACY_ROOT_CONFIG_FILES,
  DEFAULT_AUDIT_CONFIG,
  isSupabaseExclusivePersistenceKey,
  type AuditEngineConfig
} from '../../core/auditConfig.ts';
import { isConfigurableSectionEntry } from '../../core/auditConfigDefaults.ts';
import { detectUnacknowledgedDegradations } from '../../core/auditConfigDegradations.ts';
import type {
  GitIgnoreRequirement,
  AuditorConfigFileRequirement,
  AuditTaskDefinition,
  AuditorCriticalConfig
} from '../../core/auditContract.ts';
import { AuditedDocument } from '../../core/auditedDocument.ts';
import {
  BaseAuditor,
  collectRepositoryFiles,
  createUniformRemediationPhases,
  createRuleCapabilities,
  hasNonPlaceholderFile
} from '../../core/auditorBase.ts';
import { auditConfigRatchet } from '../../core/configRatchet.ts';
import {
  findMissingGitIgnoreRequirements,
  appendGitIgnoreEntries
} from '../../core/gitignoreMatcher.ts';
import { resolveGitIgnoreRequirement } from '../../core/gitIgnoreRegistry.ts';
import { getPackageJson } from '../../core/packageJson.ts';
import { isPathContained, normalizePosixPath, stripGlobSuffix } from '../../core/safePath.ts';
import { tryOrNull } from '../../core/safeUtils.ts';
import { AUDITOR_VERSION } from '../../core/version.ts';
import { validateSupabaseDockerConfig } from '../../supabase/supabaseConfigTypes.ts';

enableCompileCache();

import {
  appendMissingSectionsToConfigFile,
  syncAuditorVersionInTsFile,
  removeAuditConfigPropertyAst,
  migrateLegacyEslintSectionAst,
  migrateLegacyTypeCheckSectionAst,
  injectMissingEnabledAst,
  deduplicateArrayElementsInFileAst
} from '../../core/auditConfigAst.ts';
import {
  validateAuditConfigAst,
  type AuditConfigAstViolation
} from '../../core/auditConfigAstValidator.ts';

function resolveConfigPath(obj: unknown, pathStr: string): unknown {
  if (typeof obj !== 'object' || obj === null) return undefined;
  const parts = pathStr.split('.');
  let curr: unknown = obj;
  for (const p of parts) {
    if (typeof curr !== 'object' || curr === null) return undefined;
    curr = Reflect.get(curr, p);
  }
  return curr;
}

function setDeepProperty(obj: Record<string, unknown>, pathStr: string, value: unknown): void {
  const parts = pathStr.split('.');
  let curr: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const p = parts[i]!;
    if (typeof curr[p] !== 'object' || curr[p] === null) {
      curr[p] = {};
    }
    curr = curr[p] as Record<string, unknown>;
  }
  curr[parts[parts.length - 1]!] = value;
}

export function deepMergeDefaultsObject(
  target: Record<string, unknown>,
  defaults: Record<string, unknown>
): void {
  for (const [key, val] of Object.entries(defaults)) {
    if (val === undefined) continue;
    if (
      typeof val === 'object' &&
      val !== null &&
      !Array.isArray(val) &&
      typeof target[key] === 'object' &&
      target[key] !== null &&
      !Array.isArray(target[key])
    ) {
      deepMergeDefaultsObject(
        target[key] as Record<string, unknown>,
        val as Record<string, unknown>
      );
    } else if (target[key] === undefined) {
      target[key] = typeof val === 'object' && val !== null ? structuredClone(val) : val;
    }
  }
}

export function buildTaskExpectedConfigTree(
  tasks: readonly AuditTaskDefinition[]
): Map<string, { tasks: AuditTaskDefinition[]; expectedTree: Record<string, unknown> }> {
  const byRoot = new Map<
    string,
    { tasks: AuditTaskDefinition[]; expectedTree: Record<string, unknown> }
  >();

  for (const task of tasks) {
    if (!task.configKey || task.configKey === 'none' || task.configKey === 'core') {
      continue;
    }
    if (
      !task.defaultConfig ||
      typeof task.defaultConfig !== 'object' ||
      Object.keys(task.defaultConfig).length === 0
    ) {
      continue;
    }

    const parts = task.configKey.split('.');
    const rootKey = parts[0]!;
    let entry = byRoot.get(rootKey);
    if (!entry) {
      entry = { tasks: [], expectedTree: {} };
      byRoot.set(rootKey, entry);
    }
    entry.tasks.push(task);

    const subParts = parts.slice(1);
    if (subParts.length > 0) {
      const lastToken = subParts[subParts.length - 1]!;
      if (lastToken in task.defaultConfig) {
        subParts.pop();
      }
    }

    let targetContainer = entry.expectedTree;
    for (const sub of subParts) {
      if (
        typeof targetContainer[sub] !== 'object' ||
        targetContainer[sub] === null ||
        Array.isArray(targetContainer[sub])
      ) {
        targetContainer[sub] = {};
      }
      targetContainer = targetContainer[sub] as Record<string, unknown>;
    }

    deepMergeDefaultsObject(targetContainer, task.defaultConfig);
  }

  return byRoot;
}

export function collectConfigSectionsFromTasks(
  tasks: readonly AuditTaskDefinition[]
): Record<string, Record<string, unknown>> {
  const sections: Record<string, Record<string, unknown>> = {};
  const byRoot = buildTaskExpectedConfigTree(tasks);
  for (const [rootKey, { expectedTree }] of byRoot.entries()) {
    sections[rootKey] = expectedTree;
  }
  return sections;
}

export function buildUnifiedExpectedConfigTree(
  tasks: readonly AuditTaskDefinition[]
): Record<string, Record<string, unknown>> {
  const unified: Record<string, Record<string, unknown>> = {};

  // Always seed all canonical object sections from DEFAULT_AUDIT_CONFIG (zero implicit runtime defaults)
  for (const [key, val] of Object.entries(DEFAULT_AUDIT_CONFIG)) {
    if (isConfigurableSectionEntry(key, val)) {
      unified[key] = structuredClone(val);
    }
  }

  // Dynamically merge sovereign subauditor defaultConfig contracts
  const taskSections = collectConfigSectionsFromTasks(tasks);
  for (const [rootKey, taskTree] of Object.entries(taskSections)) {
    if (!unified[rootKey]) {
      unified[rootKey] = structuredClone(taskTree);
    } else {
      deepMergeDefaultsObject(unified[rootKey], taskTree);
    }
  }

  return unified;
}

function filterPathsArrayOnDisk(
  container: Record<string, unknown>,
  key: string,
  projectRoot: string,
  predicate: (resolvedPath: string) => boolean = fs.existsSync
): void {
  const val = container[key];
  if (!Array.isArray(val)) return;
  container[key] = val.filter(
    (item): item is string => typeof item === 'string' && predicate(path.resolve(projectRoot, item))
  );
}

function pruneEmptyFilteredPaths(
  container: Record<string, unknown>,
  key: string,
  projectRoot: string
): void {
  filterPathsArrayOnDisk(container, key, projectRoot);
  if (Array.isArray(container[key]) && container[key].length === 0) {
    delete container[key];
  }
}

export function applyFilesystemConstraintsToExpectedTree(
  unified: Record<string, Record<string, unknown>>,
  rawConfig: unknown,
  projectRoot?: string
): void {
  if (!projectRoot) return;
  const rawObj =
    typeof rawConfig === 'object' && rawConfig !== null
      ? (rawConfig as Record<string, unknown>)
      : {};
  const rawPersistence =
    typeof rawObj.persistence === 'object' && rawObj.persistence !== null
      ? (rawObj.persistence as Record<string, unknown>)
      : {};
  const engine = typeof rawPersistence.engine === 'string' ? rawPersistence.engine : undefined;

  const pathsTree = unified.paths;
  if (pathsTree) {
    const hasRealRootContent = (resolvedPath: string): boolean =>
      hasNonPlaceholderFile(resolvedPath, projectRoot);
    for (const rootKey of PATH_ROOT_KEYS) {
      filterPathsArrayOnDisk(pathsTree, String(rootKey), projectRoot, hasRealRootContent);
    }
    filterPathsArrayOnDisk(pathsTree, 'toolingFiles', projectRoot);

    const rawMigrationsDir =
      typeof pathsTree.migrationsDir === 'string' ? pathsTree.migrationsDir : '';
    const expectedMigrations = engine === 'sqlite' ? 'database/migrations' : rawMigrationsDir;
    if (
      engine === 'none' ||
      !expectedMigrations ||
      !fs.existsSync(path.resolve(projectRoot, expectedMigrations))
    ) {
      delete pathsTree.migrationsDir;
    } else {
      pathsTree.migrationsDir = expectedMigrations;
    }
  }

  const persistenceTree = unified.persistence;
  if (persistenceTree) {
    const supabaseDir =
      typeof persistenceTree.supabaseDir === 'string' ? persistenceTree.supabaseDir : 'supabase';
    if (!fs.existsSync(path.resolve(projectRoot, supabaseDir))) {
      delete persistenceTree.supabaseDir;
    }
    for (const dbPathKey of ['allowedDatabaseDirs', 'allowedDatabaseFiles']) {
      pruneEmptyFilteredPaths(persistenceTree, dbPathKey, projectRoot);
    }
  }
}

export function syncAuditorVersionInConfigFile(configFilePath: string, version: string): boolean {
  if (!fs.existsSync(configFilePath)) return false;

  if (configFilePath.endsWith('.json')) {
    try {
      const content = fs.readFileSync(configFilePath, 'utf8');
      const json = JSON.parse(content) as Record<string, unknown>;
      if (json.auditorVersion === version) return false;
      json.auditorVersion = version;
      fs.writeFileSync(configFilePath, JSON.stringify(json, null, 2) + '\n', 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  return syncAuditorVersionInTsFile(configFilePath, version);
}

export function createDefaultAuditConfigContent(
  packageName = 'Project',
  tasks: readonly AuditTaskDefinition[] = [],
  projectRoot?: string
): string {
  const unified = buildUnifiedExpectedConfigTree(tasks);
  applyFilesystemConstraintsToExpectedTree(unified, {}, projectRoot);
  const defaultDto: Record<string, unknown> = {
    name: packageName,
    auditorVersion: AUDITOR_VERSION,
    ...unified
  };

  const importDecl = ts.factory.createImportDeclaration(
    undefined,
    ts.factory.createImportClause(
      false,
      undefined,
      ts.factory.createNamedImports([
        ts.factory.createImportSpecifier(
          false,
          undefined,
          ts.factory.createIdentifier('defineAuditConfig')
        )
      ])
    ),
    ts.factory.createStringLiteral('@francogp/auditor', true)
  );

  const exportDecl = ts.factory.createExportAssignment(
    undefined,
    false,
    ts.factory.createCallExpression(ts.factory.createIdentifier('defineAuditConfig'), undefined, [
      dtoValueToTsExpression(defaultDto)
    ])
  );

  const importCode = formatTsNodeTwoSpaceIndent(importDecl);
  const exportCode = formatTsNodeTwoSpaceIndent(exportDecl);

  return `${importCode}\n\n${exportCode}\n`;
}

export interface MissingSectionEntry {
  tasks: AuditTaskDefinition[];
  defaultConfig: Record<string, unknown>; // open-record: Default section configuration mapping
  missingTree: Record<string, unknown>; // open-record: Missing sub-tree dictionary
  missingPaths: string[]; // List of dot-separated paths for missing sections or sub-configurations
}

const EXEMPTION_ARRAY_KEY_PATTERN =
  /^(?:exempt|ignore|allowed|allowList|allows|disabled|safe|acknowledged)|(?:Exemptions|ExemptTokens|Whitelist|AllowList)$/;

function computePropertyMissingDiff(
  expectedVal: unknown,
  currentVal: unknown,
  rootKey?: string
): unknown {
  if (currentVal === undefined) {
    if (typeof expectedVal === 'object' && expectedVal !== null && !Array.isArray(expectedVal)) {
      return computeMissingConfigDiff(expectedVal, undefined, false, rootKey);
    }
    return expectedVal;
  }
  if (Array.isArray(expectedVal) && Array.isArray(currentVal)) {
    const missingElements = expectedVal.filter((item) => !currentVal.includes(item));
    return missingElements.length > 0 ? missingElements : undefined;
  }
  if (typeof expectedVal === 'object' && expectedVal !== null && !Array.isArray(expectedVal)) {
    return computeMissingConfigDiff(expectedVal, currentVal, false, rootKey);
  }
  return undefined;
}

const EMPTY_ARRAY_MATERIALIZED_SECTIONS: ReadonlySet<string> = new Set(['paths']);

function shouldPreserveEmptyArrays(rootKey?: string): boolean {
  return rootKey !== undefined && EMPTY_ARRAY_MATERIALIZED_SECTIONS.has(rootKey);
}

function filterEmptyDefaults(
  expected: Record<string, unknown>,
  preserveEmptyArrays = false
): unknown {
  const filtered: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(expected)) {
    if (v === undefined) continue;
    if (!preserveEmptyArrays && Array.isArray(v) && v.length === 0) continue;
    if (typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).length === 0)
      continue;
    filtered[k] = structuredClone(v);
  }
  return Object.keys(filtered).length > 0 ? filtered : undefined;
}

function isSectionDisabled(current: unknown): boolean {
  if (typeof current !== 'object' || current === null) return false;
  const c = current as Record<string, unknown>;
  return c.enabled === false || c.engine === 'none';
}

function isSupabaseExclusiveKey(
  key: string,
  current: Record<string, unknown>,
  rootKey?: string
): boolean {
  if (rootKey !== 'persistence') return false;
  const engine = typeof current.engine === 'string' ? current.engine : undefined;
  return isSupabaseExclusivePersistenceKey(key, engine);
}

function diffObjectProperties(
  expected: Record<string, unknown>,
  current: Record<string, unknown>,
  rootKey?: string
): Record<string, unknown> | undefined {
  const missingObj: Record<string, unknown> = {};
  const preserveEmptyArrays = shouldPreserveEmptyArrays(rootKey);

  for (const [key, expectedVal] of Object.entries(expected)) {
    if (expectedVal === undefined) continue;
    if (!preserveEmptyArrays && Array.isArray(expectedVal) && expectedVal.length === 0) continue;
    if (
      typeof expectedVal === 'object' &&
      expectedVal !== null &&
      !Array.isArray(expectedVal) &&
      Object.keys(expectedVal).length === 0
    ) {
      continue;
    }

    if (isSupabaseExclusiveKey(key, current, rootKey)) continue;

    const currentVal = Reflect.get(current, key);
    if (
      Array.isArray(expectedVal) &&
      Array.isArray(currentVal) &&
      EXEMPTION_ARRAY_KEY_PATTERN.test(key)
    ) {
      continue;
    }
    const diff = computePropertyMissingDiff(expectedVal, currentVal, rootKey);
    if (diff !== undefined) {
      missingObj[key] = diff;
    }
  }
  return Object.keys(missingObj).length > 0 ? missingObj : undefined;
}

export function computeMissingConfigDiff(
  expected: unknown,
  current: unknown,
  _isRootLevel = true,
  rootKey?: string
): unknown {
  if (current === undefined) {
    if (typeof expected === 'object' && expected !== null && !Array.isArray(expected)) {
      return filterEmptyDefaults(
        expected as Record<string, unknown>,
        shouldPreserveEmptyArrays(rootKey)
      );
    }
    return expected;
  }

  if (isSectionDisabled(current)) {
    return undefined;
  }

  if (
    typeof expected === 'object' &&
    expected !== null &&
    !Array.isArray(expected) &&
    typeof current === 'object' &&
    current !== null &&
    !Array.isArray(current)
  ) {
    return diffObjectProperties(
      expected as Record<string, unknown>,
      current as Record<string, unknown>,
      rootKey
    );
  }

  return undefined;
}

export function extractMissingConfigPaths(
  prefix: string,
  missingTree: Record<string, unknown>,
  currentVal?: unknown
): string[] {
  const paths: string[] = [];
  for (const [key, val] of Object.entries(missingTree)) {
    const fullPath = prefix ? `${prefix}.${key}` : key;
    const currentChild =
      typeof currentVal === 'object' && currentVal !== null
        ? Reflect.get(currentVal, key)
        : undefined;

    if (currentChild === undefined) {
      paths.push(fullPath);
    } else if (typeof val === 'object' && val !== null && !Array.isArray(val)) {
      const subPaths = extractMissingConfigPaths(
        fullPath,
        val as Record<string, unknown>,
        currentChild
      );
      if (subPaths.length > 0) {
        paths.push(...subPaths);
      } else {
        paths.push(fullPath);
      }
    } else {
      paths.push(fullPath);
    }
  }
  return paths;
}

export function collectMissingSections(
  tasks: readonly AuditTaskDefinition[],
  rawConfig: unknown,
  projectRoot?: string
): Map<string, MissingSectionEntry> {
  const missingByRootKey = new Map<string, MissingSectionEntry>();
  const byRoot = buildTaskExpectedConfigTree(tasks);
  const unified = buildUnifiedExpectedConfigTree(tasks);
  applyFilesystemConstraintsToExpectedTree(unified, rawConfig, projectRoot);

  for (const [rootKey, expectedTree] of Object.entries(unified)) {
    const rootTasks = byRoot.get(rootKey)?.tasks ?? [];
    let currentVal: unknown;
    if (typeof rawConfig === 'object' && rawConfig !== null) {
      if (rootKey === 'stylelint') {
        const stylesConfig = Reflect.get(rawConfig, 'styles') as
          | Record<string, unknown>
          | undefined;
        const stylelintConfig = Reflect.get(rawConfig, 'stylelint');
        currentVal =
          stylelintConfig !== undefined
            ? stylelintConfig
            : stylesConfig && typeof stylesConfig === 'object'
              ? (stylesConfig.stylelint ?? stylesConfig)
              : undefined;
      } else {
        currentVal = Reflect.get(rawConfig, rootKey);
      }
    }

    const missingDiff = computeMissingConfigDiff(expectedTree, currentVal, true, rootKey) as
      | Record<string, unknown>
      | undefined;

    if (missingDiff && Object.keys(missingDiff).length > 0) {
      const missingPaths = extractMissingConfigPaths(rootKey, missingDiff, currentVal);
      missingByRootKey.set(rootKey, {
        tasks: rootTasks,
        defaultConfig: expectedTree,
        missingTree: missingDiff,
        missingPaths
      });
    }
  }

  return missingByRootKey;
}

export type AuditConfigRuleId =
  | 'audit-config-missing-path'
  | 'audit-config-missing-file'
  | 'audit-config-invalid-extension'
  | 'audit-config-missing-gitignore-entry'
  | 'audit-config-missing-section'
  | 'audit-config-unknown-field'
  | 'audit-config-critical-violation'
  | 'audit-config-unacknowledged-degradation'
  | 'audit-config-ratchet-relaxation'
  | 'audit-config-duplicate-key'
  | 'audit-config-duplicate-entry'
  | 'audit-config-missing-enabled'
  | 'audit-config-untracked-style-root'
  | 'audit-config-invalid-supabase-docker';

export const AUDIT_CONFIG_RULES: readonly AuditConfigRuleId[] = [
  'audit-config-missing-path',
  'audit-config-missing-file',
  'audit-config-invalid-extension',
  'audit-config-missing-gitignore-entry',
  'audit-config-missing-section',
  'audit-config-unknown-field',
  'audit-config-critical-violation',
  'audit-config-unacknowledged-degradation',
  'audit-config-ratchet-relaxation',
  'audit-config-duplicate-key',
  'audit-config-duplicate-entry',
  'audit-config-missing-enabled',
  'audit-config-untracked-style-root',
  'audit-config-invalid-supabase-docker'
] as const;

export const PATH_ROOT_KEYS: readonly (keyof AuditEngineConfig['paths'])[] = [
  'srcRoots',
  'testRoots',
  'e2eRoots',
  'integrationRoots',
  'scriptsRoots',
  'codeRoots',
  'dataRoots',
  'componentsRoots',
  'viewsRoots',
  'storesRoots',
  'composablesRoots',
  'typesRoots',
  'stylesRoots',
  'logicRoots',
  'cliRoots'
];

export interface ValidateAuditConfigOptions {
  readonly projectRoot?: string;
  readonly tasks?: readonly AuditTaskDefinition[];
}

export const AUDIT_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<AuditConfigRuleId> = {
  id: 'audit-config',
  file: AUDIT_CONFIG_FILE,
  candidateFiles: [AUDIT_CONFIG_FILE, '.auditor/audit.config.json'],
  description: 'Auditor configuration in .auditor/',
  ruleId: 'audit-config-missing-file',
  generateDefaultContent: async (ctx) => {
    const legacy = LEGACY_ROOT_CONFIG_FILES.find((f) =>
      fs.existsSync(path.resolve(ctx.projectRoot, f))
    );
    if (legacy) {
      migrateLegacyAuditConfig(ctx.projectRoot);
      const migratedPath = path.resolve(ctx.projectRoot, AUDIT_CONFIG_FILE);
      if (fs.existsSync(migratedPath)) {
        return fs.readFileSync(migratedPath, 'utf-8');
      }
    }
    const pkg = tryOrNull(() => getPackageJson(ctx.projectRoot));
    const pkgName = pkg?.name ?? ctx.packageName ?? 'Project';
    const tasks = await import('../../cli/auditScanner.ts')
      .then((m) =>
        m.discoverAuditors({ projectRoot: ctx.projectRoot, withBuild: true, speed: 'full' })
      )
      .catch(() => []);
    return createDefaultAuditConfigContent(pkgName, tasks, ctx.projectRoot);
  },
  customMissingMessage: (ctx, file) => {
    const legacy = LEGACY_ROOT_CONFIG_FILES.find((f) =>
      fs.existsSync(path.resolve(ctx.projectRoot, f))
    );
    if (legacy) {
      return `Configuration error: root-level ${legacy} is no longer supported. Run "auditor fix" to move it to ${file}.`;
    }
    return `Configuration error: ${file} does not exist. Run "auditor fix" to initialize default configuration.`;
  },
  customMissingFile: (ctx, defaultFile) => {
    const legacy = LEGACY_ROOT_CONFIG_FILES.find((f) =>
      fs.existsSync(path.resolve(ctx.projectRoot, f))
    );
    return legacy ?? defaultFile;
  }
};

export class ValidateAuditConfigAuditor extends BaseAuditor<AuditConfigRuleId> {
  protected override readonly allowConfigLoadFailure = true;
  private readonly providedTasks?: readonly AuditTaskDefinition[];

  public constructor(options: ValidateAuditConfigOptions = {}) {
    const projectRoot = options.projectRoot || process.cwd();

    super({
      ruleFixers: {},
      fixableRuleIds: [
        'audit-config-missing-section',
        'audit-config-missing-file',
        'audit-config-missing-gitignore-entry',
        'audit-config-critical-violation',
        'audit-config-unknown-field',
        'audit-config-missing-enabled',
        'audit-config-duplicate-entry'
      ],
      usesThirdPartyTool: false,
      requiredPermissions: [],
      ruleCapabilities: createRuleCapabilities(AUDIT_CONFIG_RULES, {
        speed: 'light',
        phase: 'setup',
        md: false,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      configFiles: [AUDIT_CONFIG_REQUIREMENT],
      id: 'validate_audit_config',
      name: 'Audit Configuration Integrity Validator',
      description: 'Validates auditor configuration in .auditor/',
      family: 'architecture',
      ruleIds: AUDIT_CONFIG_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(AUDIT_CONFIG_RULES, 'setup'),
      packageName: 'Config',
      icon: '⚙️',
      configKey: 'gitIgnore.enabled',
      defaultConfig: {
        enabled: true,
        extraRequiredEntries: []
      },
      criticalConfig: {},
      ruleDescriptions: {
        'audit-config-missing-path': 'Configured path does not exist',
        'audit-config-missing-file': 'Configured file does not exist',
        'audit-config-invalid-extension': 'Configured extension does not exist',
        'audit-config-missing-gitignore-entry': 'Missing entry in .gitignore',
        'audit-config-missing-section': 'Missing section in audit.config',
        'audit-config-unknown-field': 'Unrecognized field in config',
        'audit-config-critical-violation': 'Critical configuration violation',
        'audit-config-unacknowledged-degradation': 'Undocumented coverage degradation',
        'audit-config-ratchet-relaxation': 'Unauthorized rule relaxation (ratchet)',
        'audit-config-duplicate-key': 'Duplicate property in config',
        'audit-config-duplicate-entry': 'Duplicate entry in array',
        'audit-config-missing-enabled': 'Subsystem missing enabled',
        'audit-config-untracked-style-root': 'Untracked style root outside config',
        'audit-config-invalid-supabase-docker': 'Invalid supabaseDocker configuration'
      },
      ruleRemediations: {
        'audit-config-missing-path':
          '📖 REMEDIATION GUIDE: audit-config-missing-path\n' +
          '1. Root Cause: A directory path declared in `config.paths` does not exist on the project filesystem.\n' +
          '2. Diagnosis: Compare the paths defined in `.auditor/audit.config.ts` against actual folders in your repository.\n' +
          '3. Canonical Solution: If the directory was renamed or moved, update `.auditor/audit.config.ts`. If optional or not yet created, remove it from configuration (or create the directory with real files before declaring it).\n' +
          '4. Example / Auto-fix command:\n' +
          '   Update `.auditor/audit.config.ts` with correct paths.',
        'audit-config-missing-file':
          '📖 REMEDIATION GUIDE: audit-config-missing-file\n' +
          '1. Root Cause: The primary auditor configuration file `.auditor/audit.config.ts` (or `audit.config.json`) was not found.\n' +
          '2. Diagnosis: Check whether `.auditor/audit.config.ts` exists in the project root.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` or `auditor fix` to automatically generate the canonical configuration file with default settings.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'audit-config-invalid-extension':
          '📖 REMEDIATION GUIDE: audit-config-invalid-extension\n' +
          '1. Root Cause: An extension or plugin declared in `config.extensions` could not be resolved on disk, fails compilation, or violates BaseAuditor constructor contracts.\n' +
          '2. Diagnosis: Inspect the target extension file reported in the violation and its runtime compilation/instantiation error message.\n' +
          '3. Canonical Solution: Ensure the extension file exists, compiles cleanly, and subclasses `BaseAuditor`. If missing `requiredPermissions`, declare `requiredPermissions: []` in constructor options. If using `hasLineSuppression`, replace it with `hasPrecedingComment`.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Verify `extensions: ["./scripts/auditors/my_audit.ts"]` in `.auditor/audit.config.ts` and ensure `super({ ..., requiredPermissions: [] })`.',
        'audit-config-missing-gitignore-entry':
          '📖 REMEDIATION GUIDE: audit-config-missing-gitignore-entry\n' +
          '1. Root Cause: Mandatory entries governed by the auditor (e.g., `scratch/`, `coverage/`) are missing from `.gitignore`.\n' +
          '2. Diagnosis: Inspect `.gitignore` against required auditor artifact paths.\n' +
          '3. Canonical Solution: Run `auditor fix` to automatically inject missing gitignore entries, or add them manually.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'audit-config-missing-section':
          '📖 REMEDIATION GUIDE: audit-config-missing-section\n' +
          '1. Root Cause: An active sub-auditor requires a specific configuration section in `.auditor/audit.config.ts` that is currently missing.\n' +
          '2. Diagnosis: Identify the missing configuration section mentioned in the report.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` to automatically inject the missing section with canonical default values via TypeScript AST.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'audit-config-unknown-field':
          '📖 REMEDIATION GUIDE: audit-config-unknown-field\n' +
          '1. Root Cause: An unrecognized property or key was found in `.auditor/audit.config.ts` (obsolete or misspelled key).\n' +
          '2. Diagnosis: Review the field name reported in `.auditor/audit.config.ts` for typographical errors.\n' +
          '3. Canonical Solution: Remove obsolete keys or rename them to the canonical modern schema.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Remove unknown property from `.auditor/audit.config.ts`.',
        'audit-config-critical-violation':
          '📖 REMEDIATION GUIDE: audit-config-critical-violation\n' +
          '1. Root Cause: Configuration violates an immutable framework policy (e.g. omitting mandatory strict values or setting prohibited overrides).\n' +
          '2. Diagnosis: Read the technical explanation in the violation message.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` to restore the immutable required baseline, or update the configuration accordingly.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'audit-config-unacknowledged-degradation':
          '📖 REMEDIATION GUIDE: audit-config-unacknowledged-degradation\n' +
          '1. Root Cause: Paths declared in `config.paths` contain files whose silenced rules are not documented in `coverage.acknowledgedDegradations`.\n' +
          '2. Diagnosis: Check unacknowledged degradation paths reported by the auditor.\n' +
          '3. Canonical Solution: Declare acknowledged degradation policies with canonical globs and rationales in `coverage.acknowledgedDegradations`, or remove the silenced rules from source code.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Review and declare in `coverage.acknowledgedDegradations` manually if strictly justified.',
        'audit-config-ratchet-relaxation':
          '📖 REMEDIATION GUIDE: audit-config-ratchet-relaxation\n' +
          '1. Root Cause: Configuration rules or exemptions were relaxed relative to online origin/main without explicit user authorization.\n' +
          '2. Diagnosis: Check the generated RELAX-<8hex> code and the list of relaxed rules, added exemptions, lowered floors, or raised ceilings.\n' +
          '3. Canonical Solution: Hardening rules is permitted with zero friction. To accept a relaxation genuinely requested by the human programmer, confirm the RELAX-<8hex> code directly in Antigravity chat.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Revert the relaxed configuration or ask the human user to confirm RELAX-<8hex> in chat.',
        'audit-config-duplicate-key':
          '📖 REMEDIATION GUIDE: audit-config-duplicate-key\n' +
          '1. Root Cause: A configuration property was declared multiple times in the same object literal in `.auditor/audit.config.ts`. In JavaScript, later properties silently overwrite earlier declarations, wiping out configurations.\n' +
          '2. Diagnosis: Inspect the lines reported in the violation to locate the duplicate key and its original declaration.\n' +
          '3. Canonical Solution: Merge the options into a single consolidated configuration block and delete the duplicate declaration.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Consolidate all properties of the section into a single block.',
        'audit-config-duplicate-entry':
          '📖 REMEDIATION GUIDE: audit-config-duplicate-entry\n' +
          '1. Root Cause: An array property (such as `paths.srcRoots`, `coverage.exemptGlobs`, or `vitePlusConfig.lint.plugins`) contains duplicate entries.\n' +
          '2. Diagnosis: Inspect the reported array and locate the duplicate element.\n' +
          '3. Canonical Solution: Remove redundant elements so each entry is unique, or run `npm run auditor:fix`.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'audit-config-missing-enabled':
          '📖 REMEDIATION GUIDE: audit-config-missing-enabled\n' +
          '1. Root Cause: A declared configuration subsystem in `.auditor/audit.config.ts` omits the mandatory `enabled: boolean` property.\n' +
          '2. Diagnosis: Check the subsystem on the reported line to see if `enabled: true` or `enabled: false` is missing.\n' +
          '3. Canonical Solution: Add `enabled: true` (or `enabled: false`) to the subsystem block, or run `npm run auditor:fix` to auto-inject it.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'audit-config-untracked-style-root':
          '📖 REMEDIATION GUIDE: audit-config-untracked-style-root\n' +
          '1. Root Cause: `.scss` or `.css` files exist on disk outside `paths.stylesRoots` and `paths.srcRoots` without an explicit entry in `paths.ignoreGlobs` or `coverage.exemptGlobs`, causing style/GSAP auditors to silently skip them.\n' +
          '2. Diagnosis: Inspect the untracked stylesheet directory reported in the violation.\n' +
          '3. Canonical Solution: Either add the directory to `paths.stylesRoots` (to audit it) or explicitly exclude it in `paths.ignoreGlobs` / `coverage.exemptGlobs`.\n' +
          '4. Example:\n' +
          '   `paths: { stylesRoots: ["src/styles", "public/css"] }` or `paths: { ignoreGlobs: ["public/css/**"] }`',
        'audit-config-invalid-supabase-docker':
          '📖 REMEDIATION GUIDE: audit-config-invalid-supabase-docker\n' +
          '1. Root Cause: `supabaseDocker.enabled` is true in `.auditor/audit.config.ts`, but required fields for the active profiles (`projectSlug`, `upstreamRef`, `supabaseDir`, `masterEnvFile`, `postgres.expectedMajor`, or active profile ports/volumes/images) are missing or invalid.\n' +
          '2. Diagnosis: Review each reported field error.\n' +
          '3. Canonical Solution: Provide explicit, non-empty values for every active `supabaseDocker` field in `.auditor/audit.config.ts`.'
      },
      coverage: {
        include: [path.posix.join(AUDITOR_DIR, '*.{ts,json}'), '.gitignore']
      },
      projectRoot
    });
    this.providedTasks = options.tasks;
  }

  public override async runAudit(): Promise<void> {
    let ensured: { resolvedPath: string; created: boolean } | null = null;
    await this.runSubAuditor('audit-config-missing-file', async () => {
      const requirement = this.configFiles[0] ?? AUDIT_CONFIG_REQUIREMENT;
      ensured = await this.ensureConfigFile(requirement);
    });

    if (!ensured) {
      return;
    }
    this.recordScanned(AUDIT_CONFIG_FILE);
    if (fs.existsSync(path.resolve(this.projectRoot, '.gitignore')))
      this.recordScanned('.gitignore');
    this.cachedAstViolations = null;

    if (this.isFixActive()) {
      const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
      if (fs.existsSync(configFilePath)) {
        appendMissingSectionsToConfigFile(configFilePath, {});
      }
    }

    this.runSubAuditorSync('audit-config-duplicate-key', () => {
      this.verifyAstDuplicateKeys();
    });

    this.runSubAuditorSync('audit-config-duplicate-entry', () => {
      this.verifyAstDuplicateEntries();
    });

    this.runSubAuditorSync('audit-config-missing-enabled', () => {
      this.verifyAstMissingEnabled();
    });

    let config: AuditEngineConfig;
    try {
      config = await loadAuditConfig(this.projectRoot);
    } catch {
      // If load fails (e.g. duplicate keys detected early), AST violations above already report the cause
      return;
    }

    const baselineFile =
      config.ratchet?.baselineFile ?? path.posix.join(AUDITOR_DIR, 'audit-baseline.json');
    if (fs.existsSync(path.resolve(this.projectRoot, baselineFile))) {
      this.recordScanned(baselineFile);
    }

    const tasks =
      this.providedTasks ??
      (await discoverAuditors({
        projectRoot: this.projectRoot,
        withBuild: true,
        speed: 'full'
      }).catch(() => []));

    await this.runSubAuditor('audit-config-missing-section', async () => {
      await this.verifyRequiredSections(config, tasks);
    });

    await this.runSubAuditor('audit-config-critical-violation', async () => {
      await this.verifyCriticalConfigurations(config, tasks);
    });

    this.runSubAuditorSync('audit-config-unacknowledged-degradation', () => {
      this.verifyUnacknowledgedDegradations(config);
    });

    this.runSubAuditorSync('audit-config-unknown-field', () => {
      this.verifyUnknownFields(config, tasks);
    });

    this.runSubAuditorSync('audit-config-missing-path', () => {
      this.verifyPathRoots(config);
      this.verifyPersistencePaths(config);
      this.verifyDomainAndStylePaths(config);
    });

    await this.runSubAuditor('audit-config-invalid-extension', async () => {
      await this.verifyExtensionPaths(config);
    });

    await this.runSubAuditor('audit-config-missing-gitignore-entry', async () => {
      await this.verifyGitIgnore(config);
    });

    this.runSubAuditorSync('audit-config-ratchet-relaxation', () => {
      this.verifyConfigRatchet(config);
    });

    this.runSubAuditorSync('audit-config-untracked-style-root', () => {
      this.verifyUntrackedStyleRoots(config);
    });

    this.runSubAuditorSync('audit-config-invalid-supabase-docker', () => {
      if (!config.supabaseDocker?.enabled) return;
      const errors = validateSupabaseDockerConfig(config.supabaseDocker);
      for (const message of errors) {
        this.addViolation({
          ruleId: 'audit-config-invalid-supabase-docker',
          severity: 'error',
          file: AUDIT_CONFIG_FILE,
          line: 1,
          message
        });
      }
    });
  }

  private cachedAstViolations: readonly AuditConfigAstViolation[] | null = null;

  private getAstViolations(): readonly AuditConfigAstViolation[] {
    if (this.cachedAstViolations !== null) {
      return this.cachedAstViolations;
    }
    const configPath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
    if (!fs.existsSync(configPath)) {
      this.cachedAstViolations = [];
      return [];
    }
    try {
      const sourceText = fs.readFileSync(configPath, 'utf-8');
      this.cachedAstViolations = validateAuditConfigAst(sourceText, AUDIT_CONFIG_FILE);
      return this.cachedAstViolations;
    } catch {
      this.cachedAstViolations = [];
      return [];
    }
  }

  private verifyAstDuplicateKeys(): void {
    const violations = this.getAstViolations().filter(
      (v) => v.ruleId === 'audit-config-duplicate-key'
    );
    for (const v of violations) {
      this.addViolation({
        ruleId: 'audit-config-duplicate-key',
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: v.line,
        message: v.message,
        context: v.key
      });
    }
  }

  private processFixableAstViolations(
    ruleId: 'audit-config-duplicate-entry' | 'audit-config-missing-enabled',
    fixFn: (configPath: string, violation: AuditConfigAstViolation) => boolean
  ): void {
    const configPath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
    const violations = this.getAstViolations().filter((v) => v.ruleId === ruleId);
    for (const v of violations) {
      if (this.isFixActive()) {
        const fixed = fixFn(configPath, v);
        if (fixed) {
          this.cachedAstViolations = null;
          continue;
        }
      }
      this.addViolation({
        ruleId,
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: v.line,
        message: v.message,
        context: v.key,
        fixable: true
      });
    }
  }

  private verifyAstDuplicateEntries(): void {
    this.processFixableAstViolations('audit-config-duplicate-entry', (configPath, v) =>
      deduplicateArrayElementsInFileAst(configPath, v.path)
    );
  }

  private verifyAstMissingEnabled(): void {
    this.processFixableAstViolations('audit-config-missing-enabled', (configPath, v) =>
      injectMissingEnabledAst(configPath, v.key)
    );
  }

  private verifyConfigRatchet(config: AuditEngineConfig): void {
    const ratchetRes = auditConfigRatchet(this.projectRoot, config._rawConfig ?? config);
    if (!ratchetRes.passed) {
      for (const rel of ratchetRes.relaxations) {
        this.addViolation({
          ruleId: 'audit-config-ratchet-relaxation',
          severity: 'error',
          file: rel.file,
          line: 1,
          message: `[Config Ratchet] Unauthorized rule relaxation detected in ${rel.path}: ${rel.description}. Authorization code: '${ratchetRes.relaxationCode}'. Confirm in Antigravity chat to proceed.`,
          context: rel.path
        });
      }
    }
  }

  private verifyUnknownFields(
    config: AuditEngineConfig,
    tasks: readonly AuditTaskDefinition[]
  ): void {
    const rawConfig = config._rawConfig ?? {};
    if (typeof rawConfig !== 'object' || rawConfig === null) return;

    this.verifyUnknownTopLevelSections(rawConfig, tasks);
    this.verifyUnknownSubSectionFields(
      'paths',
      rawConfig.paths,
      new Set(Object.keys(DEFAULT_AUDIT_CONFIG.paths))
    );
    this.verifyUnknownSubSectionFields(
      'constants',
      rawConfig.constants,
      new Set(Object.keys(DEFAULT_AUDIT_CONFIG.constants ?? {}))
    );
    this.verifyUnknownBundleFields(rawConfig);
  }

  private verifyUnknownBundleFields(rawConfig: Record<string, unknown>): void {
    const rawBundle = rawConfig.bundle;
    if (typeof rawBundle !== 'object' || rawBundle === null) return;

    const validBundleKeys = new Set([
      'enabled',
      'statsFile',
      'distDir',
      'exemptChunkPrefixes',
      'maxClientChunkWarnBytes',
      'maxClientChunkErrorBytes',
      'budgets',
      'duplicateModuleThresholdBytes',
      'topModulesLimit',
      'forbiddenUiImports'
    ]);

    for (const key of Object.keys(rawBundle)) {
      if (!validBundleKeys.has(key)) {
        this.addViolation({
          ruleId: 'audit-config-unknown-field',
          severity: 'error',
          file: AUDIT_CONFIG_FILE,
          line: 1,
          message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown or legacy field "bundle.${key}". This field is not supported. Please remove it.`,
          context: `bundle.${key}`
        });
      }
    }

    const budgets = (rawBundle as Record<string, unknown>).budgets;
    if (Array.isArray(budgets)) {
      const validBudgetKeys = new Set(['name', 'prefix', 'matcher', 'limitBytes']);
      budgets.forEach((budgetEntry, idx) => {
        if (typeof budgetEntry !== 'object' || budgetEntry === null) return;
        for (const bKey of Object.keys(budgetEntry)) {
          if (!validBudgetKeys.has(bKey)) {
            this.addViolation({
              ruleId: 'audit-config-unknown-field',
              severity: 'error',
              file: AUDIT_CONFIG_FILE,
              line: 1,
              message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown field "bundle.budgets[${idx}].${bKey}". Canonical fields for ChunkBudgetConfig are 'name', 'prefix', 'matcher', and 'limitBytes'.`,
              context: `bundle.budgets.${bKey}`
            });
          }
        }
      });
    }
  }

  private verifyUnknownTopLevelSections(
    rawConfig: Record<string, unknown>,
    tasks: readonly AuditTaskDefinition[]
  ): void {
    const validTopLevelKeys = new Set<string>(
      Object.keys(DEFAULT_AUDIT_CONFIG).filter((k) => !k.startsWith('_'))
    );
    for (const task of tasks) {
      if (
        task.configKey &&
        task.configKey !== 'paths' &&
        task.configKey !== 'core' &&
        task.configKey !== 'none'
      ) {
        const rootKey = task.configKey.split('.')[0];
        if (rootKey) validTopLevelKeys.add(rootKey);
      }
    }

    const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
    for (const key of Object.keys(rawConfig)) {
      if (key.startsWith('_') || validTopLevelKeys.has(key)) continue;
      if (this.isFixActive()) {
        const fixed =
          key === 'eslint'
            ? migrateLegacyEslintSectionAst(configFilePath)
            : key === 'typeCheck' || key === 'validate_type_check'
              ? migrateLegacyTypeCheckSectionAst(configFilePath)
              : removeAuditConfigPropertyAst(configFilePath, key);
        if (fixed) continue;
      }
      this.addViolation({
        ruleId: 'audit-config-unknown-field',
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: 1,
        message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown or legacy top-level section "${key}". This section is not supported by @francogp/auditor. Please remove it.`,
        context: key,
        fixable: true
      });
    }
  }

  private verifyUnknownSubSectionFields(
    sectionName: 'paths' | 'constants',
    rawSection: unknown,
    validKeys: Set<string>
  ): void {
    if (typeof rawSection !== 'object' || rawSection === null) return;
    const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
    for (const key of Object.keys(rawSection)) {
      if (validKeys.has(key)) continue;
      const fieldPath = `${sectionName}.${key}`;
      if (this.isFixActive() && removeAuditConfigPropertyAst(configFilePath, fieldPath)) {
        continue;
      }
      this.addViolation({
        ruleId: 'audit-config-unknown-field',
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: 1,
        message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown or legacy field "${fieldPath}". This field is not supported. Please remove it.`,
        context: fieldPath,
        fixable: true
      });
    }
  }

  private async verifyRequiredSections(
    config: AuditEngineConfig,
    tasks: readonly AuditTaskDefinition[]
  ): Promise<void> {
    if (tasks.length === 0) return;

    const rawConfig = (config._rawConfig ?? {}) as Record<string, unknown>;
    const missingByRootKey = collectMissingSections(tasks, rawConfig, this.projectRoot);
    if (missingByRootKey.size === 0) return;

    if (this.isFixActive()) {
      this.applyMissingSectionsFix(missingByRootKey);
      return;
    }

    this.reportMissingSectionViolations(missingByRootKey, rawConfig);
  }

  private applyMissingSectionsFix(missingByRootKey: Map<string, MissingSectionEntry>): void {
    const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
    if (!fs.existsSync(configFilePath)) return;

    const sectionsToInsert: Record<string, Record<string, unknown>> = {}; // open-record: Sections dictionary
    for (const [rootKey, entry] of missingByRootKey.entries()) {
      sectionsToInsert[rootKey] =
        Object.keys(entry.missingTree).length > 0
          ? entry.missingTree
          : Object.keys(entry.defaultConfig).length > 0
            ? entry.defaultConfig
            : { enabled: true };
    }
    appendMissingSectionsToConfigFile(configFilePath, sectionsToInsert);
    resetAuditConfig();
  }

  private reportMissingSectionViolations(
    missingByRootKey: Map<string, MissingSectionEntry>,
    rawConfig: Record<string, unknown>
  ): void {
    for (const [rootKey, entry] of missingByRootKey.entries()) {
      const suiteNames = entry.tasks.map((t) => t.id).join(', ') || 'framework core';
      const isEntireSectionMissing =
        typeof rawConfig !== 'object' ||
        rawConfig === null ||
        Reflect.get(rawConfig, rootKey) === undefined;

      if (isEntireSectionMissing) {
        this.addViolation({
          ruleId: 'audit-config-missing-section',
          severity: 'error',
          file: AUDIT_CONFIG_FILE,
          line: 1,
          message: `Configuration error in ${AUDIT_CONFIG_FILE}: Missing required section "${rootKey}" declared by ${suiteNames}. Run "auditor fix" to add automatically.`,
          context: rootKey,
          fixable: true
        });
      } else {
        for (const missingPath of entry.missingPaths) {
          this.addViolation({
            ruleId: 'audit-config-missing-section',
            severity: 'error',
            file: AUDIT_CONFIG_FILE,
            line: 1,
            message: `Configuration error in ${AUDIT_CONFIG_FILE}: Missing required sub-configuration "${missingPath}" declared by ${suiteNames}. Run "auditor fix" to add automatically.`,
            context: missingPath,
            fixable: true
          });
        }
      }
    }
  }

  private resolveTaskSectionContext(
    task: AuditTaskDefinition,
    rawConfig: Record<string, unknown>
  ): { rootKey?: string; sectionConfig?: unknown } {
    const rootKey =
      task.configKey &&
      task.configKey !== 'paths' &&
      task.configKey !== 'core' &&
      task.configKey !== 'none'
        ? task.configKey.split('.')[0]
        : undefined;
    const sectionConfig = rootKey ? rawConfig[rootKey] : undefined;
    return { rootKey, sectionConfig };
  }

  private async repairCriticalMinimum(
    sectionConfig: unknown,
    rawConfig: Record<string, unknown>,
    rootKey: string | undefined,
    propPath: string,
    configuredList: unknown[],
    missing: readonly unknown[],
    repair?: AuditorCriticalConfig['repair']
  ): Promise<void> {
    if (repair) {
      await repair(sectionConfig ?? rawConfig, this.projectRoot);
      return;
    }
    if (rootKey && typeof sectionConfig === 'object' && sectionConfig !== null) {
      const merged = Array.from(new Set([...configuredList, ...missing]));
      setDeepProperty(sectionConfig as Record<string, unknown>, propPath, merged);
      const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
      if (fs.existsSync(configFilePath)) {
        appendMissingSectionsToConfigFile(configFilePath, {
          [rootKey]: sectionConfig as Record<string, unknown>
        });
      }
    }
  }

  private async verifyTaskMinimumProperty(
    task: AuditTaskDefinition,
    propPath: string,
    minList: readonly unknown[],
    sectionConfig: unknown,
    rawConfig: Record<string, unknown>,
    rootKey: string | undefined,
    rationale: string | undefined,
    repair?: AuditorCriticalConfig['repair']
  ): Promise<void> {
    const configuredVal =
      resolveConfigPath(sectionConfig, propPath) ?? resolveConfigPath(rawConfig, propPath);
    if (configuredVal === undefined) return;

    const configuredList = Array.isArray(configuredVal) ? configuredVal : [];
    const missing = minList.filter((item) => !configuredList.includes(item));
    if (missing.length === 0) return;

    if (this.isFixActive()) {
      await this.repairCriticalMinimum(
        sectionConfig,
        rawConfig,
        rootKey,
        propPath,
        configuredList,
        missing,
        repair
      );
    } else {
      this.addViolation({
        ruleId: 'audit-config-critical-violation',
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: 1,
        message: `Configuration error in ${AUDIT_CONFIG_FILE}: [${task.id}] missing required minimum values for "${propPath}": [${missing.join(', ')}]. Rationale: ${rationale}`,
        context: `${task.id}:${propPath}`
      });
    }
  }

  private async verifyTaskCriticalMinimums(
    task: AuditTaskDefinition,
    requiredMinimums: Record<string, readonly unknown[]>,
    sectionConfig: unknown,
    rawConfig: Record<string, unknown>,
    rootKey: string | undefined,
    rationale: string | undefined,
    repair?: AuditorCriticalConfig['repair']
  ): Promise<void> {
    for (const [propPath, minList] of Object.entries(requiredMinimums)) {
      await this.verifyTaskMinimumProperty(
        task,
        propPath,
        minList,
        sectionConfig,
        rawConfig,
        rootKey,
        rationale,
        repair
      );
    }
  }

  private async verifyTaskForbiddenOverrides(
    task: AuditTaskDefinition,
    forbiddenOverrides: Record<string, readonly unknown[]>,
    sectionConfig: unknown,
    rawConfig: Record<string, unknown>,
    rationale: string | undefined,
    repair?: AuditorCriticalConfig['repair']
  ): Promise<void> {
    for (const [propPath, disallowedList] of Object.entries(forbiddenOverrides)) {
      const actualVal =
        resolveConfigPath(sectionConfig, propPath) ?? resolveConfigPath(rawConfig, propPath);
      if (actualVal !== undefined && disallowedList.includes(actualVal)) {
        if (this.isFixActive() && repair) {
          await repair(sectionConfig ?? rawConfig, this.projectRoot);
        } else {
          this.addViolation({
            ruleId: 'audit-config-critical-violation',
            severity: 'error',
            file: AUDIT_CONFIG_FILE,
            line: 1,
            message: `Configuration error in ${AUDIT_CONFIG_FILE}: [${task.id}] field "${propPath}" is set to disallowed value "${typeof actualVal === 'string' ? actualVal : typeof actualVal === 'number' || typeof actualVal === 'boolean' ? String(actualVal) : JSON.stringify(actualVal)}". Rationale: ${rationale}`,
            context: `${task.id}:${propPath}`
          });
        }
      }
    }
  }

  private async verifyTaskCustomValidation(
    task: AuditTaskDefinition,
    validate: NonNullable<AuditorCriticalConfig['validate']>,
    sectionConfig: unknown,
    rawConfig: Record<string, unknown>,
    rationale: string | undefined,
    repair?: AuditorCriticalConfig['repair']
  ): Promise<void> {
    const errorMsg = validate(sectionConfig ?? rawConfig, this.projectRoot);
    if (typeof errorMsg === 'string' && errorMsg.trim().length > 0) {
      if (this.isFixActive() && repair) {
        await repair(sectionConfig ?? rawConfig, this.projectRoot);
      } else {
        this.addViolation({
          ruleId: 'audit-config-critical-violation',
          severity: 'error',
          file: AUDIT_CONFIG_FILE,
          line: 1,
          message: `Configuration error in ${AUDIT_CONFIG_FILE}: [${task.id}] ${errorMsg}. Rationale: ${rationale}`,
          context: task.id
        });
      }
    }
  }

  private async verifyTaskCriticalConfig(
    task: AuditTaskDefinition,
    rawConfig: Record<string, unknown>
  ): Promise<void> {
    if (!task.criticalConfig) return;
    const { rationale, requiredMinimums, forbiddenOverrides, validate, repair } =
      task.criticalConfig;
    const { rootKey, sectionConfig } = this.resolveTaskSectionContext(task, rawConfig);

    if (requiredMinimums) {
      await this.verifyTaskCriticalMinimums(
        task,
        requiredMinimums,
        sectionConfig,
        rawConfig,
        rootKey,
        rationale,
        repair
      );
    }
    if (forbiddenOverrides) {
      await this.verifyTaskForbiddenOverrides(
        task,
        forbiddenOverrides,
        sectionConfig,
        rawConfig,
        rationale,
        repair
      );
    }
    if (validate) {
      await this.verifyTaskCustomValidation(
        task,
        validate,
        sectionConfig,
        rawConfig,
        rationale,
        repair
      );
    }
  }

  public async verifyCriticalConfigurations(
    config: AuditEngineConfig,
    tasks: readonly AuditTaskDefinition[]
  ): Promise<void> {
    const rawConfig = (config._rawConfig ?? {}) as Record<string, unknown>;
    for (const task of tasks) {
      await this.verifyTaskCriticalConfig(task, rawConfig);
    }
  }

  private handleMissingGitIgnoreFile(
    gitignorePath: string,
    requirements: readonly GitIgnoreRequirement[]
  ): void {
    if (this.isFixActive()) {
      const contentLines = [
        '# Auditor tool caches (Added by @francogp/auditor)',
        ...requirements.map((e) => e.pattern),
        ''
      ];
      fs.writeFileSync(gitignorePath, contentLines.join('\n'), 'utf8');
      return;
    }

    this.addViolation({
      ruleId: 'audit-config-missing-file',
      severity: 'error',
      file: '.gitignore',
      line: 1,
      message: 'Configuration error: .gitignore does not exist in project root.',
      context: '.gitignore'
    });
  }

  private appendMissingGitIgnoreEntries(
    gitignorePath: string,
    missing: readonly GitIgnoreRequirement[]
  ): void {
    appendGitIgnoreEntries(
      gitignorePath,
      missing.map((e) => e.pattern)
    );
  }

  private async verifyGitIgnore(config: AuditEngineConfig): Promise<void> {
    const gitignorePath = path.resolve(this.projectRoot, '.gitignore');
    const allRequirements = await collectAllGitIgnoreRequirements(this.projectRoot, config);
    const applicable = allRequirements
      .filter((req) => (req.isApplicable ? req.isApplicable(config) : true))
      .map((req) => resolveGitIgnoreRequirement(req, config));

    if (!fs.existsSync(gitignorePath)) {
      this.handleMissingGitIgnoreFile(gitignorePath, applicable);
      return;
    }

    const missing = findMissingGitIgnoreRequirements(this.projectRoot, gitignorePath, applicable);

    if (missing.length === 0) return;

    if (this.isFixActive()) {
      this.appendMissingGitIgnoreEntries(gitignorePath, missing);
      return;
    }

    for (const req of missing) {
      this.addViolation({
        ruleId: 'audit-config-missing-gitignore-entry',
        severity: 'error',
        file: '.gitignore',
        line: 1,
        message: `Missing required .gitignore entry for ${req.id} (${req.reason}). Expected "${req.pattern}" in .gitignore.`,
        context: req.pattern
      });
    }
  }

  private verifyUnacknowledgedDegradations(config: AuditEngineConfig): void {
    const missing = detectUnacknowledgedDegradations(config, this.projectRoot);
    if (missing.length === 0) return;

    for (const item of missing) {
      this.addViolation({
        ruleId: 'audit-config-unacknowledged-degradation',
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: 1,
        message: `Configuration error in ${AUDIT_CONFIG_FILE}: Path '${item.rootOrFile}' contains ${item.filesCount} code file(s) with silenced rules under policy '${item.policy}', but no matching entry exists in coverage.acknowledgedDegradations. Resolve the silenced rules in source code or declare the degradation manually.`,
        context: `coverage.acknowledgedDegradations.${item.policy}`
      });
    }
  }

  private checkPathExists(
    relPath: string,
    ruleId: AuditConfigRuleId,
    description: string
  ): boolean {
    const normalized = relPath.trim();
    if (!normalized) return true;

    const resolved = path.resolve(this.projectRoot, normalized);
    if (!fs.existsSync(resolved)) {
      this.addViolation({
        ruleId,
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: 1,
        message: `Configuration error in ${AUDIT_CONFIG_FILE}: Referenced ${description} "${normalized}" does not exist on disk.`,
        context: normalized
      });
      return false;
    }
    return true;
  }

  private verifyPathRoots(config: AuditEngineConfig): void {
    const rawPaths = config._rawPaths ?? config.paths;
    if (!rawPaths) return;

    for (const key of PATH_ROOT_KEYS) {
      const val = (rawPaths as Record<string, unknown>)[key]; // open-record: Generic configuration dictionary
      if (Array.isArray(val)) {
        for (const item of val) {
          if (typeof item === 'string') {
            this.checkPathExists(
              item,
              'audit-config-missing-path',
              `directory in paths.${String(key)}`
            );
          }
        }
      }
    }
  }

  private verifyPersistencePaths(config: AuditEngineConfig): void {
    const rawPersistence = config._rawConfig?.persistence;
    if (config.paths?.migrationsDir && config.persistence?.engine !== 'none') {
      if (config._rawPaths?.migrationsDir) {
        this.checkPathExists(
          config.paths.migrationsDir,
          'audit-config-missing-path',
          'migrations directory'
        );
      }
    }

    if (rawPersistence?.supabaseDir) {
      this.checkPathExists(
        rawPersistence.supabaseDir,
        'audit-config-missing-path',
        'supabase directory'
      );
    }

    if (Array.isArray(rawPersistence?.allowedDatabaseDirs)) {
      for (const d of rawPersistence.allowedDatabaseDirs) {
        this.checkPathExists(d, 'audit-config-missing-path', 'database directory');
      }
    }

    if (Array.isArray(rawPersistence?.allowedDatabaseFiles)) {
      for (const f of rawPersistence.allowedDatabaseFiles) {
        this.checkPathExists(f, 'audit-config-missing-file', 'database file');
      }
    }

    if (Array.isArray(rawPersistence?.authorizedSaveFiles)) {
      for (const f of rawPersistence.authorizedSaveFiles) {
        this.checkPathExists(f, 'audit-config-missing-file', 'authorized save file');
      }
    }
  }

  private verifyDomainPaths(config: AuditEngineConfig): void {
    const rawDomain = config._rawConfig?.domain;
    if (rawDomain?.zLayersFile) {
      this.checkPathExists(
        rawDomain.zLayersFile,
        'audit-config-missing-file',
        'domain z-layers file'
      );
    }
    if (rawDomain?.timezoneHelperModule) {
      this.checkPathExists(
        rawDomain.timezoneHelperModule,
        'audit-config-missing-file',
        'timezone helper module'
      );
    }
    if (rawDomain?.loggerModule) {
      this.checkPathExists(rawDomain.loggerModule, 'audit-config-missing-file', 'logger module');
    }
    if (Array.isArray(rawDomain?.o1CatalogPatterns)) {
      for (const pattern of rawDomain.o1CatalogPatterns) {
        if (pattern.definingFile) {
          this.checkPathExists(
            pattern.definingFile,
            'audit-config-missing-file',
            `O(1) pattern defining file for '${pattern.name}'`
          );
        }
      }
    }
  }

  private verifyStylesPaths(config: AuditEngineConfig): void {
    const rawStyles = config._rawConfig?.styles;
    if (config.styles?.zLayersEnabled !== false && rawStyles) {
      if (rawStyles.baseScssFile) {
        this.checkPathExists(
          rawStyles.baseScssFile,
          'audit-config-missing-file',
          'styles base SCSS file'
        );
      }
      if (rawStyles.zLayersScssFile) {
        this.checkPathExists(
          rawStyles.zLayersScssFile,
          'audit-config-missing-file',
          'styles z-layers SCSS file'
        );
      }
      if (rawStyles.zLayersTsFile) {
        this.checkPathExists(
          rawStyles.zLayersTsFile,
          'audit-config-missing-file',
          'styles z-layers TS file'
        );
      }
    }

    if (rawStyles?.buttonGovernance?.buttonsScssFile) {
      this.checkPathExists(
        rawStyles.buttonGovernance.buttonsScssFile,
        'audit-config-missing-file',
        'button governance SCSS file'
      );
    }

    if (Array.isArray(rawStyles?.heavyEffectPaths)) {
      for (const p of rawStyles.heavyEffectPaths) {
        this.checkPathExists(p, 'audit-config-missing-path', 'heavy effect path');
      }
    }
  }

  private verifyDomainAndStylePaths(config: AuditEngineConfig): void {
    this.verifyDomainPaths(config);
    this.verifyStylesPaths(config);
  }

  private verifyUntrackedStyleRoots(config: AuditEngineConfig): void {
    const exemptGlobs = (config.coverage?.exemptGlobs ?? []).map((entry) =>
      typeof entry === 'string' ? entry : entry.glob
    );
    const styleFiles = collectRepositoryFiles(
      this.projectRoot,
      this.projectRoot,
      exemptGlobs,
      new Set(['.scss', '.css'])
    );
    if (styleFiles.length === 0) return;

    const coveredRoots = [
      ...(config.paths?.stylesRoots ?? []),
      ...(config.paths?.srcRoots ?? []),
      ...(config.paths?.testRoots ?? []),
      ...(config.paths?.e2eRoots ?? []),
      ...(config.paths?.demoRoots ?? [])
    ]
      .map((root) => stripGlobSuffix(normalizePosixPath(root)))
      .filter((root) => root.length > 0);

    const untrackedByDir = new Map<string, string>();
    for (const absOrRel of styleFiles) {
      const relPosix = normalizePosixPath(
        path.isAbsolute(absOrRel) ? path.relative(this.projectRoot, absOrRel) : absOrRel
      );
      const isCovered = coveredRoots.some((root) =>
        isPathContained(root, relPosix, this.projectRoot)
      );
      if (isCovered) continue;

      const dirRoot = path.posix.dirname(relPosix);
      if (!untrackedByDir.has(dirRoot)) {
        untrackedByDir.set(dirRoot, relPosix);
      }
    }

    const sortedRoots = [...untrackedByDir.keys()].sort();
    for (const dirRoot of sortedRoots) {
      const sampleFile = untrackedByDir.get(dirRoot)!;
      this.addViolation({
        ruleId: 'audit-config-untracked-style-root',
        severity: 'error',
        file: AUDIT_CONFIG_FILE,
        line: 1,
        context: dirRoot,
        message: `Untracked stylesheet root '${dirRoot}' (e.g. '${sampleFile}') is outside paths.stylesRoots and paths.srcRoots. Add '${dirRoot}' to paths.stylesRoots or exclude it via paths.ignoreGlobs / coverage.exemptGlobs.`
      });
    }
  }

  private resolveExtensionFiles(resolved: string): string[] {
    const stat = fs.statSync(resolved);
    if (stat.isDirectory()) {
      return fs
        .readdirSync(resolved)
        .filter((f) => (f.endsWith('.ts') || f.endsWith('.js')) && !f.endsWith('.d.ts'))
        .map((f) => path.join(resolved, f));
    }
    if (stat.isFile() && (resolved.endsWith('.ts') || resolved.endsWith('.js'))) {
      return [resolved];
    }
    return [];
  }

  private reportInvalidExtension(relTarget: string, normalized: string, detail: string): void {
    this.addViolation({
      ruleId: 'audit-config-invalid-extension',
      severity: 'error',
      file: AUDIT_CONFIG_FILE,
      line: 1,
      message: `Configuration error in ${AUDIT_CONFIG_FILE}: Extension '${relTarget}' ${detail}`,
      context: normalized
    });
  }

  private validateConstructorParams(
    member: ts.ConstructorDeclaration,
    sourceFile: ts.SourceFile,
    relTarget: string,
    normalized: string
  ): boolean {
    if (member.parameters.length > 1) {
      this.reportInvalidExtension(
        relTarget,
        normalized,
        "violates Sub-Auditor Constructor Options Object Mandate (/architecture). Constructors must accept a single typed options object (e.g. 'options: FileScanRootsOptions = {}'). Positional constructor arguments are strictly prohibited."
      );
      return false;
    }
    if (member.parameters.length === 1) {
      const paramName = member.parameters[0]?.name.getText(sourceFile);
      if (paramName === 'roots' || paramName === 'projectRoot') {
        this.reportInvalidExtension(
          relTarget,
          normalized,
          "violates Sub-Auditor Constructor Options Object Mandate (/architecture). Constructors must accept a single typed options object (e.g. 'options: FileScanRootsOptions = {}'). Positional constructor arguments are strictly prohibited."
        );
        return false;
      }
    }
    return true;
  }

  private inspectSuperObjectLiteral(
    arg: ts.ObjectLiteralExpression,
    sourceFile: ts.SourceFile
  ): { readonly hasPhases: boolean; readonly hasManualFix: boolean } {
    let hasPhases = false;
    let hasManualFix = false;

    for (const prop of arg.properties) {
      if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
      const propName = prop.name.getText(sourceFile);
      if (propName === 'remediationPhase' || propName === 'ruleRemediationPhases') {
        hasPhases = true;
      } else if (propName === 'fix') {
        hasManualFix = true;
      } else if (
        (propName === 'capabilities' || propName === 'ruleCapabilities') &&
        ts.isPropertyAssignment(prop) &&
        ts.isObjectLiteralExpression(prop.initializer)
      ) {
        for (const capProp of prop.initializer.properties) {
          if (capProp.name?.getText(sourceFile) === 'fix') {
            hasManualFix = true;
          }
        }
      }
    }

    return { hasPhases, hasManualFix };
  }

  private extractSuperCallProperties(
    bodyNode: ts.Node,
    sourceFile: ts.SourceFile
  ): { readonly hasPhases: boolean; readonly hasManualFix: boolean } {
    let hasPhases = false;
    let hasManualFix = false;

    if (ts.isCallExpression(bodyNode) && bodyNode.expression.kind === ts.SyntaxKind.SuperKeyword) {
      const firstArg = bodyNode.arguments[0];
      if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
        const inspected = this.inspectSuperObjectLiteral(firstArg, sourceFile);
        hasPhases = hasPhases || inspected.hasPhases;
        hasManualFix = hasManualFix || inspected.hasManualFix;
      }
    }

    ts.forEachChild(bodyNode, (child) => {
      const childProps = this.extractSuperCallProperties(child, sourceFile);
      hasPhases = hasPhases || childProps.hasPhases;
      hasManualFix = hasManualFix || childProps.hasManualFix;
    });

    return { hasPhases, hasManualFix };
  }

  private validateConstructorSuperCall(
    member: ts.ConstructorDeclaration,
    sourceFile: ts.SourceFile,
    relTarget: string,
    normalized: string
  ): boolean {
    if (!member.body) return true;
    const { hasPhases, hasManualFix } = this.extractSuperCallProperties(member.body, sourceFile);

    if (hasManualFix) {
      this.reportInvalidExtension(
        relTarget,
        normalized,
        "violates Zero Manual Fix Booleans Mandate (/architecture). Prohibited manual 'fix' declaration detected in constructor options or capabilities. Remove manual fix booleans; fixability is derived dynamically by BaseAuditor from registered 'ruleFixers'."
      );
      return false;
    }
    if (!hasPhases) {
      this.reportInvalidExtension(
        relTarget,
        normalized,
        "is missing mandatory 'remediationPhase' or 'ruleRemediationPhases' in its constructor options. Every extension must declare its strategic remediation classification. To remediate: add \"remediationPhase: 'contracts'\" (or 'setup' | 'prune' | 'dedup' | 'contracts' | 'behavior' | 'hygiene' | 'polish') inside super({ ... }) in '" +
          relTarget +
          "'."
      );
      return false;
    }
    return true;
  }

  private isAuditorClassDeclaration(node: ts.ClassDeclaration, sourceFile: ts.SourceFile): boolean {
    if (!node.heritageClauses) return false;
    for (const clause of node.heritageClauses) {
      if (clause.token === ts.SyntaxKind.ExtendsKeyword) {
        for (const type of clause.types) {
          const typeText = type.expression.getText(sourceFile);
          if (
            typeText.includes('Auditor') ||
            typeText === 'BaseAuditor' ||
            typeText === 'FileScanAuditor'
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private checkExtensionStaticContract(
    targetFile: string,
    relTarget: string,
    normalized: string
  ): boolean {
    const fileContent = tryOrNull(() => fs.readFileSync(targetFile, 'utf-8'));
    if (!fileContent) return true;

    const doc = new AuditedDocument(targetFile, fileContent);
    const sourceFile = doc.getAst();
    if (!sourceFile) return true;

    const visit = (node: ts.Node): boolean => {
      if (ts.isClassDeclaration(node)) {
        if (!this.isAuditorClassDeclaration(node, sourceFile)) {
          return true;
        }
        for (const member of node.members) {
          if (!ts.isConstructorDeclaration(member)) continue;
          if (!this.validateConstructorParams(member, sourceFile, relTarget, normalized)) {
            return false;
          }
          if (!this.validateConstructorSuperCall(member, sourceFile, relTarget, normalized)) {
            return false;
          }
        }
      }

      let valid = true;
      ts.forEachChild(node, (child) => {
        if (!valid) return;
        if (!visit(child)) {
          valid = false;
        }
      });
      return valid;
    };

    return visit(sourceFile);
  }

  private isAuditorConstructor(val: unknown): boolean {
    if (typeof val !== 'function' || !val.prototype) return false;
    return (
      val.prototype instanceof BaseAuditor ||
      typeof (val.prototype as Record<string, unknown>).runAudit === 'function' ||
      val.name.endsWith('Auditor')
    );
  }

  private async verifyExtensionRuntime(
    targetFile: string,
    relTarget: string,
    normalized: string
  ): Promise<void> {
    try {
      const fileUrl = pathToFileURL(targetFile).href;
      const mod = (await import(fileUrl)) as Record<string, unknown>;
      for (const val of Object.values(mod)) {
        if (!this.isAuditorConstructor(val)) continue;
        const AuditorClass = val as new (opts?: unknown) => BaseAuditor;
        new AuditorClass({ projectRoot: this.projectRoot });
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      let hint = '';
      if (errorMsg.includes('requiredPermissions')) {
        hint = " Hint: declare 'requiredPermissions: []' in constructor options.";
      } else if (errorMsg.includes('hasLineSuppression')) {
        hint =
          " Hint: 'hasLineSuppression' was eradicated by Zero-Ignore Mandate; replace it with 'hasPrecedingComment'.";
      }
      this.addViolation({
        ruleId: 'audit-config-invalid-extension',
        severity: 'error',
        file: relTarget,
        line: 1,
        message: `Extension '${relTarget}' failed compilation or runtime instantiation: ${errorMsg}.${hint} Fix the extension before continuing.`,
        context: normalized
      });
    }
  }

  private async verifySingleExtensionFile(targetFile: string, normalized: string): Promise<void> {
    const relTarget = normalizePosixPath(path.relative(this.projectRoot, targetFile));
    if (!this.checkExtensionStaticContract(targetFile, relTarget, normalized)) {
      return;
    }
    await this.verifyExtensionRuntime(targetFile, relTarget, normalized);
  }

  private async verifyExtensionPaths(config: AuditEngineConfig): Promise<void> {
    const rawExtensions = config._rawConfig?.extensions ?? config.extensions;
    if (!Array.isArray(rawExtensions)) return;

    for (const ext of rawExtensions) {
      if (typeof ext !== 'string') continue;
      const normalized = ext.trim();
      if (!normalized) continue;

      const exists = this.checkPathExists(
        normalized,
        'audit-config-invalid-extension',
        'extension file or directory'
      );
      if (!exists) continue;

      const resolved = path.resolve(this.projectRoot, normalized);
      let targetFiles: string[];
      try {
        targetFiles = this.resolveExtensionFiles(resolved);
      } catch (err: unknown) {
        this.addViolation({
          ruleId: 'audit-config-invalid-extension',
          severity: 'error',
          file: AUDIT_CONFIG_FILE,
          line: 1,
          message: `Configuration error in ${AUDIT_CONFIG_FILE}: Failed to inspect extension '${normalized}': ${err instanceof Error ? err.message : String(err)}.`,
          context: normalized
        });
        continue;
      }

      for (const targetFile of targetFiles) {
        await this.verifySingleExtensionFile(targetFile, normalized);
      }
    }
  }
}

export async function enforceCriticalConfigurations(
  projectRoot: string,
  tasks: readonly AuditTaskDefinition[]
): Promise<boolean> {
  try {
    const auditor = new ValidateAuditConfigAuditor({ projectRoot });
    auditor.setStepLogger(() => {});
    auditor.setProgressLogger(() => {});
    await auditor.fix();
    const config = await loadAuditConfig(projectRoot);
    await auditor.verifyCriticalConfigurations(config, tasks);
    return true;
  } catch {
    return false;
  }
}

// ─── CLI Entrypoint ─────────────────────────────────────────────────────────
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateAuditConfigAuditor());
