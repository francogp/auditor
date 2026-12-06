/**
 * tests/oxlint_dynamic_overrides_canary.test.ts
 *
 * Real `vp lint -f json` canaries verifying DYNAMIC_TEST_OFF_RULES,
 * DYNAMIC_SCRIPT_OFF_RULES, and DYNAMIC_DEMO_OFF_RULES projected into
 * a real sandbox `vite.config.ts` via `syncViteConfigWithAuditConfig()`.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { defineAuditConfig, resetAuditConfig, setAuditConfig } from '../src/core/auditConfig.ts';
import {
  CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES,
  CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES,
  CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES
} from '../src/core/auditConfigDefaults.ts';
import { syncViteConfigWithAuditConfig } from '../src/core/vitePlusConfigSync.ts';
import { runRealVpLintJson } from './helpers/vpLintTestHelper.ts';

describe('Dynamic Lint Overrides Real vp lint Canaries', () => {
  let tmpDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oxlint-dyn-overrides-'));
    fs.symlinkSync(
      path.join(process.cwd(), 'node_modules'),
      path.join(tmpDir, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'dyn-overrides-canary', version: '1.0.0', type: 'module' }),
      'utf-8'
    );
    fs.writeFileSync(
      path.join(tmpDir, 'tsconfig.json'),
      JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'NodeNext' } }),
      'utf-8'
    );
    fs.mkdirSync(path.join(tmpDir, '.auditor'), { recursive: true });
    setAuditConfig(
      defineAuditConfig({
        name: 'dyn-overrides-canary',
        paths: {
          srcRoots: ['src'],
          testRoots: ['tests'],
          scriptsRoots: ['scripts'],
          demoRoots: ['demos']
        }
      }),
      tmpDir
    );
    fs.writeFileSync(path.join(tmpDir, 'vite.config.ts'), 'export default {};\n', 'utf-8');
    syncViteConfigWithAuditConfig(tmpDir);
    const viteCfgPath = path.join(tmpDir, 'vite.config.ts');
    const viteCfgContent = fs.readFileSync(viteCfgPath, 'utf-8');
    if (!viteCfgContent.includes('@francogp/auditor/domain-type-plugin')) {
      throw new Error(
        'Expected syncViteConfigWithAuditConfig to inject @francogp/auditor/domain-type-plugin'
      );
    }
    const absPluginPath = path
      .resolve(process.cwd(), 'dist/core/domainTypeOxlintPlugin.js')
      .replaceAll('\\', '/');
    fs.writeFileSync(
      viteCfgPath,
      viteCfgContent.replaceAll('@francogp/auditor/domain-type-plugin', absPluginPath),
      'utf-8'
    );
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('CANARY: syncViteConfigWithAuditConfig projects test/script/demo overrides verified by real vp lint', () => {
    const testsSubDir = path.join(tmpDir, 'tests');
    const scriptsSubDir = path.join(tmpDir, 'scripts');
    const demosSubDir = path.join(tmpDir, 'demos');
    const prodSubDir = path.join(tmpDir, 'src');
    fs.mkdirSync(testsSubDir, { recursive: true });
    fs.mkdirSync(scriptsSubDir, { recursive: true });
    fs.mkdirSync(demosSubDir, { recursive: true });
    fs.mkdirSync(prodSubDir, { recursive: true });

    const testSnippet = [
      'export const TEST_TAGS = ["alpha", "beta"];',
      'export function unannotatedHelper(n: number) {',
      '  return n + 1;',
      '}',
      ''
    ].join('\n');
    const testFile = path.join(testsSubDir, 'sample.ts');
    const prodTestFile = path.join(prodSubDir, 'prod_sample.ts');
    fs.writeFileSync(testFile, testSnippet, 'utf-8');
    fs.writeFileSync(prodTestFile, testSnippet, 'utf-8');

    const testCodes = runRealVpLintJson([testFile], { cwd: tmpDir });
    expect(testCodes.has('typescript(explicit-function-return-type)')).toBe(false);
    expect(testCodes.has('@francogp/domain-type(no-broad-string-array)')).toBe(false);

    const prodTestCodes = runRealVpLintJson([prodTestFile], { cwd: tmpDir });
    expect(prodTestCodes.has('typescript(explicit-function-return-type)')).toBe(true);
    expect(prodTestCodes.has('@francogp/domain-type(no-broad-string-array)')).toBe(true);

    const scriptSnippet = [
      'export function runScript() {',
      '  const authToken = Math.random().toString(36);',
      '  return { argv: process.argv, authToken };',
      '}',
      ''
    ].join('\n');
    const scriptFile = path.join(scriptsSubDir, 'cli_helper.ts');
    const prodScriptFile = path.join(prodSubDir, 'prod_cli.ts');
    fs.writeFileSync(scriptFile, scriptSnippet, 'utf-8');
    fs.writeFileSync(prodScriptFile, scriptSnippet, 'utf-8');

    const scriptCodes = runRealVpLintJson([scriptFile], { cwd: tmpDir });
    expect(scriptCodes.has('typescript(explicit-function-return-type)')).toBe(false);
    expect(scriptCodes.has('@francogp/domain-type(no-direct-process-argv)')).toBe(false);
    expect(scriptCodes.has('@francogp/domain-type(no-insecure-random)')).toBe(false);

    const prodScriptCodes = runRealVpLintJson([prodScriptFile], { cwd: tmpDir });
    expect(prodScriptCodes.has('typescript(explicit-function-return-type)')).toBe(true);
    expect(prodScriptCodes.has('@francogp/domain-type(no-direct-process-argv)')).toBe(true);
    expect(prodScriptCodes.has('@francogp/domain-type(no-insecure-random)')).toBe(true);

    const demoSnippet = [
      'export function makeDemo() {',
      '  const authToken = Math.random().toString(36);',
      '  const demoMap: Record<string, string> = { authToken };',
      '  return demoMap;',
      '}',
      ''
    ].join('\n');
    const demoFile = path.join(demosSubDir, 'showcase.ts');
    const prodDemoFile = path.join(prodSubDir, 'prod_demo.ts');
    fs.writeFileSync(demoFile, demoSnippet, 'utf-8');
    fs.writeFileSync(prodDemoFile, demoSnippet, 'utf-8');

    const demoCodes = runRealVpLintJson([demoFile], { cwd: tmpDir });
    expect(demoCodes.has('typescript(explicit-function-return-type)')).toBe(false);
    expect(demoCodes.has('@francogp/domain-type(no-insecure-random)')).toBe(false);
    expect(demoCodes.has('@francogp/domain-type(no-record-string-key)')).toBe(false);

    const prodDemoCodes = runRealVpLintJson([prodDemoFile], { cwd: tmpDir });
    expect(prodDemoCodes.has('typescript(explicit-function-return-type)')).toBe(true);
    expect(prodDemoCodes.has('@francogp/domain-type(no-insecure-random)')).toBe(true);
    expect(prodDemoCodes.has('@francogp/domain-type(no-record-string-key)')).toBe(true);

    expect(Object.values(CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES).every((v) => v === 'off')).toBe(
      true
    );
    expect(Object.values(CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES).every((v) => v === 'off')).toBe(
      true
    );
    expect(Object.values(CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES).every((v) => v === 'off')).toBe(
      true
    );
  });
});
