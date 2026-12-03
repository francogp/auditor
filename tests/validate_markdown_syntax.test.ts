/**
 * packages/auditor/tests/validate_markdown_syntax.test.ts
 *
 * Dedicated unit test suite for MarkdownSyntaxAuditor:
 * - Detects direct scripts in docs (npm-script-exclusivity-in-docs)
 * - Detects tables missing preceding blank lines (markdown-table-preceding-blank-line)
 * - Enforces Zero-Ignore policy
 * - Verifies clean execution (0 errors, passed status)
 */

import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import type { ViolationInput } from '../src/core/auditorBase.ts';
import {
  MarkdownSyntaxAuditor,
  MARKDOWN_SYNTAX_RULES,
  type MarkdownSyntaxRuleId
} from '../src/suites/documentation/validate_markdown_syntax.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');

class TestableMarkdownSyntaxAuditor extends MarkdownSyntaxAuditor {
  public readonly collectedViolations: ViolationInput<MarkdownSyntaxRuleId>[] = [];

  public override addViolation(v: ViolationInput<MarkdownSyntaxRuleId>): void {
    this.collectedViolations.push(v);
    super.addViolation(v);
  }

  public override testScanFile(relPath: string, content: string): void {
    this.scanFile(relPath, content);
  }
}

describe('MarkdownSyntaxAuditor', () => {
  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
  });

  describe('Metadata & Configuration', () => {
    it('declares all expected canonical rules', () => {
      expect(MARKDOWN_SYNTAX_RULES).toContain('npm-script-exclusivity-in-docs');
      expect(MARKDOWN_SYNTAX_RULES).toContain('markdown-table-preceding-blank-line');
    });

    it('initializes with correct id and family', () => {
      const auditor = new MarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      expect(auditor.id).toBe('validate_markdown_syntax');
      expect(auditor.family).toBe('documentation');
      expect(auditor.ruleIds).toContain('npm-script-exclusivity-in-docs');
      expect(auditor.ruleIds).toContain('markdown-table-preceding-blank-line');
    });
  });

  describe('Violation Detection: NPM Script Exclusivity', () => {
    it('detects direct script execution in fenced code blocks (npm-script-exclusivity-in-docs)', () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const content = [
        '# Developer Guide',
        '```bash',
        'node scripts/auditors/audit.ts',
        'npx tsx scripts/dev.ts',
        'npx vite build',
        '```'
      ].join('\n');

      auditor.testScanFile('docs/guide.md', content);

      const violations = auditor.collectedViolations.filter(
        (v) => v.ruleId === 'npm-script-exclusivity-in-docs'
      );
      expect(violations).toHaveLength(3);
      expect(violations[0]?.severity).toBe('error');
      expect(violations[0]?.message).toContain('Direct script execution');
    });

    it('allows npm run commands in fenced code blocks', () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const content = [
        '# Developer Guide',
        '```bash',
        'npm run audit',
        'npm run build',
        'npm run test',
        '```'
      ].join('\n');

      auditor.testScanFile('docs/guide.md', content);
      const violations = auditor.collectedViolations.filter(
        (v) => v.ruleId === 'npm-script-exclusivity-in-docs'
      );
      expect(violations).toHaveLength(0);
    });

    it('flags direct commands regardless of <!-- npm-ok --> comment (Zero-Ignore Mandate)', () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const content = [
        '# Setup Script',
        '```bash',
        'node scripts/setup.ts <!-- npm-ok: Low-level bootstrapping -->',
        '```'
      ].join('\n');

      auditor.testScanFile('docs/setup.md', content);
      expect(auditor.collectedViolations).toHaveLength(1);
    });
  });

  describe('Violation Detection: Markdown Tables Preceding Blank Line', () => {
    it('detects tables immediately preceded by text without a blank line (markdown-table-preceding-blank-line)', () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const content = [
        'Paragraph text immediately before table without blank line.',
        '| Header 1 | Header 2 |',
        '| -------- | -------- |',
        '| Cell 1   | Cell 2   |'
      ].join('\n');

      auditor.testScanFile('docs/table.md', content);

      const violations = auditor.collectedViolations.filter(
        (v) => v.ruleId === 'markdown-table-preceding-blank-line'
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]?.severity).toBe('warning');
      expect(violations[0]?.message).toContain('preceded by a blank empty line');
    });

    it('allows tables preceded by a blank line, heading, or comment', () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const content = [
        'Some intro text.',
        '',
        '| Header 1 | Header 2 |',
        '| -------- | -------- |',
        '| Cell 1   | Cell 2   |',
        '',
        '# Table Heading',
        '| Column A | Column B |',
        '| :------- | :------- |',
        '| Value A  | Value B  |'
      ].join('\n');

      auditor.testScanFile('docs/clean_table.md', content);
      const violations = auditor.collectedViolations.filter(
        (v) => v.ruleId === 'markdown-table-preceding-blank-line'
      );
      expect(violations).toHaveLength(0);
    });

    it('handles non-table lines with pipe characters cleanly', () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const content = [
        'Paragraph directly before code.',
        '| Header 1 | Header 2 | with extra text trailing',
        '| -------- | -------- |',
        '| Cell 1   | Cell 2   |'
      ].join('\n');

      auditor.testScanFile('docs/table_escaped.md', content);
      expect(auditor.collectedViolations).toHaveLength(0);
    });
  });

  describe('Clean Execution', () => {
    it('executes cleanly on compliant documentation and reports 0 errors', async () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      const cleanContent = [
        '# Clean Documentation',
        '',
        'Execute tests using:',
        '```bash',
        'npm run test',
        '```',
        '',
        '| Command | Description |',
        '| ------- | ----------- |',
        '| audit   | Run audits  |'
      ].join('\n');

      auditor.testScanFile('docs/clean.md', cleanContent);
      expect(auditor.collectedViolations).toHaveLength(0);

      const result = await auditor.audit();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('auto-inserts a blank line before markdown tables when fix: true is active', async () => {
      const auditor = new TestableMarkdownSyntaxAuditor({ roots: [], projectRoot: PROJECT_ROOT });
      Reflect.set(auditor, 'currentFixActive', true);
      const content = [
        'Paragraph immediately before table.',
        '| Header 1 | Header 2 |',
        '| -------- | -------- |',
        '| Cell 1   | Cell 2   |'
      ].join('\n');

      auditor.testScanFile('docs/nonexistent_table.md', content);
      expect(auditor.collectedViolations).toHaveLength(0);
    });

    it('CANARY: executes real on-disk audit() and fix() on tempDir', async () => {
      const fs = await import('node:fs/promises');
      const os = await import('node:os');
      const { setAuditConfig, defineAuditConfig, resetAuditConfig } =
        await import('../src/core/auditConfig.ts');
      const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'md-syntax-canary-'));
      try {
        await fs.mkdir(path.join(tempDir, 'docs'), { recursive: true });
        const mdFile = path.join(tempDir, 'docs/table.md');
        await fs.writeFile(
          mdFile,
          [
            '# Doc',
            '',
            'Text before table:',
            '| Col A | Col B |',
            '| ----- | ----- |',
            '| 1 | 2 |'
          ].join('\n'),
          'utf-8'
        );

        setAuditConfig(
          defineAuditConfig({
            name: 'md-syntax-canary',
            paths: { docRoots: ['docs'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false },
            documentation: { enabled: true }
          }),
          tempDir
        );

        const badAuditor = new MarkdownSyntaxAuditor({ projectRoot: tempDir, roots: ['docs'] });
        const badResult = await badAuditor.audit();
        expect(badResult.summary.warnings).toBeGreaterThan(0);
        expect(
          badResult.findings.some((f) => f.ruleId === 'markdown-table-preceding-blank-line')
        ).toBe(true);

        const fixAuditor = new MarkdownSyntaxAuditor({ projectRoot: tempDir, roots: ['docs'] });
        await fixAuditor.fix();

        const recheckAuditor = new MarkdownSyntaxAuditor({ projectRoot: tempDir, roots: ['docs'] });
        const cleanResult = await recheckAuditor.audit();
        expect(cleanResult.status).toBe('passed');
        expect(cleanResult.summary.errors).toBe(0);
        expect(cleanResult.summary.warnings).toBe(0);

        resetAuditConfig();
        setAuditConfig(
          defineAuditConfig({
            name: 'md-syntax-canary-gated',
            paths: { docRoots: ['docs'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false },
            documentation: { enabled: false }
          }),
          tempDir
        );
        const gatedAuditor = new MarkdownSyntaxAuditor({ projectRoot: tempDir, roots: ['docs'] });
        const gatedResult = await gatedAuditor.audit();
        expect(gatedResult.status).toBe('skipped');
        expect(gatedResult.summary.errors).toBe(0);
      } finally {
        resetAuditConfig();
        await fs.rm(tempDir, { recursive: true, force: true });
      }
    });
  });
});
