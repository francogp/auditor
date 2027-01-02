/**
 * packages/auditor/src/suites/architecture/validate_fallow.ts
 *
 * OFFICIAL FALLOW STATIC INTELLIGENCE & REFACTORING TARGETS AUDITOR
 *
 * Dedicated standalone auditor for Fallow intelligence engine:
 *   1. Duplicate and triplicate code detection.
 *   2. Static security vulnerability analysis (CWE sinks).
 *   3. Dead code, unused exports, files, dependencies, and circular dependencies.
 *   4. Structural complexity and refactoring targets enforcement.
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';

import type {
  CheckFinding,
  ContributingFactor,
  DuplicationFinding,
  ErrorOutput,
  FileHealthScore,
  HealthReportFinding,
  SecurityReportFinding,
  SuppressionOrigin,
  TargetEvidence,
  WorkspaceDiagnostic
} from 'fallow/types';

import { DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES } from '../../cli/cliUtils.ts';
import { ensureMandatoryDirectoriesExist } from '../../core/auditBootstrap.ts';
import { getAuditConfig, isCliPath } from '../../core/auditConfig.ts';
import {
  DEFAULT_FALLOW_DUPLICATES_SETTINGS,
  DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES
} from '../../core/auditConfigDefaults.ts';
import type {
  AuditEngineConfig,
  AuditFallowDuplicatesConfig,
  FallowTargetPriority,
  FallowTargetPriorityNamed
} from '../../core/auditConfigTypes.ts';
import {
  type FindingSeverity,
  type AuditorRuleCapabilities,
  type TieredCommandProfile,
  type RemediationPhaseId,
  SATELLITE_CONFIG_EXPLANATIONS
} from '../../core/auditContract.ts';
import { deriveCoverageFromRoots } from '../../core/auditCoverage.ts';
import { BaseAuditor } from '../../core/auditorBase.ts';
import { createDomainSet } from '../../core/domainCollections.ts';
import { isPathContained, toPosixRelative } from '../../core/safePath.ts';
import { safeStatSync } from '../../core/safeUtils.ts';
import { resolveFallowBinary } from './validate_similar_code.ts';

export const DEFAULT_FALLOW_HEALTH_MAX_COGNITIVE = 20;
export const DEFAULT_FALLOW_HEALTH_MAX_CYCLOMATIC = 25;
const MIN_HEALTHY_MAINTAINABILITY_INDEX = 65;

const FALLOW_COMPLEXITY_FINDING_RULES = createDomainSet([
  'high-cyclomatic-complexity',
  'high-cognitive-complexity',
  'high-crap-score',
  'long-file'
] as const);

export const FALLOW_RULES = [
  'fallow-refactoring-targets',
  'fallow-duplicate-code',
  'fallow-triplicate-code',
  'fallow-unused-exports',
  'fallow-duplicate-export-alias',
  'fallow-unused-files',
  'fallow-unused-dependencies',
  'fallow-circular-dependencies',
  'fallow-boundary-violations',
  'fallow-stale-suppressions',
  'fallow-workspace-diagnostic',
  'fallow-security-cwe'
] as const;

export type FallowRuleId = (typeof FALLOW_RULES)[number];

export const FALLOW_RULE_CAPABILITIES: Record<FallowRuleId, AuditorRuleCapabilities> = {
  'fallow-boundary-violations': {
    speed: ['light', 'full'],
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-stale-suppressions': {
    speed: ['light', 'full'],
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-workspace-diagnostic': {
    speed: ['light', 'full'],
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-refactoring-targets': {
    speed: 'heavy',
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-duplicate-code': {
    speed: 'heavy',
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-triplicate-code': {
    speed: 'heavy',
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-unused-exports': {
    speed: ['light', 'full'],
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-duplicate-export-alias': {
    speed: ['light', 'full'],
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-unused-files': {
    speed: ['light', 'full'],
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-unused-dependencies': {
    speed: 'heavy',
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-circular-dependencies': {
    speed: 'heavy',
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  },
  'fallow-security-cwe': {
    speed: 'light',
    phase: 'normal',
    md: false,
    ast: false,
    changedOnly: true,
    critical: false
  }
};

export const FALLOW_RULE_DESCRIPTIONS: Record<FallowRuleId, string> = {
  'fallow-refactoring-targets': 'Fallow refactoring targets',
  'fallow-duplicate-code': 'Duplicate code detected',
  'fallow-triplicate-code': 'Critical triplicate code',
  'fallow-unused-exports': 'Unused exports in code',
  'fallow-duplicate-export-alias': 'Duplicate export aliases',
  'fallow-unused-files': 'Dead or unused files',
  'fallow-unused-dependencies': 'Unused dependencies',
  'fallow-circular-dependencies': 'Circular dependencies',
  'fallow-boundary-violations': 'Boundary violations',
  'fallow-stale-suppressions': 'Stale suppressions',
  'fallow-workspace-diagnostic': 'Workspace diagnostic',
  'fallow-security-cwe': 'CWE security vulnerabilities'
};

export const FALLOW_RULE_REMEDIATIONS: Record<FallowRuleId, string> = {
  'fallow-refactoring-targets':
    '1. Root Cause:\n' +
    'The Fallow architecture analysis engine computes refactoring priority (0-100) by combining ' +
    'complexity_density (total_cyclomatic / LOC), hotspot_boost (git churn), dead_code_ratio, ' +
    'and normalized fan_in / fan_out coupling. A score above the configured threshold ' +
    '("fallow.maxTargetPriority", default "high" = 20, or "critical" = 30) indicates a high-risk architectural hotspot.\n\n' +
    '2. Diagnosis:\n' +
    '1. Run "npm run auditor:findings -- rule=fallow-refactoring-targets flat" to view affected files, ' +
    'exact priority score, and specific functions identified by Fallow.\n' +
    '2. Run "npm run auditor:complexity" to break down cyclomatic and cognitive complexity function by function.\n' +
    '3. Run "npm run auditor:fallow" to view overall dependency graph health.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Simplify Control Flow: Reduce nesting depth with early returns, lookup tables, and flatter branching ' +
    'instead of extracting single-use helper functions (per official Fallow guidance).\n' +
    '2. Modularize High-Impact Files: If the report indicates "Split high-impact file" on a large or unhealthy module, ' +
    'split it along cohesive domain boundaries.\n' +
    '3. Resolve in Source Code First (No Premature Halts): Complexity, duplication, and "Split high-impact file" targets are solvable in source code—simplify control flow and modularize the file autonomously without halting a repair loop to ask permission or propose ".auditor/audit.config.ts" relaxations. Only consult the developer about "config.fallow.maxTargetPriority" or "config.fallow.minSplitTargetLines" if resolving the finding in source code is objectively impossible.\n' +
    '4. Disassembling node_modules or hot-patching third-party libraries to silence this check is STRICTLY PROHIBITED.\n' +
    '5. Worsened Metrics & Branch Lifecycle: If Fallow reports attribution "worsened", an existing complexity hotspot ' +
    'inherited from parent branches had its metrics degraded by recent changes. Review the specific worsened metrics ' +
    '(cyclomatic complexity, LOC, or fan-out) and revert or refactor only the newly introduced branches to restore ' +
    'metrics to at least their pre-branch baseline.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  Diagnostics:        npm run auditor:complexity\n' +
    '  Deduplication:      npm run auditor:dupes\n' +
    '  Target inspection:  npm run auditor:findings -- rule=fallow-refactoring-targets flat',

  'fallow-duplicate-code':
    '1. Root Cause:\n' +
    'Two structurally identical code fragments or syntactic clones exceeding Fallow token and line thresholds ' +
    'were detected, violating the DRY principle.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:dupes" to inspect the consolidated table of duplicate blocks by file, ' +
    'or "npm run auditor:fallow:dupes" for a detailed clone view.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Extract duplicated logic into a shared utility function, composable, or pure helper.\n' +
    '2. Use the official refactoring tool: "npm run auditor:dupes inspect <fingerprint>" ' +
    'to generate a plan and apply it with "npm run auditor:dupes apply <plan.json>".\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  Discovery:   npm run auditor:dupes\n' +
    '  Inspection:  npm run auditor:dupes inspect <fingerprint>',

  'fallow-triplicate-code':
    '1. Root Cause:\n' +
    'A triplicate code block (present across 3 or more locations in the repository) was detected. ' +
    'Triplication represents severe technical debt and multiplies bug divergence risks.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:dupes" to inspect fingerprints and files participating in the triplicate clone.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Unify triplicate code into a Single Source of Truth (SSoT) in a shared common module.\n' +
    '2. Run "npm run auditor:dupes inspect <fingerprint>" and apply refactoring with ' +
    '"npm run auditor:dupes apply <plan.json> --worktree" to verify safely in an isolated tree.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  Triplicate discovery:  npm run auditor:dupes\n' +
    '  Detailed inspection:   npm run auditor:dupes inspect <fingerprint>',

  'fallow-unused-exports':
    '1. Root Cause:\n' +
    'A function, class, interface, type, or constant declared with "export" has no consumers or ' +
    'references in any other file across the repository or package entrypoints.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:fallow:exports" or "npm run auditor:findings -- rule=fallow-unused-exports flat" ' +
    'to identify the unused export symbol and line number.\n\n' +
    '3. Canonical Solution:\n' +
    '1. If the symbol is consumed only within the file, remove the "export" keyword.\n' +
    '2. If the symbol is dead or obsolete code, delete it completely.\n' +
    '3. If the symbol is part of the public API exported by a library package, ensure the file is ' +
    'declared in package.json "exports" or configured as an entrypoint in .fallowrc.json.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:fallow:exports',

  'fallow-unused-files':
    '1. Root Cause:\n' +
    'A source file is not imported or reached directly or transitively by any ' +
    'entrypoint in the dependency graph analyzed by Fallow.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:findings -- rule=fallow-unused-files flat" to list orphan files.\n\n' +
    '3. Canonical Solution:\n' +
    '1. If the file is dead or abandoned code from prior refactors, delete it with "git rm".\n' +
    '2. If the file should be active, import it into the appropriate module.\n' +
    '3. If it is a standalone CLI script, config, or fixture, register it under "entryPoints" in .fallowrc.json.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:fallow category=dead-code',

  'fallow-unused-dependencies':
    '1. Root Cause:\n' +
    'A package declared in package.json "dependencies" or "devDependencies" is neither imported nor referenced ' +
    'in any repository source file.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:dependencies" or "npm run auditor:findings -- rule=fallow-unused-dependencies flat".\n\n' +
    '3. Canonical Solution:\n' +
    '1. Uninstall the unneeded package via "npm rm <package-name>".\n' +
    '2. If the package is strictly an indirect runtime requirement (e.g. testing engine or dynamic plugin), ' +
    'declare it in the dependency exemptions section in .fallowrc.json.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:dependencies',

  'fallow-circular-dependencies':
    '1. Root Cause:\n' +
    'Two or more modules form a circular dependency loop (A imports B and B imports A), which can ' +
    'trigger undefined imports at startup, initialization errors, and memory leaks.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:fallow:circular" to trace the exact circular dependency cycle.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Break the cycle by extracting shared types, interfaces, or constants into a common neutral file.\n' +
    '2. Invert dependencies via dependency injection, callbacks, or event dispatchers.\n' +
    '3. Use "import type { ... }" if cross-dependencies are solely for TypeScript type definitions.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:fallow:circular',

  'fallow-boundary-violations':
    '1. Root Cause:\n' +
    'A module imports code from another architectural tier, violating layer boundaries defined ' +
    'in .fallowrc.json (for example, client UI code importing server DB models directly).\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:findings -- rule=fallow-boundary-violations flat" to view offending imports and violated boundaries.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Replace direct imports with public API contracts or domain DTOs provided by the target layer.\n' +
    '2. Encapsulate logic in authorized service intermediaries to maintain architectural decoupling.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:findings -- rule=fallow-boundary-violations',

  'fallow-stale-suppressions':
    '1. Root Cause:\n' +
    'A Fallow suppression comment ("// " + "fallow" + "-ignore", etc.) exists on a line where no static ' +
    'violation occurs, cluttering source code with stale directives.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:findings -- rule=fallow-stale-suppressions flat" to find the obsolete comment.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Remove the obsolete suppression comment to maintain code cleanliness.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:fallow category=suppressions',

  'fallow-workspace-diagnostic':
    '1. Root Cause:\n' +
    'Fallow detected a structural workspace configuration defect, such as tsconfig.json errors, ' +
    'unresolvable paths, or syntax issues in .fallowrc.json.\n\n' +
    '2. Diagnosis:\n' +
    'Review the diagnostic violation message and run "npm run auditor:tsconfig" and "npm run auditor:fallow-config".\n\n' +
    '3. Canonical Solution:\n' +
    '1. Correct compiler options or include paths in tsconfig.json.\n' +
    '2. Verify that .fallowrc.json is valid JSON conforming to the configuration schema.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:tsconfig\n' +
    '  npm run auditor:fallow-config',

  'fallow-security-cwe':
    '1. Root Cause:\n' +
    'Fallow identified a code pattern susceptible to a security vulnerability cataloged in CWE ' +
    '(Common Weakness Enumeration), such as path traversal (CWE-22), injection, or unsafe input handling.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:fallow:security" to inspect the CWE identifier and vulnerability risk vector.\n\n' +
    '3. Canonical Solution:\n' +
    '1. For user input validation, implement strict typed schemas with Valibot or domain types.\n' +
    '2. For path containment (CWE-22), always use "path.resolve()" + "path.relative()" from node:path.\n' +
    '3. Sanitize and escape arguments before interpolating into commands or queries.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:fallow:security',

  'fallow-duplicate-export-alias':
    '1. Root Cause:\n' +
    'The same local binding is exported under two or more different export names (e.g. "export class Foo" and "export { Foo as Bar }"), ' +
    'creating ambiguous public APIs.\n\n' +
    '2. Diagnosis:\n' +
    'Run "npm run auditor:fallow category=aliases" to inspect the local binding and all exported names.\n\n' +
    '3. Canonical Solution:\n' +
    '1. Keep a single canonical export name for the binding and remove the duplicate alias.\n' +
    '2. Update importers to reference the canonical export name.\n\n' +
    '4. Example / Auto-fix command:\n' +
    '  npm run auditor:fallow category=aliases'
};

export const FALLOW_RULE_REMEDIATION_PHASES: Record<FallowRuleId, RemediationPhaseId> = {
  'fallow-unused-files': 'prune',
  'fallow-unused-exports': 'prune',
  'fallow-duplicate-export-alias': 'prune',
  'fallow-unused-dependencies': 'prune',
  'fallow-duplicate-code': 'dedup',
  'fallow-triplicate-code': 'dedup',
  'fallow-boundary-violations': 'contracts',
  'fallow-security-cwe': 'behavior',
  'fallow-refactoring-targets': 'hygiene',
  'fallow-circular-dependencies': 'hygiene',
  'fallow-stale-suppressions': 'hygiene',
  'fallow-workspace-diagnostic': 'setup'
};

export const FALLOW_CRITICAL_PRIORITY_THRESHOLD = 30;
export const FALLOW_HIGH_PRIORITY_THRESHOLD = 20;
export const FALLOW_MEDIUM_PRIORITY_THRESHOLD = 10;
export const FALLOW_MODERATE_PRIORITY_THRESHOLD = 10;
export const FALLOW_LOW_PRIORITY_THRESHOLD = 5;
export const FALLOW_ALL_PRIORITY_THRESHOLD = 1;

export const FALLOW_PRIORITY_MIN_THRESHOLDS: Record<FallowTargetPriorityNamed, number> = {
  critical: FALLOW_CRITICAL_PRIORITY_THRESHOLD,
  high: FALLOW_HIGH_PRIORITY_THRESHOLD,
  medium: FALLOW_MEDIUM_PRIORITY_THRESHOLD,
  moderate: FALLOW_MODERATE_PRIORITY_THRESHOLD,
  low: FALLOW_LOW_PRIORITY_THRESHOLD,
  all: FALLOW_ALL_PRIORITY_THRESHOLD
};

export function resolveFallowTargetMinThreshold(
  priority: FallowTargetPriority | undefined
): number {
  if (typeof priority === 'number') {
    return Number.isFinite(priority) ? Math.max(0, priority) : FALLOW_HIGH_PRIORITY_THRESHOLD;
  }
  if (typeof priority === 'string' && priority in FALLOW_PRIORITY_MIN_THRESHOLDS) {
    return FALLOW_PRIORITY_MIN_THRESHOLDS[priority];
  }
  return FALLOW_HIGH_PRIORITY_THRESHOLD;
}

const FALLOW_DUPES_CONFIG = ['--min-occurrences', '2'] as const;
const FALLOW_TRIPLETS_CONFIG = [
  '--min-occurrences',
  '3',
  '--min-lines',
  '10',
  '--min-tokens',
  '60'
] as const;

export type FallowFileScoreSummary = Pick<
  FileHealthScore,
  | 'path'
  | 'lines'
  | 'maintainability_index'
  | 'crap_above_threshold'
  | 'crap_exempted'
  | 'crap_suppressed'
  | 'dead_code_ratio'
>;

export interface FallowTarget {
  readonly path: string;
  readonly priority?: number;
  readonly efficiency?: number;
  readonly recommendation?: string;
  readonly category?: string;
  readonly factors?: readonly ContributingFactor[];
  readonly evidence?: TargetEvidence | null;
}

type FallowDeadCodeRuleGroup = 'unused-deps';
type FallowDeadCodeOnlyRule = CheckFinding['rule'] | FallowDeadCodeRuleGroup;

const FALLOW_DEAD_CODE_ONLY_RULES = [
  'unused-file',
  'unused-export',
  'duplicate-export-alias',
  'unused-deps',
  'stale-suppression'
] as const satisfies readonly FallowDeadCodeOnlyRule[];

const FALLOW_ARCHITECTURE_ONLY_RULES = ['cycles', 'boundaries'] as const;

export interface FallowAuditData {
  readonly kind?: string;
  readonly elapsed_ms?: number;
  readonly findings?: ReadonlyArray<
    CheckFinding | DuplicationFinding | HealthReportFinding | SecurityReportFinding
  >;
  readonly dead_code?: {
    readonly findings?: readonly CheckFinding[];
    readonly workspace_diagnostics?: readonly WorkspaceDiagnostic[];
  };
  readonly architecture?: {
    readonly findings?: readonly CheckFinding[];
    readonly workspace_diagnostics?: readonly WorkspaceDiagnostic[];
  };
  readonly workspace_diagnostics?: readonly WorkspaceDiagnostic[];
  readonly targets?: readonly FallowTarget[];
  readonly file_scores?: readonly FallowFileScoreSummary[];
}

export interface FallowFindingItem {
  readonly file: string;
  readonly line: number;
  readonly message: string;
  readonly context: string;
  readonly ruleId: FallowRuleId;
  readonly severity: FindingSeverity;
}

export const FALLOW_RUNTIME_COMPANIONS: ReadonlySet<string> = new Set<string>([
  'fallow-similar-code',
  'fallow-type-aware'
]);

const FALLOW_CONFIG_DIAGNOSTIC_REGEX = /pattern|redundant|config|ignore|entry|override/;

function mapCloneFindings(
  findings: readonly DuplicationFinding[] | undefined,
  isTriplets: boolean,
  projectRoot: string
): FallowFindingItem[] {
  const result: FallowFindingItem[] = [];
  const ruleId: FallowRuleId = isTriplets ? 'fallow-triplicate-code' : 'fallow-duplicate-code';
  const label = isTriplets
    ? 'Critical triplicate code detected by Fallow'
    : 'Duplicate code detected by Fallow';
  const context = isTriplets ? 'fallow-triplets' : 'fallow-dupes';

  for (const entry of findings ?? []) {
    if (entry.rule !== 'code-duplication') continue;
    const tokens = entry.details.token_count;
    const locationTag = entry.details.location ? ` [${entry.details.location}]` : '';
    for (const inst of entry.details.instances) {
      result.push({
        file: path.resolve(projectRoot, inst.file),
        line: inst.start_line,
        message: `${label}${locationTag} (${tokens} tokens)`,
        context,
        ruleId,
        severity: 'error'
      });
    }
  }
  return result;
}

function mapSecurityFindings(
  findings: readonly SecurityReportFinding[] | undefined,
  projectRoot: string
): FallowFindingItem[] {
  const res: FallowFindingItem[] = [];
  for (const f of findings ?? []) {
    if (isCliPath(f.location.path)) continue;
    const label = f.details.category ?? f.rule;
    const cweTag = f.details.cwe ? ` (CWE-${f.details.cwe})` : '';
    res.push({
      file: path.resolve(projectRoot, f.location.path),
      line: f.location.line ?? 1,
      message: `Fallow security vulnerability: ${label}${cweTag}`,
      context: f.rule,
      ruleId: 'fallow-security-cwe',
      severity: 'error'
    });
  }
  return res;
}

function resolveWorkspaceDiagFile(diag: WorkspaceDiagnostic, projectRoot: string): string {
  if (diag.path && diag.path !== '.') {
    return path.resolve(projectRoot, diag.path);
  }
  if (FALLOW_CONFIG_DIAGNOSTIC_REGEX.test(diag.kind)) {
    return path.resolve(projectRoot, '.fallowrc.json');
  }
  return path.resolve(projectRoot, 'package.json');
}

function mapWorkspaceDiagFindings(
  diagnostics: readonly WorkspaceDiagnostic[] | undefined,
  projectRoot: string
): FallowFindingItem[] {
  const findings: FallowFindingItem[] = [];
  for (const diag of diagnostics ?? []) {
    // In Fallow 4+, degrades_analysis is omitted when false; only diagnostics with degrades_analysis === true degrade analysis.
    if (diag.degrades_analysis !== true) continue;
    findings.push({
      file: resolveWorkspaceDiagFile(diag, projectRoot),
      line: 1,
      message: `Workspace diagnostic (Fallow): [${diag.kind}] ${diag.message}`,
      context: diag.kind,
      ruleId: 'fallow-workspace-diagnostic',
      severity: 'error'
    });
  }
  return findings;
}

function mergeWorkspaceDiagnostics(
  ...groups: ReadonlyArray<readonly WorkspaceDiagnostic[] | undefined>
): readonly WorkspaceDiagnostic[] | undefined {
  const combined = groups.flatMap((group) => group ?? []);
  if (combined.length === 0) return undefined;
  const seen = new Set<string>();
  return combined.filter((diag) => {
    const key = JSON.stringify([diag.kind, diag.path, diag.message]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function isExemptedRuntimeCompanionDep(packageName: string): boolean {
  return FALLOW_RUNTIME_COMPANIONS.has(packageName);
}

function isFilteredStaleSuppressionOrigin(origin: SuppressionOrigin): boolean {
  return (
    origin.type === 'comment' &&
    (origin.finding_kind?.startsWith('cwe-') || origin.kind_known === false)
  );
}

function mapUnusedDepEntry(
  entry: Extract<
    CheckFinding,
    { rule: 'unused-dependency' | 'unused-dev-dependency' | 'unused-optional-dependency' }
  >,
  projectRoot: string
): FallowFindingItem | null {
  const pkgName = entry.details.package_name;
  if (isExemptedRuntimeCompanionDep(pkgName)) return null;
  return {
    file: path.resolve(projectRoot, entry.location.path || 'package.json'),
    line: entry.location.line ?? 1,
    message: `Unused dependency in package.json (Fallow): '${pkgName}'`,
    context: pkgName,
    ruleId: 'fallow-unused-dependencies',
    severity: 'error'
  };
}

function mapCycleEntry(
  entry: Extract<CheckFinding, { rule: 'circular-dependency' | 're-export-cycle' }>,
  projectRoot: string
): FallowFindingItem {
  const filesList = entry.details.files;
  const filePath = entry.location.path || filesList[0] || 'src';
  return {
    file: path.resolve(projectRoot, filePath),
    line: entry.location.line ?? 1,
    message: `Critical circular dependency (Fallow): ${filesList.join(' → ') || filePath}`,
    context: filePath,
    ruleId: 'fallow-circular-dependencies',
    severity: 'error'
  };
}

function mapBoundaryRuleEntry(
  entry: Extract<CheckFinding, { rule: 'boundary-coverage' | 'boundary-call-violation' }>,
  projectRoot: string
): FallowFindingItem {
  const summary = `${entry.rule} (${entry.location.path})`;
  return {
    file: path.resolve(projectRoot, entry.location.path),
    line: entry.location.line ?? 1,
    message: `Architectural boundary violation (Fallow): ${summary}`,
    context: summary,
    ruleId: 'fallow-boundary-violations',
    severity: 'error'
  };
}

type CheckFindingHandler<R extends CheckFinding['rule']> = (
  entry: Extract<CheckFinding, { rule: R }>,
  projectRoot: string
) => FallowFindingItem | null;

const CHECK_FINDING_MAPPERS: {
  readonly [R in Exclude<CheckFinding['rule'], 'stale-suppression'>]?: CheckFindingHandler<R>;
} = {
  'unused-file': (entry, projectRoot) => ({
    file: path.resolve(projectRoot, entry.location.path),
    line: 1,
    message: `Orphan unused file (Fallow Dead Code): '${entry.location.path}'`,
    context: entry.location.path,
    ruleId: 'fallow-unused-files',
    severity: 'error'
  }),
  'unused-export': (entry, projectRoot) => ({
    file: path.resolve(projectRoot, entry.location.path),
    line: entry.location.line ?? 1,
    message: `Unused export (Fallow): '${entry.details.export_name}'`,
    context: entry.details.export_name,
    ruleId: 'fallow-unused-exports',
    severity: 'error'
  }),
  'duplicate-export-alias': (entry, projectRoot) => {
    const names = entry.details.export_names.join(', ');
    return {
      file: path.resolve(projectRoot, entry.location.path),
      line: entry.location.line ?? 1,
      message: `Duplicate export alias (Fallow): '${entry.details.local_name}' exported as [${names}]`,
      context: entry.details.local_name,
      ruleId: 'fallow-duplicate-export-alias',
      severity: 'error'
    };
  },
  'unused-dependency': (entry, projectRoot) => mapUnusedDepEntry(entry, projectRoot),
  'unused-dev-dependency': (entry, projectRoot) => mapUnusedDepEntry(entry, projectRoot),
  'unused-optional-dependency': (entry, projectRoot) => mapUnusedDepEntry(entry, projectRoot),
  'circular-dependency': (entry, projectRoot) => mapCycleEntry(entry, projectRoot),
  're-export-cycle': (entry, projectRoot) => mapCycleEntry(entry, projectRoot),
  'package-cycle': (entry, projectRoot) => {
    const packages = entry.details.packages;
    const filePath = entry.location.path || packages[0] || 'package.json';
    return {
      file: path.resolve(projectRoot, filePath),
      line: entry.location.line ?? 1,
      message: `Critical circular dependency (Fallow): ${packages.join(' → ') || filePath}`,
      context: filePath,
      ruleId: 'fallow-circular-dependencies',
      severity: 'error'
    };
  },
  'boundary-violation': (entry, projectRoot) => {
    const d = entry.details;
    const viaSuffix = d.via_path ? ` via ${d.via_path}` : '';
    const reasonSuffix = d.reason ? ` [${d.reason}]` : '';
    const summary = `${d.from_zone} -> ${d.to_zone} (${d.import_specifier}${viaSuffix}${reasonSuffix})`;
    return {
      file: path.resolve(projectRoot, d.from_path),
      line: d.line || entry.location.line || 1,
      message: `Architectural boundary violation (Fallow): ${summary}`,
      context: summary,
      ruleId: 'fallow-boundary-violations',
      severity: 'error'
    };
  },
  'boundary-coverage': (entry, projectRoot) => mapBoundaryRuleEntry(entry, projectRoot),
  'boundary-call-violation': (entry, projectRoot) => mapBoundaryRuleEntry(entry, projectRoot)
};

function mapCheckFinding(entry: CheckFinding, projectRoot: string): FallowFindingItem | null {
  if (entry.rule === 'stale-suppression') {
    const origin = entry.details.origin;
    if (isFilteredStaleSuppressionOrigin(origin)) {
      return null;
    }
    const label =
      origin.type === 'comment' ? (origin.finding_kind ?? 'blanket') : origin.export_name;
    return {
      file: path.resolve(projectRoot, entry.location.path || 'src'),
      line: entry.location.line ?? 1,
      message: `Stale Fallow suppression: ${label}`,
      context: entry.location.path,
      ruleId: 'fallow-stale-suppressions',
      severity: 'error'
    };
  }
  const handler = CHECK_FINDING_MAPPERS[entry.rule] as
    | ((item: CheckFinding, root: string) => FallowFindingItem | null)
    | undefined;
  return handler ? handler(entry, projectRoot) : null;
}

function mapCheckFindings(
  findings: readonly CheckFinding[] | undefined,
  projectRoot: string
): FallowFindingItem[] {
  const result: FallowFindingItem[] = [];
  for (const entry of findings ?? []) {
    const mapped = mapCheckFinding(entry, projectRoot);
    if (mapped) result.push(mapped);
  }
  return result;
}

export interface SplitTargetGuardContext {
  readonly fileScore: FallowFileScoreSummary | undefined;
  readonly hasComplexityFinding: boolean;
  readonly minSplitLines: number;
}

export function isHealthyCompactSplitTarget(
  target: FallowTarget,
  context: SplitTargetGuardContext
): boolean {
  const { fileScore, hasComplexityFinding, minSplitLines } = context;
  if (!Number.isSafeInteger(minSplitLines) || minSplitLines <= 0) return false;
  if (target.category !== 'split_high_impact') return false;
  if (!fileScore) return false;
  if (hasComplexityFinding) return false;

  const ev = target.evidence;
  if (
    (ev?.complex_functions?.length ?? 0) > 0 ||
    (ev?.unused_exports?.length ?? 0) > 0 ||
    (ev?.cycle_path?.length ?? 0) > 0 ||
    (ev?.clone_siblings?.length ?? 0) > 0
  ) {
    return false;
  }

  if (target.factors?.some((factor) => factor.metric === 'hotspot_score')) {
    return false;
  }

  return (
    fileScore.lines < minSplitLines &&
    fileScore.crap_above_threshold === 0 &&
    (fileScore.crap_exempted ?? 0) === 0 &&
    (fileScore.crap_suppressed ?? 0) === 0 &&
    fileScore.dead_code_ratio === 0 &&
    fileScore.maintainability_index >= MIN_HEALTHY_MAINTAINABILITY_INDEX
  );
}

export function resolveFallowHealthCoverageArgs(
  projectRoot: string,
  config: AuditEngineConfig
): string[] {
  if (config.fallow?.coverage?.enabled === false) return [];

  const candidate =
    config.fallow?.coverage?.path?.trim() || config.testCoverage?.path?.trim() || '';
  if (candidate.length === 0) return [];

  const absCovPath = path.resolve(projectRoot, candidate);
  const relCovPath = toPosixRelative(projectRoot, absCovPath);
  if (relCovPath.length === 0 || !isPathContained(projectRoot, absCovPath)) return [];

  if (!safeStatSync(absCovPath)?.isFile()) return [];

  const args = [`--coverage=${relCovPath}`];
  const rawRoot = config.fallow?.coverage?.root;
  if (typeof rawRoot === 'string') {
    const trimmedRoot = rawRoot.trim();
    if (trimmedRoot.length > 0 && !/[\0\r\n]/.test(trimmedRoot)) {
      args.push(`--coverage-root=${trimmedRoot}`);
    }
  }
  return args;
}

function buildHealthScoreIndex(
  fileScores: readonly FallowFileScoreSummary[] | undefined,
  projectRoot: string
): ReadonlyMap<string, FallowFileScoreSummary> {
  const scoreByPath = new Map<string, FallowFileScoreSummary>();
  for (const score of fileScores ?? []) {
    scoreByPath.set(toPosixRelative(projectRoot, score.path), score);
  }
  return scoreByPath;
}

function collectComplexityFindingPaths(
  healthFindings: readonly HealthReportFinding[],
  projectRoot: string
): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const hf of healthFindings) {
    if (FALLOW_COMPLEXITY_FINDING_RULES.has(hf.rule) && hf.location?.path) {
      paths.add(toPosixRelative(projectRoot, hf.location.path));
    }
  }
  return paths;
}

function mapHealthTargetFindings(
  data: FallowAuditData,
  healthFindings: readonly HealthReportFinding[],
  projectRoot: string
): FallowFindingItem[] {
  const cfg = getAuditConfig(projectRoot);
  if (!cfg.fallow?.enforceTargets) return [];

  const minThreshold = resolveFallowTargetMinThreshold(cfg.fallow.maxTargetPriority);
  const minSplitLines = cfg.fallow.minSplitTargetLines ?? DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES;
  const scoreByPath = buildHealthScoreIndex(data.file_scores, projectRoot);
  const complexityFindingPaths = collectComplexityFindingPaths(healthFindings, projectRoot);
  const findings: FallowFindingItem[] = [];

  for (const t of data.targets ?? []) {
    // Fallow treats resolve_hidden_coupling (git co-change) as advisory and never gates on it
    if (t.category === 'resolve_hidden_coupling' && !cfg.fallow?.enforceTemporalCoupling) {
      continue;
    }
    const priority = t.priority ?? 0;
    if (priority < minThreshold) continue;

    const normalizedPath = toPosixRelative(projectRoot, t.path);
    if (
      isHealthyCompactSplitTarget(t, {
        fileScore: scoreByPath.get(normalizedPath),
        hasComplexityFinding: complexityFindingPaths.has(normalizedPath),
        minSplitLines
      })
    ) {
      continue;
    }

    findings.push({
      file: path.resolve(projectRoot, t.path),
      line: 1,
      message: `Critical refactoring target (Fallow [priority: ${priority}]): ${t.recommendation || t.category || 'Critical maintenance'}`,
      context: t.category || 'refactoring-target',
      ruleId: 'fallow-refactoring-targets',
      severity: 'error'
    });
  }
  return findings;
}

function mapHealthFindings(data: FallowAuditData, projectRoot: string): FallowFindingItem[] {
  const healthFindings = (data.findings ?? []) as readonly HealthReportFinding[];
  const findings = mapHealthTargetFindings(data, healthFindings, projectRoot);

  for (const cf of healthFindings) {
    if (cf.rule !== 'long-file') continue;
    findings.push({
      file: path.resolve(projectRoot, cf.location.path),
      line: cf.location.line ?? 1,
      message: `File length exceeds configured threshold (Fallow [${cf.details.line_count ?? 'N/A'} lines])`,
      context: 'fallow-file-lines',
      ruleId: 'fallow-refactoring-targets',
      severity: 'error'
    });
  }

  return findings;
}

function isFallowErrorOutput(value: unknown): value is ErrorOutput {
  return typeof value === 'object' && value !== null && 'error' in value && value.error === true;
}

function formatFallowErrorOutputMessage(command: string, data: ErrorOutput): string {
  const codePrefix = data.code ? `[${data.code}] ` : '';
  const body = data.message || `Fallow ${command} failed (exit ${data.exit_code})`;
  const helpSuffix = data.help ? ` (${data.help})` : '';
  return `${codePrefix}${body}${helpSuffix}`;
}

export function mapFallowJson(
  command: string,
  data: FallowAuditData | ErrorOutput,
  projectRoot: string = process.cwd()
): FallowFindingItem[] {
  if (isFallowErrorOutput(data)) {
    return [
      {
        file: path.resolve(projectRoot, 'fallow'),
        line: 1,
        message: formatFallowErrorOutputMessage(command, data),
        context: `fallow ${command}`,
        ruleId: 'fallow-workspace-diagnostic',
        severity: 'error'
      }
    ];
  }
  if (command === 'dupes') {
    return mapCloneFindings(
      data.findings as readonly DuplicationFinding[] | undefined,
      false,
      projectRoot
    );
  }
  if (command === 'triplets') {
    return mapCloneFindings(
      data.findings as readonly DuplicationFinding[] | undefined,
      true,
      projectRoot
    );
  }
  if (command === 'security') {
    return [
      ...mapSecurityFindings(
        data.findings as readonly SecurityReportFinding[] | undefined,
        projectRoot
      ),
      ...mapWorkspaceDiagFindings(data.workspace_diagnostics, projectRoot)
    ];
  }
  if (command === 'architecture') {
    const arch = data.architecture ?? data;
    return [
      ...mapCheckFindings(arch.findings as readonly CheckFinding[] | undefined, projectRoot),
      ...mapWorkspaceDiagFindings(arch.workspace_diagnostics, projectRoot)
    ];
  }
  if (command === 'dead-code') {
    const dc = data.dead_code ?? data;
    return [
      ...mapCheckFindings(dc.findings as readonly CheckFinding[] | undefined, projectRoot),
      ...mapWorkspaceDiagFindings(
        mergeWorkspaceDiagnostics(
          data.workspace_diagnostics,
          data.dead_code?.workspace_diagnostics
        ),
        projectRoot
      )
    ];
  }
  if (command === 'health') {
    return [
      ...mapHealthFindings(data, projectRoot),
      ...mapWorkspaceDiagFindings(data.workspace_diagnostics, projectRoot)
    ];
  }
  if (command === 'audit') {
    const dc = data.dead_code ?? data;
    return [
      ...mapCheckFindings(dc.findings as readonly CheckFinding[] | undefined, projectRoot),
      ...(data.architecture ? mapCheckFindings(data.architecture.findings, projectRoot) : []),
      ...mapWorkspaceDiagFindings(
        mergeWorkspaceDiagnostics(
          data.workspace_diagnostics,
          data.dead_code?.workspace_diagnostics,
          data.architecture?.workspace_diagnostics
        ),
        projectRoot
      ),
      ...mapHealthFindings(data, projectRoot)
    ];
  }
  return [];
}

function tryParseFallowJson(
  raw: string | Buffer | undefined
): FallowAuditData | ErrorOutput | null {
  if (!raw) return null;
  const str = typeof raw === 'string' ? raw : raw.toString('utf8');
  const start = str.indexOf('{');
  if (start === -1) return null;
  try {
    return JSON.parse(str.substring(start)) as FallowAuditData | ErrorOutput;
  } catch {
    // fallback error handled by caller
    return null;
  }
}

export type FallowDuplicationMode = NonNullable<AuditFallowDuplicatesConfig['mode']>;

const FALLOW_CLI_DUPLICATION_MODE_MAP = {
  strict: 'exact',
  weak: 'structural'
} as const;

/**
 * Translates auditor config mode names to the CLI `--mode` flags accepted by Fallow 4.x
 * (`exact | structural | loose`).
 */
export function toFallowCliDuplicationMode(
  mode: FallowDuplicationMode
): 'exact' | 'structural' | 'loose' {
  if (mode === 'strict') return FALLOW_CLI_DUPLICATION_MODE_MAP.strict;
  if (mode === 'weak') return FALLOW_CLI_DUPLICATION_MODE_MAP.weak;
  return mode;
}

/**
 * Builds deterministic CLI arguments for Fallow 4+ subcommands using `--format json`,
 * `--no-baseline` (on baseline-capable subcommands), and `--report-only`.
 */
export function buildFallowCliArgs(command: string, extraArgs: readonly string[]): string[] {
  const args = ['--format', 'json'];
  if (command !== 'security') {
    args.push('--no-baseline');
  }
  if (!extraArgs.includes('--report-only')) {
    args.push('--report-only');
  }
  return [...args, ...extraArgs];
}

export interface FallowArchitectureAuditorOptions {
  readonly projectRoot?: string;
}

export class FallowArchitectureAuditor extends BaseAuditor<FallowRuleId> {
  public constructor(options: FallowArchitectureAuditorOptions = {}) {
    const projectRoot = options.projectRoot ?? process.cwd();
    const config = getAuditConfig(projectRoot);
    const codeRoots = config.paths.codeRoots;
    super({
      ruleFixers: {},
      usesThirdPartyTool: true,
      requiredPermissions: ['--allow-child-process'],
      thirdPartyToolPolicy: {
        toolName: 'Fallow',
        fallbackBehavior: 'violation',
        fallbackRuleId: 'fallow-workspace-diagnostic',
        explainSatelliteConfig: SATELLITE_CONFIG_EXPLANATIONS.fallow
      },
      ruleCapabilities: FALLOW_RULE_CAPABILITIES,
      id: 'validate_fallow',
      name: 'Fallow Architecture & Refactoring Targets',
      description: 'Audits dead code, targets, and CWE with Fallow',
      family: 'architecture',
      packageName: 'Fallow',
      configKey: 'fallow',
      defaultConfig: {
        enabled: true,
        enforceTemporalCoupling: false,
        minSplitTargetLines: DEFAULT_FALLOW_MIN_SPLIT_TARGET_LINES,
        health: {
          maxCognitive: DEFAULT_FALLOW_HEALTH_MAX_COGNITIVE,
          maxCyclomatic: DEFAULT_FALLOW_HEALTH_MAX_CYCLOMATIC,
          cyclomaticPolicy: 'standard'
        },
        typeAware: false,
        showCascade: true,
        duplicates: {
          ...DEFAULT_FALLOW_DUPLICATES_SETTINGS
        },
        viz: {
          enabled: true,
          outputPath: 'scratch/fallow_map.html'
        }
      },
      criticalConfig: {},
      icon: '🌾',
      ruleIds: FALLOW_RULES,
      ruleDescriptions: FALLOW_RULE_DESCRIPTIONS,
      ruleRemediations: FALLOW_RULE_REMEDIATIONS,
      ruleRemediationPhases: FALLOW_RULE_REMEDIATION_PHASES,
      coverage: {
        include: deriveCoverageFromRoots(codeRoots, new Set(['.ts', '.js', '.vue']), projectRoot)
          .include,
        source: 'declared-only'
      },
      projectRoot
    });
  }

  private handleParsedFallowOutput(
    parsed: FallowAuditData | null,
    primaryRule: FallowRuleId,
    command: string
  ): FallowFindingItem[] | null {
    if (!parsed) return null;
    if (typeof parsed.elapsed_ms === 'number') {
      this.reportRuleDuration(primaryRule, parsed.elapsed_ms);
    }
    return mapFallowJson(command, parsed, this.projectRoot);
  }

  private addFallowDiagnostic(command: string, message: string): void {
    this.addViolation({
      ruleId: 'fallow-workspace-diagnostic',
      severity: 'error',
      file: 'fallow',
      line: 1,
      message,
      context: `fallow ${command}`
    });
  }

  private parseAndMapFallowOutput(
    raw: string | Buffer | undefined,
    primaryRule: FallowRuleId,
    command: string
  ): { kind: 'error-output' } | { kind: 'parsed'; mapped: FallowFindingItem[] | null } {
    const parsed = tryParseFallowJson(raw);
    if (isFallowErrorOutput(parsed)) {
      this.addFallowDiagnostic(command, formatFallowErrorOutputMessage(command, parsed));
      return { kind: 'error-output' };
    }
    return {
      kind: 'parsed',
      mapped: this.handleParsedFallowOutput(parsed, primaryRule, command)
    };
  }

  private runFallowSubCommand(
    command: string,
    extraArgs: readonly string[] = [],
    associatedRules: readonly FallowRuleId[] = []
  ): FallowFindingItem[] {
    const fallowBin = resolveFallowBinary(this.projectRoot);
    if (!fallowBin) return [];
    const args = buildFallowCliArgs(command, extraArgs);
    const cliSubCommand = command === 'triplets' || command === 'dupes' ? 'duplication' : command;
    const primaryRule = associatedRules[0] ?? 'fallow-workspace-diagnostic';
    return this.runSubAuditorSync(primaryRule, () => {
      try {
        const result = spawnSync(process.execPath, [fallowBin, cliSubCommand, ...args], {
          cwd: this.projectRoot,
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
          maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES
        });

        const outcome = this.parseAndMapFallowOutput(result.stdout, primaryRule, command);
        if (outcome.kind === 'error-output') return [];

        if (result.status === 0 && !result.error && result.signal === null) {
          if (outcome.mapped) return outcome.mapped;
          if (result.stdout && result.stdout.trim().length > 0) {
            this.addFallowDiagnostic(
              command,
              `Unexpected non-JSON output from fallow ${command}: ${result.stdout.trim().slice(0, 300)}`
            );
          }
          return [];
        }

        const fallbackMessage =
          result.stderr?.trim() ||
          result.error?.message ||
          (result.signal
            ? `Terminated by signal ${result.signal}`
            : `Exited with status ${String(result.status)}`);

        if (result.status === 2) {
          if (outcome.mapped === null) {
            this.addFallowDiagnostic(command, fallbackMessage);
            return [];
          }
          const hasActiveDiag =
            this.isRuleActiveForCurrentRun('fallow-workspace-diagnostic') &&
            outcome.mapped.some((f) => f.ruleId === 'fallow-workspace-diagnostic');
          if (!hasActiveDiag) {
            this.addFallowDiagnostic(command, fallbackMessage);
          }
          return outcome.mapped;
        }
        if (outcome.mapped) return outcome.mapped;

        if (
          process.env.FALLOW_SKIP_BINARY_VERIFY === '1' ||
          process.env.FALLOW_SKIP_BINARY_VERIFY === 'true'
        ) {
          return [];
        }

        this.addFallowDiagnostic(command, `Error executing fallow ${command}: ${fallbackMessage}`);
      } catch (e: unknown) {
        const message = e instanceof Error ? e.message : String(e);
        this.addFallowDiagnostic(command, `Error executing fallow ${command}: ${message}`);
      }
      return [];
    });
  }

  public override async runAudit(): Promise<void> {
    if (this.isSuiteGatingDisabled('Fallow disabled in configuration')) return;

    ensureMandatoryDirectoriesExist(this.projectRoot);

    // Mark rules evaluated or not applicable according to the active tier
    for (const rule of FALLOW_RULES) {
      if (this.isRuleActiveForCurrentRun(rule)) {
        this.markRuleEvaluated(rule);
      } else {
        this.markRuleNotApplicable(rule, `Skipped in tier '${this.getExecutionTier()}'`);
      }
    }
    this.recordExternalScanCount(1);

    const config = getAuditConfig(this.projectRoot);
    const allFindings: FallowFindingItem[] = [];

    // Dead Code execution profile (fallow.typeAware is applied exclusively in speed=full to keep daily audits fast)
    const deadCodeProfile: TieredCommandProfile<string[]> = {
      command: 'fallow dead-code',
      profiles: {
        light: ['--no-type-aware'],
        full: ((): string[] => {
          const args: string[] =
            config.fallow?.typeAware === true
              ? ['--type-aware', '--type-aware-require', 'complete']
              : ['--no-type-aware'];
          if (config.fallow?.showCascade !== false) {
            args.push('--show-cascade');
          }
          return args;
        })()
      },
      defaultArgs: ['--no-type-aware']
    };
    const deadCodeArgs = [
      ...this.resolveCommandArgs(deadCodeProfile),
      '--only-rules',
      FALLOW_DEAD_CODE_ONLY_RULES.join(',')
    ];
    const deadCodeRules: readonly FallowRuleId[] = [
      'fallow-unused-exports',
      'fallow-duplicate-export-alias',
      'fallow-unused-files',
      'fallow-unused-dependencies',
      'fallow-stale-suppressions',
      'fallow-workspace-diagnostic'
    ];
    const architectureRules: readonly FallowRuleId[] = [
      'fallow-circular-dependencies',
      'fallow-boundary-violations'
    ];

    const executeFallowSecurity = (): void => {
      if (!this.isRuleActiveForCurrentRun('fallow-security-cwe')) return;
      const isSecActive = config.fallow?.security?.enabled ?? config.security?.enabled ?? true;
      if (isSecActive !== false) {
        allFindings.push(...this.runFallowSubCommand('security', [], ['fallow-security-cwe']));
      } else {
        this.markRuleNotApplicable(
          'fallow-security-cwe',
          'Disabled in config (fallow.security.enabled: false)'
        );
      }
    };

    if (this.isRuleActiveForCurrentRun('fallow-duplicate-code')) {
      const dupesArgs: string[] = [...FALLOW_DUPES_CONFIG];
      if (config.fallow?.duplicates?.nearMiss === true) {
        dupesArgs.push('--near');
      }
      if (config.fallow?.duplicates?.mode) {
        dupesArgs.push('--mode', toFallowCliDuplicationMode(config.fallow.duplicates.mode));
      }
      allFindings.push(...this.runFallowSubCommand('dupes', dupesArgs, ['fallow-duplicate-code']));
    }

    if (this.isRuleActiveForCurrentRun('fallow-triplicate-code')) {
      allFindings.push(
        ...this.runFallowSubCommand('triplets', FALLOW_TRIPLETS_CONFIG, ['fallow-triplicate-code'])
      );
    }

    executeFallowSecurity();

    if (deadCodeRules.some((r) => this.isRuleActiveForCurrentRun(r))) {
      const deadCode = this.runFallowSubCommand('dead-code', deadCodeArgs, deadCodeRules);
      allFindings.push(...deadCode.filter((f) => this.isRuleActiveForCurrentRun(f.ruleId)));
    }

    if (architectureRules.some((r) => this.isRuleActiveForCurrentRun(r))) {
      const arch = this.runFallowSubCommand(
        'architecture',
        ['--only-rules', FALLOW_ARCHITECTURE_ONLY_RULES.join(',')],
        architectureRules
      );
      allFindings.push(...arch.filter((f) => this.isRuleActiveForCurrentRun(f.ruleId)));
    }

    const healthRules: readonly FallowRuleId[] = ['fallow-refactoring-targets'];
    if (healthRules.some((r) => this.isRuleActiveForCurrentRun(r))) {
      const healthArgs: string[] = [
        '--targets',
        '--file-scores',
        '--complexity',
        '--report-only',
        ...resolveFallowHealthCoverageArgs(this.projectRoot, config)
      ];
      const healthFindings = this.runFallowSubCommand('health', healthArgs, healthRules);
      allFindings.push(...healthFindings.filter((f) => this.isRuleActiveForCurrentRun(f.ruleId)));
    }

    for (const f of allFindings) {
      const relPath = toPosixRelative(this.projectRoot, f.file);

      this.recordScanned(relPath);
      this.addViolation({
        ruleId: f.ruleId,
        ruleDescription: FALLOW_RULE_DESCRIPTIONS[f.ruleId],
        severity: f.severity,
        file: relPath,
        line: f.line,
        message: f.message,
        context: f.context
      });
    }

    // Ensure atomic sub-auditor step logging at completion
    this.ensureSubAuditorsLogged();
  }
}

await BaseAuditor.runCliIfMain(import.meta.url, new FallowArchitectureAuditor());
