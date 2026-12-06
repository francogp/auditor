/**
 * packages/auditor/tests/validate_html_validate.test.ts
 *
 * Dedicated unit test suite for HtmlValidateAuditor & parseHtmlValidateResults:
 * - Detects HTML5 / markup violations and elevates to error severity (html-validate-issue)
 * - Verifies JSON output parsing from stdout with noise
 * - Verifies clean execution
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  HtmlValidateAuditor,
  HTML_VALIDATE_RULES,
  parseHtmlValidateResults
} from '../src/suites/architecture/validate_html_validate.ts';

describe('HtmlValidateAuditor & parseHtmlValidateResults', () => {
  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
  });

  describe('Metadata & Configuration', () => {
    it('declares all canonical rules in HTML_VALIDATE_RULES', () => {
      expect(HTML_VALIDATE_RULES).toContain('html-validate-issue');
      expect(HTML_VALIDATE_RULES).toHaveLength(1);
    });

    it('initializes with correct id and family', () => {
      const auditor = new HtmlValidateAuditor();
      expect(auditor.id).toBe('validate_html_validate');
      expect(auditor.family).toBe('architecture');
    });
  });

  describe('parseHtmlValidateResults', () => {
    it('parses raw array of html-validate file reports into AuditFindings with severity error', () => {
      const rawReports = [
        {
          filePath: '/home/project/src/components/MyFrame.vue',
          messages: [
            {
              ruleId: 'no-deprecated-attr',
              severity: 2,
              message: 'Attribute "frameborder" is deprecated on <iframe> element',
              line: 12,
              column: 5
            },
            {
              ruleId: 'deprecated',
              severity: 2,
              message: '<center> is deprecated: use CSS instead',
              line: 20,
              column: 3
            }
          ]
        }
      ];

      const findings = parseHtmlValidateResults(rawReports, '/home/project');
      expect(findings).toHaveLength(2);
      expect(findings[0]!.ruleId).toBe('html-validate-issue');
      expect(findings[0]!.severity).toBe('error');
      expect(findings[0]!.file).toBe('src/components/MyFrame.vue');
      expect(findings[0]!.line).toBe(12);
      expect(findings[0]!.context).toBe('no-deprecated-attr');
      expect(findings[0]!.message).toContain('frameborder');

      expect(findings[1]!.ruleId).toBe('html-validate-issue');
      expect(findings[1]!.context).toBe('deprecated');
      expect(findings[1]!.message).toContain('<center>');
    });

    it('parses JSON string output with npm notice and node warning noise', () => {
      const jsonStr = `
        npm notice run my-app@1.0.0 npx
        (node:1234) ExperimentalWarning: CommonJS is not recommended
        [
          {
            "filePath": "src/App.vue",
            "messages": [
              {
                "ruleId": "element-required-attributes",
                "severity": 2,
                "message": "<iframe> is missing required title attribute",
                "line": 15,
                "column": 4
              }
            ]
          }
        ]
      `;

      const findings = parseHtmlValidateResults(jsonStr, '/home/project');
      expect(findings).toHaveLength(1);
      expect(findings[0]!.ruleId).toBe('html-validate-issue');
      expect(findings[0]!.context).toBe('element-required-attributes');
    });

    it('returns empty findings on clean output', () => {
      const findings = parseHtmlValidateResults('[]');
      expect(findings).toHaveLength(0);
    });

    it('handles malformed JSON gracefully without throwing', () => {
      const findings = parseHtmlValidateResults('invalid json string [not json]');
      expect(findings).toHaveLength(0);
    });
  });

  class CleanHtmlValidateAuditor extends HtmlValidateAuditor {
    public override async runAudit(): Promise<void> {
      this.recordScanned('src/clean.vue');
      this.markRuleEvaluated('html-validate-issue');
      this.context.setMetric('html_violations', 0);
    }
  }

  describe('Clean execution', () => {
    it('runs on clean results and reports zero errors', async () => {
      const auditor = new CleanHtmlValidateAuditor();
      const result = await auditor.audit();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('executes runAudit cleanly when targets are empty in a sandbox root', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-html-test-'));
      try {
        const auditor = new HtmlValidateAuditor();
        Object.defineProperty(auditor, 'projectRoot', { value: tempDir });
        await auditor.runAudit();
        expect(auditor.getFilesScanned()).toBe(0);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('executes runAudit against a sandbox containing a clean src/clean.html', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-html-test-'));
      try {
        fs.mkdirSync(path.join(tempDir, 'src'), { recursive: true });
        fs.writeFileSync(
          path.join(tempDir, 'src/clean.html'),
          '<!DOCTYPE html>\n<html lang="en"><head><title>App</title></head><body><h1>Hello</h1></body></html>\n',
          'utf-8'
        );
        const auditor = new HtmlValidateAuditor();
        Object.defineProperty(auditor, 'projectRoot', { value: tempDir });
        await auditor.runAudit();
        expect(auditor.getFilesScanned()).toBe(1);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('CANARY: executes real html-validate binary on bad.html vs clean.html', async () => {
      const { setAuditConfig, defineAuditConfig, resetAuditConfig } =
        await import('../src/core/auditConfig.ts');
      const prevHome = process.env.AUDITOR_HOME_DIR;
      process.env.AUDITOR_HOME_DIR = process.cwd();
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-html-real-'));
      try {
        fs.symlinkSync(
          path.join(process.cwd(), 'node_modules'),
          path.join(tempDir, 'node_modules'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );
        setAuditConfig(
          defineAuditConfig({
            name: 'html-real-canary',
            paths: { srcRoots: ['src'], codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false }
          })
        );
        fs.writeFileSync(
          path.join(tempDir, '.htmlvalidate.json'),
          JSON.stringify(
            {
              elements: ['html5'],
              extends: ['html-validate:recommended'],
              rules: {
                deprecated: 'error',
                'element-permitted-content': 'error',
                'doctype-style': ['error', { style: 'lowercase' }]
              }
            },
            null,
            2
          ),
          'utf-8'
        );
        fs.mkdirSync(path.join(tempDir, 'src'), { recursive: true });
        const htmlPath = path.join(tempDir, 'src/page.html');
        fs.writeFileSync(
          htmlPath,
          '<!doctype html>\n<html lang="en"><head><title>Bad</title></head><body><center><p><div>bad</div></p></center></body></html>\n',
          'utf-8'
        );

        const badAuditor = new HtmlValidateAuditor({ projectRoot: tempDir });
        const badResult = await badAuditor.audit();
        expect(badResult.status).toBe('failed');
        expect(badResult.findings.some((f) => f.ruleId === 'html-validate-issue')).toBe(true);

        const fixAuditor = new HtmlValidateAuditor({ projectRoot: tempDir });
        const fixResult = await fixAuditor.fix();
        expect(fixResult.id).toBe('validate_html_validate');

        fs.writeFileSync(
          htmlPath,
          '<!doctype html>\n<html lang="en"><head><title>Clean</title></head><body><h1>Hello</h1></body></html>\n',
          'utf-8'
        );
        const cleanAuditor = new HtmlValidateAuditor({ projectRoot: tempDir });
        const cleanResult = await cleanAuditor.audit();
        expect(cleanResult.status).toBe('passed');
        expect(cleanResult.summary.errors).toBe(0);

        setAuditConfig(
          defineAuditConfig({
            name: 'html-real-canary-gated',
            paths: { srcRoots: ['src'], codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false },
            htmlValidate: { enabled: false }
          })
        );
        const gatedAuditor = new HtmlValidateAuditor({ projectRoot: tempDir });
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
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
