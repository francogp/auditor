import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { getAuditConfig, defineAuditConfig, setAuditConfig } from '../src/core/auditConfig.ts';
import { clearPackageJsonCache } from '../src/core/packageJson.ts';
import { resolveVitestRoots, synchronizeViteConfigAst } from '../src/core/viteConfigAst.ts';
import {
  buildCanonicalVitePlusConfig,
  resolveAuditConfigIgnoreGlobs,
  syncViteConfigWithAuditConfig,
  cleanLegacyConfigFiles
} from '../src/core/vitePlusConfigSync.ts';
import {
  ValidateVitePlusConfigAuditor,
  auditVitePlusConfigContent,
  VITE_PLUS_CONFIG_RULES
} from '../src/suites/architecture/validate_vite_plus_config.ts';

describe('ValidateVitePlusConfigAuditor (12 Canary Matrix)', () => {
  let tempDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vite-plus-config-test-'));
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  describe('Metadata & Rules Contract', () => {
    it('declares all expected canonical rules', () => {
      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      expect(auditor.id).toBe('validate_vite_plus_config');
      expect(auditor.ruleIds).toEqual(VITE_PLUS_CONFIG_RULES);
      expect(auditor.capabilities.speed).toBe('light');
      expect(auditor.capabilities.fix).not.toBe('none');
    });

    it('verifies rule descriptions and remediations for all canonical rules', () => {
      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      expect(VITE_PLUS_CONFIG_RULES).toHaveLength(7);
      for (const rule of VITE_PLUS_CONFIG_RULES) {
        expect(auditor.ruleDescriptions[rule]).toBeDefined();
        expect(auditor.ruleRemediations[rule]).toBeDefined();
        expect(`Vite+: ${auditor.ruleDescriptions[rule]}`.length).toBeLessThanOrEqual(50);
      }
    });

    it('C-CFG-00: flags vite-plus-config-core and fails when vite.config.ts is absent', async () => {
      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();

      expect(result.status).toBe('failed');
      expect(result.summary.errors).toBeGreaterThan(0);
      expect(result.findings.some((f) => f.ruleId === 'vite-plus-config-core')).toBe(true);
    });
  });

  describe('Anti-Castration Canaries (C-CFG-01 to C-CFG-05)', () => {
    const buildBaseConfigWithRule = (ruleKey: string, ruleVal: string) => `
      import { defineConfig } from 'vite-plus';
      export default defineConfig({
        lint: {
          rules: {
            '@typescript-eslint/no-explicit-any': 'error',
            '@typescript-eslint/ban-ts-comment': 'error',
            '@typescript-eslint/consistent-type-assertions': [
              'error',
              { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }
            ],
            '@typescript-eslint/no-floating-promises': 'error',
            '@francogp/domain-type/no-double-cast-unknown': 'error',
            '@francogp/domain-type/no-legacy-date': 'error',
            'unicorn/prefer-node-protocol': 'error',
            'no-debugger': 'error',
            'no-else-return': 'error',
            'no-empty': ['error', { allowEmptyCatch: false }],
            'max-depth': ['error', 4],
            'import/no-duplicates': 'error',
            '${ruleKey}': '${ruleVal}'
          }
        },
        fmt: { singleQuote: true, sortImports: true, sortPackageJson: true },
        staged: { '**/*': 'vp check' },
        test: { environment: 'node' }
      });
    `;

    it('C-CFG-01: flags vite-plus-config-lint when no-explicit-any is off', () => {
      const content = buildBaseConfigWithRule('@typescript-eslint/no-explicit-any', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-02: flags vite-plus-config-lint when ban-ts-comment is off', () => {
      const content = buildBaseConfigWithRule('@typescript-eslint/ban-ts-comment', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-03: flags vite-plus-config-lint when consistent-type-assertions is off', () => {
      const content = buildBaseConfigWithRule(
        '@typescript-eslint/consistent-type-assertions',
        'off'
      );
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-04: flags vite-plus-config-lint when no-double-cast-unknown is off', () => {
      const content = buildBaseConfigWithRule(
        '@francogp/domain-type/no-double-cast-unknown',
        'off'
      );
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-05: flags vite-plus-config-lint when no-legacy-date is off', () => {
      const content = buildBaseConfigWithRule('@francogp/domain-type/no-legacy-date', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-20: flags vite-plus-config-lint when no-debugger is off', () => {
      const content = buildBaseConfigWithRule('no-debugger', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-21: flags vite-plus-config-lint when unicorn/prefer-node-protocol is off', () => {
      const content = buildBaseConfigWithRule('unicorn/prefer-node-protocol', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-22: flags vite-plus-config-lint when @typescript-eslint/no-floating-promises is off', () => {
      const content = buildBaseConfigWithRule('@typescript-eslint/no-floating-promises', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-24: flags vite-plus-config-lint when no-empty is off', () => {
      const content = buildBaseConfigWithRule('no-empty', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-25: flags vite-plus-config-lint when max-depth is off', () => {
      const content = buildBaseConfigWithRule('max-depth', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-26: flags vite-plus-config-lint when eqeqeq is off or not always', () => {
      const content = buildBaseConfigWithRule('eqeqeq', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-27: flags vite-plus-config-lint when prefer-const is off', () => {
      const content = buildBaseConfigWithRule('prefer-const', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-28: flags vite-plus-config-lint when no-var is off', () => {
      const content = buildBaseConfigWithRule('no-var', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-29: flags vite-plus-config-lint when no-self-compare is off', () => {
      const content = buildBaseConfigWithRule('no-self-compare', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-30: flags vite-plus-config-lint when no-eval is off', () => {
      const content = buildBaseConfigWithRule('no-eval', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-31: flags vite-plus-config-lint when vue/no-async-in-computed-properties is off', () => {
      const content = buildBaseConfigWithRule('vue/no-async-in-computed-properties', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-32: flags vite-plus-config-lint when vue/no-side-effects-in-computed-properties is off', () => {
      const content = buildBaseConfigWithRule('vue/no-side-effects-in-computed-properties', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-33: flags vite-plus-config-lint when vue/no-export-in-script-setup is off', () => {
      const content = buildBaseConfigWithRule('vue/no-export-in-script-setup', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-34: flags vite-plus-config-lint when vue/no-lifecycle-after-await is off', () => {
      const content = buildBaseConfigWithRule('vue/no-lifecycle-after-await', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-35: flags vite-plus-config-lint when vue/no-watch-after-await is off', () => {
      const content = buildBaseConfigWithRule('vue/no-watch-after-await', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-36: flags vite-plus-config-lint when vue/prefer-import-from-vue is off', () => {
      const content = buildBaseConfigWithRule('vue/prefer-import-from-vue', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-37: flags vite-plus-config-lint when vitest/no-identical-title is off', () => {
      const content = buildBaseConfigWithRule('vitest/no-identical-title', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-38: flags vite-plus-config-lint when vitest/no-focused-tests is off', () => {
      const content = buildBaseConfigWithRule('vitest/no-focused-tests', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-39: flags vite-plus-config-lint when vitest/no-disabled-tests is off', () => {
      const content = buildBaseConfigWithRule('vitest/no-disabled-tests', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-40: flags vite-plus-config-lint when vitest/prefer-to-have-length is off', () => {
      const content = buildBaseConfigWithRule('vitest/prefer-to-have-length', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-41: flags vite-plus-config-lint when vitest/valid-title is off', () => {
      const content = buildBaseConfigWithRule('vitest/valid-title', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-42: flags vite-plus-config-lint when import/no-self-import is off', () => {
      const content = buildBaseConfigWithRule('import/no-self-import', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-43: flags vite-plus-config-lint when import/no-empty-named-blocks is off', () => {
      const content = buildBaseConfigWithRule('import/no-empty-named-blocks', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-44: flags vite-plus-config-lint when no-useless-catch is off', () => {
      const content = buildBaseConfigWithRule('no-useless-catch', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-45: flags vite-plus-config-lint when no-useless-rename is off', () => {
      const content = buildBaseConfigWithRule('no-useless-rename', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-46: flags vite-plus-config-lint when no-sparse-arrays is off', () => {
      const content = buildBaseConfigWithRule('no-sparse-arrays', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-47: flags vite-plus-config-lint when no-shadow-restricted-names is off', () => {
      const content = buildBaseConfigWithRule('no-shadow-restricted-names', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-48: flags vite-plus-config-lint when unicorn/prefer-string-starts-ends-with is off', () => {
      const content = buildBaseConfigWithRule('unicorn/prefer-string-starts-ends-with', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-49: flags vite-plus-config-lint when unicorn/throw-new-error is off', () => {
      const content = buildBaseConfigWithRule('unicorn/throw-new-error', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-50: flags vite-plus-config-lint when unicorn/no-useless-spread is off', () => {
      const content = buildBaseConfigWithRule('unicorn/no-useless-spread', 'off');
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-23: flags vite-plus-config-fmt when fmt lacks sortImports', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: { singleQuote: true, sortPackageJson: true },
          staged: { '**/*': 'vp check' },
          test: { environment: 'node' }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-fmt')).toBe(true);
    });
  });

  describe('Sections & Legacy Files Canaries (C-CFG-06 to C-CFG-09)', () => {
    it('C-CFG-06: flags vite-plus-config-fmt when fmt section is absent', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          staged: { '**/*': 'vp check' },
          test: { environment: 'node' }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-fmt')).toBe(true);
    });

    it('C-CFG-07: flags vite-plus-config-core when staged section is absent', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: { singleQuote: true },
          test: { environment: 'node' }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-core')).toBe(true);
    });

    it('C-CFG-08: flags vite-plus-config-core when test section is absent', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: { singleQuote: true },
          staged: { '**/*': 'vp check' }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-core')).toBe(true);
    });

    it('C-CFG-09: flags vite-plus-config-core when legacy configs exist', async () => {
      fs.writeFileSync(path.join(tempDir, 'eslint.config.js'), 'export default [];');
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), 'export default {};');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.runAudit();
      const result = await auditor.finishAudit();

      expect(result.findings.some((f) => f.ruleId === 'vite-plus-config-core')).toBe(true);
    });
  });

  describe('Clean Path & Auto-Fix Canaries (C-CFG-10 and C-CFG-11)', () => {
    it('C-CFG-10: executes cleanly with 0 errors on 100% compliant canonical config', async () => {
      const canonicalConfig = buildCanonicalVitePlusConfig(getAuditConfig(tempDir), tempDir);
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), canonicalConfig);

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.runAudit();
      const result = await auditor.finishAudit();

      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.status).toBe('passed');
    });

    it('C-CFG-11: auto-fix repairs missing vite.config.ts and purges legacy configs', async () => {
      fs.writeFileSync(path.join(tempDir, 'eslint.config.js'), 'export default [];');
      fs.writeFileSync(path.join(tempDir, '.nvmrc'), '26.11.1\n');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const result = await auditor.fix();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
      expect(fs.existsSync(path.join(tempDir, 'vite.config.ts'))).toBe(true);
      expect(fs.existsSync(path.join(tempDir, 'eslint.config.js'))).toBe(false);
      expect(fs.existsSync(path.join(tempDir, '.node-version'))).toBe(true);
    });

    it('C-CFG-12: resolves audit config ignore globs (SSoT) and synchronizes them to vite.config.ts', () => {
      const mockAuditConfig = defineAuditConfig({
        name: 'SSoT Ignore Globs Test Project',
        paths: {
          ignoreGlobs: ['supabase/**', 'custom-folder/**'],
          ignoredDirs: ['build-cache', 'temp_data'],
          includeTestsInCodeAudit: false,
          testRoots: ['tests', 'test_aventura/tests'],
          e2eRoots: ['e2e']
        }
      });

      fs.writeFileSync(
        path.join(tempDir, 'eslint.config.js'),
        "export default [{ ignores: ['legacy_legacy/**'] }];"
      );

      const globs = resolveAuditConfigIgnoreGlobs(mockAuditConfig, 'lint', tempDir);

      // Global path ignores and system defaults must be present
      expect(globs).toContain('supabase/**');
      expect(globs).toContain('custom-folder/**');
      expect(globs).toContain('build-cache/**');
      expect(globs).toContain('temp_data/**');
      expect(globs).toContain('dist/**');

      // Tests and legacy files must NEVER contaminate lint ignores
      expect(globs).not.toContain('tests/**');
      expect(globs).not.toContain('test_aventura/tests/**');
      expect(globs).not.toContain('e2e/**');
      expect(globs).not.toContain('legacy_legacy/**');
      expect(globs).not.toContain('**/*.test.ts');

      // Test synchronization with existing vite.config.ts
      const initialViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/no-explicit-any': 'error',
              '@typescript-eslint/ban-ts-comment': 'error',
              '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }],
              '@francogp/domain-type/no-double-cast-unknown': 'error',
              '@francogp/domain-type/no-legacy-date': 'error'
            }
          },
          fmt: { singleQuote: true },
          staged: { '**/*': 'vp check' },
          test: { environment: 'node' }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), initialViteConfig);

      setAuditConfig(mockAuditConfig, tempDir);

      syncViteConfigWithAuditConfig(tempDir);

      const synced = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(synced).toContain('ignorePatterns: [');
      expect(synced).toContain("'supabase/**'");
      expect(synced).not.toContain("'tests/**'");
      expect(synced).toContain("'build-cache/**'");
    });

    it('C-CFG-13: flags vite-plus-config-lint when domain-type jsPlugins is absent', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: {}
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-14: flags vite-plus-config-lint when options typeAware is absent in lint', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: {}
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-lint')).toBe(true);
    });

    it('C-CFG-15: flags vite-plus-config-ts when audit ignore globs are not in vite config', () => {
      const config = defineAuditConfig({
        name: 'Ignore Test',
        paths: { ignoreGlobs: ['supabase/**', 'custom-folder/**'] }
      });
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {}, ignorePatterns: ['other/**'] },
          fmt: { ignorePatterns: ['other/**'] },
          staged: {},
          test: {}
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts', config, tempDir);
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-ts')).toBe(true);
    });

    it('C-CFG-16: flags vite-plus-config-ts when testRoots are not in test.include', () => {
      const config = defineAuditConfig({
        name: 'TestRoots Test',
        paths: { testRoots: ['custom_tests', 'spec_tests'] }
      });
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**'] }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts', config);
      expect(findings.some((f) => f.ruleId === 'vite-plus-config-ts')).toBe(true);
    });

    it('C-CFG-17: auto-fix repairs all missing SSoT configs and achieves 0 errors', async () => {
      const mockAuditConfig = defineAuditConfig({
        name: 'Full Sync Test',
        domain: { enabled: true },
        paths: {
          ignoreGlobs: ['supabase/**', 'generated/**'],
          testRoots: ['custom_tests']
        }
      });
      setAuditConfig(mockAuditConfig, tempDir);

      const bareConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/no-explicit-any': 'error',
              '@typescript-eslint/ban-ts-comment': 'error',
              '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }],
              '@francogp/domain-type/no-double-cast-unknown': 'error',
              '@francogp/domain-type/no-legacy-date': 'error'
            }
          },
          fmt: { singleQuote: true },
          staged: { '**/*': 'vp check' },
          test: { environment: 'node' }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), bareConfig);

      // Run with fix: true
      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const result = await auditor.fix();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');

      const synced = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(synced).toContain('@francogp/auditor/domain-type-plugin');
      expect(synced).toContain('typeAware: true');
      expect(synced).toContain("'supabase/**'");
      expect(synced).toContain("'generated/**'");
      expect(synced).toContain("'unicorn/prefer-node-protocol'");
      expect(synced).toContain("'no-debugger'");
      expect(synced).toContain("'no-empty'");
      expect(synced).toContain("'max-depth'");
      expect(synced).toContain("'eqeqeq'");
      expect(synced).toContain("'prefer-const'");
      expect(synced).toContain("'no-var'");
      expect(synced).toContain("'no-self-compare'");
      expect(synced).toContain("'no-eval'");
      expect(synced).toContain("'vue/no-async-in-computed-properties'");
      expect(synced).toContain("'vitest/no-identical-title'");
      expect(synced).toContain("'import/no-self-import'");
      expect(synced).toContain("'no-useless-catch'");
      expect(synced).toContain("'unicorn/prefer-string-starts-ends-with'");
      expect(synced).toContain('sortImports: true');
    });

    it('C-CFG-18: seamlessly injects missing blocks into function-style defineConfig(({ mode }) => { return { ... }; })', async () => {
      const functionStyleConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig(({ mode }) => {
          return {
            plugins: [],
            build: { outDir: 'dist' }
          };
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), functionStyleConfig);

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const result = await auditor.fix();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');

      const synced = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(synced).not.toContain('};,');
      expect(synced).toContain('lint: {');
      expect(synced).toContain('fmt: {');
      expect(synced).toContain('test: {');
      expect(synced).toContain('staged: {');
      expect(synced).toContain('return {');
    });

    it('C-CFG-19: cleanLegacyConfigFiles honors Migration-First gate and never deletes configs prematurely', () => {
      const vitestPath = path.join(tempDir, 'vitest.config.ts');
      const eslintPath = path.join(tempDir, 'eslint.config.js');
      const tsdownPath = path.join(tempDir, 'tsdown.config.ts');
      fs.writeFileSync(vitestPath, 'export default {};');
      fs.writeFileSync(eslintPath, 'export default [];');
      fs.writeFileSync(tsdownPath, 'export default {};');

      // 1. When vite.config.ts is absent: NOTHING should be deleted
      let purged = cleanLegacyConfigFiles(tempDir);
      expect(purged).toEqual([]);
      expect(fs.existsSync(vitestPath)).toBe(true);
      expect(fs.existsSync(eslintPath)).toBe(true);
      expect(fs.existsSync(tsdownPath)).toBe(true);

      // 2. When vite.config.ts has only 'lint:', vitest and tsdown must NOT be deleted
      const partialVite = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), partialVite);
      purged = cleanLegacyConfigFiles(tempDir);
      expect(purged).toContain('eslint.config.js');
      expect(fs.existsSync(eslintPath)).toBe(false);
      expect(fs.existsSync(vitestPath)).toBe(true);
      expect(fs.existsSync(tsdownPath)).toBe(true);

      // 3. When vite.config.ts has 'test:' and 'pack:', they can now be purged safely
      const fullVite = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          test: { environment: 'node' },
          pack: { entry: ['src/index.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), fullVite);
      purged = cleanLegacyConfigFiles(tempDir);
      expect(purged).toContain('vitest.config.ts');
      expect(purged).toContain('tsdown.config.ts');
      expect(fs.existsSync(vitestPath)).toBe(false);
      expect(fs.existsSync(tsdownPath)).toBe(false);
    });

    it('C-CFG-20: strictly isolates subsystem ignores (coverage acknowledgedDegradations never contaminate lint ignorePatterns)', () => {
      const mockAuditConfig = defineAuditConfig({
        name: 'Exemption Globs Test',
        paths: {
          dataRoots: ['data', 'fixtures'],
          demoRoots: ['demo']
        },
        coverage: {
          acknowledgedDegradations: [
            { policy: 'scripts', glob: 'scripts/**', reason: 'Maintenance scripts' }
          ],
          exemptGlobs: [{ glob: 'src/generated/**', reason: 'Auto-generated files' }]
        },
        testCoverage: {
          exemptGlobs: ['src/legacy/**']
        }
      });

      const globs = resolveAuditConfigIgnoreGlobs(mockAuditConfig, 'lint', tempDir);

      // Subsystem isolation: coverage degradations, dataRoots, demoRoots, and fixtures must NEVER contaminate lint ignores
      expect(globs).not.toContain('scripts/**');
      expect(globs).not.toContain('src/generated/**');
      expect(globs).not.toContain('data/**');
      expect(globs).not.toContain('fixtures/**');
      expect(globs).not.toContain('demo/**');
      expect(globs).not.toContain('src/legacy/**');
    });

    it('C-CFG-21: synchronizes custom vitePlusConfig.lint.rules (e.g. no-record-string-key: off) to vite.config.ts', () => {
      const mockAuditConfig = defineAuditConfig({
        name: 'Custom Lint Rules Test',
        vitePlusConfig: {
          lint: {
            rules: {
              '@francogp/domain-type/no-record-string-key': 'off',
              'no-console': 'warn'
            }
          }
        }
      });

      const initialViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/no-explicit-any': 'error',
              '@francogp/domain-type/no-record-string-key': 'error'
            }
          }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), initialViteConfig);
      setAuditConfig(mockAuditConfig, tempDir);

      syncViteConfigWithAuditConfig(tempDir);

      const synced = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(synced).toContain("'@francogp/domain-type/no-record-string-key': 'off'");
      expect(synced).toContain("'no-console': 'warn'");
    });

    it('C-CFG-22: synchronizes vitePlusConfig.lint.overrides to vite.config.ts', () => {
      const mockAuditConfig = defineAuditConfig({
        name: 'Lint Overrides Test',
        vitePlusConfig: {
          lint: {
            overrides: [
              {
                files: ['scripts/**', 'data/**'],
                rules: {
                  '@francogp/domain-type/no-record-string-key': 'off'
                }
              }
            ]
          }
        }
      });

      const initialViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/no-explicit-any': 'error'
            }
          }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), initialViteConfig);
      setAuditConfig(mockAuditConfig, tempDir);

      syncViteConfigWithAuditConfig(tempDir);

      const synced = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(synced).toContain('overrides: [');
      expect(synced).toContain('scripts/**');
      expect(synced).toContain('data/**');
      expect(synced).toContain("'@francogp/domain-type/no-record-string-key': 'off'");
    });

    it('C-CFG-52: CANARY: flags missing Java-like TypeScript strictness rules', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/no-unnecessary-type-assertion': 'off',
              '@typescript-eslint/consistent-indexed-object-style': 'warn'
            }
          }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(
        findings.some(
          (f) =>
            f.ruleId === 'vite-plus-config-lint' &&
            f.context === 'typescript/no-unnecessary-type-assertion'
        )
      ).toBe(true);
      expect(
        findings.some(
          (f) =>
            f.ruleId === 'vite-plus-config-lint' &&
            f.context === 'typescript/consistent-indexed-object-style'
        )
      ).toBe(true);
      expect(
        findings.some(
          (f) =>
            f.ruleId === 'vite-plus-config-lint' && f.context === 'typescript/no-empty-object-type'
        )
      ).toBe(true);
    });

    it('C-CFG-53: CANARY: flags missing immutability and execution safety rules', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              'import/no-mutable-exports': 'off',
              'no-proto': 'off',
              'unicorn/no-new-buffer': 'warn'
            }
          }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(
        findings.some(
          (f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'import/no-mutable-exports'
        )
      ).toBe(true);
      expect(
        findings.some((f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'no-proto')
      ).toBe(true);
      expect(
        findings.some(
          (f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'unicorn/no-new-buffer'
        )
      ).toBe(true);
      expect(
        findings.some(
          (f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'no-implied-eval'
        )
      ).toBe(true);
    });

    it('C-CFG-54: CANARY: flags missing Vitest determinism and Vue SFC rules', () => {
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              'vitest/no-test-prefixes': 'off',
              'vue/no-import-compiler-macros': 'warn'
            }
          }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts');
      expect(
        findings.some(
          (f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'vitest/no-test-prefixes'
        )
      ).toBe(true);
      expect(
        findings.some(
          (f) =>
            f.ruleId === 'vite-plus-config-lint' && f.context === 'vue/no-import-compiler-macros'
        )
      ).toBe(true);
      expect(
        findings.some(
          (f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'vitest/prefer-to-contain'
        )
      ).toBe(true);
      expect(
        findings.some(
          (f) => f.ruleId === 'vite-plus-config-lint' && f.context === 'vue/no-expose-after-await'
        )
      ).toBe(true);
    });

    it('C-CFG-55: CANARY: auto-fix injects all Java-like strictness rules into bare config', () => {
      const bareConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {}
          }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), bareConfig);

      syncViteConfigWithAuditConfig(tempDir);

      const synced = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(synced).toContain("'typescript/no-unnecessary-type-assertion': 'error'");
      expect(synced).toContain("'import/no-mutable-exports': 'error'");
      expect(synced).toContain("'unicorn/no-new-buffer': 'error'");
      expect(synced).toContain("'vitest/no-test-prefixes': 'error'");
      expect(synced).toContain("'vue/no-import-compiler-macros': 'error'");
      expect(synced).toContain("'default-case-last': 'error'");
      expect(synced).toContain("'prefer-object-has-own': 'error'");
    });

    it('C-CFG-56: CANARY: 100% of declared rules have descriptions and remediations <= 50 chars', () => {
      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      expect(VITE_PLUS_CONFIG_RULES).toHaveLength(7);

      for (const ruleId of VITE_PLUS_CONFIG_RULES) {
        expect(auditor.ruleDescriptions[ruleId]).toBeDefined();
        expect(auditor.ruleDescriptions[ruleId].length).toBeGreaterThan(0);
        // Formatted description: "Vite+: <desc>" <= 50 chars
        expect(`Vite+: ${auditor.ruleDescriptions[ruleId]}`.length).toBeLessThanOrEqual(50);

        expect(auditor.ruleRemediations[ruleId]).toBeDefined();
        expect(auditor.ruleRemediations[ruleId].length).toBeGreaterThan(10);
      }
    });

    it('C-CFG-57: flags vite-plus-config-pack in libraries when pack is missing or incomplete', () => {
      const configNoPack = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({});
      `;
      const libraryAuditConfig = {
        packageDistribution: { enabled: true }
      } as any;

      const findingsNoPack = auditVitePlusConfigContent(
        configNoPack,
        'vite.config.ts',
        libraryAuditConfig
      );
      expect(findingsNoPack.some((f) => f.ruleId === 'vite-plus-config-pack')).toBe(true);

      const configIncompletePack = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          pack: {
            entry: ['src/index.ts']
          }
        });
      `;
      const findingsIncompletePack = auditVitePlusConfigContent(
        configIncompletePack,
        'vite.config.ts',
        libraryAuditConfig
      );
      expect(findingsIncompletePack.some((f) => f.ruleId === 'vite-plus-config-pack')).toBe(true);
    });

    it('C-CFG-58: flags homebrew compression scripts and imports, and auto-fixes them', async () => {
      // 1. Setup a project with a homebrew precompress script and vite.config.ts
      const scriptsDir = path.join(tempDir, 'scripts', 'maintenance');
      fs.mkdirSync(scriptsDir, { recursive: true });
      const homebrewScript = path.join(scriptsDir, 'vite-plugin-precompress.ts');
      fs.writeFileSync(homebrewScript, 'export function staticPrecompressPlugin() {}', 'utf-8');

      const viteConfigPath = path.join(tempDir, 'vite.config.ts');
      const initialViteConfig = `import { defineConfig } from 'vite-plus';
import { staticPrecompressPlugin } from './scripts/maintenance/vite-plugin-precompress.ts';

export default defineConfig({
  plugins: [staticPrecompressPlugin()]
});
`;
      fs.writeFileSync(viteConfigPath, initialViteConfig, 'utf-8');

      // 2. Audit without fix -> should detect violation
      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const result = await auditor.audit();
      expect(result.status).toBe('failed');
      const compressionFindings = result.findings.filter(
        (f) => f.context === 'homebrew-compression'
      );
      expect(compressionFindings.length).toBeGreaterThan(0);

      // 3. Audit with fix -> should migrate vite.config.ts and delete the homebrew script
      const fixAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await fixAuditor.fix();

      expect(fs.existsSync(homebrewScript)).toBe(false);
      const updatedViteConfig = fs.readFileSync(viteConfigPath, 'utf-8');
      expect(updatedViteConfig).toContain("from '@francogp/auditor'");
      expect(updatedViteConfig).toContain('vitePrecompressPlugin');
      expect(updatedViteConfig).not.toContain('staticPrecompressPlugin');
    });

    it('C-CFG-59: resolveVitestRoots preserves multiple non-e2e testRoots and synchronizeViteConfigAst is idempotent (modified: false)', () => {
      const customAuditConfig = defineAuditConfig({
        name: 'Multi Test Roots App',
        paths: {
          srcRoots: ['src'],
          testRoots: ['tests', 'test_aventura/tests', 'scripts/e2e'],
          e2eRoots: ['scripts/e2e']
        }
      });

      const resolvedRoots = resolveVitestRoots(customAuditConfig);
      expect(resolvedRoots).toEqual(['tests', 'test_aventura/tests']);

      const viteConfigPath = path.join(tempDir, 'vite.config.ts');
      setAuditConfig(customAuditConfig, tempDir);

      // First sync creates vite.config.ts
      const firstSync = syncViteConfigWithAuditConfig(tempDir, customAuditConfig);
      expect(firstSync.modified).toBe(true);
      expect(fs.readFileSync(viteConfigPath, 'utf-8')).toContain(
        'test_aventura/tests/**/*.{test,spec}.ts'
      );

      // Second sync on the exact same file MUST be a no-op (modified: false)
      // so it never overwrites Oxfmt formatting during read-only audit runs
      const secondSync = syncViteConfigWithAuditConfig(tempDir, customAuditConfig);
      expect(secondSync.modified).toBe(false);

      const lintIgnores = resolveAuditConfigIgnoreGlobs(customAuditConfig, 'lint', tempDir);
      const fmtIgnores = resolveAuditConfigIgnoreGlobs(customAuditConfig, 'fmt', tempDir);
      const currentContent = fs.readFileSync(viteConfigPath, 'utf-8');
      const astSync = synchronizeViteConfigAst(
        currentContent,
        customAuditConfig,
        lintIgnores,
        fmtIgnores,
        null
      );
      expect(astSync.modified).toBe(false);
    });

    it('C-CFG-60: cleanHomebrewCompressionFiles removes stale DOX entry from sibling AGENTS.md when deleting homebrew script', async () => {
      const scriptsDir = path.join(tempDir, 'scripts', 'maintenance');
      fs.mkdirSync(scriptsDir, { recursive: true });
      const homebrewScript = path.join(scriptsDir, 'vite-plugin-precompress.ts');
      fs.writeFileSync(homebrewScript, 'export function staticPrecompressPlugin() {}', 'utf-8');

      const agentsMdPath = path.join(scriptsDir, 'AGENTS.md');
      fs.writeFileSync(
        agentsMdPath,
        [
          '# Purpose',
          '',
          'Maintenance scripts.',
          '',
          '## Key Files',
          '',
          '- [`keep-script.ts`](./keep-script.ts): Active maintenance helper.',
          '- [`vite-plugin-precompress.ts`](./vite-plugin-precompress.ts): Obsolete precompress plugin.',
          ''
        ].join('\n'),
        'utf-8'
      );

      const viteConfigPath = path.join(tempDir, 'vite.config.ts');
      fs.writeFileSync(
        viteConfigPath,
        "import { defineConfig } from 'vite-plus';\nexport default defineConfig({});\n",
        'utf-8'
      );

      const fixAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await fixAuditor.fix();

      expect(fs.existsSync(homebrewScript)).toBe(false);
      const updatedAgentsMd = fs.readFileSync(agentsMdPath, 'utf-8');
      expect(updatedAgentsMd).toContain('keep-script.ts');
      expect(updatedAgentsMd).not.toContain('vite-plugin-precompress.ts');
    });
  });

  describe('Vitest Workspace Projects & Runner Isolation Canaries (C-CFG-61 to C-CFG-64)', () => {
    it('C-CFG-61: flags vite-plus-config-ts when root test.include contaminates test.projects', () => {
      const config = defineAuditConfig({
        name: 'Anti-Contamination Test',
        paths: { testRoots: ['tests/unit', 'tests/node'] }
      });
      const contaminatedConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: {
            projects: [
              { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
              { test: { name: 'node', include: ['tests/node/**/*.test.ts'] } }
            ],
            include: ['tests/**/*.{test,spec}.ts']
          }
        });
      `;
      const findings = auditVitePlusConfigContent(contaminatedConfig, 'vite.config.ts', config);
      const contaminationFinding = findings.find(
        (f) =>
          f.ruleId === 'vite-plus-config-ts' && f.message.includes('runner cross-contamination')
      );
      expect(contaminationFinding).toBeDefined();
    });

    it('C-CFG-62: auto-fix purges root include and synchronizes roots into configured test.projects', async () => {
      const mockAuditConfig = defineAuditConfig({
        name: 'Multi-Project SSoT App',
        domain: { enabled: true },
        paths: {
          srcRoots: ['src'],
          codeRoots: ['src'],
          testRoots: ['tests/unit', 'tests/node', 'test_aventura/tests'],
          ignoreGlobs: []
        },
        vitePlusConfig: {
          test: {
            projects: {
              unit: ['tests/unit'],
              node: ['tests/node', 'test_aventura/tests']
            }
          }
        }
      });
      setAuditConfig(mockAuditConfig, tempDir);

      const contaminatedConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/no-explicit-any': 'error',
              '@typescript-eslint/ban-ts-comment': 'error',
              '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'as', objectLiteralTypeAssertions: 'never' }],
              '@francogp/domain-type/no-double-cast-unknown': 'error',
              '@francogp/domain-type/no-legacy-date': 'error'
            }
          },
          fmt: { singleQuote: true },
          staged: { '**/*': 'vp check' },
          test: {
            projects: [
              {
                test: {
                  name: 'unit',
                  include: ['tests/unit/**/*.test.ts'],
                  setupFiles: ['./tests/vitest.setup.ts']
                }
              },
              {
                test: {
                  name: 'node',
                  include: ['tests/node/**/*.test.ts'],
                  setupFiles: ['./tests/vitest.node.setup.ts']
                }
              }
            ],
            include: ['tests/**/*.{test,spec}.ts', 'test_aventura/tests/**/*.{test,spec}.ts']
          }
        });
      `;
      const viteConfigPath = path.join(tempDir, 'vite.config.ts');
      fs.writeFileSync(viteConfigPath, contaminatedConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const result = await auditor.fix();
      expect(result.summary.errors).toBe(0);

      const synced = fs.readFileSync(viteConfigPath, 'utf-8');

      // 1. Root include must be purged
      expect(synced).not.toMatch(/include:\s*\['tests\/\*\*\/\*\.\{test,spec\}\.ts'/);

      // 2. Project 'node' must include test_aventura/tests
      expect(synced).toContain('test_aventura/tests/**/*.{test,spec}.ts');

      // 3. Project setupFiles must remain intact
      expect(synced).toContain('./tests/vitest.setup.ts');
      expect(synced).toContain('./tests/vitest.node.setup.ts');

      // 4. Audit should now pass clean
      const verifyAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const verifyResult = await verifyAuditor.audit();
      const tsFindings = verifyResult.findings.filter((f) => f.ruleId === 'vite-plus-config-ts');
      expect(tsFindings).toHaveLength(0);
    });

    it('C-CFG-63: accepts compliant test.projects without SSoT test.projects when all testRoots are covered', () => {
      const config = defineAuditConfig({
        name: 'Workspace App',
        paths: { testRoots: ['tests/unit', 'tests/node'], ignoreGlobs: [] }
      });
      const compliantWorkspaceConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: {
            projects: [
              { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } },
              { test: { name: 'node', include: ['tests/node/**/*.test.ts'] } }
            ]
          }
        });
      `;
      const findings = auditVitePlusConfigContent(
        compliantWorkspaceConfig,
        'vite.config.ts',
        config
      );
      const testFindings = findings.filter(
        (f) => f.ruleId === 'vite-plus-config-ts' && f.context?.startsWith('test')
      );
      expect(testFindings).toHaveLength(0);
    });

    it('C-CFG-64: flags unassigned testRoots when vitePlusConfig.test.projects is configured', () => {
      const config = defineAuditConfig({
        name: 'Unassigned Test Roots App',
        paths: { testRoots: ['tests/unit', 'orphan_tests'] },
        vitePlusConfig: {
          test: {
            projects: {
              unit: ['tests/unit']
            }
          }
        }
      });
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: {
            projects: [
              { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } }
            ]
          }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts', config);
      const unassignedFinding = findings.find(
        (f) =>
          f.ruleId === 'vite-plus-config-ts' &&
          f.context === 'vitePlusConfig.test.projects' &&
          f.message.includes('orphan_tests')
      );
      expect(unassignedFinding).toBeDefined();
    });

    it('C-CFG-65: flags incomplete test.projects coverage when project include only covers a subdirectory of configured root', () => {
      const config = defineAuditConfig({
        name: 'Incomplete Subfolder Coverage App',
        paths: { testRoots: ['tests'] },
        vitePlusConfig: {
          test: {
            projects: {
              unit: ['tests']
            }
          }
        }
      });
      const content = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { rules: {} },
          fmt: {},
          staged: {},
          test: {
            projects: [
              { test: { name: 'unit', include: ['tests/unit/**/*.test.ts'] } }
            ]
          }
        });
      `;
      const findings = auditVitePlusConfigContent(content, 'vite.config.ts', config, tempDir);
      const missingRootFinding = findings.find(
        (f) => f.ruleId === 'vite-plus-config-ts' && f.context === 'test.projects.unit.include'
      );
      expect(missingRootFinding).toBeDefined();
    });

    it('C-CFG-66: flags unsynchronized extra ignores in lint.ignorePatterns and purges them on auto-fix', async () => {
      const config = defineAuditConfig({
        name: 'Strict Ignore Sync Test',
        paths: {
          codeRoots: ['src'],
          testRoots: ['tests'],
          ignoreGlobs: ['dist/**']
        }
      });
      setAuditConfig(config, tempDir);

      const unalignedConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {},
            ignorePatterns: [
              'src/cli/**',
              'src/core/**',
              'dist/**'
            ]
          },
          fmt: { ignorePatterns: ['dist/**'] },
          staged: {},
          test: { environment: 'node' }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), unalignedConfig);

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const auditResult = await auditor.audit();
      const extraFindings = auditResult.findings.filter(
        (f) =>
          f.ruleId === 'vite-plus-undeclared-config-entry' && f.context === 'lint.ignorePatterns'
      );
      const unsyncedFinding = extraFindings.find((f) =>
        f.message.includes('Unsynchronized exclusion patterns detected')
      );
      expect(unsyncedFinding).toBeDefined();
      expect(unsyncedFinding?.message).toContain('src/cli/**');

      await auditor.fix();
      const secondAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const secondAudit = await secondAuditor.audit();
      const remainingUnsynced = secondAudit.findings.filter(
        (f) =>
          f.ruleId === 'vite-plus-undeclared-config-entry' &&
          f.context === 'lint.ignorePatterns' &&
          f.message.includes('Unsynchronized exclusion patterns detected')
      );
      expect(remainingUnsynced).toHaveLength(0);

      const fixedContent = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(fixedContent).not.toContain("'src/cli/**'");
      expect(fixedContent).not.toContain("'src/core/**'");
      expect(fixedContent).toContain("'dist/**'");
    });

    it('C-CFG-67: flags missing lint.plugins (vitest, node) and synchronizes them on auto-fix', async () => {
      const config = defineAuditConfig({
        name: 'Lint Plugins Test',
        paths: { srcRoots: ['src'], testRoots: ['tests'], scriptsRoots: ['scripts'] },
        vitePlusConfig: {
          enabled: true,
          lint: {
            enabled: true,
            typeAware: true,
            typeCheck: true,
            plugins: ['vitest', 'node']
          }
        }
      });
      setAuditConfig(config);

      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            options: { typeAware: true, typeCheck: true },
            jsPlugins: ['@francogp/auditor/domain-type-plugin'],
            rules: {}
          },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const auditResult = await auditor.audit();
      const pluginFindings = auditResult.findings.filter(
        (f) => f.ruleId === 'vite-plus-config-lint' && f.context?.startsWith('lint.plugins.')
      );
      expect(pluginFindings).toHaveLength(8);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.vitest')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.node')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.promise')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.unicorn')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.typescript')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.vue')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.import')).toBe(true);
      expect(pluginFindings.some((f) => f.context === 'lint.plugins.jsx-a11y')).toBe(true);

      await auditor.fix();
      const fixedContent = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(fixedContent).toContain("'vitest'");
      expect(fixedContent).toContain("'node'");
      expect(fixedContent).toContain("'promise'");
      expect(fixedContent).toContain("'unicorn'");
      expect(fixedContent).toContain("'typescript'");
      expect(fixedContent).toContain("'vue'");
      expect(fixedContent).toContain("'import'");
      expect(fixedContent).toContain("'jsx-a11y'");

      const secondAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const secondAudit = await secondAuditor.audit();
      const remainingPluginFindings = secondAudit.findings.filter(
        (f) => f.ruleId === 'vite-plus-config-lint' && f.context?.startsWith('lint.plugins.')
      );
      expect(remainingPluginFindings).toHaveLength(0);
    });

    it('C-CFG-68: flags undeclared plugins in vite.config.ts when not declared in audit.config.ts', async () => {
      const config = defineAuditConfig({
        name: 'Undeclared Plugins Test',
        paths: { srcRoots: ['src'], testRoots: ['tests'], scriptsRoots: ['scripts'] },
        vitePlusConfig: {
          enabled: true,
          lint: {
            enabled: true,
            plugins: ['vitest', 'node']
          }
        }
      });
      setAuditConfig(config);

      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            options: { typeAware: true, typeCheck: true },
            plugins: ['vitest', 'node', 'react'],
            jsPlugins: ['@francogp/auditor/domain-type-plugin'],
            rules: {}
          },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const auditResult = await auditor.audit();
      const undeclaredPluginFinding = auditResult.findings.find(
        (f) =>
          f.ruleId === 'vite-plus-undeclared-config-entry' && f.context === 'lint.plugins.react'
      );
      expect(undeclaredPluginFinding).toBeDefined();
      expect(undeclaredPluginFinding?.message).toContain("Undeclared linter plugin 'react'");
    });

    it('C-CFG-62: flags vite-plus-inline-plugins-detected when plugins are declared inline inside vite.config.ts', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        import vue from '@vitejs/plugin-vue';

        export default defineConfig({
          plugins: [vue()],
          lint: {
            options: { typeAware: true, typeCheck: true },
            rules: {}
          },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const auditResult = await auditor.audit();
      const inlinePluginFinding = auditResult.findings.find(
        (f) => f.ruleId === 'vite-plus-inline-plugins-detected'
      );
      expect(inlinePluginFinding).toBeDefined();
      expect(inlinePluginFinding?.message).toContain('Inline Vite plugins detected');
    });

    it('C-CFG-63: auto-fix modularizes functional defineConfig, removing local variable and avoiding shadowing', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        import vue from '@vitejs/plugin-vue';

        export default defineConfig(({ mode }) => {
          const plugins = [vue()];
          return {
            plugins,
            lint: {
              options: { typeAware: true, typeCheck: true },
              rules: {}
            },
            fmt: {},
            staged: {},
            test: { include: ['tests/**/*.test.ts'] }
          };
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const vitePluginsPath = path.join(tempDir, 'vite.plugins.ts');
      expect(fs.existsSync(vitePluginsPath)).toBe(true);
      const vitePluginsContent = fs.readFileSync(vitePluginsPath, 'utf-8');
      expect(vitePluginsContent).toContain("import vue from '@vitejs/plugin-vue'");
      expect(vitePluginsContent).toContain('export const plugins: PluginOption[] = [vue()];');

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");
      expect(updatedConfig).not.toContain('const plugins =');
      expect(updatedConfig).toContain('plugins,');
    });

    it('C-CFG-64: auto-fix migrates plugins.push and conditional push statements from vite.config.ts', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        import vue from '@vitejs/plugin-vue';

        export default defineConfig(({ mode }) => {
          const plugins = [vue()];
          if (mode !== 'test') {
            plugins.push(vue());
          }
          return {
            plugins,
            lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
            fmt: {},
            staged: {},
            test: { include: ['tests/**/*.test.ts'] }
          };
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).not.toContain('plugins.push');
      expect(updatedConfig).not.toContain("mode !== 'test'");
      expect(updatedConfig).not.toContain('const plugins =');
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");
    });

    it('C-CFG-65: auto-fix prunes unused type PluginOption from vite-plus import when plugins are modularized', async () => {
      const rawViteConfig = `
        import { defineConfig, type PluginOption } from 'vite-plus';
        import vue from '@vitejs/plugin-vue';

        export default defineConfig({
          plugins: [vue()],
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).not.toContain('PluginOption');
      expect(updatedConfig).toContain("import { defineConfig } from 'vite-plus'");
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");
    });

    it('C-CFG-66: auto-fix prunes unsynchronized patterns from test.coverage.exclude', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        import { plugins } from './vite.plugins.ts';

        export default defineConfig({
          plugins,
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: {
            include: ['tests/**/*.test.ts'],
            coverage: {
              reportsDirectory: 'scratch/coverage',
              provider: 'v8',
              exclude: ['**/*.d.ts', '**/*.md', '**/*.json', '**/*.scss']
            }
          }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');
      fs.writeFileSync(
        path.join(tempDir, 'vite.plugins.ts'),
        "import type { PluginOption } from 'vite-plus';\nexport const plugins: PluginOption[] = [];\n",
        'utf-8'
      );

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toContain("'**/*.d.ts'");
      expect(updatedConfig).not.toContain("'**/*.md'");
      expect(updatedConfig).not.toContain("'**/*.json'");
      expect(updatedConfig).not.toContain("'**/*.scss'");

      const secondAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const secondResult = await secondAuditor.audit();
      const coverageFindings = secondResult.findings.filter(
        (f) => f.ruleId === 'vite-plus-undeclared-config-entry'
      );
      expect(coverageFindings).toHaveLength(0);
    });

    it('C-CFG-67: auto-fix extracts local helper plugin functions to vite.plugins.ts and removes them from vite.config.ts', async () => {
      const rawViteConfig = `
        import { defineConfig, type Plugin } from 'vite-plus';
        import vue from '@vitejs/plugin-vue';

        function myCustomPlugin(): Plugin {
          return {
            name: 'my-custom-plugin'
          };
        }

        export default defineConfig({
          plugins: [vue(), myCustomPlugin()],
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const vitePluginsPath = path.join(tempDir, 'vite.plugins.ts');
      expect(fs.existsSync(vitePluginsPath)).toBe(true);
      const vitePluginsContent = fs.readFileSync(vitePluginsPath, 'utf-8');
      expect(vitePluginsContent).toContain('function myCustomPlugin(): Plugin');
      expect(vitePluginsContent).toContain(
        'export const plugins: PluginOption[] = [vue(), myCustomPlugin()];'
      );

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).not.toContain('function myCustomPlugin');
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");
      expect(updatedConfig).toContain('plugins,');
    });

    it('C-CFG-68: auto-fix prunes unused types (Plugin, HmrContext) from vite-plus import when helper functions are moved', async () => {
      const rawViteConfig = `
        import { defineConfig, type Plugin, type HmrContext } from 'vite-plus';

        function watcherPlugin(): Plugin {
          return {
            name: 'watcher-plugin',
            handleHotUpdate(ctx: HmrContext) {
              return ctx.modules;
            }
          };
        }

        export default defineConfig({
          plugins: [watcherPlugin()],
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).not.toContain('type Plugin');
      expect(updatedConfig).not.toContain('Plugin,');
      expect(updatedConfig).not.toContain('HmrContext');
      expect(updatedConfig).not.toContain('function watcherPlugin');
      expect(updatedConfig).toContain("import { defineConfig } from 'vite-plus'");
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");
      expect(updatedConfig).not.toContain('HmrContext');
      expect(updatedConfig).toContain("import { defineConfig } from 'vite-plus'");
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");

      const vitePluginsContent = fs.readFileSync(path.join(tempDir, 'vite.plugins.ts'), 'utf-8');
      expect(vitePluginsContent).toContain('Plugin');
      expect(vitePluginsContent).toContain('HmrContext');
      expect(vitePluginsContent).toContain('function watcherPlugin(): Plugin');
    });

    it('C-CFG-69: auto-fix preserves imports in vite.config.ts if used elsewhere while copying them to vite.plugins.ts', async () => {
      const rawViteConfig = `
        import path from 'node:path';
        import { defineConfig, type Plugin } from 'vite-plus';

        function generatorPlugin(): Plugin {
          const filePath = path.resolve('data', 'schema.json');
          return { name: 'gen-plugin' };
        }

        export default defineConfig({
          plugins: [generatorPlugin()],
          resolve: {
            alias: {
              '@': path.resolve(__dirname, 'src')
            }
          },
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toContain("import path from 'node:path'");
      expect(updatedConfig).not.toContain('function generatorPlugin');
      expect(updatedConfig).toContain("import { plugins } from './vite.plugins.ts'");

      const vitePluginsContent = fs.readFileSync(path.join(tempDir, 'vite.plugins.ts'), 'utf-8');
      expect(vitePluginsContent).toContain("import path from 'node:path'");
      expect(vitePluginsContent).toContain('function generatorPlugin(): Plugin');
    });

    it('C-CFG-70: auto-fix updates existing vite.plugins.ts when helper functions were left behind in vite.config.ts', async () => {
      const existingPluginsContent = `import type { PluginOption } from 'vite-plus';\nimport vue from '@vitejs/plugin-vue';\nexport const plugins: PluginOption[] = [vue()];\n`;
      fs.writeFileSync(path.join(tempDir, 'vite.plugins.ts'), existingPluginsContent, 'utf-8');

      const rawViteConfig = `
        import { defineConfig, type Plugin } from 'vite-plus';
        import { plugins } from './vite.plugins.ts';

        function extraPlugin(): Plugin {
          return { name: 'extra-plugin' };
        }

        export default defineConfig({
          plugins,
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).not.toContain('function extraPlugin');
      expect(updatedConfig).not.toContain('type Plugin');

      const updatedPlugins = fs.readFileSync(path.join(tempDir, 'vite.plugins.ts'), 'utf-8');
      expect(updatedPlugins).toContain('function extraPlugin(): Plugin');
      expect(updatedPlugins).toContain("import vue from '@vitejs/plugin-vue'");
    });

    it('C-CFG-71: auto-fix injects run.cache: true and sanitizes empty catch {} blocks in vite.config.ts', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        try {
          // Attempting dynamic configuration
        } catch {}
        export default defineConfig({
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toContain('run: {');
      expect(updatedConfig).toContain('cache: true');
      expect(updatedConfig).not.toContain('catch {}');
      expect(updatedConfig).toContain('/* fallback to default */');
    });

    it('C-CFG-72: auto-fix prunes vue-tsc from devDependencies when replaced by vp check', async () => {
      const pkgPath = path.join(tempDir, 'package.json');
      fs.writeFileSync(
        pkgPath,
        JSON.stringify(
          {
            name: 'test-project',
            version: '1.0.0',
            scripts: {
              check: 'vp check',
              test: 'vp test'
            },
            devDependencies: {
              'vite-plus': '^1.4.0',
              'vue-tsc': '^2.2.0'
            }
          },
          null,
          2
        ),
        'utf-8'
      );

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedPkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
      expect(updatedPkg.devDependencies['vue-tsc']).toBeUndefined();
    });

    it('C-CFG-73: auto-fix injects test overrides for relaxed rule governance in tests', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toContain('overrides:');
      expect(updatedConfig).toContain('**/tests/**');
    });

    it('C-CFG-74: syncViteConfigWithAuditConfig generates explicit return type on outExtensions arrow function for Java-style strong typing', async () => {
      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          pack: {
            entry: ['src/**/*.ts'],
            unbundle: true,
            format: ['esm'],
            target: 'node26',
            dts: true,
            clean: true,
            publint: true,
            attw: { profile: 'esm-only' },
            outExtensions: () => ({ js: '.js', dts: '.d.ts' })
          },
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const mockConfig = defineAuditConfig({
        name: '@francogp/auditor',
        packageDistribution: { enabled: true }
      });
      setAuditConfig(mockConfig, tempDir);

      syncViteConfigWithAuditConfig(tempDir, mockConfig);

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toMatch(
        /outExtensions:\s*\(\)\s*:\s*\{\s*js:\s*string;?\s*dts:\s*string;?\s*\}\s*=>/
      );
    });

    it('C-CFG-75: synchronizeViteConfigAst injects explicit return types on onwarn, bypass, outExtensions, and manualChunks in vite.config.ts', () => {
      const initialConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          pack: {
            outExtensions: () => ({ js: '.js', dts: '.dts' })
          },
          server: {
            proxy: {
              '/api': {
                bypass: (req) => {
                  if (req.url) return req.url;
                  return undefined;
                }
              }
            }
          },
          build: {
            rollupOptions: {
              onwarn(warning, warn) {
                if (warning.code === 'EVAL') return;
                warn(warning);
              },
              output: {
                manualChunks(id) {
                  if (id.includes('node_modules')) return 'vendor';
                  return undefined;
                }
              }
            }
          },
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      const auditConfig = defineAuditConfig({ name: '@francogp/auditor' });
      const synced = synchronizeViteConfigAst(initialConfig, auditConfig, [], [], null);

      expect(synced.modified).toBe(true);
      expect(synced.content).toMatch(/onwarn\s*\(warning,\s*warn\)\s*:\s*void/);
      expect(synced.content).toMatch(/bypass\s*:\s*\(req\)\s*:\s*string\s*\|\s*undefined\s*=>/);
      expect(synced.content).toMatch(/manualChunks\s*\(id\)\s*:\s*string\s*\|\s*undefined/);
      expect(synced.content).toMatch(
        /outExtensions\s*:\s*\(\)\s*:\s*\{\s*js:\s*string;\s*dts:\s*string;\s*\}\s*=>/
      );
    });

    it('C-CFG-75: synchronizeViteConfigAst dynamically injects script overrides from paths.scriptsRoots without hardcoding', () => {
      const initialConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      const auditConfig = defineAuditConfig({
        name: 'custom-project',
        paths: {
          scriptsRoots: ['custom-tools/scripts'],
          cliRoots: ['bin/cli'],
          testRoots: ['specs']
        }
      });
      const synced = synchronizeViteConfigAst(initialConfig, auditConfig, [], [], null);

      expect(synced.modified).toBe(true);
      expect(synced.content).toContain('**/custom-tools/scripts/**');
      expect(synced.content).toContain('**/bin/cli/**');
      expect(synced.content).toContain('**/specs/**');
      expect(synced.content).toContain("'no-console': 'off'");
      expect(synced.content).toContain("'unicorn/prefer-global-this': 'off'");
      expect(synced.content).toContain("'vue/require-typed-ref': 'off'");
    });

    it('C-CFG-76: synchronizeViteConfigAst upgrades explicit-function-return-type when allowExpressions is false or missing', () => {
      const initialConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: {
            rules: {
              '@typescript-eslint/explicit-function-return-type': [
                'error',
                { allowExpressions: false }
              ]
            }
          },
          fmt: {},
          staged: {},
          test: {}
        });
      `;
      const auditConfig = defineAuditConfig({ name: 'upgrade-return-type-test' });
      const synced = synchronizeViteConfigAst(initialConfig, auditConfig, [], [], null);

      expect(synced.modified).toBe(true);
      expect(synced.content).toContain('allowExpressions: true');
    });

    it('C-CFG-77: synchronizeViteConfigAst dynamically injects demo overrides from paths.demoRoots without hardcoding', () => {
      const initialConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: {}
        });
      `;
      const auditConfig = defineAuditConfig({
        name: 'demo-project',
        paths: {
          demoRoots: ['ui-demo']
        }
      });
      const synced = synchronizeViteConfigAst(initialConfig, auditConfig, [], [], null);

      expect(synced.modified).toBe(true);
      expect(synced.content).toContain('**/ui-demo/**');
      expect(synced.content).toContain("'no-console': 'off'");
      expect(synced.content).toContain("'typescript/explicit-function-return-type': 'off'");
    });

    it('C-CFG-78: flags and auto-wires vite.plugins.ts when it exists on disk but is not delegated in vite.config.ts', async () => {
      const pluginsPath = path.join(tempDir, 'vite.plugins.ts');
      fs.writeFileSync(pluginsPath, 'export const plugins = [];\n', 'utf-8');

      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const auditResult = await auditor.audit();
      const finding = auditResult.findings.find(
        (f) => f.ruleId === 'vite-plus-inline-plugins-detected'
      );
      expect(finding).toBeDefined();
      expect(finding?.message).toContain(
        "Modular Vite plugins file 'vite.plugins.ts' exists but is not delegated"
      );

      await auditor.fix();

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toMatch(/import \{ plugins \} from ['"]\.\/vite\.plugins\.ts['"];/);
      expect(updatedConfig).toContain('plugins,');

      const secondAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const postFixResult = await secondAuditor.audit();
      const postFixFinding = postFixResult.findings.find(
        (f) => f.ruleId === 'vite-plus-inline-plugins-detected'
      );
      expect(postFixFinding).toBeUndefined();
    });

    it('C-CFG-79: flags and auto-scaffolds vite.plugins.ts with vue plugin when vue is detected and no plugins file exists', async () => {
      const pkgPath = path.join(tempDir, 'package.json');
      fs.writeFileSync(
        pkgPath,
        JSON.stringify(
          {
            name: 'vue-app',
            dependencies: { vue: '^3.5.0' },
            devDependencies: { 'vite-plus': '^1.4.0' }
          },
          null,
          2
        ),
        'utf-8'
      );

      const rawViteConfig = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          lint: { options: { typeAware: true, typeCheck: true }, rules: {} },
          fmt: {},
          staged: {},
          test: { include: ['tests/**/*.test.ts'] }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), rawViteConfig, 'utf-8');

      const auditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const auditResult = await auditor.audit();
      const finding = auditResult.findings.find(
        (f) => f.ruleId === 'vite-plus-inline-plugins-detected'
      );
      expect(finding).toBeDefined();
      expect(finding?.message).toContain(
        "Vue application detected but modular plugins file 'vite.plugins.ts' is missing"
      );

      await auditor.fix();

      const pluginsPath = path.join(tempDir, 'vite.plugins.ts');
      expect(fs.existsSync(pluginsPath)).toBe(true);
      const pluginsContent = fs.readFileSync(pluginsPath, 'utf-8');
      expect(pluginsContent).toMatch(/import vue from ['"]@vitejs\/plugin-vue['"]/);
      expect(pluginsContent).toContain('vue()');

      const updatedConfig = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(updatedConfig).toMatch(/import \{ plugins \} from ['"]\.\/vite\.plugins\.ts['"];/);
      expect(updatedConfig).toContain('plugins,');

      const secondAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: tempDir });
      const postFixResult = await secondAuditor.audit();
      const postFixFinding = postFixResult.findings.find(
        (f) => f.ruleId === 'vite-plus-inline-plugins-detected'
      );
      expect(postFixFinding).toBeUndefined();
    });

    it('C-CFG-80: canonicalizes @typescript-eslint/* custom rules in SSoT without infinite AST rewrite loops or 4-space oxfmt drift', async () => {
      const customAuditConfig = defineAuditConfig({
        name: 'Legacy Prefix Custom Rule App',
        paths: {
          srcRoots: ['src'],
          testRoots: ['tests']
        },
        vitePlusConfig: {
          enabled: true,
          lint: {
            enabled: true,
            rules: {
              '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }]
            }
          }
        }
      });

      const repoNodeModules = path.resolve(import.meta.dirname, '../node_modules');
      const hoistedNodeModules = path.join(tempDir, 'node_modules');
      if (!fs.existsSync(hoistedNodeModules) && fs.existsSync(repoNodeModules)) {
        fs.symlinkSync(
          repoNodeModules,
          hoistedNodeModules,
          process.platform === 'win32' ? 'junction' : 'dir'
        );
      }

      const appDir = path.join(tempDir, 'packages/sub-app');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(
        path.join(appDir, 'package.json'),
        JSON.stringify({ name: 'sub-app', type: 'module' }, null, 2),
        'utf-8'
      );
      setAuditConfig(customAuditConfig, appDir);

      // Initial scaffolding via ValidateVitePlusConfigAuditor.fix() when vite.config.ts is absent must also emit 2-space Oxfmt output
      const viteConfigPath = path.join(appDir, 'vite.config.ts');
      const suiteAuditor = new ValidateVitePlusConfigAuditor({ projectRoot: appDir });
      await suiteAuditor.fix();

      const firstDiskContent = fs.readFileSync(viteConfigPath, 'utf-8');
      expect(firstDiskContent).toContain("'typescript/consistent-type-imports'");
      expect(firstDiskContent).not.toContain("'@typescript-eslint/consistent-type-imports'");
      // Oxfmt canonical 2-space indentation (not 4-space ts.createPrinter output)
      expect(firstDiskContent).toMatch(/\n {2}lint:\s*\{/);
      expect(firstDiskContent).not.toMatch(/\n {4}lint:\s*\{/);

      // Second sync MUST be strictly idempotent (modified: false) and leave disk bytes untouched
      const secondSync = syncViteConfigWithAuditConfig(appDir, customAuditConfig);
      expect(secondSync.modified).toBe(false);
      expect(fs.readFileSync(viteConfigPath, 'utf-8')).toBe(firstDiskContent);

      // Validator must accept canonicalized rule without flagging vite-plus-undeclared-config-entry
      const findings = auditVitePlusConfigContent(
        firstDiskContent,
        'vite.config.ts',
        customAuditConfig,
        appDir
      );
      expect(findings).toHaveLength(0);

      // Uncanonicalized @typescript-eslint/* key declared in audit.config.ts must NOT emit false-positive vite-plus-undeclared-config-entry
      const preMigrationContent = firstDiskContent.replace(
        "'typescript/consistent-type-imports'",
        "'@typescript-eslint/consistent-type-imports'"
      );
      expect(preMigrationContent).not.toBe(firstDiskContent);
      const preMigrationFindings = auditVitePlusConfigContent(
        preMigrationContent,
        'vite.config.ts',
        customAuditConfig,
        appDir
      );
      expect(
        preMigrationFindings.some((f) => f.ruleId === 'vite-plus-undeclared-config-entry')
      ).toBe(false);

      // Genuinely undeclared custom rule in vite.config.ts must still trigger vite-plus-undeclared-config-entry
      const undeclaredContent = firstDiskContent.replace(
        /(['"])typescript\/consistent-type-imports\1:\s*\[[\s\S]*?\]/,
        "'unicorn/no-null': 'off'"
      );
      expect(undeclaredContent).not.toBe(firstDiskContent);
      const undeclaredFindings = auditVitePlusConfigContent(
        undeclaredContent,
        'vite.config.ts',
        customAuditConfig,
        appDir
      );
      expect(undeclaredFindings.some((f) => f.ruleId === 'vite-plus-undeclared-config-entry')).toBe(
        true
      );
    });

    it('C-CFG-81: validates lint.overrides parity and enforces SSoT declared overrides', () => {
      const customAuditConfig = defineAuditConfig({
        name: 'Overrides Parity Test',
        paths: {
          srcRoots: ['src'],
          testRoots: ['tests']
        },
        vitePlusConfig: {
          enabled: true,
          lint: {
            enabled: true,
            overrides: [
              {
                files: ['src/logic/db/proxyQuery.ts'],
                rules: { 'unicorn/no-thenable': 'off' }
              }
            ]
          }
        }
      });

      const compliantContent = `
        import { defineConfig } from 'vite-plus';
        import { plugins } from './vite.plugins.ts';

        export default defineConfig({
          plugins,
          lint: {
            options: { typeAware: true, typeCheck: true },
            plugins: ['vitest', 'node', 'promise', 'unicorn', 'typescript', 'vue', 'import', 'jsx-a11y'],
            jsPlugins: ['@francogp/auditor/domain-type-plugin'],
            rules: {},
            ignorePatterns: [],
            overrides: [
              {
                files: ['src/logic/db/proxyQuery.ts'],
                rules: { 'unicorn/no-thenable': 'off' }
              }
            ]
          },
          fmt: { sortPackageJson: true, sortImports: true, ignorePatterns: [] }
        });
      `;

      const findings = auditVitePlusConfigContent(
        compliantContent,
        'vite.config.ts',
        customAuditConfig
      );
      // lint.overrides should NOT emit any missing or undeclared override error
      expect(findings.some((f) => f.context === 'lint.overrides')).toBe(false);

      // Missing custom override in vite.config.ts must emit vite-plus-config-ts
      const missingOverrideContent = compliantContent.replace(
        /'src\/logic\/db\/proxyQuery\.ts'/,
        "'src/other/file.ts'"
      );
      const missingFindings = auditVitePlusConfigContent(
        missingOverrideContent,
        'vite.config.ts',
        customAuditConfig
      );
      expect(
        missingFindings.some(
          (f) => f.ruleId === 'vite-plus-config-ts' && f.context === 'lint.overrides'
        )
      ).toBe(true);

      // Undeclared override in vite.config.ts must emit vite-plus-undeclared-config-entry
      expect(
        missingFindings.some(
          (f) => f.ruleId === 'vite-plus-undeclared-config-entry' && f.context === 'lint.overrides'
        )
      ).toBe(true);
    });
  });

  describe('SSoT Coverage Include & Zero-Hardcoded Globs Canary', () => {
    it('flags outdated test.coverage.include against SSoT, repairs it, and prunes conflicting thresholds via synchronizeViteConfigAst', () => {
      const customAuditConfig = defineAuditConfig({
        name: 'ssot-coverage-test',
        paths: {
          srcRoots: ['src'],
          testRoots: ['tests'],
          cliRoots: ['src/cli']
        },
        testCoverage: {
          enabled: true,
          threshold: 85,
          roots: ['src'],
          extensions: ['.ts', '.vue']
        }
      });

      const staleViteConfig = `
        import { defineConfig } from 'vite-plus';
        import { plugins } from './vite.plugins.ts';

        export default defineConfig({
          plugins,
          lint: {
            options: { typeAware: true, typeCheck: true },
            plugins: ['vitest', 'node', 'promise', 'unicorn', 'typescript', 'vue', 'import', 'jsx-a11y'],
            jsPlugins: ['@francogp/auditor/domain-type-plugin'],
            rules: {},
            ignorePatterns: [],
            overrides: []
          },
          fmt: { sortPackageJson: true, sortImports: true, ignorePatterns: [] },
          test: {
            include: ['tests/**/*.{test,spec}.ts'],
            coverage: {
              provider: 'v8',
              reportsDirectory: 'scratch/coverage',
              include: ['src/**/*.ts'],
              thresholds: {
                lines: 80,
                functions: 80,
                branches: 80,
                statements: 80
              }
            }
          }
        });
      `;

      const findingsBefore = auditVitePlusConfigContent(
        staleViteConfig,
        'vite.config.ts',
        customAuditConfig
      );
      expect(
        findingsBefore.some(
          (f) => f.ruleId === 'vite-plus-config-ts' && f.context === 'test.coverage.include'
        )
      ).toBe(true);

      const synced = synchronizeViteConfigAst(
        staleViteConfig,
        customAuditConfig,
        [],
        [],
        null,
        tempDir
      );
      expect(synced.modified).toBe(true);
      expect(synced.content).toContain("include: ['src/**/*.{ts,vue}']");
      expect(synced.content).not.toContain('thresholds:');

      const idempotent = synchronizeViteConfigAst(
        synced.content,
        customAuditConfig,
        [],
        [],
        null,
        tempDir
      );
      expect(idempotent.modified).toBe(false);

      const findingsAfter = auditVitePlusConfigContent(
        synced.content,
        'vite.config.ts',
        customAuditConfig
      );
      expect(findingsAfter.some((f) => f.context === 'test.coverage.include')).toBe(false);
    });

    it('generates canonical vite.config.ts from SSoT without hardcoded auditor-specific pack entries or single-extension coverage', () => {
      const libDir = path.join(tempDir, 'lib');
      fs.mkdirSync(libDir, { recursive: true });
      fs.writeFileSync(path.join(libDir, 'index.ts'), 'export const ok = true;\n', 'utf-8');

      const libAuditConfig = defineAuditConfig({
        name: 'ssot-lib-test',
        paths: {
          srcRoots: ['lib'],
          testRoots: ['spec'],
          cliRoots: []
        },
        packageDistribution: {
          enabled: true
        },
        testCoverage: {
          enabled: true,
          threshold: 90,
          roots: ['lib'],
          extensions: ['.ts', '.vue']
        }
      });

      const generated = buildCanonicalVitePlusConfig(libAuditConfig, tempDir);
      expect(generated).toContain("'lib/**/*.{ts,vue}'");
      expect(generated).toContain("'spec/**/*.{test,spec}.ts'");
      expect(generated).not.toContain('thresholds:');
      expect(generated).not.toContain('src/suites/**/*.ts');
      expect(generated).not.toContain('src/cli/*.ts');
      expect(generated).toContain("'lib/index.ts'");
    });

    it('conditionally includes CANONICAL_GSAP_DOM_RULES only when gsap is declared in package.json', () => {
      fs.writeFileSync(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: 'gsap-host', dependencies: { gsap: '^3.13.0' } }),
        'utf-8'
      );
      clearPackageJsonCache();

      const cfg = defineAuditConfig({
        name: 'gsap-host',
        paths: { srcRoots: ['src'], testRoots: ['tests'], demoRoots: ['demos'] }
      });
      const withGsap = buildCanonicalVitePlusConfig(cfg, tempDir);
      expect(withGsap).toContain('@francogp/domain-type/no-dom-intersection-reveal');
      expect(withGsap).toContain('@francogp/domain-type/no-scroll-mousemove-style-mutation');
      expect(withGsap).toContain('@francogp/domain-type/no-smooth-scroll-into-view');
      expect(withGsap).toContain("'@francogp/domain-type/no-dom-intersection-reveal': 'off'");

      const withGsapFindings = auditVitePlusConfigContent(withGsap, 'vite.config.ts', cfg, tempDir);
      expect(
        withGsapFindings.filter((f) => f.ruleId === 'vite-plus-undeclared-config-entry')
      ).toHaveLength(0);

      fs.writeFileSync(
        path.join(tempDir, 'package.json'),
        JSON.stringify({ name: 'no-gsap-host', dependencies: {} }),
        'utf-8'
      );
      clearPackageJsonCache();
      const withoutGsap = buildCanonicalVitePlusConfig(cfg, tempDir);
      expect(withoutGsap).not.toContain('@francogp/domain-type/no-dom-intersection-reveal');

      const purged = synchronizeViteConfigAst(withGsap, cfg, [], [], null, tempDir);
      expect(purged.modified).toBe(true);
      expect(purged.content).not.toContain('@francogp/domain-type/no-dom-intersection-reveal');
      expect(purged.content).not.toContain(
        '@francogp/domain-type/no-scroll-mousemove-style-mutation'
      );
      expect(purged.content).not.toContain('@francogp/domain-type/no-smooth-scroll-into-view');
    });
  });

  describe('Vite 8 Deprecated css.devSourcemap Detection & Auto-Migration', () => {
    it('flags deprecated css.devSourcemap under vite-plus-config-core', () => {
      const cfg = defineAuditConfig({ name: 'vite8-host' });
      const base = buildCanonicalVitePlusConfig(cfg, tempDir);
      const withDeprecated = base.replace(
        'export default defineConfig({',
        'export default defineConfig({\n  css: {\n    devSourcemap: true\n  },'
      );

      const findings = auditVitePlusConfigContent(withDeprecated, 'vite.config.ts', cfg, tempDir);
      const devSourcemapFindings = findings.filter(
        (f) => f.ruleId === 'vite-plus-config-core' && f.message.includes('css.devSourcemap')
      );
      expect(devSourcemapFindings).toHaveLength(1);
      expect(devSourcemapFindings[0]?.message).toContain('dev.sourcemap.css');
    });

    it('auto-migrates css.devSourcemap to dev.sourcemap.css and removes empty css block via syncViteConfigWithAuditConfig', () => {
      const cfg = defineAuditConfig({ name: 'vite8-host' });
      const base = buildCanonicalVitePlusConfig(cfg, tempDir);
      const withDeprecated = base.replace(
        'export default defineConfig({',
        'export default defineConfig({\n  css: {\n    devSourcemap: true\n  },'
      );
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), withDeprecated, 'utf-8');

      const synced = syncViteConfigWithAuditConfig(tempDir, cfg);
      expect(synced.modified).toBe(true);
      expect(synced.content).not.toContain('devSourcemap');
      expect(synced.content).not.toMatch(/\bcss:\s*\{\s*\}/u);
      expect(synced.content).toContain('dev:');
      expect(synced.content).toContain('sourcemap:');
      expect(synced.content).toContain('css: true');

      const afterFindings = auditVitePlusConfigContent(
        synced.content,
        'vite.config.ts',
        cfg,
        tempDir
      );
      expect(afterFindings.filter((f) => f.message.includes('css.devSourcemap'))).toHaveLength(0);
    });

    it('preserves existing css.preprocessorOptions and dev properties when migrating css.devSourcemap: false', () => {
      const cfg = defineAuditConfig({ name: 'vite8-host' });
      const base = buildCanonicalVitePlusConfig(cfg, tempDir);
      const withBoth = base.replace(
        'export default defineConfig({',
        `export default defineConfig({\n  css: {\n    devSourcemap: false,\n    preprocessorOptions: { scss: { api: 'modern-compiler' } }\n  },\n  dev: {\n    port: 5173\n  },`
      );
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), withBoth, 'utf-8');

      const synced = syncViteConfigWithAuditConfig(tempDir, cfg);
      expect(synced.modified).toBe(true);
      expect(synced.content).not.toContain('devSourcemap');
      expect(synced.content).toContain('preprocessorOptions');
      expect(synced.content).toContain('port: 5173');
      expect(synced.content).toContain('css: false');
    });
  });

  describe('Stable ES2025 Build Target & Auxiliary vite.*.config.* Governance', () => {
    it('flags missing build.target in non-pack vite.config.ts and auto-fixes to es2025', () => {
      const cfg = defineAuditConfig({ name: 'app-host', packageDistribution: { enabled: false } });
      const raw = buildCanonicalVitePlusConfig(cfg, tempDir).replace(
        /build:\s*\{[^}]*\},?\s*/su,
        ''
      );
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), raw, 'utf-8');

      const findings = auditVitePlusConfigContent(raw, 'vite.config.ts', cfg, tempDir);
      expect(
        findings.some((f) => f.ruleId === 'vite-plus-config-core' && f.context === 'build.target')
      ).toBe(true);

      const synced = syncViteConfigWithAuditConfig(tempDir, cfg);
      expect(synced.modified).toBe(true);
      expect(synced.content).toContain("target: 'es2025'");
    });

    it('accepts pack-only vite.config.ts with node26 target and rejects node22 or esnext', () => {
      const cfg = defineAuditConfig({ name: 'lib-host', packageDistribution: { enabled: true } });
      const validPack = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          pack: { target: 'node26', entry: ['src/index.ts'] },
          lint: {},
          fmt: { sortImports: true, sortPackageJson: true },
          test: { environment: 'node' },
          staged: { '*': 'vp check' }
        });
      `;
      const okFindings = auditVitePlusConfigContent(validPack, 'vite.config.ts', cfg, tempDir);
      expect(
        okFindings.some((f) => f.context === 'build.target' || f.context === 'pack.target')
      ).toBe(false);

      const badNodePack = validPack.replace("target: 'node26'", "target: 'node22'");
      const badNodeFindings = auditVitePlusConfigContent(
        badNodePack,
        'vite.config.ts',
        cfg,
        tempDir
      );
      expect(badNodeFindings.some((f) => f.context === 'pack.target')).toBe(true);

      const badEsNextPack = validPack.replace("target: 'node26'", "target: 'esnext'");
      const badEsNextFindings = auditVitePlusConfigContent(
        badEsNextPack,
        'vite.config.ts',
        cfg,
        tempDir
      );
      expect(badEsNextFindings.some((f) => f.context === 'pack.target')).toBe(true);
    });

    it('validates string and array build.target compliance and preserves sibling props on fix', () => {
      const cfg = defineAuditConfig({ name: 'app-host', packageDistribution: { enabled: false } });
      const makeCfg = (targetExpr: string) => `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          build: { outDir: 'dist/ui', sourcemap: true, target: ${targetExpr} },
          lint: {},
          fmt: { sortImports: true, sortPackageJson: true },
          test: { environment: 'node' },
          staged: { '*': 'vp check' }
        });
      `;

      // Valid
      for (const expr of ["'es2025'", "'es2026'", "['es2025', 'chrome130']"]) {
        const f = auditVitePlusConfigContent(makeCfg(expr), 'vite.config.ts', cfg, tempDir);
        expect(f.some((x) => x.context?.startsWith('build.target'))).toBe(false);
      }

      // Invalid literals
      for (const expr of [
        "'esnext'",
        "'es2022'",
        "['es2022', 'chrome130']",
        "['esnext']",
        "['es2025', 'node18']"
      ]) {
        const f = auditVitePlusConfigContent(makeCfg(expr), 'vite.config.ts', cfg, tempDir);
        expect(f.some((x) => x.context === 'build.target')).toBe(true);
      }

      // Auto-fix preserves outDir & sourcemap
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), makeCfg("'es2022'"), 'utf-8');
      const synced = syncViteConfigWithAuditConfig(tempDir, cfg);
      expect(synced.content).toContain("outDir: 'dist/ui'");
      expect(synced.content).toContain('sourcemap: true');
      expect(synced.content).toContain("target: 'es2025'");
    });

    it('reports non-literal build.target as non-fixable and does not overwrite it on fix', async () => {
      const cfg = defineAuditConfig({ name: 'app-host', packageDistribution: { enabled: false } });
      const dynamicCfg = `
        import { defineConfig } from 'vite-plus';
        const resolveTarget = () => 'es2025';
        export default defineConfig({
          build: { outDir: 'dist/ui', target: resolveTarget() },
          lint: {},
          fmt: { sortImports: true, sortPackageJson: true },
          test: { environment: 'node' },
          staged: { '*': 'vp check' }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.config.ts'), dynamicCfg, 'utf-8');

      const checkRes = await new ValidateVitePlusConfigAuditor({ projectRoot: tempDir }).audit();
      const nonLit = checkRes.findings.filter((f) => f.context === 'build.target-non-literal');
      expect(nonLit).toHaveLength(1);
      expect(nonLit[0]?.fixable).toBe(false);

      syncViteConfigWithAuditConfig(tempDir, cfg);
      const after = fs.readFileSync(path.join(tempDir, 'vite.config.ts'), 'utf-8');
      expect(after).toContain('target: resolveTarget()');
    });

    it('discovers, audits (even without vite.config.ts), and fixes auxiliary vite.*.config.* files without injecting root blocks', async () => {
      const uiCfg = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          build: { outDir: 'dist/ui', target: 'es2022' }
        });
      `;
      const pluginCfg = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          build: { outDir: 'dist/plugin', target: 'esnext' },
          css: { devSourcemap: true }
        });
      `;
      const legacyMjsCfg = `
        import { defineConfig } from 'vite-plus';
        export default defineConfig({
          build: { outDir: 'dist/legacy' }
        });
      `;
      fs.writeFileSync(path.join(tempDir, 'vite.ui.config.ts'), uiCfg, 'utf-8');
      fs.writeFileSync(path.join(tempDir, 'vite.plugin.config.ts'), pluginCfg, 'utf-8');
      fs.writeFileSync(path.join(tempDir, 'vite.legacy.config.mjs'), legacyMjsCfg, 'utf-8');

      // Audit WITHOUT root vite.config.ts — auxiliary files must still be scanned and attributed
      const checkRes = await new ValidateVitePlusConfigAuditor({ projectRoot: tempDir }).audit();
      expect(checkRes.status).toBe('failed');
      expect(checkRes.findings.some((f) => f.file === 'vite.ui.config.ts')).toBe(true);
      expect(checkRes.findings.some((f) => f.file === 'vite.plugin.config.ts')).toBe(true);
      expect(checkRes.findings.some((f) => f.file === 'vite.legacy.config.mjs')).toBe(true);
      expect(
        checkRes.findings.some(
          (f) => f.file === 'vite.plugin.config.ts' && f.message.includes('css.devSourcemap')
        )
      ).toBe(true);

      // Fix repairs auxiliary configs without injecting root lint/fmt/test/staged
      await new ValidateVitePlusConfigAuditor({ projectRoot: tempDir }).fix();

      const repairedUi = fs.readFileSync(path.join(tempDir, 'vite.ui.config.ts'), 'utf-8');
      expect(repairedUi).toContain("target: 'es2025'");
      expect(repairedUi).toContain("outDir: 'dist/ui'");
      expect(repairedUi).not.toContain('lint:');
      expect(repairedUi).not.toContain('fmt:');
      expect(repairedUi).not.toContain('test:');
      expect(repairedUi).not.toContain('staged:');

      const repairedPlugin = fs.readFileSync(path.join(tempDir, 'vite.plugin.config.ts'), 'utf-8');
      expect(repairedPlugin).toContain("target: 'es2025'");
      expect(repairedPlugin).not.toContain('devSourcemap');
      expect(repairedPlugin).toContain('css: true');

      const repairedMjs = fs.readFileSync(path.join(tempDir, 'vite.legacy.config.mjs'), 'utf-8');
      expect(repairedMjs).toContain("target: 'es2025'");
      expect(repairedMjs).toContain("outDir: 'dist/legacy'");
    });
  });
});
