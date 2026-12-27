/**
 * tests/node/auditors/validate_z_index.test.ts
 *
 * Exhaustive unit tests for ZIndexAuditor (conforming to BaseAuditor 5-point contract).
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { resolveZLayer } from '../src/analyzers/zIndexRules.ts';
import { setAuditConfig, defineAuditConfig, resetAuditConfig } from '../src/core/auditConfig.ts';
import { Z_LAYERS } from '../src/suites/architecture/audit_rules.ts';
import {
  ZIndexAuditor,
  fixZIndexLiteralMatch
} from '../src/suites/architecture/validate_z_index.ts';

function restoreCoverageEnv(prevRunId: string | undefined, prevRunMode: string | undefined): void {
  if (prevRunId === undefined) {
    delete process.env['AUDIT_COVERAGE_RUN_ID'];
  } else {
    process.env['AUDIT_COVERAGE_RUN_ID'] = prevRunId;
  }
  if (prevRunMode === undefined) {
    delete process.env['AUDIT_COVERAGE_RUN_MODE'];
  } else {
    process.env['AUDIT_COVERAGE_RUN_MODE'] = prevRunMode;
  }
}

describe('ZIndexAuditor', () => {
  let tempDir: string;
  let scssFile: string;

  beforeEach(async () => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-test-'));
    scssFile = path.join(tempDir, '_base.scss');
  });

  afterEach(async () => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('Rule Declarations & Metadata', () => {
    it('initializes with correct metadata and rules', () => {
      const auditor = new ZIndexAuditor();
      expect(auditor.id).toBe('validate_z_index');
      expect(auditor.packageName).toBe('Z-Index');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds).toEqual([
        'z-index-missing-var',
        'z-index-mismatch',
        'z-index-read-error',
        'z-index-hardcoded-literal',
        'z-index-isolated-constant'
      ]);
      expect(auditor.ruleDescriptions).toBeDefined();
      expect(Object.keys(auditor.ruleDescriptions)).toHaveLength(5);
    });
  });

  it('passes cleanly when scss matches TS and code uses variables (Clean Path)', async () => {
    const scssEntries = Object.entries(Z_LAYERS)
      .map(([key, val]) => `  --z-${key.toLowerCase().replace(/_/g, '-')}: ${val};`)
      .join('\n');
    const validScss = `:root {\n${scssEntries}\n}\n`;
    await fs.writeFile(scssFile, validScss, 'utf-8');

    // Archivo de código limpio consumiendo variables CSS
    const cleanVue = `<template><div class="box">Clean</div></template>\n<style>\n.box { z-index: var(--z-modal); }\n</style>`;
    await fs.writeFile(path.join(tempDir, 'Clean.vue'), cleanVue, 'utf-8');

    const cleanTs = `export const modalLayer = Z_LAYERS.MODAL;\n`;
    await fs.writeFile(path.join(tempDir, 'clean.ts'), cleanTs, 'utf-8');

    const auditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(0);
    expect(result.summary.warnings).toBe(0);
    expect(result.status).toBe('passed');
  });

  it('detects missing variable in scss file (z-index-missing-var)', async () => {
    await fs.writeFile(scssFile, ':root { --z-base: 0; }', 'utf-8');

    const auditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const result = await auditor.audit();

    expect(result.summary.errors).toBeGreaterThan(0);
    const missing = result.findings.find((e) => e.ruleId === 'z-index-missing-var');
    expect(missing).toBeDefined();
    expect(missing?.severity).toBe('error');
  });

  it('detects mismatch in value between TS and scss (z-index-mismatch)', async () => {
    await fs.writeFile(scssFile, ':root { --z-base: 999; }', 'utf-8');

    const auditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const result = await auditor.audit();

    const mismatch = result.findings.find((e) => e.ruleId === 'z-index-mismatch');
    expect(mismatch).toBeDefined();
    expect(mismatch?.severity).toBe('error');
  });

  it('detects unreadable or non-existent file with z-index-read-error', async () => {
    const nonExistentPath = path.join(tempDir, 'does_not_exist.scss');
    const auditor = new ZIndexAuditor({
      scssPath: nonExistentPath,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const result = await auditor.audit();

    const readError = result.findings.find((e) => e.ruleId === 'z-index-read-error');
    expect(readError).toBeDefined();
    expect(readError?.severity).toBe('error');
  });

  it('detects hardcoded numeric z-index literals in components (z-index-hardcoded-literal)', async () => {
    const scssEntries = Object.entries(Z_LAYERS)
      .map(([key, val]) => `  --z-${key.toLowerCase().replace(/_/g, '-')}: ${val};`)
      .join('\n');
    await fs.writeFile(scssFile, `:root {\n${scssEntries}\n}\n`, 'utf-8');

    const violatingVue = `<template><div class="bad">Bad</div></template>\n<style>\n.bad { z-index: 11000; }\n</style>`;
    await fs.writeFile(path.join(tempDir, 'Violating.vue'), violatingVue, 'utf-8');

    const auditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const result = await auditor.audit();

    const hardcoded = result.findings.find((e) => e.ruleId === 'z-index-hardcoded-literal');
    expect(hardcoded).toBeDefined();
    expect(hardcoded?.message).toContain('Z_LAYERS.MODAL');
    expect(hardcoded?.message).toContain('var(--z-modal)');
  });

  it('detects isolated Z_INDEX constant declarations outside Z_LAYERS (z-index-isolated-constant)', async () => {
    const scssEntries = Object.entries(Z_LAYERS)
      .map(([key, val]) => `  --z-${key.toLowerCase().replace(/_/g, '-')}: ${val};`)
      .join('\n');
    await fs.writeFile(scssFile, `:root {\n${scssEntries}\n}\n`, 'utf-8');

    const violatingTs = `export const BAD_Z_INDEX_PANEL = 1050;\n`;
    await fs.writeFile(path.join(tempDir, 'violating.ts'), violatingTs, 'utf-8');

    const auditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const result = await auditor.audit();

    const isolated = result.findings.find((e) => e.ruleId === 'z-index-isolated-constant');
    expect(isolated).toBeDefined();
    expect(isolated?.message).toContain(
      'Declaring Z-Index constants outside Z_LAYERS is PROHIBITED'
    );
  });

  it('fixes CSS z-index and JS zIndex literals with fixZIndexLiteralMatch', () => {
    expect(fixZIndexLiteralMatch('z-index: 11000')).toBe('z-index: var(--z-modal)');
    expect(fixZIndexLiteralMatch('zIndex: 11000')).toBe("zIndex: 'var(--z-modal)'");
    expect(fixZIndexLiteralMatch('z-index: 11005')).toBe('z-index: calc(var(--z-modal) + 5)');
    expect(fixZIndexLiteralMatch('z-index: 13000')).toBe('z-index: calc(var(--z-modal) + 2000)');
    expect(fixZIndexLiteralMatch('invalid')).toBe('invalid');
  });

  it('parses Z_LAYERS spreading CANONICAL_Z_LAYERS or resolveModalZLayers with extra domain keys and detects Vue :z-index template props', async () => {
    const visualsTs = path.join(tempDir, 'visuals.ts');
    await fs.writeFile(
      visualsTs,
      `import { CANONICAL_Z_LAYERS } from '@francogp/auditor/modals';\n` +
        `export const Z_LAYERS = {\n` +
        `  ...CANONICAL_Z_LAYERS,\n` +
        `  MAP_FLOOR: 10,\n` +
        `  MAP_SPAWNS: 50\n` +
        `} as const;\n`,
      'utf-8'
    );

    setAuditConfig(
      defineAuditConfig({
        name: 'test-spread-zlayers',
        styles: {
          zLayersEnabled: true,
          zLayersScssFile: '_base.scss',
          zLayersTsFile: 'visuals.ts'
        }
      }),
      tempDir
    );

    // Only declare the 2 custom layers in SCSS -> MUST fail because the 15 CANONICAL_Z_LAYERS were spread too!
    await fs.writeFile(
      scssFile,
      ':root {\n  --z-map-floor: 10;\n  --z-map-spawns: 50;\n}\n',
      'utf-8'
    );
    const partialAuditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const partialRes = await partialAuditor.audit();
    expect(
      partialRes.findings.some(
        (f) => f.ruleId === 'z-index-missing-var' && f.message.includes('--z-modal')
      )
    ).toBe(true);

    // Also support resolveModalZLayers({ ... }) syntax and Vue :z-index="13000" non-fixable detection
    await fs.writeFile(
      visualsTs,
      `import { resolveModalZLayers } from '@francogp/auditor/modals';\n` +
        `export const Z_LAYERS = resolveModalZLayers({ MODAL: 12000, MAP_FLOOR: 10 });\n`,
      'utf-8'
    );
    const fullScssEntries = Object.entries({ ...Z_LAYERS, MODAL: 12000, MAP_FLOOR: 10 })
      .map(([key, val]) => `  --z-${key.toLowerCase().replace(/_/g, '-')}: ${val};`)
      .join('\n');
    await fs.writeFile(scssFile, `:root {\n${fullScssEntries}\n}\n`, 'utf-8');

    const vueWithProp = [
      '<template>',
      '  <div data-z-index="1">',
      '    <BaseModal :z-index="13000" />',
      '  </div>',
      '</template>',
      '<script setup lang="ts">',
      'const ignoredTemplateString = \'<BaseModal :z-index="14000" />\';',
      'void ignoredTemplateString;',
      '</script>',
      '<style lang="scss">',
      '.ok { z-index: var(--z-modal); }',
      '</style>',
      ''
    ].join('\n');
    await fs.writeFile(path.join(tempDir, 'FactionModal.vue'), vueWithProp, 'utf-8');

    const fullAuditor = new ZIndexAuditor({
      scssPath: scssFile,
      roots: [tempDir],
      projectRoot: tempDir
    });
    const fullRes = await fullAuditor.audit();
    expect(fullRes.findings.filter((f) => f.ruleId === 'z-index-missing-var')).toHaveLength(0);
    expect(fullRes.findings.filter((f) => f.ruleId === 'z-index-mismatch')).toHaveLength(0);
    const propFindings = fullRes.findings.filter((f) => f.ruleId === 'z-index-hardcoded-literal');
    expect(propFindings).toHaveLength(1);
    expect(propFindings[0]?.fixable).toBe(false);
    expect(fullAuditor.ruleRemediations['z-index-missing-var']).toContain('--z-');

    // Consumer overrides (MAP_FLOOR: 10, MAP_SPAWNS: 50) take precedence over step/default layers
    const extended = { ...Z_LAYERS, MAP_FLOOR: 10, MAP_SPAWNS: 50 };
    expect(resolveZLayer(10, extended).exactKey).toBe('MAP_FLOOR');
    expect(resolveZLayer(50, extended).exactKey).toBe('MAP_SPAWNS');
  });

  it('skips gracefully when explicitly disabled with styles.zLayersEnabled: false', async () => {
    setAuditConfig(
      defineAuditConfig({
        name: 'test-app',
        styles: { zLayersEnabled: false }
      })
    );

    const auditor = new ZIndexAuditor();
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(0);
    expect(result.status).toBe('skipped');
  });

  it('fails with z-index-read-error and declared-only coverage when zLayersEnabled is true and no SCSS stylesheets exist', async () => {
    const emptyAppDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-no-scss-'));
    const prevRunId = process.env['AUDIT_COVERAGE_RUN_ID'];
    const prevRunMode = process.env['AUDIT_COVERAGE_RUN_MODE'];
    const runId = `test-zindex-${Date.now()}`;
    try {
      await fs.mkdir(path.join(emptyAppDir, 'src'), { recursive: true });
      await fs.writeFile(
        path.join(emptyAppDir, 'src', 'main.ts'),
        'export const x = 1;\n',
        'utf-8'
      );
      setAuditConfig(
        defineAuditConfig({
          name: 'test-app',
          paths: { srcRoots: ['src'] },
          styles: { zLayersEnabled: true }
        }),
        emptyAppDir
      );

      process.env['AUDIT_COVERAGE_RUN_ID'] = runId;
      process.env['AUDIT_COVERAGE_RUN_MODE'] = 'full';
      const auditor = new ZIndexAuditor({ projectRoot: emptyAppDir, roots: ['src'] });
      const result = await auditor.audit();
      expect(result.status).toBe('failed');
      expect(result.summary.errors).toBe(1);
      expect(result.findings.some((f) => f.ruleId === 'z-index-read-error')).toBe(true);

      const ledgerPath = path.join(
        emptyAppDir,
        'scratch',
        'audits',
        'coverage',
        'validate_z_index.json'
      );
      const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf-8')) as {
        skipped: boolean;
        scanned: string[];
      };
      expect(ledger.skipped).toBe(false);
      expect(ledger.scanned).toEqual([]);
    } finally {
      restoreCoverageEnv(prevRunId, prevRunMode);
      await fs.rm(emptyAppDir, { recursive: true, force: true });
    }
  });

  it('skips cleanly when styles.zLayersEnabled is false even if zLayersScssFile is configured', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-disabled-with-path-'));
    try {
      setAuditConfig(
        defineAuditConfig({
          name: 'test-app',
          paths: { srcRoots: ['src'] },
          styles: {
            zLayersEnabled: false,
            zLayersScssFile: 'src/styles/missing.scss'
          }
        }),
        appDir
      );

      const auditor = new ZIndexAuditor({ projectRoot: appDir, roots: ['src'] });
      const result = await auditor.audit();

      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('skipped');
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('fails with z-index-read-error mentioning missing configured zLayersScssFile without falling back to stylesRoots', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-missing-configured-scss-'));
    try {
      await fs.mkdir(path.join(appDir, 'src', 'styles'), { recursive: true });
      const fallbackScss = path.join(appDir, 'src', 'styles', '_base.scss');
      const scssEntries = Object.entries(Z_LAYERS)
        .map(([key, val]) => `  --z-${key.toLowerCase().replace(/_/g, '-')}: ${val};`)
        .join('\n');
      await fs.writeFile(fallbackScss, `:root {\n${scssEntries}\n}\n`, 'utf-8');

      const missingRel = 'src/styles/does-not-exist.scss';
      setAuditConfig(
        defineAuditConfig({
          name: 'test-app',
          paths: { srcRoots: ['src'], stylesRoots: ['src/styles'] },
          styles: {
            zLayersEnabled: true,
            zLayersScssFile: missingRel
          }
        }),
        appDir
      );

      const auditor = new ZIndexAuditor({ projectRoot: appDir, roots: ['src'] });
      const result = await auditor.audit();

      expect(result.status).toBe('failed');
      expect(result.summary.errors).toBe(1);
      const readErr = result.findings.find((f) => f.ruleId === 'z-index-read-error');
      expect(readErr).toBeDefined();
      expect(readErr?.message).toContain(missingRel);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it.each([
    {
      label: 'unparseable',
      fileContent: 'export const NOT_Z = 1;\n',
      expectMsg: 'Could not parse'
    },
    { label: 'missing', fileContent: null, expectMsg: 'was not found' }
  ])(
    'fails once with z-index-read-error, marks other 4 rules notApplicable, and skips fix writes when zLayersTsFile is $label',
    async ({ fileContent, expectMsg }) => {
      const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-invalid-ts-'));
      const prevRunId = process.env['AUDIT_COVERAGE_RUN_ID'];
      const prevRunMode = process.env['AUDIT_COVERAGE_RUN_MODE'];
      try {
        await fs.mkdir(path.join(appDir, 'src', 'styles'), { recursive: true });
        const baseScssPath = path.join(appDir, 'src', 'styles', '_base.scss');
        const originalScss = ':root {\n  --z-custom: 42;\n}\n';
        await fs.writeFile(baseScssPath, originalScss, 'utf-8');

        const tsRel = 'src/zLayers.ts';
        if (fileContent !== null) {
          await fs.writeFile(path.join(appDir, tsRel), fileContent, 'utf-8');
        }

        setAuditConfig(
          defineAuditConfig({
            name: 'test-app',
            paths: { srcRoots: ['src'], stylesRoots: ['src/styles'] },
            styles: {
              zLayersEnabled: true,
              zLayersScssFile: 'src/styles/_base.scss',
              zLayersTsFile: tsRel
            }
          }),
          appDir
        );

        process.env['AUDIT_COVERAGE_RUN_ID'] = `test-zindex-ts-${Date.now()}`;
        process.env['AUDIT_COVERAGE_RUN_MODE'] = 'full';
        const auditInstance = new ZIndexAuditor({ projectRoot: appDir, roots: ['src'] });
        const auditResult = await auditInstance.audit();
        expect(auditResult.status).toBe('failed');
        expect(auditResult.summary.errors).toBe(1);
        expect(auditResult.findings.filter((f) => f.ruleId === 'z-index-read-error')).toHaveLength(
          1
        );
        expect(auditResult.findings[0]?.message).toContain(tsRel);
        expect(auditResult.findings[0]?.message).toContain(expectMsg);

        const ledgerPath = path.join(
          appDir,
          'scratch',
          'audits',
          'coverage',
          'validate_z_index.json'
        );
        const ledger = JSON.parse(await fs.readFile(ledgerPath, 'utf-8')) as {
          skipped: boolean;
          ruleEvaluations: Record<string, number>;
          notApplicable: Record<string, string>;
        };
        expect(ledger.skipped).toBe(false);
        expect(ledger.ruleEvaluations['z-index-read-error']).toBe(1);
        for (const ruleId of [
          'z-index-missing-var',
          'z-index-mismatch',
          'z-index-hardcoded-literal',
          'z-index-isolated-constant'
        ]) {
          expect(ledger.notApplicable[ruleId]).toBeTruthy();
        }

        const fixInstance = new ZIndexAuditor({ projectRoot: appDir, roots: ['src'] });
        await fixInstance.fix();
        await expect(fs.readFile(baseScssPath, 'utf-8')).resolves.toBe(originalScss);
      } finally {
        restoreCoverageEnv(prevRunId, prevRunMode);
        await fs.rm(appDir, { recursive: true, force: true });
      }
    }
  );

  it('respects config.styles.zLayers precedence when zLayersTsFile is also configured but missing', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-inline-precedence-'));
    try {
      await fs.mkdir(path.join(appDir, 'src', 'styles'), { recursive: true });
      const baseScssPath = path.join(appDir, 'src', 'styles', '_base.scss');
      await fs.writeFile(baseScssPath, ':root {\n  --z-inline-layer: 123;\n}\n', 'utf-8');

      setAuditConfig(
        defineAuditConfig({
          name: 'test-app',
          paths: { srcRoots: ['src'], stylesRoots: ['src/styles'] },
          styles: {
            zLayersEnabled: true,
            zLayersScssFile: 'src/styles/_base.scss',
            zLayersTsFile: 'src/missing-z-layers.ts',
            zLayers: { INLINE_LAYER: 123 }
          }
        }),
        appDir
      );

      const auditor = new ZIndexAuditor({ projectRoot: appDir, roots: ['src'] });
      const result = await auditor.audit();
      expect(result.status).toBe('passed');
      expect(result.summary.errors).toBe(0);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });

  it('CANARY: detects hardcoded z-index on disk, auto-fixes with fix(), and gates when zLayersEnabled is false', async () => {
    const appDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zindex-real-canary-'));
    try {
      await fs.mkdir(path.join(appDir, 'src'), { recursive: true });
      const targetScss = path.join(appDir, 'src/_zlayers.scss');
      const scssEntries = Object.entries(Z_LAYERS)
        .map(([key, val]) => `  --z-${key.toLowerCase().replace(/_/g, '-')}: ${val};`)
        .join('\n');
      await fs.writeFile(targetScss, `:root {\n${scssEntries}\n}\n`, 'utf-8');
      const compVue = path.join(appDir, 'src/Modal.vue');
      await fs.writeFile(
        compVue,
        '<template><div class="modal">M</div></template>\n<style>\n.modal {\n  z-index: 1000;\n}\n</style>\n',
        'utf-8'
      );

      setAuditConfig(
        defineAuditConfig({
          name: 'zindex-canary',
          paths: { srcRoots: ['src'] },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { zLayersEnabled: true },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        }),
        appDir
      );

      const badAuditor = new ZIndexAuditor({
        scssPath: targetScss,
        projectRoot: appDir,
        roots: ['src']
      });
      const badResult = await badAuditor.audit();
      expect(badResult.status).toBe('failed');
      expect(badResult.findings.some((f) => f.ruleId === 'z-index-hardcoded-literal')).toBe(true);

      const fixAuditor = new ZIndexAuditor({
        scssPath: targetScss,
        projectRoot: appDir,
        roots: ['src']
      });
      await fixAuditor.fix();

      const fixedVue = await fs.readFile(compVue, 'utf-8');
      expect(fixedVue).toContain('var(--z-');

      const recheckAuditor = new ZIndexAuditor({
        scssPath: targetScss,
        projectRoot: appDir,
        roots: ['src']
      });
      const cleanResult = await recheckAuditor.audit();
      expect(cleanResult.status).toBe('passed');
      expect(cleanResult.summary.errors).toBe(0);

      resetAuditConfig();
      setAuditConfig(
        defineAuditConfig({
          name: 'zindex-canary-gated',
          paths: { srcRoots: ['src'] },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          packageDistribution: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        }),
        appDir
      );
      const gatedAuditor = new ZIndexAuditor({
        projectRoot: appDir,
        roots: ['src']
      });
      const gatedResult = await gatedAuditor.audit();
      expect(gatedResult.summary.errors).toBe(0);
      expect(['passed', 'skipped']).toContain(gatedResult.status);
    } finally {
      await fs.rm(appDir, { recursive: true, force: true });
    }
  });
});
