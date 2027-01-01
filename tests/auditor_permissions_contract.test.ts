/**
 * tests/auditor_permissions_contract.test.ts
 *
 * Validates that sub-auditors and tools declare their required Node.js 26 permissions,
 * and that package script requirements dynamically assemble canonical CLI commands
 * with the exact required permissions (e.g. --allow-addons, --allow-child-process).
 */

import { describe, it, expect } from 'vite-plus/test';

import { buildTaskCliArguments, getPermissionsForTask } from '../src/cli/auditTaskFactory.ts';
import { BaseAuditor, createRuleCapabilities } from '../src/core/auditorBase.ts';
import { CORE_PACKAGE_SCRIPT_REQUIREMENTS } from '../src/core/packageScriptRegistry.ts';
import { SIGKILL_ESCALATION_DELAY_MS } from '../src/core/streamingRunner.ts';

describe('Auditor Permissions Contract & Dynamic Script Assembly', () => {
  it('allows sub-auditors to declare requiredPermissions in constructor options', () => {
    class MockAddonAuditor extends BaseAuditor<'mock-rule'> {
      constructor() {
        super({
          id: 'mock_addon_auditor',
          name: 'Mock Addon Auditor',
          description: 'Auditor needing native addon permissions',
          family: 'architecture',
          packageName: 'Mock',
          icon: '🧩',
          configKey: 'paths',
          defaultConfig: {},
          criticalConfig: {},
          usesThirdPartyTool: false,
          ruleFixers: {},
          coverage: { include: ['src/**'] },
          remediationPhase: 'setup',
          requiredPermissions: ['--allow-addons', '--allow-child-process'],
          ruleCapabilities: createRuleCapabilities(['mock-rule'], {
            speed: 'light',
            phase: 'normal',
            md: false,
            ast: false,
            changedOnly: false,
            critical: false
          }),
          ruleIds: ['mock-rule'],
          ruleDescriptions: { 'mock-rule': 'Rule needing addon' },
          ruleRemediations: { 'mock-rule': 'Remediacion' }
        });
      }
      public override async runAudit() {}
    }

    const inst = new MockAddonAuditor();
    expect(inst.requiredPermissions).toEqual(['--allow-addons', '--allow-child-process']);
  });

  it('declares permissions on package script requirements that load native addons', () => {
    const dupesReq = CORE_PACKAGE_SCRIPT_REQUIREMENTS.find((r) => r.name === 'auditor:dupes');
    expect(dupesReq).toBeDefined();
    expect(dupesReq?.permissions).toContain('--allow-addons');
  });

  it('declares --allow-addons and --allow-worker on fallow mutation script requirements', () => {
    for (const name of [
      'auditor:mutation',
      'auditor:fallow:mutation',
      'auditor:fallow:mutation:tasks'
    ]) {
      const req = CORE_PACKAGE_SCRIPT_REQUIREMENTS.find((r) => r.name === name);
      expect(req, `${name} should be registered`).toBeDefined();
      expect(req?.permissions).toContain('--allow-addons');
      expect(req?.permissions).toContain('--allow-worker');
    }
  });

  it('throws an Auditor Contract Violation when requiredPermissions is omitted', () => {
    expect(() => {
      new (class extends BaseAuditor<'mock-rule'> {
        constructor() {
          super({
            id: 'mock_missing_perms',
            name: 'Mock',
            description: 'Mock',
            family: 'architecture',
            packageName: 'Mock',
            icon: '🧩',
            configKey: 'paths',
            defaultConfig: {},
            criticalConfig: {},
            usesThirdPartyTool: false,
            remediationPhase: 'setup',
            ruleCapabilities: createRuleCapabilities(['mock-rule'], {
              speed: 'light',
              phase: 'normal',
              md: false,
              ast: false,
              changedOnly: false,
              critical: false
            }),
            ruleIds: ['mock-rule'],
            ruleDescriptions: { 'mock-rule': 'Rule' },
            ruleRemediations: { 'mock-rule': 'Remediacion' }
          } as never);
        }
        public override async runAudit() {}
      })();
    }).toThrowError(/requiredPermissions/i);
  });

  it('narrows spawn-time --allow-fs-write=* for read-only non-fix tasks when not declared', () => {
    const readOnlyPerms = getPermissionsForTask('validate_oxlint.ts', {
      isFixMode: false,
      requiredPermissions: ['--allow-child-process']
    });
    expect(readOnlyPerms).not.toContain('--allow-fs-write=*');

    const fixPerms = getPermissionsForTask('validate_oxlint.ts', {
      isFixMode: true,
      requiredPermissions: ['--allow-child-process']
    });
    expect(fixPerms).toContain('--allow-fs-write=*');

    const explicitWritePerms = getPermissionsForTask('validate_oxlint.ts', {
      isFixMode: false,
      requiredPermissions: ['--allow-fs-write=*']
    });
    expect(explicitWritePerms).toContain('--allow-fs-write=*');
  });

  it('CANARY: buildTaskCliArguments injects staggered --process-timeout when timeoutMs > 0 and omits it at 0', () => {
    const withTimeout = buildTaskCliArguments({
      filename: 'validate_oxlint',
      fullPath: 'src/suites/architecture/validate_oxlint.ts',
      id: 'validate_oxlint',
      isBuiltin: true,
      options: { fixOnly: false },
      timeoutMs: 10_000,
      requiredPermissions: ['--allow-child-process']
    });
    const expectedSeconds = Math.ceil((10_000 + SIGKILL_ESCALATION_DELAY_MS) / 1000) + 1;
    expect(withTimeout).toContain(`--process-timeout=${expectedSeconds}`);
    expect(withTimeout).not.toContain('--allow-fs-write=*');

    const withoutTimeout = buildTaskCliArguments({
      filename: 'validate_oxlint',
      fullPath: 'src/suites/architecture/validate_oxlint.ts',
      id: 'validate_oxlint',
      isBuiltin: true,
      options: { fixOnly: true },
      timeoutMs: 0
    });
    expect(withoutTimeout.some((arg) => arg.startsWith('--process-timeout='))).toBe(false);
    expect(withoutTimeout).toContain('--allow-fs-write=*');
  });
});
