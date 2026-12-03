/**
 * src/suites/architecture/validate_oxfmt.ts
 *
 * OXFMT & VITE+ CODE FORMATTING HYGIENE AUDITOR (Node.js 26+ Native)
 *
 * Validates project-wide source code formatting hygiene using Oxfmt via Vite+ (`vp fmt`).
 * In check mode, detects files with formatting deviations.
 * In fix mode (`auditor fix` or `auditor:fix`), automatically formats the files according
 * to the canonical format options configured in `audit.config.ts` and `vite.config.ts`.
 *
 * Usage:
 *   node src/suites/architecture/validate_oxfmt.ts
 *   vp fmt --check
 */

import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';

import { executeNodeCli, resolvePackageBin } from '../../cli/cliUtils.ts';
import { SATELLITE_CONFIG_EXPLANATIONS } from '../../core/auditContract.ts';
import {
  BaseAuditor,
  createUniformRemediationPhases,
  createRuleCapabilities
} from '../../core/auditorBase.ts';
import {
  buildSmartAppControlViolationFields,
  detectWindowsSmartAppControlBlock
} from '../../core/auditorEnvironment.ts';
import { normalizePosixPath } from '../../core/reportUtils.ts';
import { getVitePlusDefaultExcludeGlobs } from '../../core/vitePlusConfigSync.ts';

enableCompileCache();

export const OXFMT_RULES = ['oxfmt-violation'] as const;

export type OxfmtRuleId = (typeof OXFMT_RULES)[number];

function stripAnsiEscapes(text: string): string {
  const esc = String.fromCharCode(27);
  if (!text.includes(esc)) return text;
  return text.replaceAll(new RegExp(`${esc}\\[[0-9;]*[a-zA-Z]`, 'g'), '');
}

const MAX_BUFFER_BYTES = 52428800 as const;
const EXECUTION_TIMEOUT_MS = 0 as const;

export interface OxfmtAuditOptions {
  readonly projectRoot?: string;
}

interface ParseOxfmtOptions {
  readonly isFixMode?: boolean;
  readonly isExcluded?: (cleanFile: string) => boolean;
}

interface OxfmtParsedViolation {
  readonly ruleId: OxfmtRuleId;
  readonly severity: 'error';
  readonly file: string;
  readonly line: number;
  readonly col: number;
  readonly context: string;
  readonly message: string;
  readonly fixable: boolean;
}

export function parseOxfmtResults(
  checkOutput: string,
  projectRoot: string,
  options: ParseOxfmtOptions = {}
): OxfmtParsedViolation[] {
  const sacBlock = detectWindowsSmartAppControlBlock(checkOutput);
  if (sacBlock.blocked && sacBlock.diagnosticMessage) {
    return [
      {
        ruleId: 'oxfmt-violation',
        ...buildSmartAppControlViolationFields(sacBlock.diagnosticMessage)
      }
    ];
  }

  const findings: OxfmtParsedViolation[] = [];
  const rawLines = checkOutput.split(/\r?\n/);
  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) continue;
    const plainLine = stripAnsiEscapes(line).trim();
    if (
      !plainLine ||
      plainLine.startsWith('(node:') ||
      plainLine.startsWith('[WARN]') ||
      plainLine.startsWith('ExperimentalWarning') ||
      plainLine.includes('permission') ||
      plainLine.startsWith('error:') ||
      plainLine.startsWith('warn:') ||
      plainLine.includes('Package not found') ||
      plainLine.includes('Finished in')
    ) {
      continue;
    }

    let fullCandidate = path.isAbsolute(plainLine)
      ? plainLine
      : path.resolve(projectRoot, plainLine);
    if (!fs.existsSync(fullCandidate)) {
      const fromCwd = path.resolve(process.cwd(), plainLine);
      if (fs.existsSync(fromCwd)) {
        fullCandidate = fromCwd;
      }
    }

    let exists: boolean;
    try {
      exists = fs.existsSync(fullCandidate) && fs.statSync(fullCandidate).isFile();
    } catch {
      exists = false;
    }
    if (!exists) continue;

    const cleanFile = normalizePosixPath(fullCandidate, projectRoot);
    if (options.isExcluded?.(cleanFile)) {
      continue;
    }
    findings.push({
      ruleId: 'oxfmt-violation',
      severity: 'error',
      file: cleanFile,
      line: 1,
      col: 1,
      context: 'oxfmt',
      message: `File ${cleanFile} does not match canonical Oxfmt formatting. Run 'npm run fmt' or 'auditor fix'.`,
      fixable: !options.isFixMode
    });
  }
  return findings;
}

export class OxfmtAuditor extends BaseAuditor<OxfmtRuleId> {
  public constructor(options: OxfmtAuditOptions = {}) {
    const effectiveRoot = options.projectRoot || process.cwd();
    super({
      ruleFixers: {},
      fixableRuleIds: OXFMT_RULES,
      usesThirdPartyTool: true,
      requiredPermissions: ['--allow-child-process', '--allow-fs-write=*'],
      thirdPartyToolPolicy: {
        toolName: 'Vite+ Oxfmt',
        fallbackBehavior: 'violation',
        fallbackRuleId: 'oxfmt-violation',
        explainSatelliteConfig: SATELLITE_CONFIG_EXPLANATIONS.vitePlus
      },
      ruleCapabilities: createRuleCapabilities(OXFMT_RULES, {
        speed: 'light',
        phase: 'normal',
        md: false,
        ast: false,
        changedOnly: false,
        critical: true
      }),
      id: 'validate_oxfmt',
      name: 'Vite+ Oxfmt Code Formatting Validator',
      description: 'Validates code formatting with Vite+ Oxfmt',
      family: 'architecture',
      packageName: 'Oxfmt',
      configKey: 'oxfmt.enabled',
      defaultConfig: { enabled: true },
      criticalConfig: {},
      icon: '✨',
      ruleIds: OXFMT_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(OXFMT_RULES, 'polish'),
      ruleDescriptions: {
        'oxfmt-violation': 'Code format deviation'
      },
      ruleRemediations: {
        'oxfmt-violation':
          '1. Root Cause:\n' +
          'The file deviates from the canonical code formatting style governed by Oxfmt (Vite+).\n' +
          'Oxfmt enforces indentation, quotes, semicolons, import sorting ("sortImports"), and package.json key sorting ("sortPackageJson") at Rust-native speeds.\n\n' +
          '2. Diagnosis:\n' +
          'The formatting linter detected stylistic differences between the file on disk and the canonical formatting specification.\n\n' +
          '3. Canonical Solution:\n' +
          '1. Run "npm run fmt" or "vp fmt" to reformat the entire repository automatically.\n' +
          '2. Alternatively, run "npm run auditor:fix" or "auditor fix", which executes a deterministic final Oxfmt pass.\n\n' +
          '4. Example / Auto-fix command:\n' +
          'npm run fmt'
      },
      coverage: {
        include: ['**/*.{js,ts,mjs,cjs,vue,json,md,css,scss}'],
        exclude: getVitePlusDefaultExcludeGlobs(effectiveRoot),
        source: 'declared-only'
      },
      projectRoot: effectiveRoot
    });
  }

  public override async runAudit(): Promise<void> {
    if (this.isSuiteGatingDisabled('Oxfmt disabled in config')) {
      return;
    }

    const excludeGlobs = getVitePlusDefaultExcludeGlobs(this.projectRoot);
    this.redeclareCoverage({
      include: ['**/*.{js,ts,mjs,cjs,vue,json,md,css,scss}'],
      exclude: excludeGlobs,
      source: 'declared-only'
    });

    const isFixMode = this.isFixActive();

    const vpBin =
      resolvePackageBin('vite-plus', {
        projectRoot: this.projectRoot,
        fallbackRelativeBin: 'bin/vp'
      }) ?? path.resolve(this.projectRoot, 'node_modules/vite-plus/bin/vp');

    if (isFixMode) {
      executeNodeCli(vpBin, ['fmt'], {
        cwd: this.projectRoot,
        maxBuffer: MAX_BUFFER_BYTES,
        timeout: EXECUTION_TIMEOUT_MS
      });
    }

    const checkOutput = executeNodeCli(vpBin, ['fmt', '--list-different'], {
      cwd: this.projectRoot,
      maxBuffer: MAX_BUFFER_BYTES,
      timeout: EXECUTION_TIMEOUT_MS
    });

    this.recordExternalScanCount(1);

    const parsedFindings = parseOxfmtResults(checkOutput, this.projectRoot, {
      isFixMode,
      isExcluded: (cleanFile) => this.isPathIgnored(cleanFile) || this.isPathExempt(cleanFile)
    });
    const violationsCount = parsedFindings.length;
    await this.runSubAuditor('oxfmt-violation', async () => {
      for (const finding of parsedFindings) {
        this.addViolation(finding);
      }
    });

    this.context.setMetric('oxfmt_violations', violationsCount);
    this.context.setMetric('mode', isFixMode ? 'fix' : 'check');
  }
}

// Canonical CLI Entrypoint
await BaseAuditor.runCliIfMain(import.meta.url, new OxfmtAuditor());
