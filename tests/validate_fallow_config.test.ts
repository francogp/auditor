/**
 * packages/auditor/tests/validate_fallow_config.test.ts
 *
 * Dedicated unit test suite for ValidateFallowConfigAuditor:
 * - Missing config (fallow-config-missing)
 * - JSON syntax error (fallow-config-syntax)
 * - Banned entry globs (fallow-banned-entry-glob)
 * - Stale file in ignoreExports (fallow-stale-file)
 * - Empty export list (fallow-empty-export-list)
 * - Duplicate entries (fallow-duplicate-entry)
 * - Stale export not in file (fallow-stale-export)
 * - Clean execution verification (0 errors, passed status)
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  defineAuditConfig,
  loadAuditConfig,
  resetAuditConfig,
  setAuditConfig
} from '../src/core/auditConfig.ts';
import {
  FALLOW_LEGACY_V3_RULE_EXPANSIONS,
  FALLOW_LEGACY_V3_RULE_RENAMES,
  ValidateFallowConfigAuditor,
  FALLOW_CONFIG_RULES,
  FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS,
  isSymbolExportedInContent,
  pruneRedundantFallowConfigDiagnostic,
  validateFallowWorkspaceDiagnostics,
  validateUndeclaredFallowEntries,
  projectFallowConfigFromAuditConfig
} from '../src/suites/architecture/validate_fallow_config.ts';

describe('ValidateFallowConfigAuditor', () => {
  const scratchDir = path.resolve(
    process.cwd(),
    'scratch/test_fallow_config_' + crypto.randomUUID()
  );

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    fs.mkdirSync(scratchDir, { recursive: true });
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    if (fs.existsSync(scratchDir)) {
      fs.rmSync(scratchDir, { recursive: true, force: true });
    }
  });

  describe('Metadata & Rules', () => {
    it('declares all expected canonical rules', () => {
      expect(FALLOW_CONFIG_RULES).toContain('fallow-config-missing');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-config-syntax');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-banned-entry-glob');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-stale-file');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-stale-export');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-empty-export-list');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-duplicate-entry');
      expect(FALLOW_CONFIG_RULES).toContain('fallow-config-workspace-diagnostic');
    });

    it('initializes with correct id and family', () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      expect(auditor.id).toBe('validate_fallow_config');
      expect(auditor.family).toBe('architecture');
    });
  });

  describe('Symbol Export Helper', () => {
    it('detects named and default exports', () => {
      const code = `
        export const MY_CONST = 10;
        export function computeTotal() { return 1; }
        export default class Engine {}
      `;
      expect(isSymbolExportedInContent(code, 'MY_CONST')).toBe(true);
      expect(isSymbolExportedInContent(code, 'computeTotal')).toBe(true);
      expect(isSymbolExportedInContent(code, 'default')).toBe(true);
      expect(isSymbolExportedInContent(code, 'nonExistent')).toBe(false);
    });
  });

  describe('Violation Detection', () => {
    it('flags fallow-config-missing when .fallowrc.json does not exist', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      expect(result.summary.errors).toBeGreaterThan(0);
      const violation = result.findings.find((f) => f.ruleId === 'fallow-config-missing');
      expect(violation).toBeDefined();
    });

    it('flags fallow-config-syntax when .fallowrc.json has invalid JSON', async () => {
      fs.writeFileSync(
        path.join(scratchDir, '.fallowrc.json'),
        '{ "entry": [invalid, ] }',
        'utf-8'
      );
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      const violation = result.findings.find((f) => f.ruleId === 'fallow-config-syntax');
      expect(violation).toBeDefined();
    });

    it('flags fallow-banned-entry-glob when banned glob pattern is used in entry', async () => {
      const config = {
        entry: ['src/components/**/*.vue']
      };
      fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      const violation = result.findings.find((f) => f.ruleId === 'fallow-banned-entry-glob');
      expect(violation).toBeDefined();
    });

    it('flags fallow-stale-file when ignored file does not exist on disk', async () => {
      const config = {
        ignoreExports: [{ file: 'src/logic/non_existent.ts', exports: ['foo'] }]
      };
      fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      const violation = result.findings.find((f) => f.ruleId === 'fallow-stale-file');
      expect(violation).toBeDefined();
    });

    it('flags fallow-empty-export-list when exports array is empty', async () => {
      const config = {
        ignoreExports: [{ file: 'src/logic/existing.ts', exports: [] }]
      };
      fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      const violation = result.findings.find((f) => f.ruleId === 'fallow-empty-export-list');
      expect(violation).toBeDefined();
    });

    it('flags fallow-duplicate-entry when files or exports are duplicated', async () => {
      const targetFile = path.join(scratchDir, 'src/logic/math.ts');
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, 'export const PI = 3.14;\n', 'utf-8');

      const config = {
        ignoreExports: [
          { file: 'src/logic/math.ts', exports: ['PI', 'PI'] },
          { file: 'src/logic/math.ts', exports: ['PI'] }
        ]
      };
      fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      const dupes = result.findings.filter((f) => f.ruleId === 'fallow-duplicate-entry');
      expect(dupes.length).toBeGreaterThan(0);
    });

    it('flags fallow-stale-export when symbol is not exported in file', async () => {
      const targetFile = path.join(scratchDir, 'src/logic/data.ts');
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(targetFile, 'export const VALID = 1;\n', 'utf-8');

      const config = {
        ignoreExports: [{ file: 'src/logic/data.ts', exports: ['GHOST_EXPORT'] }]
      };
      fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      const violation = result.findings.find((f) => f.ruleId === 'fallow-stale-export');
      expect(violation).toBeDefined();
    });

    it('flags fallow-config-workspace-diagnostic when actionable workspace diagnostic is reported', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const diagnostics = [
        {
          path: 'packages/core',
          kind: 'undeclared-workspace',
          message: 'Workspace packages/core is not declared in package.json'
        },
        { path: '.', kind: 'boundaries-not-configured', message: 'Ignored informational notice' }
      ];
      validateFallowWorkspaceDiagnostics(diagnostics, auditor);
      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.ruleId).toBe('fallow-config-workspace-diagnostic');
      expect(result.findings[0]?.message).toContain('undeclared-workspace');
    });

    it('validates mutation.runnerConfig as a non-empty relative path string and rejects objects', async () => {
      fs.writeFileSync(
        path.join(scratchDir, '.fallowrc.json'),
        JSON.stringify({ mutation: { runnerConfig: {} } }),
        'utf-8'
      );
      const badAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const badResult = await badAuditor.audit();
      expect(badResult.findings.some((f) => f.ruleId === 'fallow-config-syntax')).toBe(true);

      fs.writeFileSync(
        path.join(scratchDir, '.fallowrc.json'),
        JSON.stringify({
          mutation: { runnerConfig: 'vitest.unit.config.ts' },
          health: { maxCrap: 0, cyclomaticPolicy: 'literal-membership' },
          markupExtensions: ['.astro', '.mdx']
        }),
        'utf-8'
      );
      const goodAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const goodResult = await goodAuditor.audit();
      expect(goodResult.findings.filter((f) => f.ruleId === 'fallow-config-syntax')).toHaveLength(
        0
      );
    });
  });

  describe('Clean Execution', () => {
    it('passes with zero errors on a valid, synchronized configuration', async () => {
      const mainFile = path.join(scratchDir, 'src/main.ts');
      const targetFile = path.join(scratchDir, 'src/logic/calc.ts');
      fs.mkdirSync(path.dirname(targetFile), { recursive: true });
      fs.writeFileSync(mainFile, 'export const app = 1;\n', 'utf-8');
      fs.writeFileSync(
        targetFile,
        'export const ADD = (a: number, b: number) => a + b;\n',
        'utf-8'
      );

      const config = {
        entry: ['src/main.ts'],
        ignoreExports: [{ file: 'src/logic/calc.ts', exports: ['ADD'] }]
      };
      fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');

      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.audit();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('skips fallow binary execution during workspace diagnostics when FALLOW_SKIP_BINARY_VERIFY is active', async () => {
      process.env.FALLOW_SKIP_BINARY_VERIFY = '1';
      try {
        const config = {
          entry: ['src/main.ts']
        };
        fs.writeFileSync(path.join(scratchDir, '.fallowrc.json'), JSON.stringify(config), 'utf-8');

        const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
        const result = await auditor.audit();
        expect(result.findings.some((f) => f.ruleId === 'fallow-config-workspace-diagnostic')).toBe(
          false
        );
      } finally {
        delete process.env.FALLOW_SKIP_BINARY_VERIFY;
      }
    });
  });

  describe('Auto-Fix Verification', () => {
    it('scaffolds canonical .fallowrc.json when missing and fix: true is set', async () => {
      const entryFile = path.join(scratchDir, 'src/index.ts');
      fs.mkdirSync(path.dirname(entryFile), { recursive: true });
      fs.writeFileSync(entryFile, 'export const ok = true;\n', 'utf-8');
      const configPath = path.join(scratchDir, '.fallowrc.json');
      expect(fs.existsSync(configPath)).toBe(false);

      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const result = await auditor.fix();

      expect(fs.existsSync(configPath)).toBe(true);
      expect(result.findings).toStrictEqual([]);
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');

      const createdContent = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      expect(createdContent.entry).toContain('src/index.ts');
      expect(createdContent.ignorePatterns).toContain('dist/**');
      expect(createdContent.typeAware).toBeUndefined();
      expect(createdContent.duplication?.near).toBe(false);
      expect(createdContent.duplication?.mode).toBe('exact');
      expect(createdContent.duplicates).toBeUndefined();
    });

    it('auto-prunes redundant entry, ignoreDependencies, and ignorePatterns diagnostics when fix: true is active', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(auditor, 'currentFixActive', true);
      const config = {
        entry: ['src/index.ts', '.auditor/audit.config.ts'],
        ignoreDependencies: ['fallow', 'knip'],
        ignorePatterns: ['dist/**', 'tests/**']
      };
      const diagnostics = [
        {
          path: '.',
          kind: 'entry-pattern-redundant',
          pattern: 'src/index.ts',
          message: 'redundant entry'
        },
        {
          path: '.',
          kind: 'ignore-dependencies-entry-redundant',
          pattern: 'fallow',
          message: 'redundant dep'
        },
        {
          path: '.',
          kind: 'ignore-patterns-entry-redundant',
          pattern: 'dist/**',
          message: 'redundant pattern'
        }
      ];
      const modified = validateFallowWorkspaceDiagnostics(diagnostics, auditor, config);
      const result = await auditor.finishAudit();
      expect(modified).toBe(true);
      expect(result.findings).toHaveLength(0);
      expect(config.entry).toEqual(['.auditor/audit.config.ts']);
      expect(config.ignoreDependencies).toEqual(['knip']);
      expect(config.ignorePatterns).toEqual(['tests/**']);
    });

    it('flags fallow-undeclared-config-entry when .fallowrc.json contains undeclared entries', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const config = {
        entry: ['.auditor/audit.config.ts'],
        ignorePatterns: ['unauthorized-glob/**'],
        ignoreDependencies: ['unauthorized-dep']
      };
      validateUndeclaredFallowEntries(config, auditor);
      const result = await auditor.finishAudit();
      const violations = result.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry'
      );
      expect(violations).toHaveLength(2);
      expect(violations[0]?.message).toContain('unauthorized-glob/**');
      expect(violations[1]?.message).toContain('unauthorized-dep');
    });

    it('passes cleanly when .fallowrc.json omits the rules block entirely', async () => {
      const satelliteConfig: Record<string, unknown> = {
        entry: ['src/index.ts']
      };
      const checkAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      expect(validateUndeclaredFallowEntries(satelliteConfig, checkAuditor)).toBe(false);
      const checkResult = await checkAuditor.finishAudit();
      expect(checkResult.findings).toHaveLength(0);
    });

    it('flags fallow-undeclared-config-entry when .fallowrc.json contains unapproved subconfigurations in duplication or health', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const config = {
        entry: ['.auditor/audit.config.ts'],
        duplication: {
          near: false,
          mode: 'exact',
          minLines: 20,
          minTokens: 120
        },
        health: {
          maxCrap: 500
        }
      };

      validateUndeclaredFallowEntries(config, auditor);
      const result = await auditor.finishAudit();
      const violations = result.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry'
      );

      // Expecting violations for minLines, minTokens and maxCrap
      expect(violations.length).toBeGreaterThanOrEqual(3);
      expect(violations.some((v) => v.message.includes('duplication.minLines'))).toBe(true);
      expect(violations.some((v) => v.message.includes('duplication.minTokens'))).toBe(true);
      expect(violations.some((v) => v.message.includes('health.maxCrap'))).toBe(true);
    });

    it('flags legacy Fallow v3 duplicates key and mild/semantic modes in phase=setup', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const config = {
        entry: ['.auditor/audit.config.ts'],
        duplicates: {
          near: false,
          mode: 'mild'
        },
        duplication: {
          near: false,
          mode: 'mild'
        },
        health: {
          maxCrap: 0
        }
      };

      validateUndeclaredFallowEntries(config, auditor);
      const semanticConfig = {
        entry: ['.auditor/audit.config.ts'],
        duplication: {
          near: false,
          mode: 'semantic'
        },
        health: {
          maxCrap: 0
        }
      };
      validateUndeclaredFallowEntries(semanticConfig, auditor);
      const result = await auditor.finishAudit();
      const violations = result.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry'
      );
      expect(violations.some((v) => v.message.includes("Legacy Fallow v3 key 'duplicates'"))).toBe(
        true
      );
      expect(
        violations.some((v) => v.message.includes("Legacy Fallow v3 duplication.mode 'mild'"))
      ).toBe(true);
      expect(
        violations.some((v) => v.message.includes("Legacy Fallow v3 duplication.mode 'semantic'"))
      ).toBe(true);
    });

    it('flags legacy fallow.duplicates.mode in .auditor/audit.config.ts as fixable: false even during fix()', async () => {
      for (const legacyMode of ['mild', 'semantic'] as const) {
        const expectedMode = legacyMode === 'mild' ? 'exact' : 'loose';
        const baseConfig = defineAuditConfig({
          name: `fallow-v3-${legacyMode}`,
          fallow: {
            enabled: true,
            duplicates: {
              enabled: true,
              nearMiss: false,
              mode: 'exact'
            }
          }
        });
        Reflect.set(
          (baseConfig as Record<string, Record<string, Record<string, unknown>>>).fallow!
            .duplicates!,
          'mode',
          legacyMode
        );
        setAuditConfig(baseConfig, scratchDir);
        const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
        Reflect.set(auditor, 'currentFixActive', true);
        const fallowCfg: Record<string, unknown> = { duplicates: { mode: legacyMode } };
        validateUndeclaredFallowEntries(fallowCfg, auditor);
        expect(fallowCfg.duplication).toBeUndefined();
        expect(fallowCfg.duplicates).toBeDefined();
        const result = await auditor.finishAudit();
        const match = result.findings.find(
          (f) =>
            f.file === '.auditor/audit.config.ts' &&
            f.context === 'fallow.duplicates.mode' &&
            f.message.includes(`'${legacyMode}'`) &&
            f.message.includes(`'${expectedMode}'`)
        );
        expect(match).toBeDefined();
        expect(match?.fixable).toBe(false);
        expect(match?.severity).toBe('error');
      }
      resetAuditConfig();
    });

    it('auto-synchronizes duplication and health subconfigurations and removes legacy duplicates when fix: true is active', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(auditor, 'currentFixActive', true);

      const config: Record<string, unknown> & {
        duplicates?: { near?: boolean; mode?: string; minLines?: number };
        duplication?: { near?: boolean; mode?: string; minLines?: number };
        health: { maxCrap?: number };
      } = {
        $schema: 'https://fallow.tools/schema/config.json',
        duplicates: {
          near: false,
          mode: 'lenient',
          minLines: 20
        },
        health: {
          maxCrap: 500
        }
      };

      const modified = validateUndeclaredFallowEntries(config, auditor);
      expect(modified).toBe(true);
      // Migrated to v4: duplicates deleted, duplication set to exact defaults
      expect(config.duplicates).toBeUndefined();
      expect(config.duplication?.mode).toBe('exact');
      expect(config.duplication?.minLines).toBeUndefined();
      expect(config.health.maxCrap).toBe(0);
    });

    it('flags and automatically deletes prohibited typeAware from .fallowrc.json when fix: true is active', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(auditor, 'currentFixActive', true);

      const config: Record<string, unknown> = {
        $schema: 'https://fallow.tools/schema/config.json',
        entry: ['.auditor/audit.config.ts'],
        typeAware: {
          enabled: true
        }
      };

      const modified = validateUndeclaredFallowEntries(config, auditor);
      expect(modified).toBe(true);
      expect(config.typeAware).toBeUndefined();
    });
  });

  describe('Fallow Doctor Integration (Full Mode)', () => {
    const prevSpeed = process.env.AUDITOR_SPEED;
    afterEach(() => {
      if (prevSpeed !== undefined) {
        process.env.AUDITOR_SPEED = prevSpeed;
      } else {
        delete process.env.AUDITOR_SPEED;
      }
    });

    it('marks fallow-config-doctor as not applicable when speed is light', async () => {
      process.env.AUDITOR_SPEED = 'light';
      const configPath = path.join(scratchDir, '.fallowrc.json');
      fs.writeFileSync(
        configPath,
        JSON.stringify({
          $schema: 'https://fallow.tools/schema/config.json',
          entry: ['src/index.ts']
        }),
        'utf-8'
      );

      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      await auditor.runAudit();

      const recorder = auditor.getCoverageRecorder() as unknown as {
        notApplicable: Map<string, string>;
      };
      expect(recorder.notApplicable.has('fallow-config-doctor')).toBe(true);
      expect(recorder.notApplicable.get('fallow-config-doctor')).toContain('full');
    });

    it('evaluates fallow-config-doctor when speed is full', async () => {
      process.env.AUDITOR_SPEED = 'full';
      const configPath = path.join(scratchDir, '.fallowrc.json');
      fs.writeFileSync(
        configPath,
        JSON.stringify({
          $schema: 'https://fallow.tools/schema/config.json',
          entry: ['src/index.ts']
        }),
        'utf-8'
      );

      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      await auditor.runAudit();

      const evaluations = auditor.getCoverageRecorder().getEvaluations('fallow-config-doctor');
      expect(evaluations).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Fallow 3.42 Architecture & Mutation SSoT Projection & Auto-Fix Canaries', () => {
    it('canary: projects architecture and mutation from auditConfig deterministically without minimumVersion', () => {
      const mockAuditConfig = {
        fallow: {
          enabled: true,
          duplicates: { nearMiss: false, mode: 'exact' },
          health: { maxCrap: 0 },
          architecture: {
            enabled: true,
            sharedState: true
          },
          mutation: {
            enabled: true,
            runner: 'vitest',
            runnerConfig: 'vitest.unit.config.ts',
            mutantsPerLine: 2,
            functionScope: 'exported-only',
            typecheck: 'off',
            operators: ['binary_operator', 'equality_operator']
          }
        }
      } as unknown as Parameters<typeof projectFallowConfigFromAuditConfig>[0];

      const projected = projectFallowConfigFromAuditConfig(mockAuditConfig);
      expect(projected.minimumVersion).toBeUndefined();
      expect(projected.architecture).toBeUndefined();
      expect(projected.mutation).toEqual({
        runner: 'vitest',
        runnerConfig: 'vitest.unit.config.ts',
        mutantsPerLine: 2,
        functionScope: 'exported-only',
        typecheck: 'off',
        operators: ['binary_operator', 'equality_operator']
      });
    });

    it('canary: flags undeclared architecture, mutation, and minimumVersion entries and auto-fixes them', async () => {
      const auditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const badConfig: Record<string, unknown> = {
        $schema: 'https://fallow.tools/schema/config.json',
        entry: ['src/index.ts'],
        minimumVersion: '3.40.0',
        architecture: {
          sharedState: false,
          unapprovedKey: 'prohibited'
        },
        mutation: {
          runner: 'custom-runner',
          unapprovedSetting: true
        }
      };

      // Diagnostic detection pass (fix inactive)
      validateUndeclaredFallowEntries(badConfig, auditor);
      const auditResult = await auditor.finishAudit();
      const violations = auditResult.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry'
      );
      expect(violations.length).toBeGreaterThan(0);
      expect(violations.some((v) => v.message.includes('architecture'))).toBe(true);
      expect(violations.some((v) => v.message.includes('mutation'))).toBe(true);

      // Auto-fix pass (fix active)
      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(fixAuditor, 'currentFixActive', true);

      const modified = validateUndeclaredFallowEntries(badConfig, fixAuditor);
      expect(modified).toBe(true);

      // After auto-fix, redundant minimumVersion is pruned from .fallowrc.json
      expect(badConfig.minimumVersion).toBeUndefined();
      // Unsupported architecture block is pruned from .fallowrc.json
      expect(badConfig.architecture).toBeUndefined();
      // Because mutation is disabled by default in audit.config, undeclared mutation block is safely pruned
      expect(badConfig.mutation).toBeUndefined();
    });

    it('projects fallow.entry and fallow.ignoreExports from audit.config.ts into .fallowrc.json idempotently', async () => {
      const auditorDir = path.join(scratchDir, '.auditor');
      fs.mkdirSync(auditorDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorDir, 'audit.config.ts'),
        `export default {
  name: 'fallow-projection-test',
  fallow: {
    enabled: true,
    entry: ['src/index.ts', 'src/client/main.ts'],
    ignoreExports: [{ file: 'src/shared.ts', exports: ['sanitizeSegment'] }]
  }
};\n`,
        'utf8'
      );
      resetAuditConfig();
      await loadAuditConfig(scratchDir);

      const satelliteConfig: Record<string, unknown> = {
        $schema: 'https://fallow.tools/schema/config.json',
        entry: ['src/index.ts']
      };

      // 1. Diagnostic detection pass
      const detectAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      validateUndeclaredFallowEntries(satelliteConfig, detectAuditor);
      const detectResult = await detectAuditor.finishAudit();
      const undeclared = detectResult.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry'
      );
      expect(undeclared.some((v) => v.context === 'entry')).toBe(true);
      expect(undeclared.some((v) => v.context === 'ignoreExports')).toBe(true);

      // 2. Auto-fix pass projects entry & ignoreExports
      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(fixAuditor, 'currentFixActive', true);
      const modified = validateUndeclaredFallowEntries(satelliteConfig, fixAuditor);
      expect(modified).toBe(true);
      expect(satelliteConfig.entry).toEqual(['src/index.ts', 'src/client/main.ts']);
      expect(satelliteConfig.ignoreExports).toEqual([
        { file: 'src/shared.ts', exports: ['sanitizeSegment'] }
      ]);

      // 3. Second auto-fix pass is strictly idempotent
      const secondFixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(secondFixAuditor, 'currentFixActive', true);
      const modifiedAgain = validateUndeclaredFallowEntries(satelliteConfig, secondFixAuditor);
      expect(modifiedAgain).toBe(false);
    });

    it('detects missing fallow.ignoreDependencies / ignoreGlobs and projects them idempotently during fix', async () => {
      fs.mkdirSync(path.join(scratchDir, '.auditor'), { recursive: true });
      fs.writeFileSync(
        path.join(scratchDir, '.auditor', 'audit.config.ts'),
        `export default {
  fallow: {
    ignoreDependencies: ['tsx'],
    exemptDependencies: ['vite'],
    ignoreGlobs: ['dist/**'],
    ignorePatterns: ['coverage/**']
  }
};
`,
        'utf-8'
      );

      resetAuditConfig();
      await loadAuditConfig(scratchDir);

      const satelliteConfig: Record<string, unknown> = {
        ignoreDependencies: ['existing-dep'],
        ignorePatterns: ['existing/**']
      };

      // 1. Check mode flags missing declared SSoT entries with fallow-undeclared-config-entry
      const checkAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const modifiedOnCheck = validateUndeclaredFallowEntries(satelliteConfig, checkAuditor);
      const checkResult = await checkAuditor.finishAudit();
      const checkFindings = checkResult.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry'
      );
      expect(modifiedOnCheck).toBe(false);
      expect(checkFindings).toHaveLength(4);
      expect(checkFindings.every((f) => f.severity === 'error')).toBe(true);

      // 2. Auto-fix projects missing entries into .fallowrc.json without dropping existing ones
      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(fixAuditor, 'currentFixActive', true);
      const modifiedOnFix = validateUndeclaredFallowEntries(satelliteConfig, fixAuditor);
      expect(modifiedOnFix).toBe(true);
      expect(satelliteConfig.ignoreDependencies).toEqual(['existing-dep', 'tsx', 'vite']);
      expect(satelliteConfig.ignorePatterns).toEqual(['existing/**', 'dist/**', 'coverage/**']);

      // 3. Second auto-fix pass and subsequent check pass are strictly idempotent and clean
      const secondFixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(secondFixAuditor, 'currentFixActive', true);
      expect(validateUndeclaredFallowEntries(satelliteConfig, secondFixAuditor)).toBe(false);

      const recheckAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      validateUndeclaredFallowEntries(satelliteConfig, recheckAuditor);
      const recheckResult = await recheckAuditor.finishAudit();
      const remainingMissing = recheckResult.findings.filter(
        (f) => !f.message.includes('existing-dep') && !f.message.includes('existing/**')
      );
      expect(remainingMissing).toHaveLength(0);
    });

    it('auto-prunes ignore-exports-name-unmatched and ignore-exports-file-unmatched diagnostics during fix', () => {
      const satelliteConfig: Record<string, unknown> = {
        ignoreExports: [
          {
            file: 'src/components/battle/MoveTooltipTactical.vue',
            exports: ['default', 'MoveTooltipProps']
          },
          {
            file: 'src/obsolete/Gone.ts',
            exports: ['oldFn']
          }
        ]
      };

      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(fixAuditor, 'currentFixActive', true);

      const modified = validateFallowWorkspaceDiagnostics(
        [
          {
            kind: 'ignore-exports-name-unmatched',
            message:
              "ignoreExports entry 'default in src/components/battle/MoveTooltipTactical.vue' names no export of a file that the glob matches in this run, so it has no effect."
          },
          {
            kind: 'ignore-exports-file-unmatched',
            pattern: 'src/obsolete/Gone.ts',
            message: "ignoreExports entry 'src/obsolete/Gone.ts' matches no file."
          }
        ],
        fixAuditor,
        satelliteConfig
      );

      expect(modified).toBe(true);
      expect(satelliteConfig.ignoreExports).toEqual([
        {
          file: 'src/components/battle/MoveTooltipTactical.vue',
          exports: ['MoveTooltipProps']
        }
      ]);

      // Removing the last export removes the entry and deletes ignoreExports when empty
      const cleared = pruneRedundantFallowConfigDiagnostic(
        {
          kind: 'ignore-exports-name-unmatched',
          pattern: 'MoveTooltipProps in src/components/battle/MoveTooltipTactical.vue'
        },
        satelliteConfig
      );
      expect(cleared).toBe(true);
      expect(satelliteConfig.ignoreExports).toBeUndefined();
      expect(FALLOW_REDUNDANT_CONFIG_DIAGNOSTIC_KINDS).toContain('ignore-exports-name-unmatched');
    });

    it('ignores node-modules-missing when package.json is absent and reports it when package.json exists', async () => {
      const auditorWithoutPkg = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      validateFallowWorkspaceDiagnostics(
        [{ kind: 'node-modules-missing', message: 'node_modules directory is missing' }],
        auditorWithoutPkg
      );
      const withoutPkgResult = await auditorWithoutPkg.finishAudit();
      expect(
        withoutPkgResult.findings.some((f) => f.ruleId === 'fallow-config-workspace-diagnostic')
      ).toBe(false);

      fs.writeFileSync(path.join(scratchDir, 'package.json'), '{}', 'utf-8');

      const auditorWithPkg = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      validateFallowWorkspaceDiagnostics(
        [{ kind: 'node-modules-missing', message: 'node_modules directory is missing' }],
        auditorWithPkg
      );
      const withPkgResult = await auditorWithPkg.finishAudit();
      const diagnostics = withPkgResult.findings.filter(
        (f) => f.ruleId === 'fallow-config-workspace-diagnostic'
      );
      expect(diagnostics).toHaveLength(1);
      expect(diagnostics[0]?.context).toBe('node-modules-missing');
    });

    it('projects, detects undeclared, prunes stale, and validates fallow.baselines', async () => {
      fs.mkdirSync(path.join(scratchDir, '.auditor'), { recursive: true });
      fs.writeFileSync(
        path.join(scratchDir, '.auditor', 'audit.config.ts'),
        `export default {
  fallow: {
    baselines: {
      deadCode: '.fallow/dead-code-baseline.json',
      health: '.fallow/health-baseline.json'
    }
  }
};
`,
        'utf-8'
      );

      resetAuditConfig();
      await loadAuditConfig(scratchDir);

      const satelliteConfig: Record<string, unknown> = {
        baselines: {
          deadCode: '.fallow/stale.json'
        }
      };

      const checkAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      validateUndeclaredFallowEntries(satelliteConfig, checkAuditor);
      const checkResult = await checkAuditor.finishAudit();
      expect(
        checkResult.findings.some(
          (f) => f.ruleId === 'fallow-undeclared-config-entry' && f.context?.startsWith('baselines')
        )
      ).toBe(true);

      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(fixAuditor, 'currentFixActive', true);
      const modified = validateUndeclaredFallowEntries(satelliteConfig, fixAuditor);
      expect(modified).toBe(true);
      expect(satelliteConfig.baselines).toEqual({
        deadCode: '.fallow/dead-code-baseline.json',
        health: '.fallow/health-baseline.json'
      });

      // Removing baselines from SSoT prunes stale baselines during fix
      fs.writeFileSync(
        path.join(scratchDir, '.auditor', 'audit.config.ts'),
        `export default { fallow: {} };\n`,
        'utf-8'
      );
      resetAuditConfig();
      await loadAuditConfig(scratchDir);
      const pruneAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(pruneAuditor, 'currentFixActive', true);
      const pruned = validateUndeclaredFallowEntries(satelliteConfig, pruneAuditor);
      expect(pruned).toBe(true);
      expect(satelliteConfig.baselines).toBeUndefined();

      // Invalid baselines (null or absolute path) reports fallow-config-syntax without crashing
      fs.writeFileSync(
        path.join(scratchDir, '.fallowrc.json'),
        JSON.stringify({ baselines: null }),
        'utf-8'
      );
      const nullAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const nullResult = await nullAuditor.audit();
      expect(nullResult.findings.some((f) => f.ruleId === 'fallow-config-syntax')).toBe(true);

      fs.writeFileSync(
        path.join(scratchDir, '.fallowrc.json'),
        JSON.stringify({ baselines: { deadCode: '/abs/path.json' } }),
        'utf-8'
      );
      const absAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const absResult = await absAuditor.audit();
      expect(absResult.findings.some((f) => f.ruleId === 'fallow-config-syntax')).toBe(true);
    });

    it('projects fallow.health.crapCoverage to .fallowrc.json and flags invalid or divergent values', async () => {
      fs.mkdirSync(path.join(scratchDir, '.auditor'), { recursive: true });
      fs.writeFileSync(
        path.join(scratchDir, '.auditor', 'audit.config.ts'),
        `export default {\n  fallow: {\n    health: {\n      crapCoverage: 'measured'\n    }\n  }\n};\n`,
        'utf-8'
      );
      resetAuditConfig();
      await loadAuditConfig(scratchDir);

      const satelliteConfig: Parameters<typeof validateUndeclaredFallowEntries>[0] = {
        health: {
          maxCrap: 0,
          crapCoverage: 'estimate'
        }
      };

      // Divergent crapCoverage reports fallow-undeclared-config-entry in check mode
      const checkAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      validateUndeclaredFallowEntries(satelliteConfig, checkAuditor);
      const checkResult = await checkAuditor.finishAudit();
      expect(
        checkResult.findings.some(
          (f) =>
            f.ruleId === 'fallow-undeclared-config-entry' && f.context === 'health.crapCoverage'
        )
      ).toBe(true);

      // Fix mode projects SSoT crapCoverage: 'measured'
      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      Reflect.set(fixAuditor, 'currentFixActive', true);
      const modified = validateUndeclaredFallowEntries(satelliteConfig, fixAuditor);
      expect(modified).toBe(true);
      expect(satelliteConfig.health?.crapCoverage).toBe('measured');

      // Invalid crapCoverage in .fallowrc.json reports fallow-config-syntax
      fs.writeFileSync(
        path.join(scratchDir, '.fallowrc.json'),
        JSON.stringify({ health: { crapCoverage: 'invalid-mode' } }),
        'utf-8'
      );
      const syntaxAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const syntaxResult = await syntaxAuditor.audit();
      expect(
        syntaxResult.findings.some(
          (f) => f.ruleId === 'fallow-config-syntax' && f.message.includes('health.crapCoverage')
        )
      ).toBe(true);
    });

    it('detects, migrates, and removes legacy Fallow v3 plural rule keys in rules and overrides (real Fallow 4.1.0 canary)', async () => {
      expect(FALLOW_LEGACY_V3_RULE_RENAMES['unused-dependencies']).toBe('unused-dependency');
      expect(FALLOW_LEGACY_V3_RULE_RENAMES['unresolved-imports']).toBe('unresolved-import');
      expect(FALLOW_LEGACY_V3_RULE_RENAMES['private-type-leaks']).toBe('private-type-leak');
      expect(FALLOW_LEGACY_V3_RULE_EXPANSIONS['boundary-violations']).toEqual([
        'boundary-violation',
        'boundary-coverage',
        'boundary-call-violation'
      ]);

      fs.mkdirSync(path.join(scratchDir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(scratchDir, 'src', 'index.ts'), 'export const ok = 1;\n', 'utf-8');
      fs.writeFileSync(
        path.join(scratchDir, 'package.json'),
        JSON.stringify({ name: 'fallow-v4-migration-canary', type: 'module' }, null, 2),
        'utf-8'
      );

      const configPath = path.join(scratchDir, '.fallowrc.json');
      fs.writeFileSync(
        configPath,
        JSON.stringify(
          {
            entry: ['src/index.ts'],
            rules: {
              'unused-dependencies': 'warn',
              'unresolved-import': 'error',
              'unresolved-imports': 'off',
              'boundary-violations': 'off',
              'boundary-coverage': 'warn'
            },
            overrides: [
              {
                files: ['src/**/*.ts'],
                rules: {
                  'unused-exports': 'off',
                  'unused-export': 'warn'
                }
              }
            ]
          },
          null,
          2
        ),
        'utf-8'
      );

      resetAuditConfig();
      const checkAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const checkResult = await checkAuditor.audit();
      const legacyFindings = checkResult.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry' && f.severity === 'error'
      );
      const expectedLegacyContexts = [
        'rules.unused-dependencies',
        'rules.unresolved-imports',
        'rules.boundary-violations',
        'overrides[0].rules.unused-exports'
      ];
      expect(legacyFindings.map((f) => f.context)).toEqual(
        expect.arrayContaining(expectedLegacyContexts)
      );
      for (const ctx of expectedLegacyContexts) {
        const finding = legacyFindings.find((f) => f.context === ctx);
        expect(finding?.fixable).toBe(true);
      }

      // 2. Fix mode runs end-to-end via fixAuditor.fix() (exercises FALLOW_CONFIG_FIXERS['fallow-undeclared-config-entry'])
      const fixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      await fixAuditor.fix();

      const updated = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
        rules: Record<string, string>;
        overrides: Array<{ rules: Record<string, string> }>;
      };
      expect(updated.rules['unused-dependencies']).toBeUndefined();
      expect(updated.rules['unused-dependency']).toBe('warn');
      expect(updated.rules['unresolved-imports']).toBeUndefined();
      expect(updated.rules['unresolved-import']).toBe('error');
      // 1:3 expansion preserves existing explicit boundary-coverage: 'warn' while populating the other two
      expect(updated.rules['boundary-violations']).toBeUndefined();
      expect(updated.rules['boundary-violation']).toBe('off');
      expect(updated.rules['boundary-coverage']).toBe('warn');
      expect(updated.rules['boundary-call-violation']).toBe('off');
      // Coexisting explicit v4 override wins over legacy v3 key
      expect(updated.overrides[0]?.rules['unused-exports']).toBeUndefined();
      expect(updated.overrides[0]?.rules['unused-export']).toBe('warn');

      // Follow-up audit confirms idempotency (zero legacy v3 rule violations remain)
      const postFixAuditor = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      const postFixResult = await postFixAuditor.audit();
      expect(
        postFixResult.findings.filter(
          (f) =>
            f.ruleId === 'fallow-undeclared-config-entry' &&
            (f.context?.startsWith('rules.') || f.context?.startsWith('overrides['))
        )
      ).toHaveLength(0);

      // 3. Real Fallow 4.1.0 CLI canary loads migrated .fallowrc.json cleanly and returns valid JSON
      const fallowBin = path.resolve(process.cwd(), 'node_modules', 'fallow', 'bin', 'fallow');
      expect(fs.existsSync(fallowBin)).toBe(true);
      const proc = spawnSync(process.execPath, [fallowBin, 'dead-code', '--format', 'json'], {
        cwd: scratchDir,
        encoding: 'utf-8'
      });
      expect(proc.error).toBeUndefined();
      const combinedOutput = `${proc.stdout ?? ''}\n${proc.stderr ?? ''}`;
      expect(combinedOutput).not.toContain('FALLOW_CONFIG_LOAD_FAILED');
      expect(combinedOutput).not.toContain('conflicts with');
      expect(combinedOutput).not.toContain('unknown rule');
      expect(proc.status).toBe(0);
      expect(() => JSON.parse(proc.stdout)).not.toThrow();

      // 4. Overrides-only config (no top-level rules) still migrates legacy keys cleanly
      fs.writeFileSync(
        configPath,
        JSON.stringify(
          {
            entry: ['src/index.ts'],
            overrides: [{ files: ['src/**/*.ts'], rules: { 'private-type-leaks': 'off' } }]
          },
          null,
          2
        ),
        'utf-8'
      );
      const overridesOnlyFixer = new ValidateFallowConfigAuditor({ projectRoot: scratchDir });
      await overridesOnlyFixer.fix();
      const overridesOnlyUpdated = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
        overrides: Array<{ rules: Record<string, string> }>;
      };
      expect(overridesOnlyUpdated.overrides[0]?.rules['private-type-leaks']).toBeUndefined();
      expect(overridesOnlyUpdated.overrides[0]?.rules['private-type-leak']).toBe('off');
    });

    const OBSOLETE_12_STRICT_RULES: Record<string, string> = {
      'duplicate-export': 'error',
      'dynamic-segment-name-conflict': 'error',
      'high-cognitive-complexity': 'error',
      'high-crap-score': 'error',
      'high-cyclomatic-complexity': 'error',
      'long-file': 'error',
      'misconfigured-dependency-override': 'error',
      'route-collision': 'error',
      'unresolved-catalog-reference': 'error',
      'unresolved-import': 'error',
      'unused-class-member': 'error',
      'unused-enum-member': 'error'
    };

    const seedObsoleteStrict12Fixture = (rules: Record<string, string>): string => {
      fs.mkdirSync(path.join(scratchDir, 'src'), { recursive: true });
      fs.writeFileSync(path.join(scratchDir, 'src', 'index.ts'), 'export const ok = 1;\n', 'utf-8');
      fs.writeFileSync(
        path.join(scratchDir, 'package.json'),
        JSON.stringify({ name: 'fallow-prune-strict12-canary', type: 'module' }, null, 2),
        'utf-8'
      );
      const configPath = path.join(scratchDir, '.fallowrc.json');
      fs.writeFileSync(
        configPath,
        JSON.stringify({ entry: ['src/index.ts'], rules }, null, 2),
        'utf-8'
      );
      resetAuditConfig();
      return configPath;
    };

    it('detects and deletes the rules block when only the 12 obsolete Fallow v4 strict rules exist', async () => {
      const configPath = seedObsoleteStrict12Fixture({ ...OBSOLETE_12_STRICT_RULES });
      const checkOnly = await new ValidateFallowConfigAuditor({ projectRoot: scratchDir }).audit();
      const onlyFindings = checkOnly.findings.filter(
        (f) => f.ruleId === 'fallow-undeclared-config-entry' && f.context === 'rules'
      );
      expect(onlyFindings).toHaveLength(1);
      expect(onlyFindings[0]?.fixable).toBe(true);

      await new ValidateFallowConfigAuditor({ projectRoot: scratchDir }).fix();
      const cleanedOnly = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as Record<
        string,
        unknown
      >;
      expect(cleanedOnly['rules']).toBeUndefined();

      const postOnly = await new ValidateFallowConfigAuditor({ projectRoot: scratchDir }).audit();
      expect(
        postOnly.findings.filter(
          (f) => f.ruleId === 'fallow-undeclared-config-entry' && f.context?.startsWith('rules')
        )
      ).toHaveLength(0);
    });

    it('prunes the 12 obsolete strict rules before migrating legacy v3 keys while preserving custom rules (real Fallow 4.1.0 canary)', async () => {
      const configPath = seedObsoleteStrict12Fixture({
        ...OBSOLETE_12_STRICT_RULES,
        'unused-type': 'off',
        'unresolved-imports': 'off'
      });
      await new ValidateFallowConfigAuditor({ projectRoot: scratchDir }).fix();
      const cleanedMixed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
        rules?: Record<string, string>;
      };
      expect(cleanedMixed.rules).toEqual({
        'unused-type': 'off',
        'unresolved-import': 'off'
      });

      const postMixed = await new ValidateFallowConfigAuditor({ projectRoot: scratchDir }).audit();
      expect(
        postMixed.findings.filter(
          (f) => f.ruleId === 'fallow-undeclared-config-entry' && f.context?.startsWith('rules')
        )
      ).toHaveLength(0);

      const fallowBin = path.resolve(process.cwd(), 'node_modules', 'fallow', 'bin', 'fallow');
      const proc = spawnSync(
        process.execPath,
        [fallowBin, 'dead-code', '--format', 'json', '--report-only'],
        { cwd: scratchDir, encoding: 'utf-8' }
      );
      expect(proc.error).toBeUndefined();
      expect(proc.status).toBe(0);
      expect(() => JSON.parse(proc.stdout)).not.toThrow();
    });

    it('leaves subset or custom user rules blocks untouched (negative clean case)', async () => {
      const configPath = seedObsoleteStrict12Fixture({
        'long-file': 'error',
        'unused-type': 'off'
      });
      const checkSubset = await new ValidateFallowConfigAuditor({
        projectRoot: scratchDir
      }).audit();
      expect(
        checkSubset.findings.filter(
          (f) => f.ruleId === 'fallow-undeclared-config-entry' && f.context?.startsWith('rules')
        )
      ).toHaveLength(0);

      await new ValidateFallowConfigAuditor({ projectRoot: scratchDir }).fix();
      const afterSubset = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
        rules?: Record<string, string>;
      };
      expect(afterSubset.rules).toEqual({
        'long-file': 'error',
        'unused-type': 'off'
      });
    });
  });
});
