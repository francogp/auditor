/**
 * packages/auditor/src/cli/auditTaskFactory.ts
 *
 * Task definition construction, permission resolution, and execution filtering
 * for auditor auto-discovery.
 */

import path from 'node:path';

import { type loadAuditConfig } from '../core/auditConfig.ts';
import {
  type AuditFamily,
  type AuditTaskDefinition,
  type AuditorCapabilities,
  type AuditExecutionSpeed,
  type AuditExecutionPhase,
  resolveEffectiveSpeed,
  resolveFamilyMetadata
} from '../core/auditContract.ts';
import { GitIgnoreRegistry } from '../core/gitIgnoreRegistry.ts';
import { PackageScriptRegistry } from '../core/packageScriptRegistry.ts';
import { DEFAULT_PERMISSIONS } from '../core/permissionGuard.ts';
import { toPosixRelative, normalizePosixPath } from '../core/safePath.ts';
import { SIGKILL_ESCALATION_DELAY_MS } from '../core/streamingRunner.ts';
import { extractAuditorMetadataFromFile } from './auditorMetadata.ts';
export { DEFAULT_PERMISSIONS };

const DEFAULT_TIMEOUT_MS = 0; // 0 = disabled: zero arbitrary timeouts by default
const MS_PER_SECOND = 1000;

export interface DiscoveryOptions {
  baseDir?: string;
  projectRoot?: string;
  family?: string;
  task?: string;
  suites?: string[];
  preset?: string;
  speed?: AuditExecutionSpeed;
  onlySpeed?: AuditExecutionSpeed;
  phase?: AuditExecutionPhase;
  fastOnly?: boolean;
  skipSimilar?: boolean;
  fixOnly?: boolean;
  lintOnly?: boolean;
  criticalOnly?: boolean;
  onlyCritical?: boolean;
  precommitOnly?: boolean;
  mdOnly?: boolean;
  buildOnly?: boolean;
  withBuild?: boolean;
  includeHeavy?: boolean;
}

export function getTimeoutForTask(_filename: string, configRunnerTimeout?: number): number {
  return configRunnerTimeout ?? DEFAULT_TIMEOUT_MS;
}

interface GetPermissionsForTaskOptions {
  readonly isFixMode?: boolean;
  readonly requiredPermissions?: readonly string[];
}

export function getPermissionsForTask(
  filename: string,
  options?: GetPermissionsForTaskOptions
): string[] {
  const needsWrite =
    options === undefined ||
    options.isFixMode !== false ||
    !options.requiredPermissions ||
    options.requiredPermissions.includes('--allow-fs-write=*');
  const perms: string[] = needsWrite
    ? [...DEFAULT_PERMISSIONS]
    : DEFAULT_PERMISSIONS.map((flag) =>
        flag === '--allow-fs-write=*' ? '--allow-fs-write=scratch' : flag
      ); // no-domain: Non-domain utility collection or data structure
  if (filename.includes('audit_project') || filename.includes('convert_assets')) {
    perms.push('--allow-worker');
  }
  if (options?.requiredPermissions?.includes('--allow-net')) {
    perms.push('--allow-net');
  }
  return perms;
}

/** Convert snake_case or kebab-case filename to Title Case */
export function formatTaskTitle(filename: string): string {
  const baseName = path.basename(filename, path.extname(filename));
  if (baseName === 'audit_project') {
    return 'Project Architecture & Style Rules';
  }
  if (baseName === 'validate_stylelint') {
    return 'CSS & SCSS Stylelint Hygiene';
  }
  const base = baseName.replace(/^(validate_|audit_)/, '');
  return base
    .split(/[_-]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function shouldSkipTaskByFilters(
  id: string,
  filename: string,
  family: AuditFamily,
  isFast: boolean,
  options: DiscoveryOptions,
  targetSuiteIds: Set<string> | null
): boolean {
  if (
    options.skipSimilar &&
    (id === 'validate_similar_code' || filename.includes('validate_similar_code'))
  ) {
    return true;
  }
  if (targetSuiteIds && !targetSuiteIds.has(id)) return true;
  if (options.family && options.family !== family) return true;
  if (
    options.task &&
    !options.task.includes(',') &&
    options.task !== id &&
    !filename.includes(options.task)
  )
    return true;
  if (options.fastOnly && !isFast) return true;
  return false;
}

export function shouldSkipTaskByCapabilities(
  capabilities: Partial<AuditorCapabilities> | undefined,
  options: DiscoveryOptions
): boolean {
  const isPostBuildMode = Boolean(
    options.phase === 'post-build' ||
    options.preset === 'post-build' ||
    options.preset === 'build' ||
    options.buildOnly
  );
  if (isPostBuildMode) {
    return capabilities?.phase !== 'post-build';
  }
  if (options.phase && capabilities?.phase !== options.phase) {
    return true;
  }
  if (options.fixOnly) {
    return !capabilities?.fix || capabilities.fix === 'none';
  }
  if (options.mdOnly || options.preset === 'md') {
    return !capabilities?.md;
  }
  if (options.criticalOnly || options.onlyCritical || options.preset === 'critical') {
    return !capabilities?.critical;
  }
  const isTargeted = Boolean(options.withBuild || options.task || options.suites);
  if (!isTargeted && capabilities?.phase === 'post-build') {
    return true;
  }

  if (options.onlySpeed) {
    return resolveEffectiveSpeed(capabilities?.speed, { onlySpeed: options.onlySpeed }) === null;
  }

  const speedPresetNames: ReadonlySet<string> = new Set(['lint', 'full', 'precommit']);
  const hasExplicitSpeedOrPreset = Boolean(
    options.speed ||
    options.lintOnly ||
    options.precommitOnly ||
    options.includeHeavy === false ||
    (options.preset && speedPresetNames.has(options.preset))
  );

  if (!isTargeted || hasExplicitSpeedOrPreset) {
    let maxSpeed: AuditExecutionSpeed = 'heavy';
    if (options.speed) {
      maxSpeed = options.speed;
    } else if (options.lintOnly || options.preset === 'lint' || options.includeHeavy === false) {
      maxSpeed = 'light';
    } else if (
      options.preset === 'full' ||
      options.preset === 'precommit' ||
      options.precommitOnly
    ) {
      maxSpeed = 'full';
    }
    const isCriticalLintBypass = capabilities?.critical === true && maxSpeed === 'light';
    if (
      !isCriticalLintBypass &&
      resolveEffectiveSpeed(capabilities?.speed ?? 'light', { maxSpeed }) === null
    ) {
      return true;
    }
  }

  return false;
}

export interface BuildTaskCliArgsOptions {
  readonly filename: string;
  readonly fullPath: string;
  readonly id: string;
  readonly isBuiltin: boolean;
  readonly options: DiscoveryOptions;
  readonly timeoutMs?: number;
  readonly requiredPermissions?: readonly string[];
}

export function buildTaskCliArguments({
  filename,
  fullPath,
  id,
  isBuiltin,
  options,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  requiredPermissions
}: BuildTaskCliArgsOptions): string[] {
  const relScriptPath = toPosixRelative(process.cwd(), fullPath);
  const scriptArg =
    relScriptPath.startsWith('..') || path.isAbsolute(relScriptPath)
      ? normalizePosixPath(fullPath)
      : relScriptPath;
  const taskPermissions = getPermissionsForTask(filename, {
    isFixMode: Boolean(options.fixOnly),
    requiredPermissions
  });
  const processTimeoutArgs =
    timeoutMs > 0
      ? [
          `--process-timeout=${Math.ceil((timeoutMs + SIGKILL_ESCALATION_DELAY_MS) / MS_PER_SECOND) + 1}`
        ]
      : [];
  const taskArgs = [...taskPermissions, ...processTimeoutArgs, scriptArg, '--json'];

  if (isBuiltin && id === 'audit_project') {
    if (options.preset === 'lint' || options.lintOnly) {
      taskArgs.push('--rule', 'fallow');
    } else if (options.preset === 'md' || options.mdOnly) {
      taskArgs.push('--rule', 'dox');
    }
  }
  return taskArgs;
}

function resolveTaskConfigKey(
  metadata: Awaited<ReturnType<typeof extractAuditorMetadataFromFile>>,
  taskId: string
): string {
  if (metadata.configKey) return metadata.configKey;
  if (metadata.manifest?.configKey) return metadata.manifest.configKey;
  throw new Error(
    `[Auditor Contract Violation] Suite/task [${taskId}] must define a mandatory 'configKey'. Silent fallbacks are strictly prohibited.`
  );
}

function resolveTaskDefaultConfig(
  metadata: Awaited<ReturnType<typeof extractAuditorMetadataFromFile>>,
  taskId: string
): Readonly<Record<string, unknown>> {
  if (metadata.defaultConfig) return metadata.defaultConfig;
  if (metadata.manifest?.defaultConfig) return metadata.manifest.defaultConfig;
  throw new Error(
    `[Auditor Contract Violation] Suite/task [${taskId}] must define a mandatory 'defaultConfig'. Silent fallbacks are strictly prohibited.`
  );
}

function resolveTaskRuleDescriptions(
  metadata: Awaited<ReturnType<typeof extractAuditorMetadataFromFile>>
): Record<string, string> | undefined {
  if (metadata.ruleDescriptions) return metadata.ruleDescriptions;
  return metadata.manifest?.rules;
}

function resolveTaskRuleRemediations(
  metadata: Awaited<ReturnType<typeof extractAuditorMetadataFromFile>>
): Record<string, string> | undefined {
  if (metadata.ruleRemediations) return metadata.ruleRemediations;
  return metadata.manifest?.remediations;
}

function resolveTaskDescription(
  metadata: Awaited<ReturnType<typeof extractAuditorMetadataFromFile>>
): string | undefined {
  if (metadata.description) return metadata.description;
  return metadata.manifest?.description;
}

export async function createAuditTaskDefinition(
  fullPath: string,
  filename: string,
  family: AuditFamily,
  config: Awaited<ReturnType<typeof loadAuditConfig>>,
  options: DiscoveryOptions,
  isBuiltin: boolean,
  targetSuiteIds: Set<string> | null
): Promise<AuditTaskDefinition | null> {
  const id = filename;
  const isFast = family === 'architecture' || filename.includes('domain_types');

  if (shouldSkipTaskByFilters(id, filename, family, isFast, options, targetSuiteIds)) {
    return null;
  }

  const metadata = await extractAuditorMetadataFromFile(fullPath);
  const capabilities = metadata.capabilities;
  const gitIgnoreEntries = metadata.gitIgnoreEntries;
  if (gitIgnoreEntries.length > 0) {
    GitIgnoreRegistry.registerMany(gitIgnoreEntries);
  }
  const scripts = metadata.scripts;
  if (scripts && scripts.length > 0) {
    PackageScriptRegistry.registerMany(scripts, id);
  }

  if (shouldSkipTaskByCapabilities(capabilities, options)) {
    return null;
  }

  const timeoutMs = getTimeoutForTask(filename, config.runner?.timeoutMs);
  const taskArgs = buildTaskCliArguments({
    filename,
    fullPath,
    id,
    isBuiltin,
    options,
    timeoutMs,
    requiredPermissions: metadata.requiredPermissions
  });
  const relScriptPath = toPosixRelative(process.cwd(), fullPath);
  const effectiveScriptPath =
    relScriptPath.startsWith('..') || path.isAbsolute(relScriptPath)
      ? normalizePosixPath(fullPath)
      : relScriptPath;
  const familyMeta = resolveFamilyMetadata(family, config.customFamilies);
  const effectiveIcon = metadata.icon ?? (isBuiltin ? familyMeta.icon : '🧩');

  return {
    id,
    name: formatTaskTitle(filename),
    description: resolveTaskDescription(metadata),
    family,
    scriptPath: effectiveScriptPath,
    command: 'node',
    args: taskArgs,
    cwd: options.projectRoot ?? process.env.AUDIT_PROJECT_ROOT ?? process.cwd(),
    fast: isFast,
    timeoutMs,
    order: familyMeta.order,
    requiresAst: Boolean(capabilities?.ast),
    usesThirdPartyTool: Boolean(metadata.usesThirdPartyTool),
    isBuiltin,
    icon: effectiveIcon,
    capabilities: capabilities ?? undefined,
    ruleCapabilities: metadata.ruleCapabilities,
    gitIgnoreEntries: gitIgnoreEntries.length > 0 ? gitIgnoreEntries : undefined,
    scripts: scripts && scripts.length > 0 ? scripts : undefined,
    manifest: metadata.manifest,
    configKey: resolveTaskConfigKey(metadata, id),
    defaultConfig: resolveTaskDefaultConfig(metadata, id),
    criticalConfig: metadata.criticalConfig,
    ruleDescriptions: resolveTaskRuleDescriptions(metadata),
    ruleRemediations: resolveTaskRuleRemediations(metadata)
  };
}
