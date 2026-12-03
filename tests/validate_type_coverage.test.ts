import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { setAuditConfig, resetAuditConfig, defineAuditConfig } from '../src/core/auditConfig.ts';
import {
  ValidateTypeCoverageAuditor,
  parseTypeCoverageReport,
  type TypeCoverageReport
} from '../src/suites/architecture/validate_type_coverage.ts';

describe('ValidateTypeCoverageAuditor & parseTypeCoverageReport', () => {
  let tempDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-typecov-test-'));
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* non-fatal test cleanup */
    }
  });

  describe('Rule Declarations & Metadata', () => {
    it('initializes with correct metadata and rules', () => {
      const auditor = new ValidateTypeCoverageAuditor({ projectRoot: tempDir });
      expect(auditor.id).toBe('validate_type_coverage');
      expect(auditor.packageName).toBe('Types');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds.length).toBeGreaterThan(0);
      expect(auditor.ruleDescriptions).toBeDefined();
    });
  });

  describe('parseTypeCoverageReport parser', () => {
    it('returns zero findings when coverage equals or exceeds threshold', () => {
      const report: TypeCoverageReport = {
        correctCount: 99,
        totalCount: 100,
        percent: 99.0,
        percentString: '99.00',
        anys: []
      };

      const findings = parseTypeCoverageReport(report, 98, tempDir);
      expect(findings).toEqual([]);
    });

    it('returns below-threshold and untyped-identifier findings when coverage is lower than threshold', () => {
      const report: TypeCoverageReport = {
        correctCount: 80,
        totalCount: 100,
        percent: 80.0,
        percentString: '80.00',
        atLeastFailed: true,
        anys: [
          {
            filePath: path.join(tempDir, 'src/api.ts'),
            line: 14,
            character: 5,
            text: 'untypedPayload'
          }
        ]
      };

      const findings = parseTypeCoverageReport(report, 95, tempDir);
      expect(findings.length).toBeGreaterThanOrEqual(2);

      const thresholdFinding = findings.find((f) => f.ruleId === 'type-coverage-below-threshold');
      expect(thresholdFinding).toBeDefined();
      expect(thresholdFinding?.message).toContain('80.00%');
      expect(thresholdFinding?.message).toContain('95%');

      const anyFinding = findings.find((f) => f.ruleId === 'type-coverage-untyped-identifier');
      expect(anyFinding).toBeDefined();
      expect(anyFinding?.file).toBe('src/api.ts');
      expect(anyFinding?.context).toBe('untypedPayload');
    });
  });

  describe('Clean Path Verification (StandardAuditResult)', () => {
    it('executes cleanly with zero errors when typeCoverage is disabled', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'Type Coverage Disabled Project',
          typeCoverage: { enabled: false },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        })
      );

      const auditor = new ValidateTypeCoverageAuditor({ projectRoot: tempDir });
      await auditor.runAudit();
      const result = await auditor.finishAudit();

      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.status).toBe('skipped');
    });

    it('executes runAudit and imports findings when coverage is below threshold', async () => {
      const cliUtils = await import('../src/cli/cliUtils.ts');
      const { vi } = await import('vite-plus/test');
      vi.spyOn(cliUtils, 'executeCliAndReadJson').mockReturnValue({
        correctCount: 75,
        totalCount: 100,
        percent: 75.0,
        percentString: '75.00',
        atLeastFailed: true,
        anys: []
      });

      setAuditConfig(
        defineAuditConfig({
          name: 'Type Coverage Enabled Project',
          typeCoverage: { enabled: true, atLeast: 80 },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        })
      );

      const auditor = new ValidateTypeCoverageAuditor({ projectRoot: tempDir });
      await auditor.runAudit();
      const result = await auditor.finishAudit();

      expect(result.summary.errors).toBe(1);
      expect(result.findings[0]!.ruleId).toBe('type-coverage-below-threshold');
    });

    it('CANARY: executes real type-coverage binary on temp project (bad any vs clean typed)', async () => {
      const { vi } = await import('vite-plus/test');
      vi.restoreAllMocks();
      fs.writeFileSync(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: 'typecov-canary', version: '1.0.0', type: 'module' }),
        'utf-8'
      );
      fs.writeFileSync(
        path.join(tempDir, 'tsconfig.json'),
        JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: 'NodeNext',
            moduleResolution: 'NodeNext',
            strict: true
          },
          include: ['src/**/*']
        }),
        'utf-8'
      );
      fs.mkdirSync(path.join(tempDir, 'src'), { recursive: true });
      const srcFile = path.join(tempDir, 'src/sample.ts');
      fs.writeFileSync(
        srcFile,
        'export function looseIdentity(value: any): any {\n  return value;\n}\n',
        'utf-8'
      );

      setAuditConfig(
        defineAuditConfig({
          name: 'Type Coverage Real Canary',
          typeCoverage: { enabled: true, atLeast: 99 },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        })
      );

      const badAuditor = new ValidateTypeCoverageAuditor({ projectRoot: tempDir });
      const badResult = await badAuditor.audit();
      expect(badResult.status).toBe('failed');
      expect(badResult.findings.some((f) => f.ruleId === 'type-coverage-below-threshold')).toBe(
        true
      );

      fs.writeFileSync(
        srcFile,
        'export function strictIdentity(value: number): number {\n  return value;\n}\n',
        'utf-8'
      );
      const cleanAuditor = new ValidateTypeCoverageAuditor({ projectRoot: tempDir });
      const cleanResult = await cleanAuditor.audit();
      expect(cleanResult.status).toBe('passed');
      expect(cleanResult.summary.errors).toBe(0);
    });
  });
});
