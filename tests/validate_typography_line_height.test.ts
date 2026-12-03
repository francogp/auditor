/**
 * packages/auditor/tests/validate_typography_line_height.test.ts
 *
 * Unit tests for TypographyLineHeightAuditor.
 * Verifies detection of zero/low line-height collisions on multiline text.
 */

import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import type { ViolationInput } from '../src/core/auditorBase.ts';
import {
  TypographyLineHeightAuditor,
  TYPOGRAPHY_LINE_HEIGHT_RULES,
  type LineHeightRuleId
} from '../src/suites/architecture/validate_typography_line_height.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');

class TestableTypographyLineHeightAuditor extends TypographyLineHeightAuditor {
  public readonly collectedViolations: ViolationInput<LineHeightRuleId>[] = [];

  public override addViolation(v: ViolationInput<LineHeightRuleId>): void {
    this.collectedViolations.push(v);
    super.addViolation(v);
  }

  public override testScanFile(path: string, content: string): void {
    this.scanFile(path, content);
  }
}

describe('TypographyLineHeightAuditor', () => {
  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
  });

  it('instantiates with correct metadata and configuration', () => {
    const auditor = new TypographyLineHeightAuditor({ roots: [], projectRoot: PROJECT_ROOT });
    expect(auditor.id).toBe('validate_typography_line_height');
    expect(auditor.family).toBe('architecture');
    expect(auditor.name).toBe('Typography Line-Height & Interlinear Spacing Validator');
    expect(auditor.description.length).toBeLessThanOrEqual(60);
    expect(auditor.ruleIds).toEqual(TYPOGRAPHY_LINE_HEIGHT_RULES);
  });

  it('declares mandatory line-height-overlap rule with compliant description', () => {
    expect(TYPOGRAPHY_LINE_HEIGHT_RULES).toContain('line-height-overlap');
    expect(TYPOGRAPHY_LINE_HEIGHT_RULES).toHaveLength(1);

    const auditor = new TypographyLineHeightAuditor({ roots: [], projectRoot: PROJECT_ROOT });
    expect(auditor.ruleDescriptions).toBeDefined();
    for (const ruleId of TYPOGRAPHY_LINE_HEIGHT_RULES) {
      const desc = auditor.ruleDescriptions?.[ruleId];
      expect(desc).toBeDefined();
      expect(desc.length).toBeLessThanOrEqual(60);
    }
  });

  it('detects line-height: 0 and line-height: 1 on text selectors (line-height-overlap)', () => {
    const auditor = new TestableTypographyLineHeightAuditor({
      roots: [],
      projectRoot: PROJECT_ROOT
    });
    const badScss = `
      .item-title {
        font-size: 10px;
        line-height: 1;
      }
    `;
    auditor.testScanFile('src/test.scss', badScss);
    const violation = auditor.collectedViolations.find((v) => v.ruleId === 'line-height-overlap');
    expect(violation).toBeDefined();
    expect(violation?.severity).toBe('error');
  });

  it('allows safe line-height on text selectors', () => {
    const auditor = new TestableTypographyLineHeightAuditor({
      roots: [],
      projectRoot: PROJECT_ROOT
    });
    const goodScss = `
      .item-title {
        font-size: 14px;
        line-height: 1.45;
      }
    `;
    auditor.testScanFile('src/test.scss', goodScss);
    expect(auditor.collectedViolations).toHaveLength(0);
  });

  it('flags line-height overlap regardless of line-height-ok comment (Zero-Ignore Mandate)', () => {
    const auditor = new TestableTypographyLineHeightAuditor({
      roots: [],
      projectRoot: PROJECT_ROOT
    });
    const ignoredScss = `
      .item-title {
        // line-height-ok
        font-size: 10px;
        line-height: 1;
      }
    `;
    auditor.testScanFile('src/test.scss', ignoredScss);
    expect(auditor.collectedViolations).toHaveLength(1);
    expect(auditor.collectedViolations[0]?.ruleId).toBe('line-height-overlap');
  });

  it('runs audit on clean files and reports zero errors', async () => {
    const auditor = new TestableTypographyLineHeightAuditor({
      roots: [],
      projectRoot: PROJECT_ROOT
    });
    const goodScss = `.title { font-size: 14px; line-height: 1.5; }`;
    auditor.testScanFile('src/clean.scss', goodScss);
    expect(auditor.collectedViolations).toHaveLength(0);

    const result = await auditor.audit();
    expect(result.summary.errors).toBe(0);
    expect(result.status).toBe('passed');
  });

  it('CANARY: executes real on-disk audit() on tempDir (bad.scss vs clean.scss)', async () => {
    const fs = await import('node:fs/promises');
    const os = await import('node:os');
    const { setAuditConfig, defineAuditConfig, resetAuditConfig } =
      await import('../src/core/auditConfig.ts');
    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'typo-lh-canary-'));
    try {
      await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
      const scssFile = path.join(tempDir, 'src/styles.scss');
      await fs.writeFile(scssFile, '.card { font-size: 12px; line-height: 1; }\n', 'utf-8');

      setAuditConfig(
        defineAuditConfig({
          name: 'typo-lh-canary',
          paths: { srcRoots: ['src'] },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        }),
        tempDir
      );

      const badAuditor = new TypographyLineHeightAuditor({ projectRoot: tempDir, roots: ['src'] });
      const badResult = await badAuditor.audit();
      expect(badResult.status).toBe('failed');
      expect(badResult.findings.some((f) => f.ruleId === 'line-height-overlap')).toBe(true);

      await fs.writeFile(scssFile, '.card { font-size: 14px; line-height: 1.5; }\n', 'utf-8');
      const cleanAuditor = new TypographyLineHeightAuditor({
        projectRoot: tempDir,
        roots: ['src']
      });
      const cleanResult = await cleanAuditor.audit();
      expect(cleanResult.status).toBe('passed');
      expect(cleanResult.summary.errors).toBe(0);

      await fs.writeFile(scssFile, '.card { font-size: 12px; line-height: 1; }\n', 'utf-8');
      resetAuditConfig();
      setAuditConfig(
        defineAuditConfig({
          name: 'typo-lh-canary-gated',
          paths: { srcRoots: ['src'] },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { enabled: false, zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        }),
        tempDir
      );
      const gatedAuditor = new TypographyLineHeightAuditor({
        projectRoot: tempDir,
        roots: ['src']
      });
      const gatedResult = await gatedAuditor.audit();
      expect(gatedResult.summary.errors).toBe(0);
      expect(['passed', 'skipped']).toContain(gatedResult.status);
    } finally {
      resetAuditConfig();
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });
});
