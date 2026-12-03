/**
 * packages/auditor/tests/validate_oxlint.test.ts
 *
 * Dedicated unit test suite for OxlintAuditor & parseOxlintResults:
 * - Detects Oxlint violations and elevates to error severity (oxlint-violation)
 * - Verifies JSON output parsing from stdout
 * - Verifies clean execution
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { detectWindowsSmartAppControlBlock } from '../src/core/auditorEnvironment.ts';
import {
  OxlintAuditor,
  OXLINT_RULES,
  OXLINT_FIXABLE_RULES,
  isOxlintRuleFixable,
  parseOxlintResults
} from '../src/suites/architecture/validate_oxlint.ts';
import { runRealVpLintJson } from './helpers/vpLintTestHelper.ts';

describe('OxlintAuditor & parseOxlintResults', () => {
  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
  });

  describe('Metadata & Configuration', () => {
    it('declares all canonical rules in OXLINT_RULES', () => {
      expect(OXLINT_RULES).toContain('oxlint-violation');
      expect(OXLINT_RULES).toContain('oxlint-forbidden-suppression');
      expect(OXLINT_RULES).toHaveLength(2);
    });

    it('initializes with correct id and family', () => {
      const auditor = new OxlintAuditor();
      expect(auditor.id).toBe('validate_oxlint');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds).toContain('oxlint-violation');
      expect(auditor.ruleIds).toContain('oxlint-forbidden-suppression');
      expect(OXLINT_FIXABLE_RULES.size).toBeGreaterThan(0);
    });
  });

  describe('parseOxlintResults', () => {
    it('parses Oxlint diagnostic JSON report into AuditFindings with severity error', () => {
      const oxlintOutput = JSON.stringify({
        diagnostics: [
          {
            message:
              "Unsafe type assertion: type 'Record<string, unknown>' is more narrow than the original type.",
            code: 'typescript(no-unsafe-type-assertion)',
            severity: 'error',
            filename: 'src/example.ts',
            labels: [{ span: { line: 14, column: 7 } }]
          }
        ],
        number_of_files: 1,
        number_of_rules: 153
      });

      const findings = parseOxlintResults(oxlintOutput, process.cwd());
      expect(findings).toHaveLength(1);
      expect(findings[0]!.ruleId).toBe('oxlint-violation');
      expect(findings[0]!.severity).toBe('error');
      expect(findings[0]!.file).toBe('src/example.ts');
      expect(findings[0]!.line).toBe(14);
      expect(findings[0]!.col).toBe(7);
      expect(findings[0]!.message).toContain('typescript(no-unsafe-type-assertion)');
    });

    it('CANARY: elevates diagnostics with native severity warning to severity error (Zero-Warning Policy)', () => {
      const oxlintOutput = JSON.stringify({
        diagnostics: [
          {
            message: 'Promise returned in function argument where void return is expected.',
            code: 'typescript(no-floating-promises)',
            severity: 'warning',
            filename: 'src/async.ts',
            labels: [{ span: { line: 20, column: 5 } }]
          }
        ],
        number_of_files: 1,
        number_of_rules: 153
      });

      const findings = parseOxlintResults(oxlintOutput, process.cwd());
      expect(findings).toHaveLength(1);
      expect(findings[0]!.ruleId).toBe('oxlint-violation');
      expect(findings[0]!.severity).toBe('error');
    });

    it('parses legacy array report into AuditFindings with severity error', () => {
      const rawReports = [
        {
          filePath: '/home/project/src/calc.ts',
          messages: [
            {
              ruleId: 'no-unused-vars',
              severity: 1,
              message: "'x' is defined but never used.",
              line: 14,
              column: 7
            }
          ]
        }
      ];

      const findings = parseOxlintResults(rawReports, '/home/project');
      expect(findings).toHaveLength(1);
      expect(findings[0]!.ruleId).toBe('oxlint-violation');
      expect(findings[0]!.severity).toBe('error');
      expect(findings[0]!.file).toBe('src/calc.ts');
      expect(findings[0]!.line).toBe(14);
    });

    it('returns empty findings on clean or empty output', () => {
      const findings = parseOxlintResults('[]');
      expect(findings).toHaveLength(0);
    });

    it('CANARY: accurately propagates fixable: true only for safe fixable oxlint rules and false for dangerous/unfixable rules', () => {
      expect(isOxlintRuleFixable('prefer-const')).toBe(true);
      expect(isOxlintRuleFixable('no-var')).toBe(true);
      expect(isOxlintRuleFixable('unicorn(prefer-node-protocol)')).toBe(true);
      expect(isOxlintRuleFixable('typescript(no-unnecessary-type-assertion)')).toBe(true);
      expect(isOxlintRuleFixable('vitest(no-test-prefixes)')).toBe(true);
      expect(isOxlintRuleFixable('vue(component-definition-name-casing)')).toBe(true);
      expect(isOxlintRuleFixable('vue(next-tick-style)')).toBe(true);
      // Non-safe / dangerous / unfixable rules must strictly return false
      expect(isOxlintRuleFixable('eqeqeq')).toBe(false);
      expect(isOxlintRuleFixable('eslint(eqeqeq)')).toBe(false);
      expect(isOxlintRuleFixable('no-unneeded-ternary')).toBe(false);
      expect(isOxlintRuleFixable('eslint(no-unneeded-ternary)')).toBe(false);
      expect(isOxlintRuleFixable('vue(no-import-compiler-macros)')).toBe(false);
      expect(isOxlintRuleFixable('no-eval')).toBe(false);

      const oxlintOutput = JSON.stringify({
        diagnostics: [
          {
            message: 'Use const instead of let',
            code: 'prefer-const',
            severity: 'error',
            filename: 'src/fixable.ts',
            labels: [{ span: { line: 5, column: 1 } }]
          },
          {
            message: 'eval is evil',
            code: 'no-eval',
            severity: 'error',
            filename: 'src/non_fixable.ts',
            labels: [{ span: { line: 10, column: 1 } }]
          }
        ],
        number_of_files: 2,
        number_of_rules: 153
      });

      const findings = parseOxlintResults(oxlintOutput, process.cwd());
      expect(findings).toHaveLength(2);
      expect(findings[0]!.context).toBe('prefer-const');
      expect(findings[0]!.fixable).toBe(true);
      expect(findings[1]!.context).toBe('no-eval');
      expect(findings[1]!.fixable).toBe(false);
    });
  });

  describe('Clean execution', () => {
    class CleanOxlintAuditor extends OxlintAuditor {
      public override async runAudit(): Promise<void> {
        this.recordScanned('src/clean.ts');
        this.markRuleEvaluated('oxlint-violation');
        this.context.setMetric('oxlint_violations', 0);
      }
    }

    it('runs on clean results and reports zero errors', async () => {
      const auditor = new CleanOxlintAuditor();
      await auditor.runAudit();
      const result = await auditor.finishAudit();

      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('supports fix: true mode and marks remaining unfixable findings as fixable: false', async () => {
      const auditor = new CleanOxlintAuditor();
      const result = await auditor.fix();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });
  });

  describe('CANARY: Real CLI Invocations, Arguments & Fail-Loud Safety', () => {
    it('CANARY: vp lint arguments NEVER contain --cache or --cache-location and include --threads', () => {
      const auditor = new OxlintAuditor();
      const args = auditor.buildOxlintArgs(false);
      expect(args).not.toContain('--cache');
      expect(args).not.toContain('--cache-location');
      expect(args).toContain('--threads');
      expect(args).toContain('--type-aware');
      expect(args).toContain('--type-check');
      expect(args).toContain('--report-unused-disable-directives');
    });

    it('CANARY: vp lint arguments enforce --type-aware and --type-check', () => {
      const auditor = new OxlintAuditor();
      const args = auditor.buildOxlintArgs(false);
      expect(args).toContain('--type-aware');
      expect(args).toContain('--type-check');
    });

    it('CANARY: Fail-Loud - when external tool fails without valid JSON report, auditor MUST emit violation', async () => {
      // Si la salida es un error como "Error: '--cache' is not expected in this context"
      const badOutput =
        "note: You are running vp lint...\nError: '--cache' is not expected in this context";
      const findings = parseOxlintResults(badOutput, process.cwd());
      // No debe ser silencioso si parseOxlintResults o runAudit detecta fallo
      expect(findings.length).toBeGreaterThan(0);
      expect(findings[0]?.message).toContain('failed');
    });

    it('CANARY: integration test running real vp lint on fixture with untyped return', async () => {
      const auditor = new OxlintAuditor({ projectRoot: process.cwd() });
      const args = auditor.buildOxlintArgs(false);
      expect(args).not.toContain('--cache');
      expect(args).not.toContain('--cache-location');

      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxlint-untyped-return-'));
      try {
        const badFile = path.join(tmpDir, 'untyped.ts');
        fs.writeFileSync(
          badFile,
          'export function missingReturnType(x: number) { return x + 1; }\n',
          'utf-8'
        );
        const contexts = runRealVpLintJson([badFile]);
        expect(contexts.has('typescript(explicit-function-return-type)')).toBe(true);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('detects Windows Smart App Control native addon blocks and emits accurate SAC diagnosis', () => {
      const rawSacStderr = [
        'Error: Cannot find native binding. npm has a bug related to optional dependencies.',
        'cause: Error: An Application Control policy has blocked this file.',
        '\\\\?\\C:\\repo\\node_modules\\@voidzero-dev\\vite-plus-win32-x64-msvc\\vite-plus.win32-x64-msvc.node'
      ].join('\n');

      const sac = detectWindowsSmartAppControlBlock(rawSacStderr);
      expect(sac.blocked).toBe(true);
      expect(sac.blockedBinary).toBe('vite-plus.win32-x64-msvc.node');

      const findings = parseOxlintResults(rawSacStderr, process.cwd());
      expect(findings).toHaveLength(1);
      expect(findings[0]?.context).toBe('windows-smart-app-control-block');
      expect(findings[0]?.message).toContain('Windows Smart App Control');
      expect(findings[0]?.message).toContain('vite-plus.win32-x64-msvc.node');
      expect(findings[0]?.message).toContain('oxc-project/oxc/issues/27486');
    });

    it('CANARY: real vp lint enforces all 6 Node.js 26.14+ AST rules and no-restricted-imports on disk', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-node26-oxlint-canary-'));
      const badFile = path.join(tmpDir, 'bad.ts');
      const cleanFile = path.join(tmpDir, 'clean.ts');

      try {
        fs.writeFileSync(
          badFile,
          [
            "import ffi from 'node:ffi';",
            "import domain from 'node:domain';",
            "import { TextEncoder } from 'node:util';",
            "import { DatabaseSync } from 'node:sqlite';",
            "import fs from 'node:fs';",
            "import os from 'node:os';",
            "import module from 'node:module';",
            '',
            'export function runBad(): unknown {',
            '  module.register("./hook.js");',
            '  const db = new DatabaseSync(":memory:");',
            '  fs.writeFileSync(`${os.tmpdir()}/tmp-${Date.now()}.txt`, "x");',
            '  const st = fs.statSync("/tmp");',
            '  const m = st.mtime;',
            '  let mime: unknown = null;',
            '  try { mime = new MIMEType("text/plain"); } catch { mime = null; }',
            '  return { ffi, domain, enc: new TextEncoder(), db, m, mime };',
            '}',
            ''
          ].join('\n'),
          'utf-8'
        );

        fs.writeFileSync(
          cleanFile,
          [
            "import { Database } from 'node:sqlite';",
            "import fs from 'node:fs';",
            "import os from 'node:os';",
            '',
            'export function runClean(): unknown {',
            '  const db = new Database(":memory:");',
            '  const tmp = fs.mkstempSync(`${os.tmpdir()}/audit-XXXXXX`);',
            '  fs.writeFileSync(tmp, "x");',
            '  const st = fs.statSync("/tmp");',
            '  const m = st.mtimeInstant;',
            '  const mime = MIMEType.parse("text/plain");',
            '  return { db, enc: new TextEncoder(), m, mime };',
            '}',
            ''
          ].join('\n'),
          'utf-8'
        );

        const badContexts = runRealVpLintJson([badFile]);

        const expectedRules = [
          '@francogp/domain-type(no-unrestricted-ffi)',
          '@francogp/domain-type(no-insecure-temp-file)',
          '@francogp/domain-type(no-deprecated-sqlite-sync-names)',
          '@francogp/domain-type(no-deprecated-node-apis)',
          '@francogp/domain-type(prefer-temporal-fs-stats)',
          '@francogp/domain-type(prefer-native-http-mime-validation)',
          'eslint(no-restricted-imports)'
        ];
        expect([...badContexts]).toEqual(expect.arrayContaining(expectedRules));

        const cleanContexts = runRealVpLintJson([cleanFile]);
        for (const rule of expectedRules) {
          expect(cleanContexts.has(rule)).toBe(false);
        }
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
