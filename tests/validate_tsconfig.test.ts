import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { validateAuditorConstruction } from '../src/core/auditorContractConformance.ts';
import {
  ValidateTsconfigAuditor,
  TSCONFIG_RULES,
  CANONICAL_TSCONFIG,
  type TsConfigShape
} from '../src/suites/architecture/validate_tsconfig.ts';

describe('ValidateTsconfigAuditor', () => {
  let tmpDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-tsconfig-test-'));
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* non-fatal test cleanup */
    }
  });

  describe('Contract Conformance & Metadata', () => {
    it('fulfills BaseAuditor metadata and construction contract', () => {
      const auditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      validateAuditorConstruction(auditor);
      expect(auditor.id).toBe('validate_tsconfig');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds).toEqual(TSCONFIG_RULES);
      expect(auditor.description.length).toBeLessThanOrEqual(60);
    });
  });

  describe('Clean Path Execution', () => {
    it('passes with zero errors on canonical baseline configuration', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      fs.writeFileSync(tsconfigPath, JSON.stringify(CANONICAL_TSCONFIG, null, 2), 'utf8');

      const auditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const result = await auditor.audit();

      expect(result.status).toBe('passed');
      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.findings).toHaveLength(0);
    });
  });

  describe('Canary Tests & Auto-Repair', () => {
    it('Canary 1 (Missing Config): reports error in check mode and scaffolds in fix mode', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      expect(fs.existsSync(tsconfigPath)).toBe(false);

      // Check mode
      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(checkResult.summary.errors).toBe(1);
      expect(checkResult.findings[0]?.ruleId).toBe('tsconfig-missing');

      // Fix mode
      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);
      expect(fs.existsSync(tsconfigPath)).toBe(true);

      const created = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(created.compilerOptions?.strict).toBe(true);
      expect(created.compilerOptions?.moduleResolution).toBe('bundler');
    });

    it('Canary 2 (Syntax Error): detects malformed JSON and reports tsconfig-syntax', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      fs.writeFileSync(tsconfigPath, '{ compilerOptions: { unclosed: }', 'utf8');

      const auditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const result = await auditor.audit();
      expect(result.status).toBe('failed');
      expect(result.findings.some((f) => f.ruleId === 'tsconfig-syntax')).toBe(true);
    });

    it('Canary 3 (Anti-Castration Mandate): detects missing strict options and re-injects in fix mode', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const degraded: TsConfigShape = {
        compilerOptions: {
          target: 'ES2025',
          strict: false,
          noImplicitAny: false,
          noUncheckedIndexedAccess: false,
          moduleResolution: 'bundler'
        },
        include: ['src/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(degraded, null, 2), 'utf8');

      // Check mode
      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const strictViolations = checkResult.findings.filter(
        (f) => f.ruleId === 'tsconfig-missing-strict-compiler-option'
      );
      expect(strictViolations).toHaveLength(5);

      // Fix mode
      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.summary.errors).toBe(0);

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.compilerOptions?.strict).toBe(true);
      expect(repaired.compilerOptions?.noImplicitAny).toBe(true);
      expect(repaired.compilerOptions?.noUncheckedIndexedAccess).toBe(true);
      expect(repaired.compilerOptions?.verbatimModuleSyntax).toBe(true);
      expect(repaired.compilerOptions?.useUnknownInCatchVariables).toBe(true);
    });

    it('Canary 4 (Module Resolution): detects outdated resolution and auto-repairs to bundler', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const nonBundler: TsConfigShape = {
        compilerOptions: {
          strict: true,
          noImplicitAny: true,
          noUncheckedIndexedAccess: true,
          verbatimModuleSyntax: true,
          useUnknownInCatchVariables: true,
          moduleResolution: 'classic'
        },
        include: ['src/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(nonBundler, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(
        checkResult.findings.some(
          (f) =>
            f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
            f.message.includes('moduleResolution')
        )
      ).toBe(true);

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      await fixAuditor.fix();

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.compilerOptions?.moduleResolution).toBe('bundler');
    });

    it('Canary 5 (Banned Options): detects suppressImplicitAnyIndexErrors and removes in fix mode', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const banned: TsConfigShape = {
        compilerOptions: {
          target: 'ES2025',
          strict: true,
          noImplicitAny: true,
          noUncheckedIndexedAccess: true,
          verbatimModuleSyntax: true,
          useUnknownInCatchVariables: true,
          moduleResolution: 'bundler',
          suppressImplicitAnyIndexErrors: true,
          noImplicitThis: false
        },
        include: ['src/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(banned, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const bannedViolations = checkResult.findings.filter(
        (f) => f.ruleId === 'tsconfig-banned-option'
      );
      expect(bannedViolations).toHaveLength(2);

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      await fixAuditor.fix();

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.compilerOptions?.suppressImplicitAnyIndexErrors).toBeUndefined();
      expect(repaired.compilerOptions?.noImplicitThis).toBeUndefined();
    });

    it('Canary 6 (Source Include): detects missing src in include and adds in fix mode', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const missingSrc: TsConfigShape = {
        compilerOptions: {
          target: 'ES2025',
          strict: true,
          noImplicitAny: true,
          noUncheckedIndexedAccess: true,
          verbatimModuleSyntax: true,
          useUnknownInCatchVariables: true,
          moduleResolution: 'bundler'
        },
        include: ['tests/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(missingSrc, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(checkResult.findings.some((f) => f.ruleId === 'tsconfig-missing-source-include')).toBe(
        true
      );

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      await fixAuditor.fix();

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.include).toContain('src/**/*');
    });

    it('Canary 7 (Secondary tsconfig.*.json & Dead Legacy Include Cleanup): scans tsconfig.*.json and purges dead vitest.config.ts', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const tsconfigAppPath = path.join(tmpDir, 'tsconfig.app.json');
      const rootCfg: TsConfigShape = {
        ...CANONICAL_TSCONFIG,
        include: ['src/**/*', 'vitest.config.ts']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(rootCfg, null, 2), 'utf8');
      fs.writeFileSync(tsconfigAppPath, JSON.stringify(CANONICAL_TSCONFIG, null, 2), 'utf8');

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.include).not.toContain('vitest.config.ts');
    });

    it('Canary 8 (Target Minimum ES2025 Mandate): detects outdated target ES2022 and upgrades to ES2025 in fix mode', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const outdatedTarget: TsConfigShape = {
        compilerOptions: {
          target: 'ES2022',
          strict: true,
          noImplicitAny: true,
          noUncheckedIndexedAccess: true,
          verbatimModuleSyntax: true,
          useUnknownInCatchVariables: true,
          moduleResolution: 'bundler'
        },
        include: ['src/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(outdatedTarget, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const targetViolations = checkResult.findings.filter(
        (f) =>
          f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
          f.message.includes('compilerOptions.target')
      );
      expect(targetViolations).toHaveLength(1);

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.compilerOptions?.target).toBe('ES2025');
    });

    it('Canary 9 (Vite+ TS Extensions Interop): auto-repairs NodeNext to bundler and enables allowImportingTsExtensions when Vite+ is present', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const viteConfigPath = path.join(tmpDir, 'vite.config.ts');
      fs.writeFileSync(viteConfigPath, 'export default {};', 'utf8');

      const outdatedViteTsconfig: TsConfigShape = {
        compilerOptions: {
          target: 'ES2025',
          strict: true,
          noImplicitAny: true,
          noUncheckedIndexedAccess: true,
          verbatimModuleSyntax: true,
          useUnknownInCatchVariables: true,
          moduleResolution: 'NodeNext'
        },
        include: ['src/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(outdatedViteTsconfig, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(
        checkResult.findings.some((f) => f.ruleId === 'tsconfig-missing-strict-compiler-option')
      ).toBe(true);

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);

      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.compilerOptions?.moduleResolution).toBe('bundler');
      expect(repaired.compilerOptions?.allowImportingTsExtensions).toBe(true);
      expect(repaired.compilerOptions?.noEmit).toBe(true);
    });

    it('Canary 10 (Undeclared Exclude): detects undeclared exclusion patterns in exclude and reports tsconfig-undeclared-config-entry', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const tsconfigWithExclude: TsConfigShape = {
        ...CANONICAL_TSCONFIG,
        exclude: ['src/unauthorized_broken_dir/**']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(tsconfigWithExclude, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const violations = checkResult.findings.filter(
        (f) => f.ruleId === 'tsconfig-undeclared-config-entry'
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]?.severity).toBe('error');
      expect(violations[0]?.message).toContain(
        "Undeclared exclusion 'src/unauthorized_broken_dir/**'"
      );
    });

    it('Canary 11 (Dead Include/Files Entries): detects non-existent literal paths in tsconfig.json and tsconfig.*.json and prunes them in fix mode while preserving globs and existing files', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const tsconfigNodePath = path.join(tmpDir, 'tsconfig.node.json');
      const existingFile = path.join(tmpDir, 'vite.config.ts');
      fs.writeFileSync(existingFile, 'export default {};', 'utf8');

      const rootCfg: TsConfigShape = {
        ...CANONICAL_TSCONFIG,
        include: ['src/**/*', 'supabase/setup_supabase.ts', 'vite.config.ts'],
        files: ['missing/entry.ts', 'vite.config.ts']
      };
      const nodeCfg: TsConfigShape = {
        compilerOptions: {
          strict: true
        },
        include: ['vite.config.ts', 'scripts/deleted_helper.ts']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(rootCfg, null, 2), 'utf8');
      fs.writeFileSync(tsconfigNodePath, JSON.stringify(nodeCfg, null, 2), 'utf8');

      const checkAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const deadViolations = checkResult.findings.filter(
        (f) => f.ruleId === 'tsconfig-dead-include-entry'
      );
      expect(deadViolations).toHaveLength(3);
      expect(deadViolations.map((v) => v.context)).toStrictEqual([
        'supabase/setup_supabase.ts',
        'missing/entry.ts',
        'scripts/deleted_helper.ts'
      ]);

      const fixAuditor = new ValidateTsconfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);

      const repairedRoot = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repairedRoot.include).toStrictEqual(['src/**/*', 'vite.config.ts']);
      expect(repairedRoot.files).toStrictEqual(['vite.config.ts']);

      const repairedNode = JSON.parse(fs.readFileSync(tsconfigNodePath, 'utf8')) as TsConfigShape;
      expect(repairedNode.include).toStrictEqual(['vite.config.ts']);
      expect(repairedNode.compilerOptions?.target).toBe('ES2025');
      expect(repairedNode.compilerOptions?.noImplicitAny).toBe(true);
    });

    it('Canary 12 (Preview ESNext Rejected & ES2026+ Accepted): rejects ESNext, omitted target, and ES2024; accepts ES2025 and ES2026', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const withEsNext: TsConfigShape = {
        compilerOptions: {
          target: 'ESNext',
          strict: true,
          noImplicitAny: true,
          noUncheckedIndexedAccess: true,
          verbatimModuleSyntax: true,
          useUnknownInCatchVariables: true,
          moduleResolution: 'bundler'
        },
        include: ['src/**/*']
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(withEsNext, null, 2), 'utf8');

      const esNextCheck = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).audit();
      expect(esNextCheck.status).toBe('failed');
      expect(
        esNextCheck.findings.some(
          (f) =>
            f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
            f.message.includes('compilerOptions.target')
        )
      ).toBe(true);

      const fixResult = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).fix();
      expect(fixResult.status).toBe('passed');
      const repaired = JSON.parse(fs.readFileSync(tsconfigPath, 'utf8')) as TsConfigShape;
      expect(repaired.compilerOptions?.target).toBe('ES2025');

      const withEs2026: TsConfigShape = {
        ...withEsNext,
        compilerOptions: { ...withEsNext.compilerOptions, target: 'ES2026' }
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(withEs2026, null, 2), 'utf8');
      const es2026Check = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).audit();
      expect(es2026Check.status).toBe('passed');
      expect(es2026Check.findings).toHaveLength(0);

      for (const badTarget of [undefined, 'ES2022', 'ES2024']) {
        const opts = { ...withEsNext.compilerOptions };
        if (badTarget === undefined) {
          delete opts.target;
        } else {
          opts.target = badTarget;
        }
        fs.writeFileSync(
          tsconfigPath,
          JSON.stringify({ ...withEsNext, compilerOptions: opts }, null, 2),
          'utf8'
        );
        const badCheck = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).audit();
        expect(badCheck.status).toBe('failed');
        expect(
          badCheck.findings.some(
            (f) =>
              f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
              f.message.includes('compilerOptions.target')
          )
        ).toBe(true);
      }
    });

    it('Canary 13 (Solution-Style tsconfig.json Exempt): skips target and strict options when files is [] and references is non-empty', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      const solutionCfg: TsConfigShape = {
        files: [],
        references: [{ path: './tsconfig.app.json' }]
      };
      fs.writeFileSync(tsconfigPath, JSON.stringify(solutionCfg, null, 2), 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'tsconfig.app.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2025',
              strict: true,
              noImplicitAny: true,
              noUncheckedIndexedAccess: true,
              verbatimModuleSyntax: true,
              useUnknownInCatchVariables: true,
              moduleResolution: 'bundler'
            },
            include: ['src/**/*']
          },
          null,
          2
        ),
        'utf8'
      );

      const result = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).audit();
      expect(result.status).toBe('passed');
      expect(result.findings).toHaveLength(0);
    });

    it('Canary 14 (Secondary tsconfig.*.json with extends vs without extends): validates target, strict overrides, and noImplicitThis without forcing Vite+ bundler options', async () => {
      const tsconfigPath = path.join(tmpDir, 'tsconfig.json');
      fs.writeFileSync(
        tsconfigPath,
        JSON.stringify(
          {
            ...CANONICAL_TSCONFIG,
            compilerOptions: { ...CANONICAL_TSCONFIG.compilerOptions, target: 'ES2025' }
          },
          null,
          2
        ),
        'utf8'
      );

      // Child WITH extends inheriting target cleanly
      fs.writeFileSync(
        path.join(tmpDir, 'tsconfig.inherited.json'),
        JSON.stringify({ extends: './tsconfig.json', compilerOptions: { noEmit: false } }, null, 2),
        'utf8'
      );
      // Child WITH extends overriding target with ESNext and strict: false
      fs.writeFileSync(
        path.join(tmpDir, 'tsconfig.badext.json'),
        JSON.stringify(
          {
            extends: './tsconfig.json',
            compilerOptions: { target: 'ESNext', strict: false }
          },
          null,
          2
        ),
        'utf8'
      );
      // Standalone secondary configs WITHOUT extends (emitting NodeNext)
      fs.writeFileSync(
        path.join(tmpDir, 'tsconfig.server.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2024',
              moduleResolution: 'NodeNext',
              noImplicitThis: false
            },
            include: ['src/**/*']
          },
          null,
          2
        ),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'tsconfig.plugin.json'),
        JSON.stringify(
          {
            compilerOptions: {
              target: 'ES2022',
              strict: true,
              noImplicitAny: true,
              noUncheckedIndexedAccess: true,
              verbatimModuleSyntax: true,
              useUnknownInCatchVariables: true
            },
            include: ['src/**/*']
          },
          null,
          2
        ),
        'utf8'
      );

      const checkResult = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).audit();
      expect(checkResult.status).toBe('failed');
      expect(checkResult.findings.some((f) => f.file === 'tsconfig.inherited.json')).toBe(false);
      expect(
        checkResult.findings.some(
          (f) =>
            f.file === 'tsconfig.badext.json' &&
            f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
            f.message.includes('compilerOptions.target')
        )
      ).toBe(true);
      expect(
        checkResult.findings.some(
          (f) =>
            f.file === 'tsconfig.badext.json' &&
            f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
            f.message.includes('compilerOptions.strict')
        )
      ).toBe(true);
      expect(
        checkResult.findings.some(
          (f) =>
            f.file === 'tsconfig.server.json' &&
            f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
            f.message.includes('compilerOptions.target')
        )
      ).toBe(true);
      expect(
        checkResult.findings.some(
          (f) => f.file === 'tsconfig.server.json' && f.ruleId === 'tsconfig-banned-option'
        )
      ).toBe(true);
      expect(
        checkResult.findings.some(
          (f) =>
            f.file === 'tsconfig.plugin.json' &&
            f.ruleId === 'tsconfig-missing-strict-compiler-option' &&
            f.message.includes('compilerOptions.target')
        )
      ).toBe(true);

      const fixResult = await new ValidateTsconfigAuditor({ projectRoot: tmpDir }).fix();
      expect(fixResult.status).toBe('passed');

      const repairedServer = JSON.parse(
        fs.readFileSync(path.join(tmpDir, 'tsconfig.server.json'), 'utf8')
      ) as TsConfigShape;
      expect(repairedServer.compilerOptions?.target).toBe('ES2025');
      expect(repairedServer.compilerOptions?.noImplicitThis).toBeUndefined();
      // Must NOT force bundler/allowImportingTsExtensions/noEmit onto secondary emitting configs
      expect(repairedServer.compilerOptions?.moduleResolution).toBe('NodeNext');
      expect(repairedServer.compilerOptions?.allowImportingTsExtensions).toBeUndefined();
      expect(repairedServer.compilerOptions?.noEmit).toBeUndefined();

      const repairedBadExt = JSON.parse(
        fs.readFileSync(path.join(tmpDir, 'tsconfig.badext.json'), 'utf8')
      ) as TsConfigShape;
      expect(repairedBadExt.compilerOptions?.target).toBe('ES2025');
      expect(repairedBadExt.compilerOptions?.strict).toBe(true);
    });
  });
});
