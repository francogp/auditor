/**
 * tests/all_suites_gating_canary.test.ts
 *
 * Dynamic canary across ALL discovered auditor suites verifying that every
 * suite with a `configKey` respects `enabled: false` gating cleanly with 0 errors.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import { discoverAuditors } from '../src/cli/auditScanner.ts';
import { defineAuditConfig, resetAuditConfig, setAuditConfig } from '../src/core/auditConfig.ts';
import { BaseAuditor } from '../src/core/auditorBase.ts';
import { evaluateSuiteStatus } from '../src/core/suiteGating.ts';

function setNestedConfigKey(
  target: Record<string, unknown>,
  dottedKey: string,
  value: unknown
): void {
  const parts = dottedKey.split('.');
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i]!;
    const next = cur[key];
    if (typeof next !== 'object' || next === null) {
      cur[key] = {};
    }
    cur = cur[key] as Record<string, unknown>;
  }
  const leaf = parts[parts.length - 1];
  if (leaf) {
    cur[leaf] = value;
  }
}

describe('All Suites Gating Canary (discoverAuditors)', () => {
  let tempDir: string;

  beforeEach(async () => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'all-suites-gating-'));
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'gating-canary', version: '1.0.0' }),
      'utf-8'
    );
    await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tempDir, 'src/sample.ts'), 'export const x = 1;\n', 'utf-8');
  });

  afterEach(async () => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('CANARY: discovers all suites and verifies enabled=false gating for every suite with configKey', async () => {
    const tasks = await discoverAuditors();
    expect(tasks.length).toBeGreaterThanOrEqual(50);

    const gatedTasks = tasks.filter(
      (t) =>
        typeof t.configKey === 'string' &&
        (t.configKey.endsWith('.enabled') || t.configKey.endsWith('Enabled')) &&
        t.id !== 'validate_audit_config'
    );
    expect(gatedTasks.length).toBeGreaterThan(20);

    for (const task of gatedTasks) {
      const override: Record<string, unknown> = {
        name: 'gating-canary',
        persistence: { engine: 'none' }
      };
      setNestedConfigKey(override, task.configKey!, false);
      const builtConfig = defineAuditConfig(override as Parameters<typeof defineAuditConfig>[0]);
      setAuditConfig(builtConfig, tempDir);
      expect(
        evaluateSuiteStatus(task.id, builtConfig, task.configKey).enabled,
        `Expected evaluateSuiteStatus(${task.id}, ${task.configKey}=false) to be disabled`
      ).toBe(false);

      const mod = (await import(pathToFileURL(task.scriptPath).href)) as Record<string, unknown>;
      const AuditorClass = Object.values(mod).find(
        (exp): exp is new (opts?: { projectRoot?: string }) => BaseAuditor =>
          typeof exp === 'function' && exp.prototype instanceof BaseAuditor
      );
      expect(AuditorClass, `Missing BaseAuditor export for ${task.id}`).toBeDefined();

      const instance = new AuditorClass!({ projectRoot: tempDir });
      const result = await instance.audit();
      expect(
        result.summary.errors,
        `Expected 0 errors when ${task.id} (${task.configKey}=false) is gated`
      ).toBe(0);
      expect(result.status, `Expected status 'skipped' for gated ${task.id}`).toBe('skipped');
    }
  });
});
