/**
 * packages/auditor/tests/validate_similar_code.test.ts
 *
 * Dedicated unit test suite for ValidateSimilarCodeAuditor:
 * - Metadata & rule definitions (fallow-similar-code)
 * - Evaluation logic of similar-code candidate pairs
 * - Intra-file filtering (ignoreSameFile: true vs false)
 * - Clean execution verification (0 errors, passed status)
 */

import childProcess from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vite-plus/test';

import { discoverAuditors } from '../src/cli/auditScanner.ts';
import { setAuditConfig, defineAuditConfig, resetAuditConfig } from '../src/core/auditConfig.ts';
import { renderSimilarCodeWarningBanner } from '../src/core/unifiedTheme.ts';
import {
  ValidateSimilarCodeAuditor,
  SIMILAR_CODE_RULES,
  evaluateSimilarCodeCandidates,
  isSimilarCodeSkipped,
  validateSimilarCodeCompanionLockstep,
  resolveFallowBinary,
  type SimilarCodeCandidate,
  type SimilarCodeStatusOutput
} from '../src/suites/architecture/validate_similar_code.ts';

describe('ValidateSimilarCodeAuditor', () => {
  const scratchDir = path.resolve(
    process.cwd(),
    'scratch/test_similar_code_' + crypto.randomUUID()
  );

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    fs.mkdirSync(scratchDir, { recursive: true });
    setAuditConfig(
      defineAuditConfig({
        name: 'Similar Code Test Project',
        persistence: { engine: 'none' },
        bundle: { enabled: false },
        styles: { zLayersEnabled: false },
        templates: { requireInputIds: false },
        agentPlugin: { enabled: false },
        fallow: {
          enabled: true,
          similarCode: {
            enabled: true,
            threshold: 0.95,
            ignoreSameFile: true
          }
        }
      })
    );
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    if (fs.existsSync(scratchDir)) {
      fs.rmSync(scratchDir, { recursive: true, force: true });
    }
  });

  describe('Metadata & Rules', () => {
    it('declares all expected canonical rules', () => {
      expect(SIMILAR_CODE_RULES).toContain('fallow-similar-code');
      expect(SIMILAR_CODE_RULES).toContain('fallow-similar-code-failed');
    });

    it('initializes with correct id and family', () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      expect(auditor.id).toBe('validate_similar_code');
      expect(auditor.family).toBe('architecture');
      expect(auditor.capabilities.speed).toBe('heavy');
      expect(auditor.capabilities.fix).toBe('none');
    });
  });

  describe('Candidate Evaluation & Intra-File Filtering', () => {
    it('flags similar code candidate across different files', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: 'src/utils/calc.ts', name: 'calcTax', start_line: 10 },
          right: { path: 'src/services/billing.ts', name: 'computeTax', start_line: 45 },
          similarity: 0.98
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: true }, auditor);
      expect(count).toBe(1);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.ruleId).toBe('fallow-similar-code');
      expect(result.findings[0]?.message).toContain('98.0%');
      expect(result.findings[0]?.message).toContain('calcTax');
      expect(result.findings[0]?.message).toContain('computeTax');
    });

    it('filters out intra-file pairs when ignoreSameFile is true', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: 'src/utils/io.ts', name: 'writeFileSync', start_line: 12 },
          right: { path: 'src/utils/io.ts', name: 'writeFile', start_line: 35 },
          similarity: 0.97
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: true }, auditor);
      expect(count).toBe(0);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(0);
      expect(result.status).toBe('passed');
    });

    it('reports intra-file pairs when ignoreSameFile is false', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: 'src/utils/io.ts', name: 'writeFileSync', start_line: 12 },
          right: { path: 'src/utils/io.ts', name: 'writeFile', start_line: 35 },
          similarity: 0.97
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: false }, auditor);
      expect(count).toBe(1);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.ruleId).toBe('fallow-similar-code');
    });

    it('reports candidates in test files by default even when paths.includeTestsInCodeAudit is false', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'Include Tests By Default Project',
          paths: { includeTestsInCodeAudit: false },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        })
      );

      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: 'tests/unit/mockHelper.test.ts', name: 'createMock', start_line: 5 },
          right: {
            path: 'tests/integration/mockHelper.test.ts',
            name: 'createMock',
            start_line: 8
          },
          similarity: 0.99
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: true }, auditor);
      expect(count).toBe(1);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.ruleId).toBe('fallow-similar-code');
      expect(result.status).toBe('failed');
    });

    it('skips candidates when either side is in a test file and fallow.similarCode.includeTests is false', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'Exclude Tests Project',
          paths: { includeTestsInCodeAudit: false },
          fallow: { similarCode: { enabled: true, includeTests: false } },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        })
      );

      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: 'tests/unit/mockHelper.test.ts', name: 'createMock', start_line: 5 },
          right: {
            path: 'tests/integration/mockHelper.test.ts',
            name: 'createMock',
            start_line: 8
          },
          similarity: 0.99
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: true }, auditor);
      expect(count).toBe(0);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(0);
      expect(result.status).toBe('passed');
    });

    it('skips candidates when either side is in an ignored directory', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'Ignored Dirs Project',
          paths: { ignoredDirs: ['external'] },
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false }
        })
      );

      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: 'external/vendored/feature.ts', name: 'doSomething', start_line: 1 },
          right: { path: 'src/feature.ts', name: 'doSomething', start_line: 1 },
          similarity: 0.99
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: true }, auditor);
      expect(count).toBe(0);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(0);
      expect(result.status).toBe('passed');
    });

    it('normalizes absolute candidate paths to relative POSIX paths', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const absLeft = path.resolve(scratchDir, 'src/utils/calc.ts');
      const absRight = path.resolve(scratchDir, 'src/services/billing.ts');

      const candidates: SimilarCodeCandidate[] = [
        {
          left: { path: absLeft, name: 'calcTax', start_line: 10 },
          right: { path: absRight, name: 'computeTax', start_line: 45 },
          similarity: 0.98
        }
      ];

      const count = evaluateSimilarCodeCandidates(candidates, { ignoreSameFile: true }, auditor);
      expect(count).toBe(1);

      const result = await auditor.finishAudit();
      expect(result.findings).toHaveLength(1);
      expect(result.findings[0]?.file).toBe('src/utils/calc.ts');
    });
  });

  describe('Execution Failure Governance (Zero Warning Mandate)', () => {
    it('captures spawnSync ETIMEDOUT during runAudit and reports fallow-similar-code-failed with severity: error', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const spy = vi.spyOn(childProcess, 'execSync').mockImplementation((cmd) => {
        if (typeof cmd === 'string' && cmd.includes('similar-code status')) {
          return JSON.stringify({ kind: 'status', model_ready: true });
        }
        throw new Error('spawnSync /bin/sh ETIMEDOUT');
      });

      await auditor.runAudit();
      spy.mockRestore();

      const result = await auditor.finishAudit();
      expect(result.summary.errors).toBe(1);
      expect(result.summary.warnings).toBe(0);
      expect(result.status).toBe('failed');

      const finding = result.findings.find((f) => f.ruleId === 'fallow-similar-code-failed');
      expect(finding).toBeDefined();
      expect(finding?.severity).toBe('error');
      expect(finding?.message).toContain('ETIMEDOUT');
    });

    it('reports fallow-similar-code-failed with severity: warning when model setup fails', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const spy = vi.spyOn(childProcess, 'execSync').mockImplementation((cmd) => {
        if (typeof cmd === 'string' && cmd.includes('similar-code status')) {
          return JSON.stringify({ kind: 'status', model_ready: false });
        }
        if (typeof cmd === 'string' && cmd.includes('similar-code setup')) {
          throw new Error('Download failed: 404 Not Found');
        }
        return '';
      });

      await auditor.runAudit();
      spy.mockRestore();

      const result = await auditor.finishAudit();
      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(1);
      expect(result.status).toBe('passed');

      const finding = result.findings.find((f) => f.ruleId === 'fallow-similar-code-failed');
      expect(finding).toBeDefined();
      expect(finding?.severity).toBe('warning');
      expect(finding?.context).toBe('manual-setup-required');
      expect(finding?.message).toContain('Failed to automatically initialize or download');
    });

    it('renderSimilarCodeWarningBanner generates a striking box containing the manual setup command', () => {
      const banner = renderSimilarCodeWarningBanner();
      expect(banner).toContain('⚠️  ATTENTION: VECTOR SIMILAR CODE ANALYSIS NOT AVAILABLE');
      expect(banner).toContain('fallow similar-code setup --local --yes');
      expect(banner).toContain('AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS=1');
      expect(banner).toContain('╔══════════════════════════════════');
      expect(banner).toContain('╚══════════════════════════════════');
    });
  });

  describe('Clean Execution', () => {
    it('passes with zero errors when no semantic duplicates exist', async () => {
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      evaluateSimilarCodeCandidates([], { ignoreSameFile: true }, auditor);

      const result = await auditor.finishAudit();
      expect(result.summary.errors).toBe(0);
      expect(result.status).toBe('passed');
    });
  });

  describe('Skip-Similar Environment Variable & CI/Deploy Bypassing', () => {
    it('detects environment variables in isSimilarCodeSkipped', () => {
      delete process.env.AUDITOR_ENV;
      delete process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS;
      delete process.env.AUDIT_SKIP_SIMILAR;
      expect(isSimilarCodeSkipped()).toBe(false);

      process.env.AUDITOR_ENV = 'production';
      expect(isSimilarCodeSkipped()).toBe(true);
      delete process.env.AUDITOR_ENV;

      process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS = '1';
      expect(isSimilarCodeSkipped()).toBe(true);
      delete process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS;

      process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS = 'true';
      expect(isSimilarCodeSkipped()).toBe(true);
      delete process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS;

      process.env.AUDIT_SKIP_SIMILAR = '1';
      expect(isSimilarCodeSkipped()).toBe(true);
      delete process.env.AUDIT_SKIP_SIMILAR;

      process.env.AUDIT_SKIP_SIMILAR = 'true';
      expect(isSimilarCodeSkipped()).toBe(true);
      delete process.env.AUDIT_SKIP_SIMILAR;
    });

    it('skips execution cleanly with zero errors when isSimilarCodeSkipped is active', async () => {
      process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS = 'true';
      const auditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });

      await auditor.runAudit();
      delete process.env.AUDITOR_SKIP_SIMILAR_CODE_VECTOR_ANALYSIS;

      const result = await auditor.finishAudit();
      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.status).toBe('skipped');
      expect(result.metrics['Status'] ?? result.metrics['Estado']).toBe('SKIPPED ⏭️');
    });

    it('excludes validate_similar_code from discovery when skipSimilar is true', async () => {
      const allTasks = await discoverAuditors();
      const hasSimilarCodeInAll = allTasks.some((t) => t.id === 'validate_similar_code');
      expect(hasSimilarCodeInAll).toBe(true);

      const skippedTasks = await discoverAuditors({ skipSimilar: true });
      const hasSimilarCodeInSkipped = skippedTasks.some((t) => t.id === 'validate_similar_code');
      expect(hasSimilarCodeInSkipped).toBe(false);
    });

    it('CANARY: gates cleanly via fallow.enabled = false and runs real fallow similar-code if Candle model is cached', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'Similar Code Gated Project',
          persistence: { engine: 'none' },
          bundle: { enabled: false },
          styles: { zLayersEnabled: false },
          templates: { requireInputIds: false },
          agentPlugin: { enabled: false },
          fallow: { enabled: true, similarCode: { enabled: false } }
        }),
        scratchDir
      );

      const gatedAuditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
      const gatedResult = await gatedAuditor.audit();
      expect(gatedResult.summary.errors).toBe(0);
      expect(gatedResult.status).toBe('skipped');

      const hfHubDir = path.join(
        process.env.XDG_CACHE_HOME ?? path.join(process.env.HOME ?? '', '.cache'),
        'huggingface',
        'hub'
      );
      const hasCachedModel =
        fs.existsSync(hfHubDir) &&
        fs.readdirSync(hfHubDir).some((entry) => entry.startsWith('models--'));

      if (hasCachedModel) {
        setAuditConfig(
          defineAuditConfig({
            name: 'Similar Code Real Binary Project',
            paths: { codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false },
            fallow: {
              enabled: true,
              similarCode: { enabled: true, threshold: 0.85, minLines: 3 }
            }
          })
        );
        fs.mkdirSync(path.join(scratchDir, 'src'), { recursive: true });
        fs.writeFileSync(
          path.join(scratchDir, 'src/a.ts'),
          'export function sumA(list: number[]): number {\n  let total = 0;\n  for (const n of list) total += n;\n  return total;\n}\n',
          'utf-8'
        );
        fs.writeFileSync(
          path.join(scratchDir, 'src/b.ts'),
          'export function sumB(items: number[]): number {\n  let acc = 0;\n  for (const x of items) acc += x;\n  return acc;\n}\n',
          'utf-8'
        );
        const realAuditor = new ValidateSimilarCodeAuditor({ projectRoot: scratchDir });
        const realResult = await realAuditor.audit();
        expect(realResult.id).toBe('validate_similar_code');
      }
    });

    it('detects companion major version mismatch and accepts matching Fallow 4.x companion', () => {
      const mismatch = validateSimilarCodeCompanionLockstep(
        { model_ready: true, companion_version: '3.59.1' },
        '4.0.1'
      );
      expect(mismatch).toContain('Companion version mismatch');
      expect(mismatch).toContain('3.59.1');
      expect(mismatch).toContain('4.0.1');

      const matching = validateSimilarCodeCompanionLockstep(
        { model_ready: true, companion_version: '4.0.1' },
        '4.0.1'
      );
      expect(matching).toBeNull();
    });

    it('CANARY: parses real fallow similar-code status --format json v4 fields', () => {
      const fallowBin = resolveFallowBinary(process.cwd());
      expect(fallowBin).toBeTruthy();
      const raw = childProcess.execSync(`node "${fallowBin}" similar-code status --format json`, {
        cwd: process.cwd(),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore']
      });
      const parsed = JSON.parse(raw) as SimilarCodeStatusOutput;
      expect(parsed.companion_version).toBeDefined();
      expect(parsed.companion_protocol_version).toBeGreaterThanOrEqual(2);
      expect(parsed.embedding_semantics_version).toBeGreaterThanOrEqual(2);
      expect(validateSimilarCodeCompanionLockstep(parsed, '4.0.1')).toBeNull();
    });
  });
});
