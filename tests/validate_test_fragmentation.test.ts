/**
 * packages/auditor/tests/validate_test_fragmentation.test.ts
 *
 * Dedicated unit test suite for TestFragmentationAuditor:
 * - Micro-test fragmentation under 60 lines (no-fragmented-tests)
 * - Unnecessary JSDOM overhead (unnecessary-jsdom)
 * - Whitelist and escape hatches (test-fragmentation-ok, jsdom-ok)
 * - Verifies clean execution (0 errors, passed status)
 */

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import type { ViolationInput } from '../src/core/auditorBase.ts';
import {
  TestFragmentationAuditor,
  TEST_FRAGMENTATION_RULES
} from '../src/suites/architecture/validate_test_fragmentation.ts';
import type { TestFragmentationRuleId } from '../src/suites/architecture/validate_test_fragmentation.ts';

class TestableTestFragmentationAuditor extends TestFragmentationAuditor {
  public readonly collectedViolations: ViolationInput<TestFragmentationRuleId>[] = [];

  public override addViolation(v: ViolationInput<TestFragmentationRuleId>): void {
    this.collectedViolations.push(v);
    super.addViolation(v);
  }

  public override testScanFile(relPath: string, content: string): void {
    this.scanFile(relPath, content);
  }
}

describe('TestFragmentationAuditor', () => {
  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
  });

  describe('Metadata & Configuration', () => {
    it('declares all expected canonical rules', () => {
      expect(TEST_FRAGMENTATION_RULES).toContain('no-fragmented-tests');
      expect(TEST_FRAGMENTATION_RULES).toContain('unnecessary-jsdom');
    });

    it('initializes with correct id and family', () => {
      const auditor = new TestFragmentationAuditor();
      expect(auditor.id).toBe('validate_test_fragmentation');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds).toContain('no-fragmented-tests');
      expect(auditor.ruleIds).toContain('unnecessary-jsdom');
    });
  });

  describe('Violation Detection', () => {
    it('detects fragmented micro-test files under 60 lines (no-fragmented-tests)', () => {
      const auditor = new TestableTestFragmentationAuditor();
      const code = `
        import { describe, it, expect } from 'vite-plus/test';
        describe('Tiny', () => {
          it('works', () => {
            expect(1).toBe(1);
          });
        });
      `;
      auditor.testScanFile('tests/unit/tiny.test.ts', code);
      const violation = auditor.collectedViolations.find((v) => v.ruleId === 'no-fragmented-tests');
      expect(violation).toBeDefined();
      expect(violation?.severity).toBe('error');
    });

    it('detects unnecessary jsdom when no DOM or Vue mount is used (unnecessary-jsdom)', () => {
      const auditor = new TestableTestFragmentationAuditor();
      const lines = new Array(70).fill('// padding line');
      const code = [
        '// ' + '@vitest-environment jsdom',
        "import { describe, it, expect } from 'vite-plus/test';",
        ...lines,
        "describe('Pure Math', () => { it('adds', () => { expect(1 + 1).toBe(2); }); });"
      ].join('\n');

      auditor.testScanFile('tests/unit/math.test.ts', code);
      const violation = auditor.collectedViolations.find((v) => v.ruleId === 'unnecessary-jsdom');
      expect(violation).toBeDefined();
      expect(violation?.severity).toBe('error');
    });

    it('flags micro-test regardless of // test-fragmentation-ok comments (Zero-Ignore Mandate)', () => {
      const auditor = new TestableTestFragmentationAuditor();
      const code = `
        // test-fragmentation-ok: Isolated test runner
        import { describe, it, expect } from 'vite-plus/test';
        describe('Tiny', () => { it('runs', () => expect(true).toBe(true)); });
      `;
      auditor.testScanFile('tests/unit/exempt.test.ts', code);
      expect(auditor.collectedViolations).toHaveLength(1);
    });

    it('allows jsdom when mounting Vue components or accessing window', () => {
      const auditor = new TestableTestFragmentationAuditor();
      const lines = new Array(70).fill('// padding line');
      const code = [
        '// ' + '@vitest-environment jsdom',
        "import { describe, it, expect } from 'vite-plus/test';",
        "import { mount } from '@vue/test-utils';",
        ...lines,
        "describe('Vue UI', () => { it('mounts', () => { window.scrollTo(0, 0); }); });"
      ].join('\n');

      auditor.testScanFile('tests/unit/component.test.ts', code);
      expect(auditor.collectedViolations).toHaveLength(0);
    });
  });

  describe('Clean Execution', () => {
    it('runs on compliant, domain-cohesive test suites and reports zero errors', async () => {
      const auditor = new TestableTestFragmentationAuditor();
      const lines = new Array(80).fill('// cohesive test logic line');
      const code = [
        "import { describe, it, expect } from 'vite-plus/test';",
        ...lines,
        "describe('Billing', () => { it('computes tariffs', () => { expect(100).toBe(100); }); });"
      ].join('\n');

      auditor.testScanFile('tests/unit/billing_cohesive.test.ts', code);
      expect(auditor.collectedViolations).toHaveLength(0);

      const result = await auditor.finishAudit();
      expect(result.id).toBe('validate_test_fragmentation');
      expect(result.summary).toBeDefined();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('prints distribution summary when requested', () => {
      const auditor = new TestFragmentationAuditor();
      auditor.printDistributionSummary();
    });

    it('executes runAudit with --summary argument', async () => {
      process.argv.push('--summary');
      try {
        const auditor = new TestFragmentationAuditor();
        const result = await auditor.audit();
        expect(result.status).toBe('passed');
      } finally {
        process.argv.pop();
      }
    });

    it('CANARY: executes real on-disk audit() on tempDir (fragmented vs cohesive test file)', async () => {
      const fs = await import('node:fs/promises');
      const os = await import('node:os');
      const path = await import('node:path');
      const { setAuditConfig, defineAuditConfig, resetAuditConfig } =
        await import('../src/core/auditConfig.ts');
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'test-frag-canary-'));
      try {
        await fs.mkdir(path.join(tempDir, 'tests'), { recursive: true });
        const testFile = path.join(tempDir, 'tests/small.test.ts');
        await fs.writeFile(
          testFile,
          "// @vitest-environment jsdom\nimport { describe, it, expect } from 'vite-plus/test';\ndescribe('s', () => { it('a', () => { expect(1).toBe(1); }); });\n",
          'utf-8'
        );

        setAuditConfig(
          defineAuditConfig({
            name: 'test-frag-canary',
            paths: { testRoots: ['tests'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false }
          }),
          tempDir
        );

        const badAuditor = new TestFragmentationAuditor({
          projectRoot: tempDir,
          roots: ['tests']
        });
        const badResult = await badAuditor.audit();
        expect(badResult.status).toBe('failed');
        expect(
          badResult.findings.some(
            (f) => f.ruleId === 'unnecessary-jsdom' || f.ruleId === 'no-fragmented-tests'
          )
        ).toBe(true);

        const filler = new Array(65).fill('// cohesive line').join('\n');
        await fs.writeFile(
          testFile,
          `import { describe, it, expect } from 'vite-plus/test';\n${filler}\ndescribe('s', () => { it('a', () => { expect(1).toBe(1); }); });\n`,
          'utf-8'
        );
        const cleanAuditor = new TestFragmentationAuditor({
          projectRoot: tempDir,
          roots: ['tests']
        });
        const cleanResult = await cleanAuditor.audit();
        expect(cleanResult.status).toBe('passed');
        expect(cleanResult.summary.errors).toBe(0);
      } finally {
        resetAuditConfig();
        await fs.rm(tempDir, { recursive: true, force: true });
      }
    });
  });
});
