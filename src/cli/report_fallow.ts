#!/usr/bin/env node
import { execSync, spawnSync } from 'node:child_process';
/**
 * src/cli/report_fallow.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { styleText } from 'node:util';

import type { MirroredDirectory, SecurityReportFinding } from 'fallow/types';

import { getAuditConfig, isInCodeRoots } from '../core/auditConfig.ts';
import {
  COMMON_CLI_ARGS,
  getProcessCliArgs,
  parseCittyArgs,
  resolveHumanModeFromArgs,
  type CittyArgsDef
} from '../core/cli/cittyHarness.ts';
import { parseJsonObjectOutput } from '../core/reportUtils.ts';
import { normalizePosixPath, toPosixRelative } from '../core/safePath.ts';
import { renderBanner, renderBoxTable, type TableColumn } from '../core/unifiedTheme.ts';
import { resolveFallowBinary } from '../suites/architecture/validate_similar_code.ts';
import {
  DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
  resolveCoverageArgs,
  isMainModule,
  bootstrapCliProject
} from './cliUtils.ts';
import { runFlagsReport } from './report_flags.ts';
import { runGuardReport } from './report_guard.ts';

const DEFAULT_TOP_LIMIT = 20;
const RADIX_DECIMAL = 10;

const VALID_CATEGORY_ALIASES = new Set([
  'dupes',
  'duplicates',
  'security',
  'cwe',
  'dead-code',
  'deadcode',
  'unused',
  'complexity',
  'circular',
  'exports',
  'orphans',
  'boundaries',
  'architecture',
  'boundary',
  'coverage-gaps',
  'coverage_gaps',
  'gaps',
  'guard',
  'flags',
  'suppressions',
  'stale-suppressions',
  'viz',
  'cloud',
  'inspect',
  'doctor',
  'aliases',
  'shared-state',
  'sharedstate',
  'mutation',
  'mutation-tasks',
  'mutants',
  'all'
]);

const FALLOW_REPORT_ARGS = {
  ...COMMON_CLI_ARGS,
  category: { type: 'string', description: 'Fallow analysis category' },
  categoryPos: { type: 'positional', required: false, description: 'Fallow analysis category' },
  top: { type: 'string', default: '20', description: 'Maximum items to display' },
  retirement: {
    type: 'boolean',
    default: false,
    description: 'Show retirement candidates for flags'
  },
  cloud: {
    type: 'boolean',
    default: false,
    description: 'Fetch analysis or metrics from Fallow Cloud'
  },
  repo: {
    type: 'string',
    description: 'Target GitHub repository slug (e.g. owner/repo) for Cloud inspection'
  },
  mutant: {
    type: 'string',
    description: 'Mutant ID to inspect (fallow mutation inspect <id>)'
  },
  base: {
    type: 'string',
    description: 'Base git ref for mutation plan/run (e.g. main)'
  },
  'allow-dirty': {
    type: 'boolean',
    default: false,
    description: 'Pass --allow-dirty to fallow mutation run/recheck'
  }
} as const satisfies CittyArgsDef;

const FALLOW_MUTATION_MODES = ['plan', 'tasks', 'inspect', 'recheck', 'run', 'export'] as const;
type FallowMutationMode = (typeof FALLOW_MUTATION_MODES)[number];

interface FallowMutationOptions {
  readonly mutant?: string;
  readonly base?: string;
  readonly allowDirty: boolean;
}

interface ParsedFallowCliArgs {
  readonly category: string;
  readonly top: number;
  readonly jsonOutput: boolean;
  readonly human: boolean;
  readonly retirement: boolean;
  readonly cloud: boolean;
  readonly repo?: string;
  readonly mutation: FallowMutationOptions;
  readonly positionals: readonly string[];
}

function parseOptionalTrimmedString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function parseCommandLineArgs(): ParsedFallowCliArgs {
  const parsed = parseCittyArgs(FALLOW_REPORT_ARGS, getProcessCliArgs());
  const positionals = parsed._.map(String);

  const rawPosCategory =
    typeof parsed.categoryPos === 'string' &&
    VALID_CATEGORY_ALIASES.has(parsed.categoryPos.toLowerCase())
      ? parsed.categoryPos.toLowerCase()
      : '';
  let category =
    typeof parsed.category === 'string' ? parsed.category.toLowerCase() : rawPosCategory;
  const rawTopStr = String(parsed.top || '20');
  const top =
    rawTopStr === 'all'
      ? Number.MAX_SAFE_INTEGER
      : parseInt(rawTopStr, RADIX_DECIMAL) || DEFAULT_TOP_LIMIT;
  const jsonOutput = Boolean(parsed.json);
  const human = resolveHumanModeFromArgs(parsed);

  for (const pos of positionals) {
    const cleanPos = pos.toLowerCase();
    if (!category && VALID_CATEGORY_ALIASES.has(cleanPos)) {
      category = cleanPos;
    }
  }

  if (!category && parsed.cloud) {
    category = 'cloud';
  }

  return {
    category: category.length > 0 ? category : 'all',
    top,
    jsonOutput,
    human,
    retirement: Boolean(parsed.retirement),
    cloud: Boolean(parsed.cloud),
    repo: parseOptionalTrimmedString(parsed.repo),
    mutation: {
      mutant: parseOptionalTrimmedString(parsed.mutant),
      base: parseOptionalTrimmedString(parsed.base),
      allowDirty: Boolean(parsed['allow-dirty'])
    },
    positionals
  };
}

export type FallowCommandRunner = <T = Record<string, unknown>>(
  command: string,
  extraArgs?: string[]
) => T | null;

let customFallowRunner: FallowCommandRunner | null = null;

export function setFallowCommandRunner(runner: FallowCommandRunner | null): void {
  customFallowRunner = runner;
}

function runFallowCommand<T = Record<string, unknown>>(
  command: string,
  extraArgs: string[] = []
): T | null {
  if (customFallowRunner) {
    return customFallowRunner<T>(command, extraArgs);
  }
  const effectiveExtra = [...extraArgs];
  if (command.startsWith('health')) {
    if (!effectiveExtra.includes('--report-only')) {
      effectiveExtra.push('--report-only');
    }
    if (!effectiveExtra.includes('--coverage')) {
      const covArgs = resolveCoverageArgs();
      if (covArgs.length > 0) {
        effectiveExtra.push(...covArgs);
      }
    }
  }
  const args = ['--format', 'json', ...effectiveExtra]; // no-domain: Non-domain utility collection or data structure
  const fallowBin =
    resolveFallowBinary(process.cwd()) ??
    path.resolve(process.cwd(), 'node_modules/fallow/bin/fallow');
  const result = spawnSync(process.execPath, [fallowBin, command, ...args], {
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES
  });
  if (result.error) {
    console.error(`[Fallow] ${result.error.message}`);
    return null;
  }
  const parsed = parseJsonObjectOutput<T>(result.stdout ?? '');
  if (result.status !== 0 && parsed === null) {
    const stderrText = (result.stderr ?? '').trim();
    if (stderrText.length > 0) {
      console.error(`[Fallow] ${stderrText}`);
    }
    return null;
  }
  return parsed;
}

interface RawV4Finding {
  readonly rule?: string;
  readonly location?: { readonly path?: string; readonly line?: number; readonly col?: number };
  readonly details?: Record<string, unknown>;
}

function getV4Findings(data: Record<string, unknown> | null): RawV4Finding[] {
  return Array.isArray(data?.findings) ? (data.findings as RawV4Finding[]) : [];
}

function getV4DetailsByRules<T>(
  data: Record<string, unknown> | null,
  rules: ReadonlySet<string>
): T[] {
  const result: T[] = [];
  for (const entry of getV4Findings(data)) {
    if (entry.rule && rules.has(entry.rule) && entry.details) {
      result.push(entry.details as T);
    }
  }
  return result;
}

function getV4FindingsByRules(
  data: Record<string, unknown> | null,
  rules: ReadonlySet<string>
): RawV4Finding[] {
  return getV4Findings(data).filter((entry) => Boolean(entry.rule && rules.has(entry.rule)));
}

const DUPE_RULES = new Set(['code-duplication']);
const UNUSED_DEP_RULES = new Set([
  'unused-dependency',
  'unused-dev-dependency',
  'unused-optional-dependency'
]);
const CYCLE_RULES = new Set(['circular-dependency', 're-export-cycle', 'package-cycle']);
const BOUNDARY_RULES = new Set([
  'boundary-violation',
  'boundary-coverage',
  'boundary-call-violation',
  'policy-violation'
]);
const COMPLEXITY_RULES = new Set([
  'high-cognitive-complexity',
  'high-cyclomatic-complexity',
  'high-crap-score',
  'long-file'
]);

function reportDupes(top: number, json: boolean, human = false): void {
  const data = runFallowCommand('duplication');
  const groups = getV4DetailsByRules<{
    duplicated_tokens?: number;
    token_count?: number;
    instances?: Array<{ path?: string; file?: string; line?: number; start_line?: number }>;
  }>(data, DUPE_RULES);
  const mirroredDirectories = Array.isArray(data?.mirrored_directories)
    ? (data.mirrored_directories as MirroredDirectory[])
    : [];

  if (json) {
    console.log(
      JSON.stringify(
        {
          totalGroups: groups.length,
          groups: groups.slice(0, top),
          mirrored_directories: mirroredDirectories
        },
        null,
        2
      )
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Clone groups: ${groups.length}`);
    for (const g of groups.slice(0, top)) {
      const locs = (g.instances || [])
        .map((i) => `${path.basename(i.path || i.file || '')}:${i.start_line || i.line || 0}`)
        .join(', ');
      console.log(
        `  [Clone] tokens=${g.token_count || g.duplicated_tokens || 0} locations=${locs}`
      );
    }
    if (mirroredDirectories.length > 0) {
      console.log(`[Fallow] Mirrored directories: ${mirroredDirectories.length}`);
      for (const m of mirroredDirectories) {
        console.log(
          `  [Mirrored] ${m.dir_a} <-> ${m.dir_b} (${m.shared_files.length} files, ${m.total_lines} lines)`
        );
      }
    }
    return;
  }

  console.log(
    '\n' + renderBanner('CODE DUPLICATION & CLONES (FALLOW)', `Detected groups: ${groups.length}`)
  );

  if (groups.length === 0 && mirroredDirectories.length === 0) {
    console.log('\n  ' + styleText(['bold', 'green'], '[OK] Zero duplicate code blocks found.\n'));
    return;
  }

  if (groups.length > 0) {
    console.log(`\n[Notice] Top ${Math.min(top, groups.length)} duplicate groups:\n`);

    interface DupeRow {
      index: string;
      type: string;
      tokens: string;
      locations: string;
    }

    const dupeCols: readonly TableColumn<DupeRow>[] = [
      { header: '#', width: 3, align: 'center', key: 'index' },
      { header: 'TYPE', width: 14, align: 'center', key: 'type' },
      { header: 'TOKENS', width: 8, align: 'right', key: 'tokens' },
      { header: 'CLONED CODE LOCATIONS', width: 41, align: 'left', key: 'locations' }
    ];

    const dupeRows: DupeRow[] = groups.slice(0, top).map((g, idx) => {
      const tokens = g.token_count || g.duplicated_tokens || 0;
      const instances = g.instances || [];
      const isTriplicate = instances.length >= 3;
      const typeLabel = isTriplicate
        ? styleText('yellow', 'TRIPLICATE')
        : styleText('cyan', 'DUPLICATE');
      const locs = instances
        .map((i) => `${path.basename(i.path || i.file || '')}:${i.start_line || i.line || 0}`)
        .join(', ');
      return {
        index: String(idx + 1),
        type: typeLabel,
        tokens: String(tokens),
        locations: locs
      };
    });

    console.log(renderBoxTable(dupeCols, dupeRows));
    console.log('');
  }

  if (mirroredDirectories.length > 0) {
    console.log(`\n[Notice] Mirrored directories (${mirroredDirectories.length}):\n`);
    for (const m of mirroredDirectories) {
      console.log(
        `  • ${m.dir_a} <-> ${m.dir_b} (${m.shared_files.length} shared files, ${m.total_lines} lines)`
      );
    }
    console.log('');
  }
}

function reportSecurity(top: number, json: boolean, human = false): void {
  const data = runFallowCommand('security');
  const rawFindings = (
    Array.isArray(data?.findings) ? (data.findings as SecurityReportFinding[]) : []
  ).map((entry) => ({
    path: entry.location.path,
    line: entry.location.line ?? 1,
    cwe: entry.details.cwe ?? undefined,
    kind: entry.details.category ?? entry.rule,
    evidence: entry.details.evidence
  }));
  const config = getAuditConfig();

  const findings = rawFindings.filter((f) => {
    const norm = toPosixRelative(process.cwd(), f.path || '');
    return isInCodeRoots(norm, config);
  });

  if (json) {
    console.log(
      JSON.stringify({ totalSecurity: findings.length, findings: findings.slice(0, top) }, null, 2)
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Security findings: ${findings.length}`);
    for (const f of findings.slice(0, top)) {
      console.log(
        `  [Security] ${f.path}:${f.line} [CWE-${f.cwe || '?'}] ${f.evidence || f.kind || ''}`
      );
    }
    return;
  }

  console.log(
    '\n' +
      renderBanner(
        'SECURITY & CWE VULNERABILITIES (FALLOW)',
        `Source code findings: ${findings.length}`
      )
  );

  if (findings.length === 0) {
    console.log(
      '\n  ' +
        styleText(['bold', 'green'], '[OK] 0 security vulnerabilities detected in source code.\n')
    );
    return;
  }

  console.log(`\n[Notice] Top ${Math.min(top, findings.length)} CWE findings:\n`);

  interface SecurityRow {
    index: string;
    cwe: string;
    location: string;
    description: string;
  }

  const secCols: readonly TableColumn<SecurityRow>[] = [
    { header: '#', width: 3, align: 'center', key: 'index' },
    { header: 'CWE', width: 9, align: 'center', key: 'cwe' },
    { header: 'LOCATION', width: 25, align: 'left', key: 'location' },
    { header: 'DESCRIPTION', width: 29, align: 'left', key: 'description' }
  ];

  const secRows: SecurityRow[] = findings.slice(0, top).map((f, idx) => ({
    index: String(idx + 1),
    cwe: styleText('red', `CWE-${f.cwe || '?'}`),
    location: `${f.path}:${f.line}`,
    description: f.evidence || f.kind || ''
  }));

  console.log(renderBoxTable(secCols, secRows));
  console.log('');
}

interface FallowCycleItem {
  path?: string;
  cycle?: string[];
  files?: string[];
}

function formatCycleString(c: FallowCycleItem): string {
  const filesList =
    Array.isArray(c.files) && c.files.length > 0 ? c.files : Array.isArray(c.cycle) ? c.cycle : [];
  return filesList.length > 0 ? filesList.join(' → ') : c.path || '';
}

function printCircularCycles(circular: readonly FallowCycleItem[]): void {
  circular.forEach((c, idx) => {
    console.log(`  [${idx + 1}] ${formatCycleString(c)}`);
  });
}

interface DeadCodeReportData {
  unusedFiles: Array<{ path: string }>;
  unusedExports: Array<{ path: string; line: number; export_name: string }>;
  unusedDeps: Array<{ package_name: string }>;
  circular: Array<FallowCycleItem>;
  unusedStoreMembers: Array<{
    path: string;
    parent_name: string;
    member_name: string;
    line: number;
  }>;
  unusedClassMembers: Array<{
    path: string;
    parent_name: string;
    member_name: string;
    line: number;
  }>;
  unusedTypes: Array<{ path: string; export_name: string; line: number }>;
  unusedEmits: Array<{ path: string; component_name: string; emit_name: string; line: number }>;
  unlistedDeps: Array<{
    package_name: string;
    imported_from?: Array<{ path: string; line: number }>;
  }>;
  duplicateExports: Array<{
    export_name: string;
    locations?: Array<{ path: string; line: number }>;
  }>;
  duplicateExportAliases: Array<{
    export_name: string;
    alias_name: string;
    path: string;
    line: number;
  }>;
  boundaryViolations: Array<{
    from_path?: string;
    to_path?: string;
    from_zone?: string;
    to_zone?: string;
    import_specifier?: string;
    line?: number;
  }>;
  unusedNamespaceMembers: Array<{
    path: string;
    parent_name: string;
    member_name: string;
    line: number;
  }>;
  unlistedBinaries: Array<{
    binary_name: string;
    locations?: Array<{ path: string; line: number }>;
  }>;
  unusedProps: Array<{ path: string; component_name: string; prop_name: string; line: number }>;
  unrenderedComponents: Array<{ path: string; component_name: string; line: number }>;
  unprovidedInjects: Array<{ path: string; inject_key: string; line: number }>;
  unresolvedImports: Array<{ path: string; specifier: string; line: number }>;
  totalGranular: number;
}

type DeadCodeStructuralData = Pick<
  DeadCodeReportData,
  | 'unusedFiles'
  | 'unusedExports'
  | 'unusedDeps'
  | 'circular'
  | 'boundaryViolations'
  | 'unresolvedImports'
  | 'unlistedBinaries'
>;

type DeadCodeComponentData = Pick<
  DeadCodeReportData,
  | 'unusedStoreMembers'
  | 'unusedClassMembers'
  | 'unusedNamespaceMembers'
  | 'unusedTypes'
  | 'unusedEmits'
  | 'unlistedDeps'
  | 'duplicateExports'
  | 'duplicateExportAliases'
  | 'unusedProps'
  | 'unrenderedComponents'
  | 'unprovidedInjects'
>;

function parseDeadCodeStructural(
  data: Record<string, unknown> | null,
  archData: Record<string, unknown> | null
): DeadCodeStructuralData {
  return {
    unusedFiles: getV4DetailsByRules<{ path: string }>(data, new Set(['unused-file'])),
    unusedExports: getV4DetailsByRules<{ path: string; line: number; export_name: string }>(
      data,
      new Set(['unused-export'])
    ),
    unusedDeps: getV4DetailsByRules<{ package_name: string }>(data, UNUSED_DEP_RULES),
    circular: getV4DetailsByRules<FallowCycleItem>(archData, CYCLE_RULES),
    boundaryViolations: getV4DetailsByRules<{
      from_path?: string;
      to_path?: string;
      from_zone?: string;
      to_zone?: string;
      import_specifier?: string;
      line?: number;
    }>(archData, BOUNDARY_RULES),
    unresolvedImports: getV4DetailsByRules<{ path: string; specifier: string; line: number }>(
      data,
      new Set(['unresolved-import'])
    ),
    unlistedBinaries: getV4DetailsByRules<{
      binary_name: string;
      locations?: Array<{ path: string; line: number }>;
    }>(data, new Set(['unlisted-binary']))
  };
}

function extractDuplicateExportAliases(data: Record<string, unknown> | null): Array<{
  export_name: string;
  alias_name: string;
  path: string;
  line: number;
}> {
  return getV4DetailsByRules<{
    local_name?: string;
    export_names?: string[];
    path: string;
    line: number;
  }>(data, new Set(['duplicate-export-alias'])).map((a) => ({
    export_name: a.export_names?.[0] ?? a.local_name ?? '',
    alias_name: a.export_names?.[1] ?? a.export_names?.[0] ?? '',
    path: a.path,
    line: a.line
  }));
}

function parseDeadCodeComponent(data: Record<string, unknown> | null): DeadCodeComponentData {
  return {
    unusedStoreMembers: getV4DetailsByRules<{
      path: string;
      parent_name: string;
      member_name: string;
      line: number;
    }>(data, new Set(['unused-store-member'])),
    unusedClassMembers: getV4DetailsByRules<{
      path: string;
      parent_name: string;
      member_name: string;
      line: number;
    }>(data, new Set(['unused-class-member'])),
    unusedNamespaceMembers: getV4DetailsByRules<{
      path: string;
      parent_name: string;
      member_name: string;
      line: number;
    }>(data, new Set(['unused-namespace-member'])),
    unusedTypes: getV4DetailsByRules<{ path: string; export_name: string; line: number }>(
      data,
      new Set(['unused-type'])
    ),
    unusedEmits: getV4DetailsByRules<{
      path: string;
      component_name: string;
      emit_name: string;
      line: number;
    }>(data, new Set(['unused-component-emit'])),
    unlistedDeps: getV4DetailsByRules<{
      package_name: string;
      imported_from?: Array<{ path: string; line: number }>;
    }>(data, new Set(['unlisted-dependency'])),
    duplicateExports: getV4DetailsByRules<{
      export_name: string;
      locations?: Array<{ path: string; line: number }>;
    }>(data, new Set(['duplicate-export'])),
    duplicateExportAliases: extractDuplicateExportAliases(data),
    unusedProps: getV4DetailsByRules<{
      path: string;
      component_name: string;
      prop_name: string;
      line: number;
    }>(data, new Set(['unused-component-prop'])),
    unrenderedComponents: getV4DetailsByRules<{
      path: string;
      component_name: string;
      line: number;
    }>(data, new Set(['unrendered-component'])),
    unprovidedInjects: getV4DetailsByRules<{ path: string; inject_key: string; line: number }>(
      data,
      new Set(['unprovided-inject'])
    )
  };
}

function parseDeadCodeReportData(
  data: Record<string, unknown> | null,
  archData: Record<string, unknown> | null
): DeadCodeReportData {
  const structural = parseDeadCodeStructural(data, archData);
  const component = parseDeadCodeComponent(data);

  const totalGranular =
    structural.unusedFiles.length +
    structural.unusedExports.length +
    structural.unusedDeps.length +
    structural.circular.length +
    structural.boundaryViolations.length +
    structural.unlistedBinaries.length +
    component.unusedStoreMembers.length +
    component.unusedClassMembers.length +
    component.unusedNamespaceMembers.length +
    component.unusedTypes.length +
    component.unusedEmits.length +
    component.unlistedDeps.length +
    component.duplicateExports.length +
    component.duplicateExportAliases.length +
    component.unusedProps.length +
    component.unrenderedComponents.length +
    component.unprovidedInjects.length;

  return {
    ...structural,
    ...component,
    totalGranular
  };
}

function renderDeadCodeJson(report: DeadCodeReportData, top: number): void {
  console.log(
    JSON.stringify(
      {
        totalIssues: report.totalGranular,
        unusedFilesCount: report.unusedFiles.length,
        unusedExportsCount: report.unusedExports.length,
        unusedDepsCount: report.unusedDeps.length,
        circularDepsCount: report.circular.length,
        unusedStoreMembersCount: report.unusedStoreMembers.length,
        unusedClassMembersCount: report.unusedClassMembers.length,
        unusedTypesCount: report.unusedTypes.length,
        unusedEmitsCount: report.unusedEmits.length,
        unlistedDepsCount: report.unlistedDeps.length,
        unlistedBinariesCount: report.unlistedBinaries.length,
        duplicateExportsCount: report.duplicateExports.length,
        duplicateExportAliasesCount: report.duplicateExportAliases.length,
        boundaryViolationsCount: report.boundaryViolations.length,
        unusedPropsCount: report.unusedProps.length,
        unusedNamespaceMembersCount: report.unusedNamespaceMembers.length,
        unrenderedComponentsCount: report.unrenderedComponents.length,
        unprovidedInjectsCount: report.unprovidedInjects.length,
        unusedFiles: report.unusedFiles.slice(0, top),
        unusedExports: report.unusedExports.slice(0, top),
        unusedStoreMembers: report.unusedStoreMembers.slice(0, top),
        unusedClassMembers: report.unusedClassMembers.slice(0, top),
        unusedNamespaceMembers: report.unusedNamespaceMembers.slice(0, top),
        unusedTypes: report.unusedTypes.slice(0, top),
        unusedEmits: report.unusedEmits.slice(0, top),
        unlistedDeps: report.unlistedDeps.slice(0, top),
        unlistedBinaries: report.unlistedBinaries.slice(0, top),
        duplicateExports: report.duplicateExports.slice(0, top),
        duplicateExportAliases: report.duplicateExportAliases.slice(0, top),
        boundaryViolations: report.boundaryViolations,
        unusedProps: report.unusedProps.slice(0, top),
        unrenderedComponents: report.unrenderedComponents.slice(0, top),
        unprovidedInjects: report.unprovidedInjects.slice(0, top),
        unusedDeps: report.unusedDeps,
        circular: report.circular
      },
      null,
      2
    )
  );
}

interface DeadCodeSummaryRow {
  category: string;
  count: string;
  status: string;
}

function renderDeadCodeSummaryTable(report: DeadCodeReportData): void {
  const deadCodeCols: readonly TableColumn<DeadCodeSummaryRow>[] = [
    { header: 'CATEGORY / FINDING TYPE', width: 49, align: 'left', key: 'category' },
    { header: 'FINDINGS', width: 13, align: 'right', key: 'count' },
    { header: 'STATUS', width: 8, align: 'center', key: 'status' }
  ];

  const deadCodeRows: DeadCodeSummaryRow[] = [
    {
      category: 'Circular dependencies',
      count: String(report.circular.length),
      status: report.circular.length === 0 ? styleText('green', 'OK') : styleText('red', 'FAIL')
    },
    {
      category: 'Architectural boundaries',
      count: String(report.boundaryViolations.length),
      status:
        report.boundaryViolations.length === 0 ? styleText('green', 'OK') : styleText('red', 'FAIL')
    },
    {
      category: 'Orphan files',
      count: String(report.unusedFiles.length),
      status: report.unusedFiles.length === 0 ? styleText('green', 'OK') : styleText('red', 'FAIL')
    },
    {
      category: 'Unresolved imports',
      count: String(report.unresolvedImports.length),
      status:
        report.unresolvedImports.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused dependencies',
      count: String(report.unusedDeps.length),
      status:
        report.unusedDeps.length === 0 ? styleText('green', 'OK') : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused value exports',
      count: String(report.unusedExports.length),
      status:
        report.unusedExports.length === 0 ? styleText('green', 'OK') : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused store members',
      count: String(report.unusedStoreMembers.length),
      status:
        report.unusedStoreMembers.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused class members',
      count: String(report.unusedClassMembers.length),
      status:
        report.unusedClassMembers.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused exported types',
      count: String(report.unusedTypes.length),
      status:
        report.unusedTypes.length === 0 ? styleText('green', 'OK') : styleText('yellow', 'WARN')
    },
    {
      category: 'Unlisted dependencies',
      count: String(report.unlistedDeps.length),
      status:
        report.unlistedDeps.length === 0 ? styleText('green', 'OK') : styleText('yellow', 'WARN')
    },
    {
      category: 'Unlisted script binaries',
      count: String(report.unlistedBinaries.length),
      status:
        report.unlistedBinaries.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Duplicate exports',
      count: String(report.duplicateExports.length),
      status:
        report.duplicateExports.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Duplicate export aliases',
      count: String(report.duplicateExportAliases.length),
      status:
        report.duplicateExportAliases.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused namespace members',
      count: String(report.unusedNamespaceMembers.length),
      status:
        report.unusedNamespaceMembers.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Component emits (Vue)',
      count: String(report.unusedEmits.length),
      status:
        report.unusedEmits.length === 0 ? styleText('green', 'OK') : styleText('yellow', 'WARN')
    },
    {
      category: 'Unused props (Vue SFC)',
      count: String(report.unusedProps.length),
      status:
        report.unusedProps.length === 0 ? styleText('green', 'OK') : styleText('yellow', 'WARN')
    },
    {
      category: 'Unrendered components',
      count: String(report.unrenderedComponents.length),
      status:
        report.unrenderedComponents.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    },
    {
      category: 'Unprovided injections',
      count: String(report.unprovidedInjects.length),
      status:
        report.unprovidedInjects.length === 0
          ? styleText('green', 'OK')
          : styleText('yellow', 'WARN')
    }
  ];

  console.log('\n' + renderBoxTable(deadCodeCols, deadCodeRows));
}

function printDeadCodeStructural(report: DeadCodeReportData, top: number): void {
  if (report.boundaryViolations.length > 0) {
    console.log('\n[FAIL] Architectural Boundary Violations:');
    report.boundaryViolations.forEach((b, idx) => {
      console.log(`  [${idx + 1}] '${b.from_zone}' -> '${b.to_zone}' in ${b.from_path}:${b.line}`);
      console.log(`       Import: ${b.import_specifier || b.to_path}`);
    });
  }

  if (report.circular.length > 0) {
    console.log('\n[FAIL] Critical Circular Dependencies:');
    printCircularCycles(report.circular);
  }

  if (report.unusedFiles.length > 0) {
    console.log(`\n[WARN] Orphan Files (${report.unusedFiles.length}):`);
    report.unusedFiles.slice(0, top).forEach((f, idx) => console.log(`  [${idx + 1}] ${f.path}`));
  }

  if (report.unusedDeps.length > 0) {
    console.log(`\n[WARN] Unused package.json Dependencies (${report.unusedDeps.length}):`);
    report.unusedDeps.forEach((d) => console.log(`  • ${d.package_name}`));
  }

  if (report.duplicateExports.length > 0) {
    console.log(`\n[WARN] Duplicate Exports (${report.duplicateExports.length}):`);
    report.duplicateExports.forEach((d, idx) => {
      const locs = d.locations?.map((l) => `${l.path}:${l.line}`).join(', ') || '';
      console.log(`  [${idx + 1}] '${d.export_name}' in: ${locs}`);
    });
  }

  if (report.unlistedDeps.length > 0) {
    console.log(`\n[FAIL] Unlisted Dependencies in package.json (${report.unlistedDeps.length}):`);
    report.unlistedDeps.forEach((d, idx) => {
      const firstLoc = d.imported_from?.[0]
        ? ` (imported in ${d.imported_from[0].path}:${d.imported_from[0].line})`
        : '';
      console.log(`  [${idx + 1}] '${d.package_name}'${firstLoc}`);
    });
  }
}

function printDeadCodeSymbols(report: DeadCodeReportData, top: number): void {
  if (report.unusedEmits.length > 0) {
    console.log(`\n[INFO] Unused Component Emits (${report.unusedEmits.length}):`);
    report.unusedEmits.forEach((e, idx) => {
      console.log(
        `  [${idx + 1}] ${e.path}:${e.line} -> '${e.component_name}' emit '${e.emit_name}'`
      );
    });
  }

  if (report.unusedStoreMembers.length > 0) {
    console.log(
      `\n[INFO] Top Unused Store Members (${Math.min(top, report.unusedStoreMembers.length)} of ${report.unusedStoreMembers.length}):`
    );
    report.unusedStoreMembers
      .slice(0, top)
      .forEach((sm, idx) =>
        console.log(`  [${idx + 1}] ${sm.path}:${sm.line} -> ${sm.parent_name}.${sm.member_name}`)
      );
  }

  if (report.unusedClassMembers.length > 0) {
    console.log(
      `\n[INFO] Top Unused Class Members (${Math.min(top, report.unusedClassMembers.length)} of ${report.unusedClassMembers.length}):`
    );
    report.unusedClassMembers
      .slice(0, top)
      .forEach((cm, idx) =>
        console.log(`  [${idx + 1}] ${cm.path}:${cm.line} -> ${cm.parent_name}.${cm.member_name}`)
      );
  }

  if (report.unusedTypes.length > 0) {
    console.log(
      `\n[INFO] Top Unused Exported Types (${Math.min(top, report.unusedTypes.length)} of ${report.unusedTypes.length}):`
    );
    report.unusedTypes
      .slice(0, top)
      .forEach((ut, idx) =>
        console.log(`  [${idx + 1}] ${ut.path}:${ut.line} -> type '${ut.export_name}'`)
      );
  }

  if (report.unusedExports.length > 0) {
    console.log(
      `\n[INFO] Top Unused Value Exports (${Math.min(top, report.unusedExports.length)} of ${report.unusedExports.length}):`
    );
    report.unusedExports
      .slice(0, top)
      .forEach((x, idx) =>
        console.log(`  [${idx + 1}] ${x.path}:${x.line} -> export '${x.export_name}'`)
      );
  }
}

function reportDeadCode(top: number, json: boolean, human = false): void {
  const data = runFallowCommand('dead-code');
  const archData = runFallowCommand('architecture');
  const report = parseDeadCodeReportData(data, archData);

  if (json) {
    renderDeadCodeJson(report, top);
    return;
  }

  if (!human) {
    console.log(
      `[Fallow] Dead code findings: ${report.totalGranular} (circular: ${report.circular.length}, boundaries: ${report.boundaryViolations.length}, orphan files: ${report.unusedFiles.length}, unused exports: ${report.unusedExports.length})`
    );
    if (report.boundaryViolations.length > 0) {
      console.log(`  [Boundaries] ${report.boundaryViolations.length} boundary violation(s):`);
      for (const b of report.boundaryViolations.slice(0, top)) {
        console.log(`    • ${b.from_zone} -> ${b.to_zone} in ${b.from_path}:${b.line}`);
      }
    }
    if (report.circular.length > 0) {
      console.log(`  [Circular] ${report.circular.length} cycle(s):`);
      for (const c of report.circular.slice(0, top)) {
        console.log(`    • ${(c.files || c.cycle || []).join(' -> ')}`);
      }
    }
    if (report.unusedFiles.length > 0) {
      console.log(`  [Orphans] ${report.unusedFiles.length} orphan file(s):`);
      for (const f of report.unusedFiles.slice(0, top)) {
        console.log(`    • ${f.path}`);
      }
    }
    return;
  }

  console.log(
    '\n' +
      renderBanner('DEAD CODE & DEPENDENCIES (FALLOW)', `Total findings: ${report.totalGranular}`)
  );
  renderDeadCodeSummaryTable(report);
  printDeadCodeStructural(report, top);
  printDeadCodeSymbols(report, top);
  console.log('');
}

function reportCircular(json: boolean, human = false): void {
  const data = runFallowCommand('architecture', ['--only-rules', 'cycles']);
  const circular = getV4DetailsByRules<{
    path?: string;
    cycle?: string[];
    files?: string[];
    packages?: string[];
  }>(data, CYCLE_RULES);

  if (json) {
    console.log(JSON.stringify({ circularDepsCount: circular.length, circular }, null, 2));
    return;
  }

  if (!human) {
    console.log(`[Fallow] Circular dependencies: ${circular.length}`);
    for (const c of circular) {
      console.log(`  [Circular] ${(c.files || c.cycle || []).join(' -> ')}`);
    }
    return;
  }

  console.log(
    '\n' + renderBanner('CIRCULAR DEPENDENCIES (FALLOW)', `Detected cycles: ${circular.length}`)
  );

  if (circular.length === 0) {
    console.log(
      '\n  ' +
        styleText(['bold', 'green'], '[OK] Zero circular dependencies detected in the project.\n')
    );
    return;
  }

  console.log('\n[Notice] Detected cycles:\n');
  printCircularCycles(circular);
  console.log('');
}

function reportExports(top: number, json: boolean, human = false): void {
  const data = runFallowCommand('dead-code', ['--only-rules', 'unused-export']);
  const unusedExports = getV4DetailsByRules<{ path: string; line: number; export_name: string }>(
    data,
    new Set(['unused-export'])
  );

  if (json) {
    console.log(
      JSON.stringify(
        { unusedExportsCount: unusedExports.length, unusedExports: unusedExports.slice(0, top) },
        null,
        2
      )
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Unused exports: ${unusedExports.length}`);
    for (const x of unusedExports.slice(0, top)) {
      console.log(`  [Export] ${x.path}:${x.line} -> ${x.export_name}`);
    }
    return;
  }

  console.log(
    '\n' + renderBanner('UNUSED EXPORTS (FALLOW)', `Total unused: ${unusedExports.length}`)
  );

  if (unusedExports.length === 0) {
    console.log('\n  ' + styleText(['bold', 'green'], '[OK] 0 unused exports detected.\n'));
    return;
  }

  const showCount = Math.min(top, unusedExports.length);
  console.log(`\n[Notice] Top Unused Exports (${showCount} of ${unusedExports.length}):\n`);

  interface ExportRow {
    index: string;
    exportName: string;
    location: string;
  }

  const expCols: readonly TableColumn<ExportRow>[] = [
    { header: '#', width: 3, align: 'center', key: 'index' },
    { header: 'UNUSED EXPORT', width: 28, align: 'left', key: 'exportName' },
    { header: 'CODE LOCATION', width: 39, align: 'left', key: 'location' }
  ];

  const expRows: ExportRow[] = unusedExports.slice(0, top).map((x, idx) => ({
    index: String(idx + 1),
    exportName: x.export_name,
    location: `${x.path}:${x.line}`
  }));

  console.log(renderBoxTable(expCols, expRows));
  console.log('');
}

function reportAliases(top: number, json: boolean, human = false): void {
  const data = runFallowCommand('dead-code', ['--only-rules', 'duplicate-export-alias']);
  const aliases = extractDuplicateExportAliases(data);

  if (json) {
    console.log(
      JSON.stringify(
        {
          duplicateExportAliasesCount: aliases.length,
          duplicateExportAliases: aliases.slice(0, top)
        },
        null,
        2
      )
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Duplicate export aliases: ${aliases.length}`);
    for (const a of aliases.slice(0, top)) {
      console.log(`  [Alias] ${a.path}:${a.line} -> ${a.export_name} as ${a.alias_name}`);
    }
    return;
  }

  console.log(
    '\n' + renderBanner('DUPLICATE EXPORT ALIASES (FALLOW)', `Total aliases: ${aliases.length}`)
  );

  if (aliases.length === 0) {
    console.log(
      '\n  ' + styleText(['bold', 'green'], '[OK] 0 duplicate export aliases detected.\n')
    );
    return;
  }

  const showCount = Math.min(top, aliases.length);
  console.log(`\n[Notice] Top Duplicate Export Aliases (${showCount} of ${aliases.length}):\n`);

  interface AliasRow {
    index: string;
    exportName: string;
    aliasName: string;
    location: string;
  }

  const aliasCols: readonly TableColumn<AliasRow>[] = [
    { header: '#', width: 3, align: 'center', key: 'index' },
    { header: 'ORIGINAL EXPORT', width: 22, align: 'left', key: 'exportName' },
    { header: 'ALIAS NAME', width: 22, align: 'left', key: 'aliasName' },
    { header: 'LOCATION', width: 25, align: 'left', key: 'location' }
  ];

  const aliasRows: AliasRow[] = aliases.slice(0, top).map((a, idx) => ({
    index: String(idx + 1),
    exportName: a.export_name,
    aliasName: a.alias_name,
    location: `${a.path}:${a.line}`
  }));

  console.log(renderBoxTable(aliasCols, aliasRows));
  console.log('');
}

function reportBoundaries(json: boolean, human = false): void {
  const data = runFallowCommand('architecture', ['--only-rules', 'boundaries']);
  const boundaries = getV4DetailsByRules<{
    from_path?: string;
    to_path?: string;
    from_zone?: string;
    to_zone?: string;
    import_specifier?: string;
    line?: number;
  }>(data, BOUNDARY_RULES);

  if (json) {
    console.log(
      JSON.stringify({ totalBoundaries: boundaries.length, violations: boundaries }, null, 2)
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Architectural boundary violations: ${boundaries.length}`);
    for (const b of boundaries) {
      console.log(
        `  [Boundary] ${b.from_zone} -> ${b.to_zone} in ${b.from_path}:${b.line} (${b.import_specifier || b.to_path})`
      );
    }
    return;
  }

  console.log(
    '\n' +
      renderBanner('ARCHITECTURAL BOUNDARIES (FALLOW)', `Violations detected: ${boundaries.length}`)
  );

  if (boundaries.length === 0) {
    console.log(
      '\n  ' +
        styleText(
          ['bold', 'green'],
          '[OK] 0 architectural boundary violations. Layer architecture is 100% isolated.\n'
        )
    );
    return;
  }

  console.log('\n[Notice] Detected violations:\n');

  interface BoundaryRow {
    index: string;
    transition: string;
    location: string;
  }

  const bndCols: readonly TableColumn<BoundaryRow>[] = [
    { header: '#', width: 3, align: 'center', key: 'index' },
    { header: 'LAYER TRANSITION', width: 28, align: 'left', key: 'transition' },
    { header: 'CODE LOCATION', width: 39, align: 'left', key: 'location' }
  ];

  const bndRows: BoundaryRow[] = boundaries.map((b, idx) => ({
    index: String(idx + 1),
    transition: `${b.from_zone} → ${b.to_zone}`,
    location: `${b.from_path}:${b.line}`
  }));

  console.log(renderBoxTable(bndCols, bndRows));
  console.log('');
}

interface FallowSharedStateReportOptions {
  readonly json: boolean;
  readonly human?: boolean;
}

function reportSharedState(options: FallowSharedStateReportOptions): void {
  const json = options.json;
  const human = options.human ?? false;
  const data = runFallowCommand('architecture', ['--shared-state']);
  const importedWrites =
    (data?.imported_writes as Array<{
      property?: string[];
      writer?: { path?: string; line?: number; col?: number };
    }>) || [];
  const globals =
    (data?.globals as Array<{
      name?: string;
      readers?: Array<{ path?: string; line?: number }>;
      writers?: Array<{ path?: string; line?: number }>;
    }>) || [];

  const totalFindings = importedWrites.length + globals.length;

  if (json) {
    console.log(
      JSON.stringify(
        {
          totalSharedStateFindings: totalFindings,
          imported_writes: importedWrites,
          globals
        },
        null,
        2
      )
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Shared state findings: ${totalFindings}`);
    for (const w of importedWrites) {
      console.log(
        `  [ImportedWrite] ${(w.property ?? []).join('.')} modified in ${w.writer?.path}:${w.writer?.line}`
      );
    }
    for (const g of globals) {
      console.log(
        `  [SharedGlobal] ${g.name} (readers: ${g.readers?.length ?? 0}, writers: ${g.writers?.length ?? 0})`
      );
    }
    return;
  }

  console.log(
    '\n' + renderBanner('SHARED STATE ARCHITECTURE (FALLOW)', `Findings: ${totalFindings}`)
  );

  if (totalFindings === 0) {
    console.log(
      '\n  ' +
        styleText(
          ['bold', 'green'],
          '[OK] 0 shared mutable state issues detected across architecture boundaries.\n'
        )
    );
    return;
  }

  if (importedWrites.length > 0) {
    console.log('\n[Notice] Imported property writes:\n');
    interface WriteRow {
      index: string;
      property: string;
      location: string;
    }
    const writeCols: readonly TableColumn<WriteRow>[] = [
      { header: '#', width: 4, align: 'center', key: 'index' },
      { header: 'PROPERTY PATH', width: 34, align: 'left', key: 'property' },
      { header: 'WRITER LOCATION', width: 34, align: 'left', key: 'location' }
    ];
    const writeRows: WriteRow[] = importedWrites.map((w, idx) => ({
      index: String(idx + 1),
      property: (w.property ?? []).join('.'),
      location: `${w.writer?.path || 'unknown'}:${w.writer?.line ?? 0}`
    }));
    console.log(renderBoxTable(writeCols, writeRows));
  }

  if (globals.length > 0) {
    console.log('\n[Notice] Shared global variables:\n');
    interface GlobalRow {
      index: string;
      name: string;
      readers: string;
      writers: string;
    }
    const globalCols: readonly TableColumn<GlobalRow>[] = [
      { header: '#', width: 4, align: 'center', key: 'index' },
      { header: 'GLOBAL NAME', width: 28, align: 'left', key: 'name' },
      { header: 'READERS', width: 18, align: 'center', key: 'readers' },
      { header: 'WRITERS', width: 18, align: 'center', key: 'writers' }
    ];
    const globalRows: GlobalRow[] = globals.map((g, idx) => ({
      index: String(idx + 1),
      name: g.name || 'unknown',
      readers: String(g.readers?.length ?? 0),
      writers: String(g.writers?.length ?? 0)
    }));
    console.log(renderBoxTable(globalCols, globalRows));
  }

  console.log('');
}

interface FallowMutationCountsDto {
  readonly planned?: number;
  readonly total?: number;
  readonly pending?: number;
  readonly killed?: number;
  readonly survived?: number;
}

interface FallowMutationSummaryDto {
  readonly score?: number;
  readonly counts?: FallowMutationCountsDto;
  readonly tasks?: number;
  readonly survived?: number;
  readonly no_coverage?: number;
  readonly stale?: number;
}

interface FallowMutationMutantDto {
  readonly id?: string;
  readonly mutant_id?: string;
  readonly operator?: string;
  readonly file?: string;
  readonly line?: number;
  readonly disposition?: string;
  readonly report_status?: string;
  readonly status?: string;
}

interface FallowMutationData extends FallowMutationMutantDto {
  readonly kind?: string;
  readonly error?: boolean;
  readonly message?: string;
  readonly counts?: FallowMutationCountsDto;
  readonly summary?: FallowMutationSummaryDto;
  readonly score?: number;
  readonly mutants?: readonly FallowMutationMutantDto[];
  readonly tasks?: readonly FallowMutationMutantDto[];
}

interface FallowMutationReportOptions {
  readonly json: boolean;
  readonly human?: boolean;
  readonly positionals?: readonly string[];
  readonly mutation?: FallowMutationOptions;
}

const FALLOW_MUTATION_CATEGORIES = ['mutation', 'mutation-tasks'] as const;
type FallowMutationCategory = (typeof FALLOW_MUTATION_CATEGORIES)[number];

function resolveMutationMode(
  category: FallowMutationCategory,
  options: FallowMutationReportOptions
): FallowMutationMode {
  const pos = options.positionals ?? [];
  if (category === 'mutation-tasks' || pos.includes('tasks')) return 'tasks';
  if (pos.includes('inspect') || options.mutation?.mutant) return 'inspect';
  if (pos.includes('recheck')) return 'recheck';
  if (pos.includes('run')) return 'run';
  if (pos.includes('export')) return 'export';
  return 'plan';
}

function buildMutationSubArgs(
  mode: FallowMutationMode,
  mutationOptions?: FallowMutationOptions
): string[] {
  if (mode === 'tasks') return ['tasks'];
  if (mode === 'export') return ['export'];
  if (mode === 'inspect' && mutationOptions?.mutant) {
    return ['inspect', mutationOptions.mutant];
  }
  if (mode === 'recheck') {
    return mutationOptions?.allowDirty ? ['--recheck', '--allow-dirty'] : ['--recheck'];
  }
  if (mode === 'run') {
    const args: string[] = [];
    if (mutationOptions?.base) args.push('--base', mutationOptions.base);
    if (mutationOptions?.allowDirty) args.push('--allow-dirty');
    return args;
  }
  return mutationOptions?.base ? ['--plan', '--base', mutationOptions.base] : ['--plan'];
}

function emitMutationError(
  errorMessage: string,
  json: boolean,
  data?: FallowMutationData | null
): void {
  if (json) {
    console.log(JSON.stringify(data ?? { error: true, message: errorMessage }, null, 2));
  } else {
    console.error(`[Error] ${errorMessage}`);
  }
  process.exitCode = 1;
}

export function buildMutationFallowConfigPath(projectRoot: string): string | null {
  const fallowRcPath = path.join(projectRoot, '.fallowrc.json');
  if (!fs.existsSync(fallowRcPath)) return null;
  let parsed: Record<string, unknown>;
  try {
    const raw = fs.readFileSync(fallowRcPath, 'utf8');
    const obj: Record<string, unknown> = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    parsed = obj;
  } catch {
    return null;
  }
  const ignorePatterns = parsed.ignorePatterns;
  if (!Array.isArray(ignorePatterns) || ignorePatterns.length === 0) return null;

  const config = getAuditConfig(projectRoot);
  const testRoots = (config.paths?.testRoots ?? [])
    .map((r) => normalizePosixPath(r).replace(/\/+$/, ''))
    .filter(Boolean);
  if (testRoots.length === 0) return null;

  const testIgnoreGlobs = testRoots.flatMap((root) => [root, `${root}/**`]);

  const filtered = ignorePatterns.filter(
    (entry): entry is string => typeof entry === 'string' && !testIgnoreGlobs.includes(entry)
  );
  if (filtered.length === ignorePatterns.length) return null;

  const scratchDir = path.join(projectRoot, 'scratch');
  fs.mkdirSync(scratchDir, { recursive: true });
  const tempPath = path.join(
    scratchDir,
    `fallow-mutation-${process.pid}-${Temporal.Now.instant().epochMilliseconds}.json`
  );
  const nextConfig: Record<string, unknown> = { ...parsed, ignorePatterns: filtered };
  fs.writeFileSync(tempPath, JSON.stringify(nextConfig, null, 2), 'utf8');
  return tempPath;
}

function reportMutation(
  category: FallowMutationCategory,
  options: FallowMutationReportOptions
): void {
  const json = options.json;
  const human = options.human ?? false;
  const mode = resolveMutationMode(category, options);
  if (mode === 'inspect' && !options.mutation?.mutant) {
    emitMutationError('Missing required mutant=<id> for mutation inspect mode.', json);
    return;
  }
  if ((mode === 'recheck' || mode === 'run') && !json) {
    console.log(
      `[Warning] Running fallow mutation (${mode}) executes the project test suite against mutants.`
    );
  }
  const subArgs = buildMutationSubArgs(mode, options.mutation);
  const mutationConfigPath =
    !customFallowRunner && !subArgs.includes('--config')
      ? buildMutationFallowConfigPath(process.cwd())
      : null;
  if (mutationConfigPath) {
    subArgs.push('--config', mutationConfigPath);
  }

  let data: FallowMutationData | null = null;
  try {
    data = runFallowCommand<FallowMutationData>('mutation', subArgs);
  } finally {
    if (mutationConfigPath) {
      try {
        fs.unlinkSync(mutationConfigPath);
      } catch {
        // Ignore cleanup failure on ephemeral config
      }
    }
  }
  if (!data || data.error) {
    emitMutationError(data?.message ?? 'Fallow mutation command failed.', json, data);
    return;
  }
  if (json) {
    console.log(JSON.stringify(data, null, 2));
    return;
  }

  const kind = data.kind ?? `mutation-${mode}`;
  const counts = data.counts ?? data.summary?.counts;
  const totalPlanned =
    counts?.planned ?? counts?.total ?? data.summary?.tasks ?? (data.mutant_id ? 1 : 0);
  const scoreValue = data.summary?.score ?? data.score;

  if (!human) {
    console.log(
      `[Fallow] Mutation mode: ${kind} | Planned: ${totalPlanned} | Pending: ${counts?.pending ?? data.summary?.tasks ?? 0}`
    );
    return;
  }

  console.log(
    '\n' +
      renderBanner(
        'TEST MUTATION ANALYSIS (FALLOW)',
        `Mode: ${kind} | Planned: ${totalPlanned} | Score: ${scoreValue ?? 'N/A'}`
      )
  );

  const listMutants = data.mutants ?? data.tasks ?? [];
  const flatInspectMutant: readonly FallowMutationMutantDto[] = data.mutant_id ? [data] : [];
  const mutants = listMutants.length > 0 ? listMutants : flatInspectMutant;
  if (mutants.length === 0) {
    console.log(
      '\n  ' +
        styleText(
          ['bold', 'green'],
          '[OK] 0 open mutation tasks. Test suite coverage matches current change scope.\n'
        )
    );
    return;
  }

  interface MutationRow {
    index: string;
    operator: string;
    location: string;
    status: string;
  }

  const mutCols: readonly TableColumn<MutationRow>[] = [
    { header: '#', width: 4, align: 'center', key: 'index' },
    { header: 'OPERATOR', width: 24, align: 'left', key: 'operator' },
    { header: 'LOCATION', width: 32, align: 'left', key: 'location' },
    { header: 'STATUS', width: 14, align: 'center', key: 'status' }
  ];

  const mutRows: MutationRow[] = mutants.slice(0, DEFAULT_TOP_LIMIT).map((m, idx) => ({
    index: String(idx + 1),
    operator: m.operator || 'unknown',
    location: `${m.file || 'unknown'}:${m.line ?? 0}`,
    status: m.report_status ?? m.disposition ?? m.status ?? 'planned'
  }));

  console.log(renderBoxTable(mutCols, mutRows));
  console.log('');
}

interface FallowSummaryMetrics {
  maintainability: number;
  totalWarnings: number;
  complexityCount: number;
  largeCount: number;
  targetsCount: number;
  hotspotsCount: number;
  circularCount: number;
  boundaryCount: number;
  unusedFilesCount: number;
  unusedExportsCount: number;
  unresolvedImportsCount: number;
  unusedDepsCount: number;
  dupeGroupsCount: number;
  securityCount: number;
}

function countArrayItems(record: Record<string, unknown> | null, key: string): number {
  if (!record) return 0;
  const val = record[key];
  return Array.isArray(val) ? val.length : 0;
}

function extractHealthMetrics(healthData: Record<string, unknown> | null): {
  maintainability: number;
  complexityCount: number;
  largeCount: number;
  targetsCount: number;
  hotspotsCount: number;
} {
  const vitalSignsObj =
    healthData && typeof healthData.vital_signs === 'object' && healthData.vital_signs !== null
      ? (healthData.vital_signs as Record<string, number>) // open-record: Parsed health vital signs dictionary
      : null;
  const maintainability = vitalSignsObj?.maintainability_avg ?? 0;
  return {
    maintainability,
    complexityCount: getV4FindingsByRules(healthData, COMPLEXITY_RULES).length,
    largeCount: countArrayItems(healthData, 'large_functions'),
    targetsCount: countArrayItems(healthData, 'targets'),
    hotspotsCount: countArrayItems(healthData, 'hotspots')
  };
}

function extractDeadCodeMetrics(
  deadCodeData: Record<string, unknown> | null,
  archData: Record<string, unknown> | null
): {
  circularCount: number;
  boundaryCount: number;
  unusedFilesCount: number;
  unusedExportsCount: number;
  unresolvedImportsCount: number;
  unusedDepsCount: number;
} {
  const unusedDeps = getV4FindingsByRules(deadCodeData, UNUSED_DEP_RULES).length;
  return {
    circularCount: getV4FindingsByRules(archData, CYCLE_RULES).length,
    boundaryCount: getV4FindingsByRules(archData, BOUNDARY_RULES).length,
    unusedFilesCount: getV4FindingsByRules(deadCodeData, new Set(['unused-file'])).length,
    unusedExportsCount: getV4FindingsByRules(deadCodeData, new Set(['unused-export'])).length,
    unresolvedImportsCount: getV4FindingsByRules(deadCodeData, new Set(['unresolved-import']))
      .length,
    unusedDepsCount: unusedDeps
  };
}

function collectSummaryMetrics(): FallowSummaryMetrics {
  const health = extractHealthMetrics(runFallowCommand('health'));
  const archData = runFallowCommand('architecture');
  const deadCode = extractDeadCodeMetrics(runFallowCommand('dead-code'), archData);
  const dupesData = runFallowCommand('duplication');
  const securityData = runFallowCommand('security');

  const dupeGroupsCount = getV4FindingsByRules(dupesData, DUPE_RULES).length;
  const securityCount = getV4Findings(securityData).length;

  const totalWarnings =
    health.complexityCount +
    health.largeCount +
    health.targetsCount +
    deadCode.unusedFilesCount +
    deadCode.unusedExportsCount +
    deadCode.unresolvedImportsCount +
    deadCode.unusedDepsCount +
    dupeGroupsCount +
    securityCount;

  return {
    ...health,
    ...deadCode,
    dupeGroupsCount,
    securityCount,
    totalWarnings
  };
}

function printJsonSummary(m: FallowSummaryMetrics): void {
  console.log(
    JSON.stringify(
      {
        maintainability: m.maintainability,
        totalQualityIndicators: m.totalWarnings,
        health: {
          complexityHotspots: m.complexityCount,
          largeFunctions: m.largeCount,
          refactoringTargets: m.targetsCount,
          churnHotspots: m.hotspotsCount
        },
        deadCode: {
          circularDependencies: m.circularCount,
          boundaryViolations: m.boundaryCount,
          unusedFiles: m.unusedFilesCount,
          unusedExports: m.unusedExportsCount,
          unresolvedImports: m.unresolvedImportsCount,
          unusedDependencies: m.unusedDepsCount
        },
        dupes: {
          cloneGroups: m.dupeGroupsCount
        },
        security: {
          findings: m.securityCount
        }
      },
      null,
      2
    )
  );
}

function printTableSummary(m: FallowSummaryMetrics, human = false): void {
  const maintStr = m.maintainability > 0 ? `${m.maintainability.toFixed(1)} / 100` : '-';

  if (!human) {
    console.log(`[Fallow] Maintainability: ${maintStr} | Quality Indicators: ${m.totalWarnings}`);
    console.log(
      `  • Complexity: ${m.complexityCount} hotspots | Large functions: ${m.largeCount} | Refactor targets: ${m.targetsCount} | Churn: ${m.hotspotsCount}`
    );
    console.log(
      `  • Dead code: ${m.unusedFilesCount} orphan files | ${m.unusedExportsCount} unused exports | ${m.unusedDepsCount} unused deps`
    );
    console.log(
      `  • Architecture: ${m.boundaryCount} boundary violations | ${m.circularCount} circular deps | ${m.dupeGroupsCount} clone groups | ${m.securityCount} security findings`
    );
    return;
  }

  console.log(
    '\n' +
      renderBanner('CODEBASE INTELLIGENCE DASHBOARD (FALLOW)', `Maintainability Index: ${maintStr}`)
  );

  interface SummaryRow {
    metric: string;
    value: string;
  }

  const sumCols: readonly TableColumn<SummaryRow>[] = [
    { header: 'PROJECT METRIC / INDICATOR', width: 56, align: 'left', key: 'metric' },
    { header: 'VALUE', width: 14, align: 'right', key: 'value' }
  ];

  const sumRows: SummaryRow[] = [
    { metric: 'Code maintainability index (Fallow)', value: maintStr },
    {
      metric: 'High complexity functions (cognitive/cyclomatic)',
      value: String(m.complexityCount)
    },
    { metric: 'Large functions (>60 LOC)', value: String(m.largeCount) },
    { metric: 'Files with high churn / change hotspots', value: String(m.hotspotsCount) },
    { metric: 'Recommended refactoring targets', value: String(m.targetsCount) },
    { metric: 'Orphan / unreachable files', value: String(m.unusedFilesCount) },
    { metric: 'Unused value exports', value: String(m.unusedExportsCount) },
    { metric: 'Unresolved imports', value: String(m.unresolvedImportsCount) },
    { metric: 'Unused package.json dependencies', value: String(m.unusedDepsCount) },
    { metric: 'Critical circular dependencies', value: String(m.circularCount) },
    { metric: 'Architectural boundary violations', value: String(m.boundaryCount) },
    { metric: 'Duplicated / cloned code blocks', value: String(m.dupeGroupsCount) },
    { metric: 'Security candidates (CWE in src/)', value: String(m.securityCount) }
  ];

  console.log('\n' + renderBoxTable(sumCols, sumRows));

  console.log('\nAVAILABLE COMMANDS IN NPM:');
  console.log('─────────────────────────────────────────────────────────────────────────────');
  console.log(
    '  • npm run auditor:complexity         → Cyclomatic and cognitive complexity report'
  );
  console.log('  • npm run auditor:fallow:dupes       → Cloned code detection');
  console.log('  • npm run auditor:fallow:circular    → Circular dependency detection');
  console.log('  • npm run auditor:fallow:exports     → Unused exports detection');
  console.log('  • npm run auditor:fallow:security    → Security and CWE audit');
  console.log('  • npm run auditor:fallow:dead-code   → Dead code and dependencies detection');
  console.log('  • npm run auditor:fallow:boundaries  → Architectural boundaries audit');
  console.log('  • npm run auditor:fallow:cloud       → Fallow Cloud device login and status');
  console.log('  • npm run auditor                    → Unified audit suite');
  console.log('─────────────────────────────────────────────────────────────────────────────\n');
}

function reportAllSummary(json: boolean, human = false): void {
  const metrics = collectSummaryMetrics();
  if (json) {
    printJsonSummary(metrics);
  } else {
    printTableSummary(metrics, human);
  }
}

interface CoverageGapAction {
  type?: string;
  auto_fixable?: boolean;
  description?: string;
  note?: string;
}

interface CoverageGapItem {
  path?: string;
  export_name?: string;
  line?: number;
  col?: number;
  actions?: CoverageGapAction[];
}

interface CoverageGapsPayload {
  summary?: {
    runtime_files?: number;
    covered_files?: number;
    file_coverage_pct?: number;
    untested_files?: number;
    untested_exports?: number;
  };
  files?: unknown[];
  exports?: CoverageGapItem[];
}

function reportCoverageGaps(top: number, json: boolean, human = false): void {
  const data = runFallowCommand('health', ['--coverage-gaps']);
  const rawGaps = data?.coverage_gaps;
  const isArray = Array.isArray(rawGaps);
  const gaps: CoverageGapItem[] = isArray
    ? (rawGaps as CoverageGapItem[])
    : ((rawGaps as CoverageGapsPayload | undefined)?.exports ?? []);
  const summary = !isArray ? (rawGaps as CoverageGapsPayload | undefined)?.summary : undefined;

  if (json) {
    console.log(
      JSON.stringify({ summary, totalGaps: gaps.length, gaps: gaps.slice(0, top) }, null, 2)
    );
    return;
  }

  if (!human) {
    console.log(`[Fallow] Coverage gaps: ${gaps.length}`);
    for (const g of gaps.slice(0, top)) {
      console.log(
        `  [Gap] ${g.path || 'General'}:${g.line || 1} -> ${g.export_name || 'export'} (${g.actions?.[0]?.note || 'Runtime export without test references'})`
      );
    }
    return;
  }

  const subtitle =
    summary?.file_coverage_pct !== undefined
      ? `Coverage: ${summary.file_coverage_pct}% (${summary.covered_files}/${summary.runtime_files} files) • Gaps: ${gaps.length}`
      : `Reachable exports without tests: ${gaps.length}`;

  console.log('\n' + renderBanner('TEST COVERAGE GAPS (FALLOW COVERAGE GAPS)', subtitle));

  if (gaps.length === 0) {
    console.log(
      '\n  ' +
        styleText(['bold', 'green'], '[OK] No coverage gaps detected in reachable exports.\n')
    );
    return;
  }

  interface GapTableRow {
    index: string;
    location: string;
    name: string;
    note: string;
  }

  const rows: GapTableRow[] = gaps.slice(0, top).map((item, idx) => {
    const loc = `${item.path || 'General'}:${item.line || 1}`;
    const name = styleText('cyan', item.export_name || 'export');
    const note = item.actions?.[0]?.note || 'Runtime export without test references';
    return {
      index: String(idx + 1),
      location: loc,
      name,
      note
    };
  });

  const columns: readonly TableColumn<GapTableRow>[] = [
    { header: '#', width: 3, align: 'center', key: 'index' },
    { header: 'LOCATION', width: 38, align: 'left', key: 'location' },
    { header: 'SYMBOL / EXPORT', width: 24, align: 'left', key: 'name' },
    { header: 'COVERAGE STATUS', width: 44, align: 'left', key: 'note' }
  ];

  console.log('\n' + renderBoxTable(columns, rows));
  console.log();
}

function executeComplexityReport(jsonOutput: boolean): void {
  const currentDir = import.meta.filename
    ? path.dirname(import.meta.filename)
    : path.resolve(process.cwd(), 'src/cli');
  const compScript = path.resolve(currentDir, 'report_complexity.ts');
  execSync(
    `node --permission --allow-fs-read=* --allow-child-process "${compScript}" ${jsonOutput ? 'json' : ''}`,
    { stdio: 'inherit' }
  );
}

interface FallowSuppressionItem {
  readonly line: number;
  readonly kind: string;
  readonly level?: string;
  readonly origin?: string;
  readonly reason?: string | null;
  readonly reason_present?: boolean;
}

interface FallowSuppressionFile {
  readonly path: string;
  readonly suppressions: readonly FallowSuppressionItem[];
}

interface FallowSuppressionsPayload {
  readonly kind?: string;
  readonly summary?: {
    readonly total?: number;
    readonly files?: number;
    readonly without_reason?: number;
    readonly stale?: number;
    readonly by_kind?: readonly { kind: string; count: number }[];
  };
  readonly files?: readonly FallowSuppressionFile[];
}

function reportSuppressions(top: number, json: boolean, human = false): void {
  const data = runFallowCommand<FallowSuppressionsPayload>('suppressions');
  const files = data?.files ?? [];
  const summary = data?.summary;

  const flattened: Array<{ path: string; suppression: FallowSuppressionItem }> = [];
  for (const f of files) {
    for (const s of f.suppressions || []) {
      flattened.push({ path: f.path, suppression: s });
    }
  }

  if (json) {
    console.log(
      JSON.stringify(
        { summary, total: flattened.length, suppressions: flattened.slice(0, top) },
        null,
        2
      )
    );
    return;
  }

  if (!human) {
    console.log(
      `[Fallow] Active suppressions: ${flattened.length} (unjustified: ${summary?.without_reason ?? 0}, stale: ${summary?.stale ?? 0})`
    );
    for (const item of flattened.slice(0, top)) {
      console.log(
        `  [Suppression] ${item.path}:${item.suppression.line} [${item.suppression.kind}] reason: ${item.suppression.reason || 'unjustified'}`
      );
    }
    return;
  }

  const sub = summary
    ? `Total: ${summary.total ?? flattened.length} • Without justification: ${summary.without_reason ?? 0} • Stale: ${summary.stale ?? 0}`
    : `Total: ${flattened.length}`;

  console.log('\n' + renderBanner('ACTIVE SUPPRESSIONS INVENTORY (FALLOW SUPPRESSIONS)', sub));

  if (flattened.length === 0) {
    console.log(
      '\n  ' + styleText(['bold', 'green'], '[OK] No active suppression comments or rules found.\n')
    );
    return;
  }

  interface SuppressionTableRow {
    index: string;
    location: string;
    kind: string;
    level: string;
    reason: string;
  }

  const cols: readonly TableColumn<SuppressionTableRow>[] = [
    { header: '#', width: 3, align: 'center', key: 'index' },
    { header: 'LOCATION', width: 32, align: 'left', key: 'location' },
    { header: 'TYPE / RULE', width: 18, align: 'left', key: 'kind' },
    { header: 'LEVEL', width: 8, align: 'center', key: 'level' },
    { header: 'JUSTIFICATION', width: 38, align: 'left', key: 'reason' }
  ];

  const rows: SuppressionTableRow[] = flattened.slice(0, top).map((item, idx) => {
    const loc = `${item.path}:${item.suppression.line}`;
    const kind = styleText('cyan', item.suppression.kind || 'unknown');
    const level = item.suppression.level || 'line';
    const reasonText = item.suppression.reason
      ? item.suppression.reason
      : styleText('yellow', 'Unjustified');
    return {
      index: String(idx + 1),
      location: loc,
      kind,
      level,
      reason: reasonText
    };
  });

  console.log('\n' + renderBoxTable(cols, rows));
  console.log();
}

function reportViz(json: boolean, human = false): void {
  const fallowBin =
    resolveFallowBinary(process.cwd()) ??
    path.resolve(process.cwd(), 'node_modules/fallow/bin/fallow');
  const scratchDir = path.resolve(process.cwd(), 'scratch');
  const targetHtml = path.resolve(scratchDir, 'fallow_map.html');
  const defaultHtml = path.resolve(process.cwd(), 'fallow-viz.html');

  if (!fs.existsSync(scratchDir)) {
    fs.mkdirSync(scratchDir, { recursive: true });
  }

  try {
    if (customFallowRunner) {
      fs.writeFileSync(targetHtml, '<html><body>Mock Viz</body></html>', 'utf-8');
      if (json) {
        console.log(
          JSON.stringify(
            { success: true, outputPath: 'scratch/fallow_map.html', message: 'Mock viz generated' },
            null,
            2
          )
        );
      } else {
        console.log('[Fallow] Visual map generated at: scratch/fallow_map.html');
      }
      return;
    }

    const cmd = `node "${fallowBin}" viz --no-open --out "${targetHtml}"`;
    const stdout = execSync(cmd, {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES
    });

    if (fs.existsSync(defaultHtml)) {
      if (!fs.existsSync(targetHtml)) {
        fs.copyFileSync(defaultHtml, targetHtml);
      }
      fs.unlinkSync(defaultHtml);
    }

    if (json) {
      console.log(
        JSON.stringify(
          { success: true, outputPath: 'scratch/fallow_map.html', message: stdout.trim() },
          null,
          2
        )
      );
      return;
    }

    if (!human) {
      console.log('[Fallow] Interactive codebase map generated at: scratch/fallow_map.html');
      return;
    }

    console.log(
      '\n' + renderBanner('INTERACTIVE CODEBASE MAP (FALLOW VIZ)', 'Interactive HTML visualization')
    );
    console.log(
      '\n  ' + styleText(['bold', 'green'], '[OK] Interactive map generated successfully!\n')
    );
    console.log(`  Generated file: ${styleText('cyan', 'scratch/fallow_map.html')}`);
    console.log(`  Open it in your browser to inspect.\n`);
  } catch (err: unknown) {
    if (json) {
      console.log(
        JSON.stringify(
          { success: false, error: err instanceof Error ? err.message : String(err) },
          null,
          2
        )
      );
      return;
    }
    console.error(
      styleText(
        'red',
        `Error generating fallow viz: ${err instanceof Error ? err.message : String(err)}`
      )
    );
  }
}

function runCustomCloudRunner(
  subAction: string,
  extra: { repo?: string },
  flags: { json: boolean; human: boolean }
): boolean {
  const { json, human } = flags;
  if (!customFallowRunner) return false;
  const extraArgs = [subAction, ...(extra.repo ? ['--repo', extra.repo] : [])];
  const res = customFallowRunner('cloud', extraArgs);
  if (res === null) {
    process.exitCode = 1;
    if (json) {
      console.log(JSON.stringify({ success: false, error: 'Cloud operation failed' }, null, 2));
    } else {
      console.error(styleText('red', '[Fallow Cloud] Operation failed'));
    }
    return true;
  }
  if (json) {
    console.log(JSON.stringify(res, null, 2));
  } else {
    if (human) {
      console.log(
        '\n' +
          renderBanner(
            'FALLOW CLOUD & PRODUCTION TELEMETRY',
            'Device-flow authentication and status'
          )
      );
    }
    console.log(
      `[Fallow Cloud] Executing '${subAction}'${extra.repo ? ` for repo '${extra.repo}'` : ''} via Fallow CLI...`
    );
  }
  return true;
}

export interface FallowCloudReportOptions {
  readonly fallowBin: string;
  readonly subAction: string;
  readonly repo?: string;
  readonly json: boolean;
  readonly human: boolean;
}

function executeCloudJson(options: FallowCloudReportOptions): void {
  try {
    const args = [
      options.fallowBin,
      'cloud',
      options.subAction,
      ...(options.repo ? ['--repo', options.repo] : []),
      '--format',
      'json'
    ];
    const proc = spawnSync(process.execPath, args, {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe']
    });
    if (proc.status !== 0) {
      process.exitCode = 1;
      const errorMsg = proc.stderr?.trim() || proc.error?.message || 'Cloud operation failed';
      console.log(JSON.stringify({ success: false, error: errorMsg }, null, 2));
      return;
    }
    console.log((proc.stdout ?? '').trim());
  } catch (e: unknown) {
    process.exitCode = 1;
    console.log(
      JSON.stringify({ success: false, error: e instanceof Error ? e.message : String(e) }, null, 2)
    );
  }
}

function executeCloudTerminal(options: FallowCloudReportOptions): void {
  if (options.human) {
    console.log(
      '\n' +
        renderBanner('FALLOW CLOUD & PRODUCTION TELEMETRY', 'Device-flow authentication and status')
    );
  }
  console.log(
    `[Fallow Cloud] Executing '${options.subAction}'${options.repo ? ` for repo '${options.repo}'` : ''} via Fallow CLI...`
  );
  try {
    const args = [
      options.fallowBin,
      'cloud',
      options.subAction,
      ...(options.repo ? ['--repo', options.repo] : [])
    ];
    const proc = spawnSync(process.execPath, args, {
      cwd: process.cwd(),
      stdio: 'inherit'
    });
    if (proc.status !== 0) {
      process.exitCode = 1;
      console.error(
        styleText(
          'red',
          `[Fallow Cloud] Operation failed: ${proc.error?.message ?? `Exit code ${proc.status}`}`
        )
      );
    }
  } catch (err: unknown) {
    process.exitCode = 1;
    console.error(
      styleText(
        'red',
        `[Fallow Cloud] Operation failed: ${err instanceof Error ? err.message : String(err)}`
      )
    );
  }
}

function reportCloud(
  json: boolean,
  human = false,
  extra: { positionals: readonly string[]; repo?: string } = { positionals: [] }
): void {
  const fallowBin =
    resolveFallowBinary(process.cwd()) ??
    path.resolve(process.cwd(), 'node_modules/fallow/bin/fallow');

  const subAction = extra.positionals.find((p) => p === 'logout' || p === 'login') ?? 'login';

  if (runCustomCloudRunner(subAction, extra, { json, human })) {
    return;
  }

  const options: FallowCloudReportOptions = {
    fallowBin,
    subAction,
    repo: extra.repo,
    json,
    human
  };

  if (json) {
    executeCloudJson(options);
    return;
  }

  executeCloudTerminal(options);
}

interface FallowDoctorCheck {
  id: string;
  category: string;
  status: 'pass' | 'warn' | 'fail' | 'skipped';
  required?: boolean;
  message: string;
  remediation?: {
    command: string;
    cwd?: string;
    mutating?: boolean;
  };
}

interface FallowDoctorData {
  kind: string;
  status: 'pass' | 'warn' | 'fail';
  summary: { pass: number; warn: number; fail: number; skipped?: number };
  checks: FallowDoctorCheck[];
}

function reportDoctor(json: boolean, human = false): number {
  const data = runFallowCommand<FallowDoctorData>('doctor');
  if (json) {
    console.log(JSON.stringify(data ?? {}, null, 2));
    return data?.status === 'fail' ? 2 : 0;
  }

  const checks = data?.checks ?? [];
  const summary = data?.summary ?? { pass: 0, warn: 0, fail: 0 };
  const overallStatus = data?.status ?? 'pass';

  if (!human) {
    console.log(
      `[Fallow Doctor] Status: ${overallStatus.toUpperCase()} (pass: ${summary.pass}, warn: ${summary.warn}, fail: ${summary.fail})`
    );
    for (const c of checks) {
      if (c.status !== 'pass') {
        const rem = c.remediation?.command ? ` | Remediation: ${c.remediation.command}` : '';
        console.log(`  [${c.status.toUpperCase()}] ${c.id}: ${c.message}${rem}`);
      }
    }
    return overallStatus === 'fail' ? 2 : 0;
  }

  console.log(
    '\n' +
      renderBanner(
        'PROJECT SETUP HEALTH & PREFLIGHT (FALLOW DOCTOR)',
        `Status: ${overallStatus.toUpperCase()} | Pass: ${summary.pass} | Warn: ${summary.warn} | Fail: ${summary.fail}`
      )
  );

  interface DoctorRow {
    id: string;
    status: string;
    message: string;
  }

  const doctorCols: readonly TableColumn<DoctorRow>[] = [
    { header: 'CHECK ID', width: 14, align: 'left', key: 'id' },
    { header: 'STATUS', width: 10, align: 'center', key: 'status' },
    { header: 'MESSAGE & REMEDIATION', width: 54, align: 'left', key: 'message' }
  ];

  const doctorRows: DoctorRow[] = checks.map((c) => {
    let statusText: string;
    if (c.status === 'pass') {
      statusText = styleText('green', 'PASS');
    } else if (c.status === 'warn') {
      statusText = styleText('yellow', 'WARN');
    } else if (c.status === 'fail') {
      statusText = styleText('red', 'FAIL');
    } else {
      statusText = styleText('dim', 'SKIPPED');
    }
    const rem = c.remediation?.command ? `\n   -> Fix: ${c.remediation.command}` : '';
    return {
      id: c.id,
      status: statusText,
      message: `${c.message}${rem}`
    };
  });

  console.log('\n' + renderBoxTable(doctorCols, doctorRows) + '\n');
  return overallStatus === 'fail' ? 2 : 0;
}

interface FallowReportExtraOptions {
  readonly retirement: boolean;
  readonly positionals: readonly string[];
  readonly repo?: string;
  readonly mutation?: FallowMutationOptions;
}

type FallowReportHandler = (
  top: number,
  jsonOutput: boolean,
  human: boolean,
  extra: FallowReportExtraOptions
) => number | void;

const handleMutationReport: FallowReportHandler = (_top, json, human, extra) =>
  reportMutation('mutation', {
    json,
    human,
    positionals: extra.positionals,
    mutation: extra.mutation
  });

const REPORT_DISPATCH_MAP: Record<string, FallowReportHandler> = {
  doctor: (_top, json, human) => reportDoctor(json, human),
  aliases: (top, json, human) => reportAliases(top, json, human),
  dupes: (top, json, human) => reportDupes(top, json, human),
  duplicates: (top, json, human) => reportDupes(top, json, human),
  security: (top, json, human) => reportSecurity(top, json, human),
  cwe: (top, json, human) => reportSecurity(top, json, human),
  circular: (_top, json, human) => reportCircular(json, human),
  'circular-deps': (_top, json, human) => reportCircular(json, human),
  exports: (top, json, human) => reportExports(top, json, human),
  'unused-exports': (top, json, human) => reportExports(top, json, human),
  'dead-code': (top, json, human) => reportDeadCode(top, json, human),
  deadcode: (top, json, human) => reportDeadCode(top, json, human),
  unused: (top, json, human) => reportDeadCode(top, json, human),
  boundaries: (_top, json, human) => reportBoundaries(json, human),
  architecture: (_top, json, human) => reportBoundaries(json, human),
  boundary: (_top, json, human) => reportBoundaries(json, human),
  'shared-state': (_top, json, human) => reportSharedState({ json, human }),
  sharedstate: (_top, json, human) => reportSharedState({ json, human }),
  mutation: handleMutationReport,
  'mutation-tasks': (_top, json, human, extra) =>
    reportMutation('mutation-tasks', {
      json,
      human,
      positionals: extra.positionals,
      mutation: extra.mutation
    }),
  mutants: handleMutationReport,
  'coverage-gaps': (top, json, human) => reportCoverageGaps(top, json, human),
  coverage_gaps: (top, json, human) => reportCoverageGaps(top, json, human),
  gaps: (top, json, human) => reportCoverageGaps(top, json, human),
  guard: (_top, json, _human, extra) => {
    const posArgs = extra.positionals.filter((a) => a !== 'guard');
    return runGuardReport(process.cwd(), posArgs, { json });
  },
  flags: (top, json, _human, extra) => {
    return runFlagsReport(process.cwd(), {
      retirement: extra.retirement,
      top,
      json
    });
  },
  suppressions: (top, json, human) => reportSuppressions(top, json, human),
  'stale-suppressions': (top, json, human) => reportSuppressions(top, json, human),
  viz: (_top, json, human) => reportViz(json, human),
  cloud: (_top, json, human, extra) => reportCloud(json, human, extra),
  complexity: (_top, json) => executeComplexityReport(json)
};

export function runFallowReportCli(): void {
  const { category, top, jsonOutput, human, retirement, positionals, repo, mutation } =
    parseCommandLineArgs();
  const handler = REPORT_DISPATCH_MAP[category];
  const exitCode = handler
    ? (handler(top, jsonOutput, human, { retirement, positionals, repo, mutation }) ??
      process.exitCode ??
      0)
    : (reportAllSummary(jsonOutput, human), process.exitCode ?? 0);

  if (exitCode !== 0) {
    process.exit(exitCode);
  }
}

if (isMainModule(import.meta.url)) {
  bootstrapCliProject();
  runFallowReportCli();
}
