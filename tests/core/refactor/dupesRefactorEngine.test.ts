/**
 * tests/core/refactor/dupesRefactorEngine.test.ts
 *
 * Unit tests for DupesRefactorEngine (Clone Triage & Refactoring).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { handleDupesInspect } from '../../../src/cli/refactor_dupes.ts';
import { BaseRefactorEngine } from '../../../src/core/refactor/baseRefactorEngine.ts';
import { DupesRefactorEngine } from '../../../src/core/refactor/dupesRefactorEngine.ts';
import type { TriagedCloneCandidate } from '../../../src/core/refactor/refactorContracts.ts';
import { FallowArchitectureAuditor } from '../../../src/suites/architecture/validate_fallow.ts';

describe('DupesRefactorEngine', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dupes-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('inherits from BaseRefactorEngine and instantiates with canonical subauditor', () => {
    const engine = new DupesRefactorEngine({ projectRoot: tmpDir });
    expect(engine).toBeInstanceOf(BaseRefactorEngine);
    expect(engine.toolId).toBe('auditor-dupes');
    expect(engine.configSectionKey).toBe('fallow');
    expect(engine.getAuditor()).toBeInstanceOf(FallowArchitectureAuditor);
  });

  it('rejects positional string argument with loud contract violation error', () => {
    expect(
      () => new (DupesRefactorEngine as unknown as new (arg: string) => DupesRefactorEngine)(tmpDir)
    ).toThrow('[BaseRefactorEngine Contract Violation]');
  });

  it('creates a canonical RefactorPlan from TriagedCloneCandidate', () => {
    const engine = new DupesRefactorEngine({ projectRoot: tmpDir });
    const candidate: TriagedCloneCandidate = {
      fingerprint: 'fp-123',
      topology: 'cross-file-ts',
      tokenCount: 45,
      lineCount: 10,
      occurrenceCount: 2,
      spread: 1,
      files: ['src/a.ts', 'src/b.ts'],
      instances: [
        { file: 'src/a.ts', start_line: 1, end_line: 10 },
        { file: 'src/b.ts', start_line: 1, end_line: 10 }
      ],
      suggestedName: 'commonLogic',
      isDeadCodeTarget: false
    };

    const plan = engine.createPlan('plan-1', [candidate]);
    expect(plan.version).toBe(1);
    expect(plan.planId).toBe('plan-1');
    expect(plan.action).toBe('extract-shared-function');
    expect(plan.fingerprint).toBe('fp-123');
    expect(plan.functionName).toBe('commonLogic');
    expect(plan.targetFiles).toEqual(['src/a.ts', 'src/b.ts']);
  });

  it('handles discoverInFile and applyPlan safely', async () => {
    fs.mkdirSync(path.join(tmpDir, 'src/shared'), { recursive: true });
    const engine = new DupesRefactorEngine({ projectRoot: tmpDir });
    const plan = engine.createPlan('plan-empty', []);
    const res = await engine.applyPlan(tmpDir, plan);
    expect(res.modifiedFiles).toEqual([]);
  });

  it('CANARY (RED-GREEN): triages real Fallow 4.0.1 clones, flags dead-code targets, and returns [] on clean repo', () => {
    const srcDir = path.join(tmpDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'dupes-canary', version: '1.0.0', type: 'module', main: 'src/a.ts' })
    );
    const sharedBlock = [
      'export function computeScore(items: readonly number[]): number {',
      '  let total = 0;',
      '  for (const item of items) {',
      '    if (item > 10) {',
      '      total += item * 2;',
      '    } else if (item > 0) {',
      '      total += item + 1;',
      '    } else {',
      '      total -= 1;',
      '    }',
      '  }',
      '  return total;',
      '}'
    ].join('\n');
    fs.writeFileSync(
      path.join(srcDir, 'a.ts'),
      sharedBlock + '\nconsole.log(computeScore([1]));\n'
    );
    fs.writeFileSync(path.join(srcDir, 'b.ts'), sharedBlock + '\n');

    const badEngine = new DupesRefactorEngine({ projectRoot: tmpDir });
    const candidates = badEngine.triageCandidates(2);
    expect(candidates.length).toBeGreaterThanOrEqual(1);
    expect(candidates[0]!.occurrenceCount).toBe(2);
    expect(candidates[0]!.topology).toBe('cross-file-ts');
    expect(candidates[0]!.isDeadCodeTarget).toBe(true);

    // Negative: remove duplicate file -> returns []
    fs.rmSync(path.join(srcDir, 'b.ts'));
    const cleanEngine = new DupesRefactorEngine({ projectRoot: tmpDir });
    expect(cleanEngine.triageCandidates(2)).toEqual([]);
  });

  it('CANARY: handleDupesInspect exits 1 loudly for missing fingerprint', () => {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'dupes-inspect-canary', version: '1.0.0', type: 'module' })
    );
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`EXIT:${String(code)}`);
    });
    try {
      expect(() => handleDupesInspect(tmpDir, 'nonexistent-fp', true)).toThrow('EXIT:1');
    } finally {
      exitSpy.mockRestore();
    }
  });
});
