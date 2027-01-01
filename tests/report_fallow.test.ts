/**
 * tests/report_fallow.test.ts
 *
 * Unit tests for report_fallow CLI tool (categories, formats, and fallow report integration).
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';

import {
  buildMutationFallowConfigPath,
  runFallowReportCli,
  setFallowCommandRunner
} from '../src/cli/report_fallow.ts';

describe('report_fallow CLI Tool', () => {
  let originalArgv: string[];
  let consoleLogSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    originalArgv = [...process.argv];
    consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

    setFallowCommandRunner(<T>(command: string, extraArgs: string[] = []): T | null => {
      let result: Record<string, unknown> = {};
      if (command === 'duplication') {
        result = {
          mirrored_directories: [
            {
              dir_a: 'src/a',
              dir_b: 'src/b',
              shared_files: ['one.ts', 'two.ts', 'three.ts'],
              total_lines: 120
            }
          ],
          findings: [
            {
              rule: 'code-duplication',
              location: { path: 'src/core/a.ts', line: 10 },
              details: {
                token_count: 50,
                instances: [
                  { file: 'src/core/a.ts', start_line: 10 },
                  { file: 'src/core/b.ts', start_line: 20 }
                ]
              }
            }
          ]
        };
      } else if (command === 'dead-code') {
        result = {
          findings: [
            {
              rule: 'unused-file',
              location: { path: 'src/unused.ts' },
              details: { path: 'src/unused.ts' }
            },
            {
              rule: 'unused-export',
              location: { path: 'src/foo.ts', line: 10 },
              details: { path: 'src/foo.ts', line: 10, export_name: 'testExport' }
            },
            {
              rule: 'unused-dependency',
              location: { path: 'package.json', line: 1 },
              details: { package_name: 'unused-dep' }
            },
            {
              rule: 'duplicate-export-alias',
              location: { path: 'src/foo.ts', line: 12 },
              details: {
                path: 'src/foo.ts',
                line: 12,
                local_name: 'Foo',
                export_names: ['Foo', 'FooAlias']
              }
            }
          ]
        };
      } else if (command === 'health') {
        if (extraArgs.includes('--coverage-gaps')) {
          result = {
            coverage_gaps: [
              {
                path: 'src/untested.ts',
                line: 10,
                export_name: 'untestedFn',
                actions: [{ note: 'Missing test' }]
              }
            ]
          };
        } else {
          result = {
            vital_signs: { maintainability_avg: 85 },
            findings: [
              {
                rule: 'high-cognitive-complexity',
                location: { path: 'src/a.ts', line: 10 },
                details: { path: 'src/a.ts', line: 10 }
              }
            ],
            large_functions: [{ path: 'src/a.ts', line: 10, loc: 70 }],
            targets: [{ path: 'src/a.ts' }],
            hotspots: [{ path: 'src/a.ts' }]
          };
        }
      } else if (command === 'security') {
        result = {
          findings: [
            {
              rule: 'code-injection',
              location: { path: 'src/core/eval.ts', line: 12 },
              details: {
                path: 'src/core/eval.ts',
                line: 12,
                cwe: 95,
                category: 'code-injection',
                evidence: 'eval(userInput)'
              }
            }
          ]
        };
      } else if (command === 'architecture') {
        if (extraArgs.includes('--shared-state')) {
          result = {
            imported_writes: [
              {
                property: ['sessionStore', 'currentUser'],
                writer: { path: 'src/domain/user.ts', line: 42, col: 5 }
              }
            ],
            globals: [
              {
                name: 'GLOBAL_CACHE',
                readers: [{ path: 'src/a.ts', line: 10 }],
                writers: [{ path: 'src/b.ts', line: 20 }]
              }
            ]
          };
        } else {
          result = {
            findings: [
              {
                rule: 'circular-dependency',
                location: { path: 'src/a.ts' },
                details: { files: ['src/a.ts', 'src/b.ts'] }
              },
              {
                rule: 'boundary-violation',
                location: { path: 'src/domain/a.ts', line: 5 },
                details: {
                  from_path: 'src/domain/a.ts',
                  to_path: 'src/infra/b.ts',
                  from_zone: 'domain',
                  to_zone: 'infra',
                  line: 5
                }
              }
            ]
          };
        }
      } else if (command === 'mutation') {
        if (extraArgs.includes('tasks')) {
          result = {
            kind: 'mutation-tasks',
            summary: { tasks: 2, survived: 1, no_coverage: 1, stale: 0 },
            tasks: [
              {
                mutant_id: 'mut-1',
                operator: 'BinaryExpression',
                file: 'src/core/calc.ts',
                line: 15,
                status: 'survived'
              }
            ]
          };
        } else if (extraArgs.includes('inspect')) {
          result = {
            kind: 'mutation-inspect',
            mutant_id: extraArgs[1] ?? 'mut-1',
            operator: 'Equality',
            file: 'src/core/auth.ts',
            line: 30,
            status: 'fresh',
            report_status: 'survived',
            receivedArgs: extraArgs
          };
        } else if (extraArgs.includes('--recheck')) {
          result = {
            kind: 'mutation-recheck',
            summary: { score: 1, counts: { total: 1, killed: 1 } },
            mutants: [],
            receivedArgs: extraArgs
          };
        } else if (!extraArgs.includes('--plan')) {
          result = {
            kind: 'mutation-run',
            summary: { score: 0.8, counts: { total: 5, pending: 1, killed: 4, survived: 1 } },
            mutants: [],
            receivedArgs: extraArgs
          };
        } else {
          result = {
            kind: 'mutation-plan',
            counts: { planned: 5, pending: 3 },
            score: 85,
            mutants: [
              {
                id: 'mut-1',
                operator: 'Equality',
                file: 'src/core/auth.ts',
                line: 30,
                status: 'planned'
              }
            ],
            receivedArgs: extraArgs
          };
        }
      } else if (command === 'suppressions') {
        result = {
          total: 1,
          suppressions: [
            {
              line: 10,
              kind: 'unused-export'
            }
          ]
        };
      }
      return result as T;
    });
  });

  afterEach(() => {
    setFallowCommandRunner(null);
    process.argv = originalArgv;
    vi.restoreAllMocks();
  });

  it('runs report for category=dupes in json mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=dupes', '--json'];

    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
    const parsed = JSON.parse(output);
    expect(parsed).toHaveProperty('totalGroups');
    expect(parsed).toHaveProperty('groups');
  });

  it('runs report for category=dead-code in json mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=dead-code', '--json'];

    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
    const parsed = JSON.parse(output);
    expect(parsed).toHaveProperty('unusedFiles');
    expect(parsed).toHaveProperty('circular');
  });

  it('runs report for category=coverage-gaps in json mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=coverage-gaps', '--json'];

    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
    const parsed = JSON.parse(output);
    expect(parsed).toHaveProperty('totalGaps');
  });

  it('runs summary report for category=all in json mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=all', '--json'];

    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
    const parsed = JSON.parse(output);
    expect(parsed).toHaveProperty('maintainability');
    expect(parsed).toHaveProperty('health');
    expect(parsed).toHaveProperty('deadCode');
  });

  it('renders human terminal table for category=dupes', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=dupes', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();
  });

  it('renders human terminal table for category=dead-code', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=dead-code', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();
  });

  it('renders human terminal table for category=health', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=health', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();
  });

  it('renders human terminal table for category=coverage-gaps', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=coverage-gaps', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();
  });

  it('renders human terminal table for category=all', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=all'];
    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();
  });

  it('runs report for category=circular in json and table mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=circular', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();

    process.argv = ['node', 'report_fallow.ts', 'category=circular', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=exports in json and table mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=exports', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();

    process.argv = ['node', 'report_fallow.ts', 'category=exports', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=security in json and table mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=security', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();

    process.argv = ['node', 'report_fallow.ts', 'category=security', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=boundaries in json and table mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=boundaries', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();

    process.argv = ['node', 'report_fallow.ts', 'category=boundaries', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=suppressions in json and table mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=suppressions', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();
    expect(consoleLogSpy).toHaveBeenCalled();

    const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
    const parsed = JSON.parse(output);
    expect(parsed).toHaveProperty('total');
    expect(parsed).toHaveProperty('suppressions');

    process.argv = ['node', 'report_fallow.ts', 'category=suppressions', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=flags in json mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=flags', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=flags in table mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=flags', 'top=5'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('runs report for category=viz in json and terminal mode', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=viz', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();

    process.argv = ['node', 'report_fallow.ts', 'category=viz'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('handles unknown category gracefully', () => {
    process.argv = ['node', 'report_fallow.ts', 'category=unknown'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('supports --cloud flag and category=cloud with --repo option', () => {
    process.argv = ['node', 'report_fallow.ts', '--cloud', '--repo=owner/repo', '--json'];
    expect(() => runFallowReportCli()).not.toThrow();

    process.argv = ['node', 'report_fallow.ts', 'category=cloud', 'human'];
    expect(() => runFallowReportCli()).not.toThrow();
  });

  it('propagates exitCode 1 when cloud command fails', () => {
    setFallowCommandRunner(() => null);
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);
    try {
      process.exitCode = 0;
      process.argv = ['node', 'report_fallow.ts', '--cloud'];
      runFallowReportCli();
      expect(process.exitCode).toBe(1);
    } finally {
      process.exitCode = 0;
      exitSpy.mockRestore();
    }
  });

  describe('Fallow 3.42 Architecture & Mutation Canaries', () => {
    it('canary: runs report for category=shared-state in json and human table mode', () => {
      process.argv = ['node', 'report_fallow.ts', 'category=shared-state', '--json'];
      expect(() => runFallowReportCli()).not.toThrow();
      expect(consoleLogSpy).toHaveBeenCalled();

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      const parsed = JSON.parse(output);
      expect(parsed.totalSharedStateFindings).toBe(2);
      expect(parsed.imported_writes[0].property).toEqual(['sessionStore', 'currentUser']);
      expect(parsed.imported_writes[0].writer.path).toBe('src/domain/user.ts');
      expect(parsed.globals[0].name).toBe('GLOBAL_CACHE');

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=shared-state', 'human'];
      expect(() => runFallowReportCli()).not.toThrow();
      const humanOutput = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(humanOutput).toContain('SHARED STATE ARCHITECTURE (FALLOW)');
      expect(humanOutput).toContain('sessionStore.currentUser');
      expect(humanOutput).toContain('GLOBAL_CACHE');
    });

    it('canary: runs report for category=mutation in json and human table mode', () => {
      process.argv = ['node', 'report_fallow.ts', 'category=mutation', '--json'];
      expect(() => runFallowReportCli()).not.toThrow();
      expect(consoleLogSpy).toHaveBeenCalled();

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      const parsed = JSON.parse(output);
      expect(parsed.kind).toBe('mutation-plan');
      expect(parsed.counts.planned).toBe(5);
      expect(parsed.score).toBe(85);
      expect(parsed.mutants[0].operator).toBe('Equality');
      expect(parsed.mutants[0].file).toBe('src/core/auth.ts');

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=mutation', 'human'];
      expect(() => runFallowReportCli()).not.toThrow();
      const humanOutput = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(humanOutput).toContain('TEST MUTATION ANALYSIS (FALLOW)');
      expect(humanOutput).toContain('Equality');
      expect(humanOutput).toContain('src/core/auth.ts:30');
    });

    it('canary: runs report for category=mutation-tasks in json and human table mode', () => {
      process.argv = ['node', 'report_fallow.ts', 'category=mutation-tasks', '--json'];
      expect(() => runFallowReportCli()).not.toThrow();
      expect(consoleLogSpy).toHaveBeenCalled();

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      const parsed = JSON.parse(output);
      expect(parsed.kind).toBe('mutation-tasks');
      expect(parsed.summary.tasks).toBe(2);
      expect(parsed.tasks[0].operator).toBe('BinaryExpression');

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=mutation-tasks', 'human'];
      expect(() => runFallowReportCli()).not.toThrow();
      const humanOutput = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(humanOutput).toContain('TEST MUTATION ANALYSIS (FALLOW)');
      expect(humanOutput).toContain('BinaryExpression');
      expect(humanOutput).toContain('src/core/calc.ts:15');
    });

    it('canary: supports mutation inspect, recheck, run, and base ref options', () => {
      const cases = [
        {
          argv: [
            'node',
            'report_fallow.ts',
            'category=mutation',
            'inspect',
            'mutant=mut-42',
            '--json'
          ],
          expectedKind: 'mutation-inspect',
          expectedArgs: ['inspect', 'mut-42']
        },
        {
          argv: [
            'node',
            'report_fallow.ts',
            'category=mutation',
            'recheck',
            '--allow-dirty',
            '--json'
          ],
          expectedKind: 'mutation-recheck',
          expectedArgs: ['--recheck', '--allow-dirty']
        },
        {
          argv: ['node', 'report_fallow.ts', 'category=mutation', 'run', 'base=main', '--json'],
          expectedKind: 'mutation-run',
          expectedArgs: ['--base', 'main']
        },
        {
          argv: ['node', 'report_fallow.ts', 'category=mutation', 'base=main', '--json'],
          expectedKind: 'mutation-plan',
          expectedArgs: ['--plan', '--base', 'main']
        }
      ];

      for (const testCase of cases) {
        consoleLogSpy.mockClear();
        process.argv = testCase.argv;
        expect(() => runFallowReportCli()).not.toThrow();
        const parsed = JSON.parse(consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n'));
        expect(parsed.kind).toBe(testCase.expectedKind);
        expect(parsed.receivedArgs).toEqual(testCase.expectedArgs);
      }

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=mutation', 'run', 'base=main'];
      expect(() => runFallowReportCli()).not.toThrow();
      const compactRun = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(compactRun).toContain('Planned: 5');

      consoleLogSpy.mockClear();
      process.argv = [
        'node',
        'report_fallow.ts',
        'category=mutation',
        'inspect',
        'mutant=mut-42',
        'human'
      ];
      expect(() => runFallowReportCli()).not.toThrow();
      const humanInspect = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(humanInspect).toContain('Equality');
      expect(humanInspect).toContain('src/core/auth.ts:30');
      expect(humanInspect).toContain('survived');
      expect(humanInspect).not.toContain('fresh');
    });

    it('canary: executes real node --permission subprocess for category=mutation --json', () => {
      const cliPath = path.resolve(process.cwd(), 'src/cli/report_fallow.ts');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-mutation-canary-'));
      try {
        fs.writeFileSync(
          path.join(tmpDir, 'package.json'),
          JSON.stringify({ name: 'mutation-canary', type: 'module' }),
          'utf8'
        );
        fs.symlinkSync(
          path.join(process.cwd(), 'node_modules'),
          path.join(tmpDir, 'node_modules'),
          'junction'
        );
        fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
        fs.writeFileSync(
          path.join(tmpDir, 'src', 'math.ts'),
          'export function add(a: number, b: number): number { return a + b; }\n',
          'utf8'
        );
        const res = spawnSync(
          process.execPath,
          [
            '--disable-warning=PERM0002',
            '--permission',
            '--allow-fs-read=*',
            '--allow-fs-write=*',
            '--allow-child-process',
            cliPath,
            'category=mutation',
            '--json'
          ],
          {
            cwd: tmpDir,
            encoding: 'utf8'
          }
        );
        expect([0, 1]).toContain(res.status);
        const parsed = JSON.parse(res.stdout.trim());
        expect(parsed).toBeTypeOf('object');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('canary: fails loud when fallow mutation returns null or error payload', () => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => {}) as never);
      try {
        const failureCases = [
          {
            runner: () => null,
            argv: ['node', 'report_fallow.ts', 'category=mutation', 'human'],
            assertOutput: (): void => {
              expect(consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n')).not.toContain(
                '[OK] 0 open mutation tasks'
              );
            }
          },
          {
            runner: () => ({ error: true, message: 'No mutation report found' }) as never,
            argv: ['node', 'report_fallow.ts', 'category=mutation-tasks'],
            assertOutput: (): void => {
              expect(errorSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n')).toContain(
                'No mutation report found'
              );
            }
          },
          {
            runner: () => null,
            argv: ['node', 'report_fallow.ts', 'category=mutation', 'inspect'],
            assertOutput: (): void => {
              expect(errorSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n')).toContain(
                'Missing required mutant=<id>'
              );
            }
          },
          {
            runner: () => null,
            argv: ['node', 'report_fallow.ts', 'category=mutation', 'inspect', '--json'],
            assertOutput: (): void => {
              const missingMutantJson = JSON.parse(
                consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n')
              );
              expect(missingMutantJson.error).toBe(true);
              expect(missingMutantJson.message).toContain('Missing required mutant=<id>');
            }
          }
        ];

        for (const failureCase of failureCases) {
          consoleLogSpy.mockClear();
          errorSpy.mockClear();
          exitSpy.mockClear();
          setFallowCommandRunner(failureCase.runner);
          process.exitCode = 0;
          process.argv = failureCase.argv;
          runFallowReportCli();
          expect(process.exitCode).toBe(1);
          expect(exitSpy).toHaveBeenCalledWith(1);
          failureCase.assertOutput();
        }
      } finally {
        process.exitCode = 0;
        errorSpy.mockRestore();
        exitSpy.mockRestore();
      }
    });

    it('canary: runs report for category=architecture querying fallow architecture command', () => {
      process.argv = ['node', 'report_fallow.ts', 'category=architecture', '--json'];
      expect(() => runFallowReportCli()).not.toThrow();
      expect(consoleLogSpy).toHaveBeenCalled();

      const output = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      const parsed = JSON.parse(output);
      expect(parsed.totalBoundaries).toBe(1);
      expect(parsed.violations[0].from_zone).toBe('domain');
      expect(parsed.violations[0].to_zone).toBe('infra');

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=architecture', 'human'];
      expect(() => runFallowReportCli()).not.toThrow();
      const humanOutput = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(humanOutput).toContain('ARCHITECTURAL BOUNDARIES (FALLOW)');
      expect(humanOutput).toContain('domain → infra');
    });

    it('canary: runs report for category=aliases and category=dupes mirrored_directories', () => {
      process.argv = ['node', 'report_fallow.ts', 'category=aliases', '--json'];
      runFallowReportCli();
      const aliasParsed = JSON.parse(
        consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n')
      );
      expect(aliasParsed.duplicateExportAliasesCount).toBe(1);
      expect(aliasParsed.duplicateExportAliases[0].export_name).toBe('Foo');
      expect(aliasParsed.duplicateExportAliases[0].alias_name).toBe('FooAlias');

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=dupes', '--json'];
      runFallowReportCli();
      const dupesParsed = JSON.parse(
        consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n')
      );
      expect(dupesParsed.totalGroups).toBe(1);
      expect(dupesParsed.mirrored_directories).toHaveLength(1);
      expect(dupesParsed.mirrored_directories[0].dir_a).toBe('src/a');
      expect(dupesParsed.mirrored_directories[0].dir_b).toBe('src/b');

      consoleLogSpy.mockClear();
      process.argv = ['node', 'report_fallow.ts', 'category=dupes', 'human'];
      runFallowReportCli();
      const dupesHuman = consoleLogSpy.mock.calls.map((c: unknown[]) => c[0]).join('\n');
      expect(dupesHuman).toContain('src/a <-> src/b');
    });

    it('canary (real node --permission): executes report_fallow.ts against fallow@4.0.1 fixture', () => {
      const repoRoot = process.cwd();
      const cliPath = path.resolve(repoRoot, 'src/cli/report_fallow.ts');
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-report-fallow-canary-'));

      try {
        fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
        fs.writeFileSync(
          path.join(tmpDir, 'package.json'),
          JSON.stringify({ name: 'report-fallow-canary', type: 'module', version: '1.0.0' }),
          'utf8'
        );
        fs.symlinkSync(
          path.join(repoRoot, 'node_modules'),
          path.join(tmpDir, 'node_modules'),
          'junction'
        );
        fs.writeFileSync(
          path.join(tmpDir, 'src/alias.ts'),
          'export const alpha = 1;\nexport { alpha as alphaAlias };\n',
          'utf8'
        );
        fs.writeFileSync(
          path.join(tmpDir, 'src/index.ts'),
          "import { alpha, alphaAlias } from './alias.ts';\nexport const total = alpha + alphaAlias;\n",
          'utf8'
        );

        const proc = spawnSync(
          process.execPath,
          [
            '--disable-warning=PERM0002',
            '--permission',
            '--allow-fs-read=*',
            '--allow-fs-write=*',
            '--allow-child-process',
            cliPath,
            'category=aliases',
            '--json'
          ],
          {
            cwd: tmpDir,
            encoding: 'utf8'
          }
        );

        expect(proc.status).toBe(0);
        const start = proc.stdout.indexOf('{');
        expect(start).toBeGreaterThanOrEqual(0);
        const parsed = JSON.parse(proc.stdout.slice(start)) as {
          duplicateExportAliasesCount: number;
          duplicateExportAliases: { export_name: string; alias_name: string }[];
        };
        expect(parsed.duplicateExportAliasesCount).toBe(1);
        expect(parsed.duplicateExportAliases[0]?.export_name).toBe('alpha');
        expect(parsed.duplicateExportAliases[0]?.alias_name).toBe('alphaAlias');
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('buildMutationFallowConfigPath strips testRoots/** from ignorePatterns without modifying .fallowrc.json', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-mutation-cfg-'));
      try {
        fs.writeFileSync(
          path.join(tmpDir, '.fallowrc.json'),
          JSON.stringify({
            entry: ['.auditor/audit.config.ts'],
            ignorePatterns: ['.agents/**', 'tests/**', '!.auditor/**']
          }),
          'utf8'
        );
        const cfgPath = buildMutationFallowConfigPath(tmpDir);
        expect(cfgPath).not.toBeNull();
        expect(cfgPath).toContain('scratch');
        const generated = JSON.parse(fs.readFileSync(cfgPath!, 'utf8')) as {
          ignorePatterns: string[];
        };
        expect(generated.ignorePatterns).toEqual(['.agents/**', '!.auditor/**']);

        // Negative case: no testRoot in ignorePatterns returns null
        fs.writeFileSync(
          path.join(tmpDir, '.fallowrc.json'),
          JSON.stringify({ ignorePatterns: ['.agents/**'] }),
          'utf8'
        );
        expect(buildMutationFallowConfigPath(tmpDir)).toBeNull();
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
