/**
 * packages/auditor/tests/validate_markdown_lint.test.ts
 *
 * Dedicated unit test suite for MarkdownLintAuditor & parseMarkdownLintIssues:
 * - Detects markdownlint violations (markdownlint-issue)
 * - Parses JSON output from markdownlint-cli
 * - Handles node warning banners in output
 * - Verifies clean execution (0 errors, passed status)
 */

import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  MarkdownLintAuditor,
  MARKDOWN_LINT_RULES,
  parseMarkdownLintIssues,
  type RawMarkdownLintIssue
} from '../src/suites/documentation/validate_markdown_lint.ts';

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..');

describe('MarkdownLintAuditor', () => {
  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
  });

  describe('Metadata & Configuration', () => {
    it('declares all expected canonical rules', () => {
      expect(MARKDOWN_LINT_RULES).toContain('markdownlint-issue');
    });

    it('initializes with correct id and family', () => {
      const auditor = new MarkdownLintAuditor({ projectRoot: PROJECT_ROOT });
      expect(auditor.id).toBe('validate_markdown_lint');
      expect(auditor.family).toBe('documentation');
      expect(auditor.ruleIds).toContain('markdownlint-issue');
    });
  });

  describe('Violation Parsing & Detection', () => {
    it('parses raw markdownlint JSON output into canonical AuditFindings (markdownlint-issue)', () => {
      const rawJson = JSON.stringify([
        {
          fileName: 'docs/test.md',
          lineNumber: 12,
          ruleNames: ['MD001', 'heading-increment'],
          ruleDescription: 'Heading levels should only increment by one level at a time',
          errorDetail: 'Expected: h2; Actual: h3',
          errorContext: '### Subheading'
        }
      ]);

      const findings = parseMarkdownLintIssues(rawJson, PROJECT_ROOT);
      expect(findings).toHaveLength(1);
      expect(findings[0]?.ruleId).toBe('markdownlint-issue');
      expect(findings[0]?.severity).toBe('error');
      expect(findings[0]?.file).toBe('docs/test.md');
      expect(findings[0]?.line).toBe(12);
      expect(findings[0]?.context).toBe('MD001/heading-increment');
      expect(findings[0]?.message).toContain(
        'Heading levels should only increment by one level at a time'
      );
    });

    it('parses array of RawMarkdownLintIssue objects directly', () => {
      const issues: RawMarkdownLintIssue[] = [
        {
          fileName: path.join(PROJECT_ROOT, 'AGENTS.md'),
          lineNumber: 45,
          ruleNames: ['MD009', 'no-trailing-spaces'],
          ruleDescription: 'Trailing spaces',
          errorDetail: 'Expected: 0 or 2; Actual: 1'
        }
      ];

      const findings = parseMarkdownLintIssues(issues, PROJECT_ROOT);
      expect(findings).toHaveLength(1);
      expect(findings[0]?.ruleId).toBe('markdownlint-issue');
      expect(findings[0]?.file).toBe('AGENTS.md');
      expect(findings[0]?.line).toBe(45);
    });

    it('filters out Node permission warnings preceding JSON output', () => {
      const rawWithWarnings = [
        '(node:99999) ExperimentalWarning: Type Stripping is an experimental feature.',
        '(Use `node --trace-warnings ...` to show where the warning was created)',
        '[PERM] SecurityWarning: Access allowed',
        JSON.stringify([
          {
            fileName: 'README.md',
            lineNumber: 5,
            ruleNames: ['MD013', 'line-length'],
            ruleDescription: 'Line length',
            errorDetail: 'Expected: 80; Actual: 105'
          }
        ])
      ].join('\n');

      const findings = parseMarkdownLintIssues(rawWithWarnings, PROJECT_ROOT);
      expect(findings).toHaveLength(1);
      expect(findings[0]?.ruleId).toBe('markdownlint-issue');
      expect(findings[0]?.file).toBe('README.md');
    });

    it('throws descriptive error on malformed JSON string', () => {
      const malformed = '[(node:123) { invalid json }]';
      expect(() => parseMarkdownLintIssues(malformed, PROJECT_ROOT)).toThrow(
        'Failed to parse JSON output from markdownlint'
      );
    });
  });

  describe('Clean Execution', () => {
    it('returns 0 errors when given empty output or clean results', () => {
      const findings = parseMarkdownLintIssues('', PROJECT_ROOT);
      expect(findings).toHaveLength(0);
      const errors = findings.filter((f) => f.severity === 'error').length;
      expect(errors).toBe(0);
    });

    it('returns 0 errors when given an empty JSON array', () => {
      const findings = parseMarkdownLintIssues('[]', PROJECT_ROOT);
      expect(findings).toHaveLength(0);
      const errors = findings.filter((f) => f.severity === 'error').length;
      expect(errors).toBe(0);
    });

    it('executes actual runAudit and passes when no issues found', async () => {
      const { vi } = await import('vite-plus/test');
      const cliUtils = await import('../src/cli/cliUtils.ts');
      vi.spyOn(cliUtils, 'executeNodeCli').mockReturnValue('[]');

      const auditor = new MarkdownLintAuditor({ projectRoot: PROJECT_ROOT });
      const result = await auditor.audit();

      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('executes actual runAudit with findings and handles fix mode', async () => {
      const { vi } = await import('vite-plus/test');
      const cliUtils = await import('../src/cli/cliUtils.ts');
      const spy = vi.spyOn(cliUtils, 'executeNodeCli').mockReturnValue(
        JSON.stringify([
          {
            fileName: 'README.md',
            lineNumber: 10,
            ruleNames: ['MD001'],
            ruleDescription: 'Heading level error',
            errorDetail: 'Expected h2'
          }
        ])
      );

      const auditor = new MarkdownLintAuditor({ projectRoot: PROJECT_ROOT });
      const result = await auditor.fix();

      expect(spy).toHaveBeenCalled();
      const args = spy.mock.calls[0]![1];
      expect(args).toContain('--fix');
      expect(result.summary.errors).toBe(1);
      expect(result.findings[0]!.file).toBe('README.md');
    });
  });

  describe('Auto-repair .markdownlint.json (MD033 allowed_elements)', () => {
    it('injects "br" into MD033 when missing', async () => {
      const nodeFs = await import('node:fs');
      const os = await import('node:os');
      const tmpDir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'mdlint-test-'));
      const testConfigPath = path.join(tmpDir, '.markdownlint.json');

      try {
        nodeFs.writeFileSync(testConfigPath, JSON.stringify({ default: true }, null, 2), 'utf8');

        const auditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        auditor.repairMarkdownLintConfig(testConfigPath);

        const updated = JSON.parse(nodeFs.readFileSync(testConfigPath, 'utf8'));
        expect(updated.MD033).toEqual({ allowed_elements: ['br'] });
      } finally {
        nodeFs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('appends "br" to pre-existing allowed_elements list without duplicates', async () => {
      const nodeFs = await import('node:fs');
      const os = await import('node:os');
      const tmpDir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'mdlint-test-'));
      const testConfigPath = path.join(tmpDir, '.markdownlint.json');

      try {
        nodeFs.writeFileSync(
          testConfigPath,
          JSON.stringify({ default: true, MD033: { allowed_elements: ['span'] } }, null, 2),
          'utf8'
        );

        const auditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        auditor.repairMarkdownLintConfig(testConfigPath);

        const updated = JSON.parse(nodeFs.readFileSync(testConfigPath, 'utf8'));
        expect(updated.MD033.allowed_elements).toEqual(['span', 'br']);

        // Second run should be idempotent
        auditor.repairMarkdownLintConfig(testConfigPath);
        const secondUpdated = JSON.parse(nodeFs.readFileSync(testConfigPath, 'utf8'));
        expect(secondUpdated.MD033.allowed_elements).toEqual(['span', 'br']);
      } finally {
        nodeFs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('does not alter configuration if MD033 is explicitly disabled (false)', async () => {
      const nodeFs = await import('node:fs');
      const os = await import('node:os');
      const tmpDir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'mdlint-test-'));
      const testConfigPath = path.join(tmpDir, '.markdownlint.json');

      try {
        nodeFs.writeFileSync(
          testConfigPath,
          JSON.stringify({ default: true, MD033: false }, null, 2),
          'utf8'
        );

        const auditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        auditor.repairMarkdownLintConfig(testConfigPath);

        const updated = JSON.parse(nodeFs.readFileSync(testConfigPath, 'utf8'));
        expect(updated.MD033).toBe(false);
      } finally {
        nodeFs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('safely handles non-existent or invalid configuration file', async () => {
      const auditor = new MarkdownLintAuditor({ projectRoot: PROJECT_ROOT });
      expect(() =>
        auditor.repairMarkdownLintConfig('/non/existent/path/.markdownlint.json')
      ).not.toThrow();
    });
  });

  describe('Real markdownlint Binary Canaries', () => {
    it('CANARY: executes real markdownlint binary on temp project (bad vs clean vs gated)', async () => {
      const { vi } = await import('vite-plus/test');
      vi.restoreAllMocks();
      const nodeFs = await import('node:fs');
      const os = await import('node:os');
      const { setAuditConfig, defineAuditConfig, resetAuditConfig } =
        await import('../src/core/auditConfig.ts');
      const prevHome = process.env.AUDITOR_HOME_DIR;
      process.env.AUDITOR_HOME_DIR = process.cwd();
      const tmpDir = nodeFs.mkdtempSync(path.join(os.tmpdir(), 'mdlint-real-canary-'));

      try {
        nodeFs.writeFileSync(
          path.join(tmpDir, '.markdownlint.json'),
          JSON.stringify({ default: true }, null, 2),
          'utf-8'
        );
        const readmePath = path.join(tmpDir, 'README.md');
        nodeFs.writeFileSync(readmePath, '# Title\n\n### Skipped H2\n', 'utf-8');

        setAuditConfig(
          defineAuditConfig({
            name: 'mdlint-canary',
            paths: { docRoots: ['README.md'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false },
            documentation: { enabled: true }
          })
        );

        const badAuditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        const badResult = await badAuditor.audit();
        expect(badResult.status).toBe('failed');
        expect(badResult.findings.some((f) => f.ruleId === 'markdownlint-issue')).toBe(true);

        nodeFs.writeFileSync(readmePath, '# Title\n\n## Valid H2   \n\nClean body.\n', 'utf-8');
        const fixAuditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        await fixAuditor.fix();

        const cleanAuditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        const cleanResult = await cleanAuditor.audit();
        expect(cleanResult.status).toBe('passed');
        expect(cleanResult.summary.errors).toBe(0);

        setAuditConfig(
          defineAuditConfig({
            name: 'mdlint-canary-gated',
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false },
            documentation: { enabled: false }
          })
        );
        const gatedAuditor = new MarkdownLintAuditor({ projectRoot: tmpDir });
        const gatedResult = await gatedAuditor.audit();
        expect(gatedResult.summary.errors).toBe(0);
        expect(['passed', 'skipped']).toContain(gatedResult.status);
      } finally {
        if (prevHome !== undefined) {
          process.env.AUDITOR_HOME_DIR = prevHome;
        } else {
          delete process.env.AUDITOR_HOME_DIR;
        }
        resetAuditConfig();
        nodeFs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
