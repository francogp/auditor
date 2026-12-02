/**
 * tests/refactor_harness_compact.test.ts
 *
 * Unit tests verifying compact vs verbose discover output in refactor CLI harness.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';

import {
  runRefactorCliHarness,
  type RefactorCliDefinition
} from '../src/core/refactor/refactorCliHarness.ts';

interface DummyFinding {
  file: string;
  line: number;
  val: string;
}

interface DummyPlan {
  id: string;
  items: DummyFinding[];
}

describe('refactorCliHarness Compact vs Verbose Mode', () => {
  let logSpy: ReturnType<typeof vi.spyOn>;

  const dummyDef: RefactorCliDefinition<DummyFinding, DummyPlan> = {
    toolName: 'auditor:dummy',
    toolDescription: 'Dummy Refactor',
    bannerTitle: 'DUMMY REFACTOR',
    bannerSubtitle: 'Testing Harness Subtitle',
    scanningMessage: 'Scanning for dummies',
    zeroFindingsMessage: 'Zero dummies found',
    tableColumns: [
      { key: 'file', header: 'ARCHIVO', align: 'left', width: 20 },
      { key: 'count', header: 'TOTAL', align: 'right', width: 10 }
    ],
    discoverInFile: (filePath: string) => {
      if (filePath.includes('test.ts')) {
        return [{ file: filePath, line: 10, val: 'foo' }];
      }
      return [];
    },
    engineFactory: () =>
      ({
        getScannableFiles: () => ['src/test.ts'],
        isToolEnabled: () => true
      }) as any,
    buildTableRow: (relFile: string, findings: readonly DummyFinding[]) => ({
      file: relFile,
      count: String(findings.length)
    }),
    buildSummaryMessage: (filesCount: number, allFindings: readonly DummyFinding[]) =>
      `Total: ${allFindings.length} in ${filesCount} files`,
    toDiracItem: (f: DummyFinding) => ({
      file: f.file,
      line: f.line,
      kind: 'dummy',
      originalSnippet: f.val,
      suggestedReplacement: 'bar',
      explanation: 'explanation'
    }),
    createPlan: (id: string, findings: readonly DummyFinding[]) => ({
      id,
      items: [...findings]
    }),
    applyPlan: () => ({ filesChanged: 1, changesApplied: 1 })
  };

  beforeEach(() => {
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it('renders single-line file summaries without Box-Drawing frames in compact discover mode', async () => {
    await runRefactorCliHarness(dummyDef, ['discover', 'file=test.ts']);

    const allLogs = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allLogs).toContain('auditor:dummy discover:');
    expect(allLogs).toContain('Next Action: npm run auditor:dummy inspect <file>');
    expect(allLogs).not.toContain('┌─');
    expect(allLogs).not.toContain('│ ARCHIVO');
  });

  it('renders full Box-Drawing table when human is passed to discover', async () => {
    await runRefactorCliHarness(dummyDef, ['discover', 'file=test.ts', 'human']);

    const allLogs = logSpy.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');
    expect(allLogs).toContain('Scanning for dummies');
    expect(allLogs).toContain('┌─');
    expect(allLogs).toContain('Total: 1 in 1 files');
  });

  it('CANARY: supports "plan" subcommand and writes plan JSON with --write', async () => {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const os = await import('node:os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-plan-'));
    const planTarget = path.join(tmp, 'test-plan.json');

    try {
      await runRefactorCliHarness(dummyDef, ['plan', `write=${planTarget}`]);
      expect(fs.existsSync(planTarget)).toBe(true);
      const content = JSON.parse(fs.readFileSync(planTarget, 'utf-8'));
      expect(content.id).toBeDefined();
      expect(content.items).toBeDefined();
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('delegates discover and inspect to engine.discoverInFile when provided', async () => {
    const engineDiscoverSpy = vi.fn(() => [{ file: 'src/test.ts', line: 5, val: 'from-engine' }]);
    const staticDiscoverSpy = vi.fn(() => []);
    const customDef: RefactorCliDefinition<DummyFinding, DummyPlan> = {
      ...dummyDef,
      discoverInFile: staticDiscoverSpy,
      engineFactory: () =>
        ({
          getScannableFiles: () => ['src/test.ts'],
          isToolEnabled: () => true,
          discoverInFile: engineDiscoverSpy
        }) as any
    };

    await runRefactorCliHarness(customDef, ['discover']);
    await runRefactorCliHarness(customDef, ['inspect', 'src/core/refactor/refactorCliHarness.ts']);

    expect(engineDiscoverSpy).toHaveBeenCalledTimes(2);
    expect(staticDiscoverSpy).not.toHaveBeenCalled();
  });
});
