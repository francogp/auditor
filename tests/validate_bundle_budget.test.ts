/**
 * packages/auditor/tests/validate_bundle_budget.test.ts
 *
 * Dedicated unit test suite for BundleBudgetAuditor:
 * - Detects imports from tests/scripts in src (bundle-runtime-leak)
 * - Detects heavy modules imported into UI layers (bundle-heavy-import)
 * - Detects oversize chunks in dist/assets (bundle-chunk-size)
 * - Verifies escape hatches (bundle-leak-ok)
 * - Verifies clean execution
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vite-plus/test';

import {
  BundleBudgetAuditor,
  BUNDLE_BUDGET_RULES
} from '../src/suites/architecture/validate_bundle_budget.ts';

describe('BundleBudgetAuditor', () => {
  let tempDir: string;

  beforeEach(async () => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bundle-budget-test-'));
  });

  afterEach(async () => {
    delete process.env.AUDIT_SUBPROCESS;
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('Metadata & Configuration', () => {
    it('declares all canonical rules in BUNDLE_BUDGET_RULES', () => {
      expect(BUNDLE_BUDGET_RULES).toContain('bundle-runtime-leak');
      expect(BUNDLE_BUDGET_RULES).toContain('bundle-heavy-import');
      expect(BUNDLE_BUDGET_RULES).toContain('bundle-chunk-size');
      expect(BUNDLE_BUDGET_RULES).toContain('bundle-dist-version-mismatch');
    });

    it('initializes with correct id and family', () => {
      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      expect(auditor.id).toBe('validate_bundle_budget');
      expect(auditor.family).toBe('architecture');
    });
  });

  describe('Violation Detection', () => {
    it('detects runtime leak from scripts/tests in src (bundle-runtime-leak)', async () => {
      const srcDir = path.join(tempDir, 'src');
      await fs.mkdir(srcDir, { recursive: true });
      await fs.writeFile(
        path.join(srcDir, 'leaky.ts'),
        `import { something } from '../../scripts/maintenance/tool.ts';\n`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const leak = result.findings.find((f) => f.ruleId === 'bundle-runtime-leak');
      expect(leak).toBeDefined();
      expect(leak?.severity).toBe('error');
    });

    it('detects heavy imports in UI layers (bundle-heavy-import)', async () => {
      const uiDir = path.join(tempDir, 'src', 'components');
      await fs.mkdir(uiDir, { recursive: true });
      await fs.writeFile(
        path.join(uiDir, 'HeavyComponent.vue'),
        `<script setup>\nimport postgres from 'postgres';\n</script>`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const heavy = result.findings.find((f) => f.ruleId === 'bundle-heavy-import');
      expect(heavy).toBeDefined();
      expect(heavy?.severity).toBe('error');
    });

    it('detects oversized compiled chunk in dist/assets (bundle-chunk-size)', async () => {
      const distAssetsDir = path.join(tempDir, 'dist', 'assets');
      await fs.mkdir(distAssetsDir, { recursive: true });

      // Create a 2.1 MB mock chunk
      const oversizeBuffer = Buffer.alloc(2.1 * 1024 * 1024, 'a');
      await fs.writeFile(path.join(distAssetsDir, 'huge-chunk.js'), oversizeBuffer);

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const sizeViolation = result.findings.find((f) => f.ruleId === 'bundle-chunk-size');
      expect(sizeViolation).toBeDefined();
      expect(sizeViolation?.severity).toBe('error');
    });

    it('flags runtime leak regardless of // bundle-leak-ok comments (Zero-Ignore Mandate)', async () => {
      const srcDir = path.join(tempDir, 'src');
      await fs.mkdir(srcDir, { recursive: true });
      await fs.writeFile(
        path.join(srcDir, 'leaky.ts'),
        `import { something } from '../../scripts/maintenance/tool.ts'; // bundle-leak-ok: justified fixture\n`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const leak = result.findings.find((f) => f.ruleId === 'bundle-runtime-leak');
      expect(leak).toBeDefined();
    });

    it('detects stale dist/core/version.js in self-provider repo (bundle-dist-version-mismatch)', async () => {
      await fs.mkdir(path.join(tempDir, '.agents', 'skills', 'auditor'), { recursive: true });
      await fs.mkdir(path.join(tempDir, 'dist', 'core'), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: '10.24.14-build.20261222-110000' }),
        'utf-8'
      );
      await fs.writeFile(path.join(tempDir, 'plugin.json'), '{}', 'utf-8');
      await fs.writeFile(
        path.join(tempDir, '.agents', 'skills', 'auditor', 'SKILL.md'),
        '# Auditor\n',
        'utf-8'
      );
      await fs.writeFile(
        path.join(tempDir, 'dist', 'core', 'version.js'),
        `const AUDITOR_VERSION = "10.24.12-build.20261222-094745";\nexport { AUDITOR_VERSION };\n`,
        'utf-8'
      );
      await fs.writeFile(
        path.join(tempDir, 'dist', 'core', 'auditBootstrap.js'),
        `if (syncAuditorVersionInConfigFile(targetConfigPath, "10.24.14-build.20261222-110000")) {}\n`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const mismatch = result.findings.find((f) => f.ruleId === 'bundle-dist-version-mismatch');
      expect(mismatch).toBeDefined();
      expect(mismatch?.severity).toBe('error');
      expect(mismatch?.file).toBe('dist/core/version.js');
    });

    it('detects stale inlined version in dist/core/auditBootstrap.js (bundle-dist-version-mismatch)', async () => {
      const currentVersion = '10.24.14-build.20261222-110000';
      await fs.mkdir(path.join(tempDir, '.agents', 'skills', 'auditor'), { recursive: true });
      await fs.mkdir(path.join(tempDir, 'dist', 'core'), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: currentVersion }),
        'utf-8'
      );
      await fs.writeFile(path.join(tempDir, 'plugin.json'), '{}', 'utf-8');
      await fs.writeFile(
        path.join(tempDir, '.agents', 'skills', 'auditor', 'SKILL.md'),
        '# Auditor\n',
        'utf-8'
      );
      await fs.writeFile(
        path.join(tempDir, 'dist', 'core', 'version.js'),
        `const AUDITOR_VERSION = "${currentVersion}";\nexport { AUDITOR_VERSION };\n`,
        'utf-8'
      );
      await fs.writeFile(
        path.join(tempDir, 'dist', 'core', 'auditBootstrap.js'),
        `if (syncAuditorVersionInConfigFile(targetConfigPath, "10.24.12-build.20261222-094745")) {}\n`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const mismatch = result.findings.find((f) => f.ruleId === 'bundle-dist-version-mismatch');
      expect(mismatch).toBeDefined();
      expect(mismatch?.severity).toBe('error');
      expect(mismatch?.file).toBe('dist/core/auditBootstrap.js');
    });

    it('passes clean when dist/core/version.js and auditBootstrap.js match package.json', async () => {
      const currentVersion = '10.24.14-build.20261222-110000';
      await fs.mkdir(path.join(tempDir, '.agents', 'skills', 'auditor'), { recursive: true });
      await fs.mkdir(path.join(tempDir, 'dist', 'core'), { recursive: true });
      await fs.writeFile(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: currentVersion }),
        'utf-8'
      );
      await fs.writeFile(path.join(tempDir, 'plugin.json'), '{}', 'utf-8');
      await fs.writeFile(
        path.join(tempDir, '.agents', 'skills', 'auditor', 'SKILL.md'),
        '# Auditor\n',
        'utf-8'
      );
      await fs.writeFile(
        path.join(tempDir, 'dist', 'core', 'version.js'),
        `const AUDITOR_VERSION = "${currentVersion}";\nexport { AUDITOR_VERSION };\n`,
        'utf-8'
      );
      await fs.writeFile(
        path.join(tempDir, 'dist', 'core', 'auditBootstrap.js'),
        `if (syncAuditorVersionInConfigFile(targetConfigPath, "${currentVersion}")) {}\n`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      const mismatch = result.findings.find((f) => f.ruleId === 'bundle-dist-version-mismatch');
      expect(mismatch).toBeUndefined();
    });

    it('marks bundle-dist-version-mismatch notApplicable for consumer repos', async () => {
      await fs.writeFile(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: 'consumer-app', version: '1.0.0' }),
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const spy = vi.spyOn(auditor, 'markRuleNotApplicable');
      const result = await auditor.audit();

      const mismatch = result.findings.find((f) => f.ruleId === 'bundle-dist-version-mismatch');
      expect(mismatch).toBeUndefined();
      expect(spy).toHaveBeenCalledWith(
        'bundle-dist-version-mismatch',
        'Not the @francogp/auditor provider repository'
      );
    });
  });

  describe('Clean execution', () => {
    it('runs on clean files and reports zero errors', async () => {
      const srcDir = path.join(tempDir, 'src', 'components');
      await fs.mkdir(srcDir, { recursive: true });
      await fs.writeFile(
        path.join(srcDir, 'CleanComponent.vue'),
        `<script setup>\nimport { ref } from 'vue';\nconst count = ref(0);\n</script>`,
        'utf-8'
      );

      const auditor = new BundleBudgetAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });
  });
});
