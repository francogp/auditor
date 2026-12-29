/**
 * packages/auditor/tests/validate_fallow.test.ts
 *
 * Exhaustive unit tests for FallowArchitectureAuditor (validate_fallow)
 * and mapFallowJson mapping engine.
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { resetAuditConfig, setAuditConfig, defineAuditConfig } from '../src/core/auditConfig.ts';
import {
  FallowArchitectureAuditor,
  FALLOW_RULES,
  FALLOW_RULE_DESCRIPTIONS,
  buildFallowCliArgs,
  toFallowCliDuplicationMode,
  mapFallowJson,
  type FallowAuditData
} from '../src/suites/architecture/validate_fallow.ts';

describe('FallowArchitectureAuditor (validate_fallow)', () => {
  let tempDir: string;

  beforeEach(async () => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'validate-fallow-test-'));
  });

  afterEach(async () => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  describe('Metadata & Catalog', () => {
    it('initializes with canonical metadata and capabilities', () => {
      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      expect(auditor.id).toBe('validate_fallow');
      expect(auditor.name).toBe('Fallow Architecture & Refactoring Targets');
      expect(auditor.family).toBe('architecture');
      expect(auditor.capabilities.speed).toEqual(['light', 'heavy', 'full']);
      expect(auditor.capabilities.changedOnly).toBe(true);
    });

    it('declares exactly 12 active rules without deprecated micro-complexity rules', () => {
      expect(FALLOW_RULES).toHaveLength(12);
      expect(FALLOW_RULES).not.toContain('fallow-complexity');
      expect(FALLOW_RULES).not.toContain('fallow-cognitive-complexity');
      expect(FALLOW_RULES).not.toContain('fallow-cyclomatic-complexity');
      expect(FALLOW_RULES).toContain('fallow-refactoring-targets');
      expect(FALLOW_RULES).toContain('fallow-duplicate-export-alias');
    });

    it('declares 100% of rules in ruleDescriptions matching FALLOW_RULES', () => {
      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      for (const ruleId of FALLOW_RULES) {
        expect(auditor.ruleDescriptions?.[ruleId]).toBeDefined();
        expect(FALLOW_RULE_DESCRIPTIONS[ruleId]).toBeDefined();
      }
    });

    it('runs cleanly with zero errors when Fallow is disabled in config', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enabled: false
          }
        })
      );

      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      await auditor.runAudit();
      const result = await auditor.finishAudit();

      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.status).toBe('skipped');
    });
  });

  describe('mapFallowJson - Clone Groups', () => {
    it('maps duplicate code clone groups as error severity', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'code-duplication',
            finding_id: 'dup:1',
            severity: 'error',
            location: { path: 'src/moduleA.ts', line: 10 },
            actions: [],
            details: {
              fingerprint: 'dup:1',
              spread: 0,
              instances: [
                { file: 'src/moduleA.ts', start_line: 10, end_line: 20, start_col: 0, end_col: 0 },
                { file: 'src/moduleB.ts', start_line: 25, end_line: 35, start_col: 0, end_col: 0 }
              ],
              token_count: 120,
              line_count: 10
            }
          }
        ]
      };
      const violations = mapFallowJson('dupes', data, tempDir);
      expect(violations).toHaveLength(2);
      expect(violations[0]!.severity).toBe('error');
      expect(violations[0]!.ruleId).toBe('fallow-duplicate-code');
      expect(violations[0]!.message).toContain('Duplicate code detected');
    });

    it('maps triplicate code clone groups as error severity', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'code-duplication',
            finding_id: 'dup:2',
            severity: 'error',
            location: { path: 'src/a.ts', line: 1 },
            actions: [],
            details: {
              fingerprint: 'dup:2',
              spread: 0,
              instances: [
                { file: 'src/a.ts', start_line: 1, end_line: 12, start_col: 0, end_col: 0 },
                { file: 'src/b.ts', start_line: 1, end_line: 12, start_col: 0, end_col: 0 },
                { file: 'src/c.ts', start_line: 1, end_line: 12, start_col: 0, end_col: 0 }
              ],
              token_count: 200,
              line_count: 12
            }
          }
        ]
      };
      const violations = mapFallowJson('triplets', data, tempDir);
      expect(violations).toHaveLength(3);
      expect(violations[0]!.severity).toBe('error');
      expect(violations[0]!.ruleId).toBe('fallow-triplicate-code');
      expect(violations[0]!.message).toContain('Critical triplicate code');
    });

    it('extracts token_count and location classification (source/test/mixed) from Fallow 4 clone groups', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'code-duplication',
            finding_id: 'dup:3',
            severity: 'error',
            location: { path: 'src/moduleA.ts', line: 10 },
            actions: [],
            details: {
              fingerprint: 'dup:3',
              spread: 0,
              instances: [
                { file: 'src/moduleA.ts', start_line: 10, end_line: 20, start_col: 0, end_col: 0 },
                { file: 'src/moduleB.ts', start_line: 25, end_line: 35, start_col: 0, end_col: 0 }
              ],
              token_count: 85,
              line_count: 10,
              location: 'source'
            }
          },
          {
            rule: 'code-duplication',
            finding_id: 'dup:4',
            severity: 'error',
            location: { path: 'tests/a.test.ts', line: 5 },
            actions: [],
            details: {
              fingerprint: 'dup:4',
              spread: 0,
              instances: [
                { file: 'tests/a.test.ts', start_line: 5, end_line: 15, start_col: 0, end_col: 0 },
                { file: 'tests/b.test.ts', start_line: 5, end_line: 15, start_col: 0, end_col: 0 }
              ],
              token_count: 60,
              line_count: 10,
              location: 'test'
            }
          }
        ]
      };
      const violations = mapFallowJson('dupes', data, tempDir);
      expect(violations).toHaveLength(4);
      expect(violations[0]!.message).toContain('[source]');
      expect(violations[0]!.message).toContain('(85 tokens)');
      expect(violations[2]!.message).toContain('[test]');
    });

    it('executes runFallowSubCommand with triplets command for triplicate detection', async () => {
      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const calls: string[] = [];
      (
        auditor as unknown as { runFallowSubCommand: (cmd: string, args?: string[]) => unknown }
      ).runFallowSubCommand = (cmd: string) => {
        calls.push(cmd);
        return [];
      };
      await auditor.runAudit();
      expect(calls).toContain('triplets');
    });
  });

  describe('mapFallowJson - Security CWE Sinks', () => {
    it('maps security findings while ignoring CLI paths', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'path-traversal',
            finding_id: 'sec:1',
            severity: 'error',
            location: { path: 'src/server.ts', line: 42 },
            actions: [],
            details: {
              kind: 'tainted-sink',
              category: 'path-traversal',
              cwe: 22,
              path: 'src/server.ts',
              line: 42,
              col: 0,
              evidence: 'fs.readFile(req.query.file)',
              severity: 'high',
              trace: [],
              candidate: {
                sink: {
                  path: 'src/server.ts',
                  line: 42,
                  col: 0,
                  category: 'path-traversal',
                  cwe: 22
                },
                boundary: { client_server: false, cross_module: false }
              }
            }
          },
          {
            rule: 'command-injection',
            finding_id: 'sec:2',
            severity: 'error',
            location: { path: 'src/cli/tool.ts', line: 10 },
            actions: [],
            details: {
              kind: 'tainted-sink',
              category: 'command-injection',
              cwe: 78,
              path: 'src/cli/tool.ts',
              line: 10,
              col: 0,
              evidence: 'execSync(cmd)',
              severity: 'high',
              trace: [],
              candidate: {
                sink: {
                  path: 'src/cli/tool.ts',
                  line: 10,
                  col: 0,
                  category: 'command-injection',
                  cwe: 78
                },
                boundary: { client_server: false, cross_module: false }
              }
            }
          }
        ]
      };
      const violations = mapFallowJson('security', data, tempDir);
      expect(violations).toHaveLength(1);
      expect(violations[0]!.ruleId).toBe('fallow-security-cwe');
      expect(violations[0]!.message).toContain('path-traversal (CWE-22)');
    });
  });

  describe('mapFallowJson - Dead Code, Exports & Dependencies', () => {
    it('maps unused files and unused exports', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'unused-file',
            finding_id: 'dc1:unused-file:1',
            severity: 'error',
            location: { path: 'src/legacy.ts' },
            actions: [],
            details: { path: 'src/legacy.ts' }
          },
          {
            rule: 'unused-export',
            finding_id: 'dc1:unused-export:1',
            severity: 'error',
            location: { path: 'src/math.ts', line: 15, col: 0 },
            actions: [],
            details: {
              path: 'src/math.ts',
              export_name: 'oldCalc',
              is_type_only: false,
              is_re_export: false,
              line: 15,
              col: 0,
              span_start: 0
            }
          }
        ]
      };
      const violations = mapFallowJson('dead-code', data, tempDir);
      expect(violations.some((v) => v.ruleId === 'fallow-unused-files')).toBe(true);
      expect(violations.some((v) => v.ruleId === 'fallow-unused-exports')).toBe(true);
    });

    it('maps circular dependencies and boundary violations from architecture report', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'circular-dependency',
            finding_id: 'dc1:circular-dependency:1',
            severity: 'error',
            location: { path: 'src/a.ts' },
            actions: [],
            details: { files: ['src/a.ts', 'src/b.ts', 'src/a.ts'], length: 2, line: 1, col: 0 }
          },
          {
            rule: 'boundary-violation',
            finding_id: 'dc1:boundary-violation:1',
            severity: 'error',
            location: { path: 'src/core/a.ts', line: 10, col: 0 },
            actions: [],
            details: {
              from_path: 'src/core/a.ts',
              to_path: 'src/ui/panel.ts',
              from_zone: 'core',
              to_zone: 'ui',
              import_specifier: 'src/ui/panel.ts',
              via_path: 'src/ui/index.ts',
              line: 10,
              col: 0,
              reason: 'disallowed_zone'
            }
          }
        ]
      };
      const violations = mapFallowJson('architecture', data, tempDir);
      expect(violations.some((v) => v.ruleId === 'fallow-circular-dependencies')).toBe(true);
      const boundary = violations.find((v) => v.ruleId === 'fallow-boundary-violations');
      expect(boundary).toBeDefined();
      expect(boundary?.file).toBe(path.resolve(tempDir, 'src/core/a.ts'));
      expect(boundary?.line).toBe(10);
      expect(boundary?.message).toContain('core');
      expect(boundary?.message).toContain('ui');
      expect(boundary?.message).toContain('src/ui/panel.ts');
      expect(boundary?.message).toContain('via src/ui/index.ts');
      expect(boundary?.message).toContain('[disallowed_zone]');
    });

    it('maps unused package dependencies and workspace diagnostics', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'unused-dependency',
            finding_id: 'dc1:unused-dependency:1',
            severity: 'error',
            location: { path: 'package.json', line: 1 },
            actions: [],
            details: {
              package_name: 'lodash',
              location: 'dependencies',
              path: 'package.json',
              line: 1
            }
          }
        ],
        workspace_diagnostics: [
          {
            kind: 'workspace-pattern-dir-missing',
            pattern: 'packages/*',
            path: 'package.json',
            message: 'Missing workspace dir',
            degrades_analysis: true
          }
        ]
      };
      const violations = mapFallowJson('dead-code', data, tempDir);
      expect(violations.some((v) => v.ruleId === 'fallow-unused-dependencies')).toBe(true);
      expect(violations.some((v) => v.ruleId === 'fallow-workspace-diagnostic')).toBe(true);
    });

    it('maps stale suppressions as error severity', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'stale-suppression',
            finding_id: 'dc1:stale-suppression:1',
            severity: 'error',
            location: { path: 'src/old.ts', line: 10, col: 0 },
            actions: [],
            details: {
              path: 'src/old.ts',
              line: 10,
              col: 0,
              origin: {
                type: 'comment',
                finding_kind: 'unused-export',
                is_file_level: false,
                kind_known: true
              }
            }
          }
        ]
      };
      const violations = mapFallowJson('dead-code', data, tempDir);
      expect(violations.some((v) => v.ruleId === 'fallow-stale-suppressions')).toBe(true);
    });

    it('maps root-level workspace_diagnostics in audit JSON even when dead_code is present', () => {
      const data: FallowAuditData = {
        dead_code: {
          findings: [],
          workspace_diagnostics: [
            {
              kind: 'workspace-pattern-dir-missing',
              pattern: 'packages/*',
              message: 'Duplicate diag',
              path: 'package.json',
              degrades_analysis: true
            }
          ]
        },
        workspace_diagnostics: [
          {
            kind: 'workspace-pattern-dir-missing',
            pattern: 'packages/*',
            message: 'Duplicate diag',
            path: 'package.json',
            degrades_analysis: true
          },
          {
            kind: 'workspace-pattern-dir-missing',
            pattern: 'apps/*',
            message: 'Unknown workspace dir',
            path: '.fallowrc.json',
            degrades_analysis: true
          }
        ]
      };
      const violations = mapFallowJson('audit', data, tempDir);
      const diagViolations = violations.filter((v) => v.ruleId === 'fallow-workspace-diagnostic');
      expect(diagViolations).toHaveLength(2);
      expect(diagViolations.some((v) => v.context === 'workspace-pattern-dir-missing')).toBe(true);
    });
  });

  describe('mapFallowJson - Health & Targets', () => {
    it('executes runFallowSubCommand with health and ["--targets"] argument to prevent design bug where targets were omitted', async () => {
      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const subcommands: Array<{ cmd: string; args?: readonly string[] }> = [];
      (
        auditor as unknown as {
          runFallowSubCommand: (cmd: string, args?: readonly string[]) => unknown;
        }
      ).runFallowSubCommand = (cmd: string, args?: readonly string[]) => {
        subcommands.push({ cmd, args });
        return [];
      };
      await auditor.runAudit();
      const healthCall = subcommands.find((c) => c.cmd === 'health');
      expect(healthCall).toBeDefined();
      expect(healthCall?.args).toContain('--targets');
    });

    it('ignores raw micro-complexity findings and produces zero violations for metric breaching functions', () => {
      const data: FallowAuditData = {
        findings: [
          {
            rule: 'high-cognitive-complexity',
            finding_id: 'h:1',
            severity: 'warn',
            location: { path: 'src/complex.ts', line: 20, col: 0 },
            actions: [],
            details: {
              path: 'src/complex.ts',
              name: 'heavyFunc',
              line: 20,
              col: 0,
              cognitive: 25,
              cyclomatic: 10,
              line_count: 40,
              param_count: 2,
              exceeded: 'cognitive',
              severity: 'moderate'
            }
          },
          {
            rule: 'high-cyclomatic-complexity',
            finding_id: 'h:2',
            severity: 'warn',
            location: { path: 'src/branchy.ts', line: 50, col: 0 },
            actions: [],
            details: {
              path: 'src/branchy.ts',
              name: 'switchFunc',
              line: 50,
              col: 0,
              cognitive: 10,
              cyclomatic: 30,
              line_count: 50,
              param_count: 2,
              exceeded: 'cyclomatic',
              severity: 'moderate'
            }
          }
        ]
      };
      const violations = mapFallowJson('health', data, tempDir);
      expect(violations).toHaveLength(0);
    });

    it('clean path: produces zero findings when targets array is empty or undefined', () => {
      const violationsEmpty = mapFallowJson('health', { targets: [] }, tempDir);
      expect(violationsEmpty).toHaveLength(0);

      const violationsUndefined = mapFallowJson('health', {}, tempDir);
      expect(violationsUndefined).toHaveLength(0);
    });

    it('enforces refactoring targets when config.fallow.enforceTargets is true', () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'high'
          }
        })
      );

      const data = {
        targets: [
          { path: 'src/monolith.ts', priority: 25, recommendation: 'Extract submodules' },
          { path: 'src/lowDebt.ts', priority: 10, recommendation: 'Minor cleanup' }
        ]
      };
      const violations = mapFallowJson('health', data, tempDir);
      const targetViolations = violations.filter((v) => v.ruleId === 'fallow-refactoring-targets');
      expect(targetViolations).toHaveLength(1);
      expect(targetViolations[0]!.message).toContain('Extract submodules');
      expect(targetViolations[0]!.severity).toBe('error');
    });

    it('omits advisory resolve_hidden_coupling targets by default and enforces them when enforceTemporalCoupling is true', () => {
      const couplingData = {
        targets: [
          {
            path: 'src/client/App.vue',
            priority: 31.1,
            category: 'resolve_hidden_coupling',
            recommendation:
              'Changes with jobRunner.ts in 5 commits (83% coupling) without an import'
          },
          {
            path: 'src/server/complex.ts',
            priority: 25,
            category: 'extract_complex_functions',
            recommendation: 'Extract complex function'
          }
        ]
      };

      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'high'
          }
        })
      );
      const defaultViolations = mapFallowJson('health', couplingData, tempDir);
      expect(defaultViolations).toHaveLength(1);
      expect(defaultViolations[0]!.file).toContain('complex.ts');

      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            enforceTemporalCoupling: true,
            maxTargetPriority: 'high'
          }
        })
      );
      const strictViolations = mapFallowJson('health', couplingData, tempDir);
      expect(strictViolations).toHaveLength(2);
    });

    it('filters refactoring targets based on maxTargetPriority thresholds', () => {
      // 1. Critical threshold (>= 30)
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'critical'
          }
        })
      );

      const sampleData = {
        targets: [
          { path: 'src/critical.ts', priority: 35, recommendation: 'Split critical file' },
          { path: 'src/high.ts', priority: 25, recommendation: 'Extract high debt function' }
        ]
      };
      const criticalViolations = mapFallowJson('health', sampleData, tempDir);
      expect(criticalViolations).toHaveLength(1);
      expect(criticalViolations[0]!.message).toContain('Split critical file');

      // 2. All threshold (>= 1)
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'all'
          }
        })
      );
      const allViolations = mapFallowJson('health', sampleData, tempDir);
      expect(allViolations).toHaveLength(2);

      // 3. Medium & Moderate threshold (>= 10)
      const tieredData = {
        targets: [
          { path: 'src/critical.ts', priority: 35, recommendation: 'Critical file' },
          { path: 'src/high.ts', priority: 25, recommendation: 'High file' },
          { path: 'src/medium.ts', priority: 15, recommendation: 'Medium file' },
          { path: 'src/low.ts', priority: 7, recommendation: 'Low file' }
        ]
      };
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'medium'
          }
        })
      );
      const mediumViolations = mapFallowJson('health', tieredData, tempDir);
      expect(mediumViolations).toHaveLength(3);

      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'moderate'
          }
        })
      );
      const moderateViolations = mapFallowJson('health', tieredData, tempDir);
      expect(moderateViolations).toHaveLength(3);

      // 4. Low threshold (>= 5)
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 'low'
          }
        })
      );
      const lowViolations = mapFallowJson('health', tieredData, tempDir);
      expect(lowViolations).toHaveLength(4);

      // 5. Custom numeric threshold (e.g. 20)
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: true,
            maxTargetPriority: 20
          }
        })
      );
      const numericViolations = mapFallowJson('health', tieredData, tempDir);
      expect(numericViolations).toHaveLength(2);
    });

    it('bypasses refactoring targets when config.fallow.enforceTargets is false', () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            enforceTargets: false
          }
        })
      );

      const data = {
        targets: [{ path: 'src/monolith.ts', priority: 35, recommendation: 'Major rewrite' }]
      };
      const violations = mapFallowJson('health', data, tempDir);
      expect(violations.filter((v) => v.ruleId === 'fallow-refactoring-targets')).toHaveLength(0);
    });
  });

  describe('Fallow Modern Capabilities & Flags Dispatching', () => {
    it('dispatches --near and --mode when configured in fallow.duplicates', async () => {
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            duplicates: {
              nearMiss: true,
              mode: 'loose'
            }
          }
        })
      );

      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const dispatchedArgs: Record<string, string[]> = {};
      (
        auditor as unknown as { runFallowSubCommand: (cmd: string, args?: string[]) => unknown }
      ).runFallowSubCommand = (cmd: string, args?: string[]) => {
        dispatchedArgs[cmd] = args || [];
        return [];
      };

      await auditor.runAudit();

      expect(dispatchedArgs.dupes).toBeDefined();
      expect(dispatchedArgs.dupes).toContain('--near');
      expect(dispatchedArgs.dupes).toContain('--mode');
      expect(dispatchedArgs.dupes).toContain('loose');
    });

    it('always dispatches --no-type-aware in dead-code delegating type checking to Oxlint', async () => {
      await fs.writeFile(path.join(tempDir, 'tsconfig.json'), '{}', 'utf-8');

      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            showCascade: true
          }
        })
      );

      const prevSpeed = process.env.AUDITOR_SPEED;
      process.env.AUDITOR_SPEED = 'full';
      try {
        const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const dispatchedArgs: Record<string, string[]> = {};
        (
          auditor as unknown as { runFallowSubCommand: (cmd: string, args?: string[]) => unknown }
        ).runFallowSubCommand = (cmd: string, args?: string[]) => {
          dispatchedArgs[cmd] = args || [];
          return [];
        };

        await auditor.runAudit();

        expect(dispatchedArgs['dead-code']).toBeDefined();
        expect(dispatchedArgs['dead-code']).toContain('--no-type-aware');
        expect(dispatchedArgs['dead-code']).not.toContain('--type-aware');
        expect(dispatchedArgs['dead-code']).toContain('--show-cascade');
      } finally {
        if (prevSpeed !== undefined) {
          process.env.AUDITOR_SPEED = prevSpeed;
        } else {
          delete process.env.AUDITOR_SPEED;
        }
      }
    });

    it('omits --type-aware when fallow.typeAware is explicitly false or tsconfig.json is missing', async () => {
      // 1. Without tsconfig.json
      const auditorWithoutTs = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const argsWithoutTs: Record<string, string[]> = {};
      (
        auditorWithoutTs as unknown as {
          runFallowSubCommand: (cmd: string, args?: string[]) => unknown;
        }
      ).runFallowSubCommand = (cmd: string, args?: string[]) => {
        argsWithoutTs[cmd] = args || [];
        return [];
      };
      await auditorWithoutTs.runAudit();
      expect(argsWithoutTs['dead-code']).not.toContain('--type-aware');

      // 1b. With fallow.typeAware: true -> applied only in speed=full, not heavy
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            typeAware: true
          }
        })
      );
      const prevSpeed = process.env.AUDITOR_SPEED;
      try {
        process.env.AUDITOR_SPEED = 'heavy';
        const heavyAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const heavyArgs: Record<string, string[]> = {};
        (
          heavyAuditor as unknown as {
            runFallowSubCommand: (cmd: string, args?: string[]) => unknown;
          }
        ).runFallowSubCommand = (cmd: string, args?: string[]) => {
          heavyArgs[cmd] = args || [];
          return [];
        };
        await heavyAuditor.runAudit();
        expect(heavyArgs['dead-code']).toContain('--no-type-aware');

        process.env.AUDITOR_SPEED = 'full';
        const fullAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const fullArgs: Record<string, string[]> = {};
        (
          fullAuditor as unknown as {
            runFallowSubCommand: (cmd: string, args?: string[]) => unknown;
          }
        ).runFallowSubCommand = (cmd: string, args?: string[]) => {
          fullArgs[cmd] = args || [];
          return [];
        };
        await fullAuditor.runAudit();
        expect(fullArgs['dead-code']).toContain('--type-aware');
      } finally {
        if (prevSpeed !== undefined) {
          process.env.AUDITOR_SPEED = prevSpeed;
        } else {
          delete process.env.AUDITOR_SPEED;
        }
      }

      // 2. With tsconfig.json but typeAware: false
      await fs.writeFile(path.join(tempDir, 'tsconfig.json'), '{}', 'utf-8');
      setAuditConfig(
        defineAuditConfig({
          name: 'validate-fallow-test',
          fallow: {
            typeAware: false
          }
        })
      );
      const auditorWithDisabled = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const argsWithDisabled: Record<string, string[]> = {};
      (
        auditorWithDisabled as unknown as {
          runFallowSubCommand: (cmd: string, args?: string[]) => unknown;
        }
      ).runFallowSubCommand = (cmd: string, args?: string[]) => {
        argsWithDisabled[cmd] = args || [];
        return [];
      };
      await auditorWithDisabled.runAudit();
      expect(argsWithDisabled['dead-code']).not.toContain('--type-aware');
    });

    it('always passes --report-only to health command and includes coverage if file exists', async () => {
      const covDir = path.join(tempDir, 'coverage');
      await fs.mkdir(covDir, { recursive: true });
      await fs.writeFile(path.join(covDir, 'coverage-final.json'), '{}', 'utf-8');

      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const dispatchedArgs: Record<string, string[]> = {};
      (
        auditor as unknown as { runFallowSubCommand: (cmd: string, args?: string[]) => unknown }
      ).runFallowSubCommand = (cmd: string, args?: string[]) => {
        dispatchedArgs[cmd] = args || [];
        return [];
      };

      await auditor.runAudit();

      expect(dispatchedArgs.health).toBeDefined();
      expect(dispatchedArgs.health).toContain('--targets');
      expect(dispatchedArgs.health).toContain('--report-only');
      expect(dispatchedArgs.health).toContain('--coverage');
    });

    it('dispatches --format json, --report-only, and --no-baseline on baseline-capable commands while omitting --no-baseline on security', () => {
      for (const cmd of ['dead-code', 'architecture', 'health', 'dupes', 'triplets'] as const) {
        const args = buildFallowCliArgs(
          cmd,
          cmd === 'health' ? ['--targets', '--report-only'] : []
        );
        expect(args).toContain('--format');
        expect(args).toContain('json');
        expect(args).toContain('--no-baseline');
        expect(args.filter((a) => a === '--report-only')).toHaveLength(1);
      }

      const securityArgs = buildFallowCliArgs('security', []);
      expect(securityArgs).toContain('--format');
      expect(securityArgs).toContain('--report-only');
      expect(securityArgs).not.toContain('--no-baseline');
    });

    it('executes ONLY fast syntactic dead-code and security and skips heavy commands in lint mode (preset=lint)', async () => {
      const prevPreset = process.env.AUDITOR_PRESET;
      process.env.AUDITOR_PRESET = 'lint';

      try {
        const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        expect(auditor.isFastMode()).toBe(true);

        const dispatchedCommands: string[] = [];
        (
          auditor as unknown as { runFallowSubCommand: (cmd: string, args?: string[]) => unknown }
        ).runFallowSubCommand = (cmd: string) => {
          dispatchedCommands.push(cmd);
          return [];
        };

        await auditor.runAudit();

        // security, dead-code, and architecture are dispatched in fast lint profile
        expect(dispatchedCommands).toEqual(['security', 'dead-code', 'architecture']);
        expect(dispatchedCommands).not.toContain('dupes');
        expect(dispatchedCommands).not.toContain('triplets');
        expect(dispatchedCommands).not.toContain('health');
      } finally {
        if (prevPreset !== undefined) {
          process.env.AUDITOR_PRESET = prevPreset;
        } else {
          delete process.env.AUDITOR_PRESET;
        }
      }
    });

    it('enforces the Anti-Repetition invariant when resolving dual command profiles', () => {
      const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
      const profile = {
        command: 'fallow dead-code',
        fastArgs: ['--fast'],
        heavyArgs: ['--heavy']
      };

      // First resolution succeeds
      const first = auditor.resolveCommandArgs(profile);
      expect(first).toEqual(['--heavy']);

      // Attempting to resolve again throws Contract Violation
      expect(() => auditor.resolveCommandArgs(profile)).toThrow(
        /\[Auditor Contract Violation\].*was already resolved\/executed/
      );
    });
  });

  describe('Real Fallow Binary Canaries', () => {
    it('CANARY: executes real fallow binary on temp project, flags dead code, and passes on clean project', async () => {
      const prevPreset = process.env.AUDITOR_PRESET;
      const prevHome = process.env.AUDITOR_HOME_DIR;
      process.env.AUDITOR_PRESET = 'lint';
      process.env.AUDITOR_HOME_DIR = process.cwd();
      try {
        await fs.symlink(
          path.join(process.cwd(), 'node_modules'),
          path.join(tempDir, 'node_modules'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );
        await fs.writeFile(
          path.join(tempDir, 'package.json'),
          JSON.stringify({
            name: 'fallow-canary-proj',
            version: '1.0.0',
            type: 'module',
            main: 'src/index.ts',
            exports: { '.': './src/index.ts' }
          }),
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'tsconfig.json'),
          JSON.stringify({
            compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext' },
            include: ['src/**/*']
          }),
          'utf-8'
        );
        await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
        await fs.writeFile(
          path.join(tempDir, 'src/index.ts'),
          'const internalValue = 1;\nconsole.log(internalValue);\n',
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'src/orphan_dead.ts'),
          'export function neverImportedHelper(): number {\n  return 99;\n}\n',
          'utf-8'
        );

        setAuditConfig(
          defineAuditConfig({
            name: 'fallow-canary-proj',
            paths: { codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false }
          })
        );

        const badAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const badResult = await badAuditor.audit();
        expect(badResult.status).toBe('failed');
        expect(badResult.findings.some((f) => (f.ruleId ?? '').startsWith('fallow-'))).toBe(true);

        // Remove dead file -> clean project should pass
        await fs.rm(path.join(tempDir, 'src/orphan_dead.ts'), { force: true });
        const cleanAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const cleanResult = await cleanAuditor.audit();
        expect(cleanResult.findings).toEqual([]);
        expect(cleanResult.status).toBe('passed');
        expect(cleanResult.summary.errors).toBe(0);
      } finally {
        if (prevHome !== undefined) {
          process.env.AUDITOR_HOME_DIR = prevHome;
        } else {
          delete process.env.AUDITOR_HOME_DIR;
        }
        if (prevPreset !== undefined) {
          process.env.AUDITOR_PRESET = prevPreset;
        } else {
          delete process.env.AUDITOR_PRESET;
        }
      }
    });

    it('maps auditor duplication modes to Fallow 4.x CLI --mode flags', () => {
      expect(toFallowCliDuplicationMode('exact')).toBe('exact');
      expect(toFallowCliDuplicationMode('loose')).toBe('loose');
      expect(toFallowCliDuplicationMode('strict')).toBe('exact');
      expect(toFallowCliDuplicationMode('weak')).toBe('structural');
    });

    it('CANARY: maps real fallow boundary_violations from architecture without crashing and passes when resolved', async () => {
      const prevPreset = process.env.AUDITOR_PRESET;
      const prevHome = process.env.AUDITOR_HOME_DIR;
      process.env.AUDITOR_PRESET = 'lint';
      process.env.AUDITOR_HOME_DIR = process.cwd();
      try {
        await fs.symlink(
          path.join(process.cwd(), 'node_modules'),
          path.join(tempDir, 'node_modules'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );
        await fs.writeFile(
          path.join(tempDir, 'package.json'),
          JSON.stringify({
            name: 'fallow-boundary-canary',
            version: '1.0.0',
            type: 'module',
            main: 'src/index.ts',
            exports: { '.': './src/index.ts' }
          }),
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'tsconfig.json'),
          JSON.stringify({
            compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext' },
            include: ['src/**/*']
          }),
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, '.fallowrc.json'),
          JSON.stringify({
            boundaries: {
              zones: [
                { name: 'core', patterns: ['src/core/**'] },
                { name: 'ui', patterns: ['src/ui/**'] }
              ],
              rules: [{ from: 'core', allow: [] }]
            }
          }),
          'utf-8'
        );
        await fs.mkdir(path.join(tempDir, 'src/core'), { recursive: true });
        await fs.mkdir(path.join(tempDir, 'src/ui'), { recursive: true });
        await fs.writeFile(
          path.join(tempDir, 'src/ui/panel.ts'),
          'export const PANEL_TITLE = "HUD";\n',
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'src/core/logic.ts'),
          'import { PANEL_TITLE } from "../ui/panel.ts";\nexport const label = PANEL_TITLE;\n',
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'src/index.ts'),
          'import { label } from "./core/logic.ts";\nconsole.log(label);\n',
          'utf-8'
        );

        setAuditConfig(
          defineAuditConfig({
            name: 'fallow-boundary-canary',
            paths: { codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false }
          })
        );

        const badAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const badResult = await badAuditor.audit();
        expect(badResult.status).toBe('failed');
        const boundaryFinding = badResult.findings.find(
          (f) => f.ruleId === 'fallow-boundary-violations'
        );
        expect(boundaryFinding).toBeDefined();
        expect(boundaryFinding?.file).toBe('src/core/logic.ts');
        expect(boundaryFinding?.line).toBe(1);
        expect(boundaryFinding?.message).toContain('core -> ui');

        // Remove forbidden cross-boundary import -> clean project should pass
        await fs.writeFile(
          path.join(tempDir, 'src/core/logic.ts'),
          'export const label = "CORE";\n',
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'src/index.ts'),
          'import { label } from "./core/logic.ts";\nimport { PANEL_TITLE } from "./ui/panel.ts";\nconsole.log(label, PANEL_TITLE);\n',
          'utf-8'
        );
        const cleanAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const cleanResult = await cleanAuditor.audit();
        expect(cleanResult.findings).toEqual([]);
        expect(cleanResult.status).toBe('passed');
      } finally {
        if (prevHome !== undefined) {
          process.env.AUDITOR_HOME_DIR = prevHome;
        } else {
          delete process.env.AUDITOR_HOME_DIR;
        }
        if (prevPreset !== undefined) {
          process.env.AUDITOR_PRESET = prevPreset;
        } else {
          delete process.env.AUDITOR_PRESET;
        }
      }
    });

    it('maps degrades_analysis omitted/false as informational and true as error', () => {
      const infoOnly = mapFallowJson(
        'dead-code',
        {
          workspace_diagnostics: [
            {
              kind: 'workspace-pattern-dir-missing',
              pattern: 'packages/*',
              path: 'package.json',
              message: 'Informational omitted flag'
            },
            {
              kind: 'workspace-pattern-dir-missing',
              pattern: 'apps/*',
              path: 'package.json',
              message: 'Explicit false flag',
              degrades_analysis: false
            }
          ]
        },
        tempDir
      );
      expect(infoOnly).toHaveLength(0);

      const degrading = mapFallowJson(
        'dead-code',
        {
          workspace_diagnostics: [
            {
              kind: 'workspace-pattern-dir-missing',
              pattern: 'apps/*',
              path: 'package.json',
              message: 'Degrading diagnostic',
              degrades_analysis: true
            }
          ]
        },
        tempDir
      );
      expect(degrading).toHaveLength(1);
      expect(degrading[0]!.ruleId).toBe('fallow-workspace-diagnostic');
      expect(degrading[0]!.severity).toBe('error');
    });

    it('maps ErrorOutput JSON payloads to fallow-workspace-diagnostic preserving code and help', () => {
      const violations = mapFallowJson(
        'dead-code',
        {
          protocol_version: 1,
          schema_version: 1,
          type_aware: { enabled: false, version: null },
          error: true,
          code: 'FALLOW_CONFIG_INVALID',
          message: "unknown field 'bogus'",
          help: 'Remove the invalid field.',
          exit_code: 2
        },
        tempDir
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]!.ruleId).toBe('fallow-workspace-diagnostic');
      expect(violations[0]!.severity).toBe('error');
      expect(violations[0]!.file).toBe(path.resolve(tempDir, 'fallow'));
      expect(violations[0]!.context).toBe('fallow dead-code');
      expect(violations[0]!.message).toContain('[FALLOW_CONFIG_INVALID]');
      expect(violations[0]!.message).toContain("unknown field 'bogus'");
      expect(violations[0]!.message).toContain('Remove the invalid field.');
    });

    it('exempts runtime companion deps, filters non-actionable stale suppressions, and maps dev/optional unused deps via mapFallowJson', () => {
      const violations = mapFallowJson(
        'dead-code',
        {
          findings: [
            {
              rule: 'unused-dependency',
              finding_id: 'dc1:dep:1',
              severity: 'error',
              location: { path: 'package.json', line: 1, col: 0 },
              actions: [],
              details: {
                package_name: 'fallow-similar-code',
                location: 'dependencies',
                path: 'package.json',
                line: 1
              }
            },
            {
              rule: 'unused-dependency',
              finding_id: 'dc1:dep:1b',
              severity: 'error',
              location: { path: 'package.json', line: 1, col: 0 },
              actions: [],
              details: {
                package_name: 'fallow-type-aware',
                location: 'dependencies',
                path: 'package.json',
                line: 1
              }
            },
            {
              rule: 'unused-dev-dependency',
              finding_id: 'dc1:dep:2',
              severity: 'warn',
              location: { path: 'package.json', line: 2, col: 0 },
              actions: [],
              details: {
                package_name: 'unused-dev-pkg',
                location: 'devDependencies',
                path: 'package.json',
                line: 2
              }
            },
            {
              rule: 'unused-optional-dependency',
              finding_id: 'dc1:dep:3',
              severity: 'warn',
              location: { path: 'package.json', line: 3, col: 0 },
              actions: [],
              details: {
                package_name: 'unused-opt-pkg',
                location: 'optionalDependencies',
                path: 'package.json',
                line: 3
              }
            },
            {
              rule: 'stale-suppression',
              finding_id: 'dc1:stale:1',
              severity: 'warn',
              location: { path: 'src/a.ts', line: 1, col: 0 },
              actions: [],
              details: {
                path: 'src/a.ts',
                line: 1,
                col: 0,
                origin: {
                  type: 'comment',
                  finding_kind: 'cwe-78',
                  is_file_level: false,
                  kind_known: true
                }
              }
            },
            {
              rule: 'stale-suppression',
              finding_id: 'dc1:stale:2',
              severity: 'warn',
              location: { path: 'src/b.ts', line: 1, col: 0 },
              actions: [],
              details: {
                path: 'src/b.ts',
                line: 1,
                col: 0,
                origin: {
                  type: 'comment',
                  finding_kind: 'custom',
                  is_file_level: false,
                  kind_known: false
                }
              }
            }
          ]
        },
        tempDir
      );
      expect(violations).toHaveLength(2);
      expect(violations.every((v) => v.ruleId === 'fallow-unused-dependencies')).toBe(true);
      expect(violations.map((v) => v.context)).toEqual(['unused-dev-pkg', 'unused-opt-pkg']);
    });

    const runFallowCanary = async (
      name: string,
      preset: 'lint' | undefined,
      setup: () => Promise<void>
    ) => {
      const prevPreset = process.env.AUDITOR_PRESET;
      const prevHome = process.env.AUDITOR_HOME_DIR;
      const prevSkip = process.env.FALLOW_SKIP_BINARY_VERIFY;
      if (preset) process.env.AUDITOR_PRESET = preset;
      else delete process.env.AUDITOR_PRESET;
      process.env.AUDITOR_HOME_DIR = process.cwd();
      delete process.env.FALLOW_SKIP_BINARY_VERIFY;
      try {
        await fs.symlink(
          path.join(process.cwd(), 'node_modules'),
          path.join(tempDir, 'node_modules'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );
        await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
        await setup();
        setAuditConfig(
          defineAuditConfig({
            name,
            paths: { codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false }
          })
        );
        const auditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        return await auditor.audit();
      } finally {
        if (prevHome !== undefined) process.env.AUDITOR_HOME_DIR = prevHome;
        else delete process.env.AUDITOR_HOME_DIR;
        if (prevPreset !== undefined) process.env.AUDITOR_PRESET = prevPreset;
        else delete process.env.AUDITOR_PRESET;
        if (prevSkip !== undefined) process.env.FALLOW_SKIP_BINARY_VERIFY = prevSkip;
      }
    };

    it('CANARY: dead-code --report-only --only-rules detects mapped rules and ignores unused-type / unused-class-member even when set to error', async () => {
      const result = await runFallowCanary(
        'fallow-v4-dead-code-bijection-canary',
        'lint',
        async () => {
          await fs.writeFile(
            path.join(tempDir, 'package.json'),
            JSON.stringify({
              name: 'fallow-v4-dead-code-bijection-canary',
              version: '1.0.0',
              type: 'module',
              main: 'src/index.ts',
              exports: { '.': './src/index.ts' }
            }),
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, '.fallowrc.json'),
            JSON.stringify({
              entry: ['src/index.ts'],
              rules: {
                'unused-type': 'error',
                'unused-class-member': 'error'
              }
            }),
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, 'src/lib.ts'),
            [
              'export type UnusedLegacyType = { a: number };',
              'export const unusedExportValue = 42;',
              'export class ReachableWidget {',
              '  public used(): number { return 1; }',
              '  public unusedMethod(): number { return 2; }',
              '}',
              'export { ReachableWidget as ReachableWidgetAlias };'
            ].join('\n') + '\n',
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, 'src/orphan.ts'),
            'export const orphan = true;\n',
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, 'src/index.ts'),
            'import { ReachableWidget } from "./lib.ts";\nexport const out = new ReachableWidget().used();\n',
            'utf-8'
          );
        }
      );
      const ruleIds = new Set(result.findings.map((f) => f.ruleId));
      expect(ruleIds.has('fallow-unused-files')).toBe(true);
      expect(ruleIds.has('fallow-unused-exports')).toBe(true);
      expect(ruleIds.has('fallow-duplicate-export-alias')).toBe(true);
      expect(ruleIds.has('fallow-workspace-diagnostic')).toBe(false);
      expect(result.findings.some((f) => f.message.includes('unused-type'))).toBe(false);
      expect(result.findings.some((f) => f.message.includes('unused-class-member'))).toBe(false);
    });

    it('CANARY: architecture --report-only --only-rules cycles,boundaries detects real cycle and excludes policy-violation', async () => {
      const result = await runFallowCanary(
        'fallow-v4-arch-only-rules-canary',
        undefined,
        async () => {
          await fs.writeFile(
            path.join(tempDir, 'package.json'),
            JSON.stringify({
              name: 'fallow-v4-arch-only-rules-canary',
              version: '1.0.0',
              type: 'module',
              main: 'src/index.ts',
              dependencies: { 'banned-fake-pkg': '1.0.0' }
            }),
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, '.fallowrc.json'),
            JSON.stringify({
              entry: ['src/index.ts'],
              bannedDependencies: ['banned-fake-pkg']
            }),
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, 'src/a.ts'),
            'import { b } from "./b.ts";\nexport const a = b + 1;\n',
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, 'src/b.ts'),
            'import { a } from "./a.ts";\nexport const b = a + 1;\n',
            'utf-8'
          );
          await fs.writeFile(
            path.join(tempDir, 'src/index.ts'),
            'import { a } from "./a.ts";\nexport const out = a;\n',
            'utf-8'
          );
          execSync(
            'git init -q && git add package.json .fallowrc.json src && git -c user.name=Canary -c user.email=canary@local commit -q -m init',
            { cwd: tempDir }
          );
        }
      );
      expect(result.findings.some((f) => f.ruleId === 'fallow-circular-dependencies')).toBe(true);
      expect(result.findings.filter((f) => f.ruleId === 'fallow-workspace-diagnostic')).toEqual([]);
      expect(result.findings.filter((f) => f.message.includes('policy-violation'))).toEqual([]);
      expect(
        result.findings.filter(
          (f) => f.ruleId !== 'fallow-unused-dependencies' && f.message.includes('banned-fake-pkg')
        )
      ).toEqual([]);
    });

    it('CANARY: real fallow exit-2 invalid config fails loudly with fallow-workspace-diagnostic', async () => {
      const result = await runFallowCanary('fallow-exit2-canary', 'lint', async () => {
        await fs.writeFile(
          path.join(tempDir, 'package.json'),
          JSON.stringify({ name: 'fallow-exit2-canary', version: '1.0.0', type: 'module' }),
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, '.fallowrc.json'),
          JSON.stringify({ entry: ['src/index.ts'], invalidBogusKey: true }),
          'utf-8'
        );
        await fs.writeFile(path.join(tempDir, 'src/index.ts'), 'export const x = 1;\n', 'utf-8');
      });
      expect(result.status).toBe('failed');
      const diag = result.findings.find((f) => f.ruleId === 'fallow-workspace-diagnostic');
      expect(diag).toBeDefined();
      expect(diag?.severity).toBe('error');
      expect(diag?.message).toContain('invalidBogusKey');
    });

    it('maps duplicate-export-alias finding as error severity', () => {
      const violations = mapFallowJson(
        'dead-code',
        {
          findings: [
            {
              rule: 'duplicate-export-alias',
              finding_id: 'dc1:duplicate-export-alias:1',
              severity: 'warn',
              location: { path: 'src/foo.ts', line: 5, col: 0 },
              actions: [],
              details: {
                path: 'src/foo.ts',
                local_name: 'Foo',
                export_names: ['Foo', 'FooAlias'],
                line: 5,
                col: 0,
                locations: [{ export_name: 'Foo', line: 5, col: 0 }]
              }
            }
          ]
        },
        tempDir
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]!.ruleId).toBe('fallow-duplicate-export-alias');
      expect(violations[0]!.severity).toBe('error');
      expect(violations[0]!.message).toContain('Foo, FooAlias');
    });

    it('CANARY: flags real fallow duplicate-export-alias and circular-dependency and passes when clean', async () => {
      const prevPreset = process.env.AUDITOR_PRESET;
      const prevHome = process.env.AUDITOR_HOME_DIR;
      delete process.env.AUDITOR_PRESET;
      process.env.AUDITOR_HOME_DIR = process.cwd();
      try {
        await fs.symlink(
          path.join(process.cwd(), 'node_modules'),
          path.join(tempDir, 'node_modules'),
          process.platform === 'win32' ? 'junction' : 'dir'
        );
        await fs.writeFile(
          path.join(tempDir, 'package.json'),
          JSON.stringify({
            name: 'fallow-v4-alias-cycle-canary',
            version: '1.0.0',
            type: 'module',
            main: 'src/index.ts',
            exports: { '.': './src/index.ts' }
          }),
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'tsconfig.json'),
          JSON.stringify({
            compilerOptions: { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext' },
            include: ['src/**/*']
          }),
          'utf-8'
        );
        await fs.mkdir(path.join(tempDir, 'src'), { recursive: true });
        await fs.writeFile(
          path.join(tempDir, 'src/a.ts'),
          'import { b } from "./b.ts";\nexport const a = b + 1;\n',
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'src/b.ts'),
          'import { a } from "./a.ts";\nexport const b = a + 1;\n',
          'utf-8'
        );
        await fs.writeFile(
          path.join(tempDir, 'src/index.ts'),
          'import { a } from "./a.ts";\nexport class Foo { public v = a; }\nexport { Foo as Bar };\n',
          'utf-8'
        );

        setAuditConfig(
          defineAuditConfig({
            name: 'fallow-v4-alias-cycle-canary',
            paths: { codeRoots: ['src'] },
            persistence: { engine: 'none' },
            bundle: { enabled: false },
            packageDistribution: { enabled: false },
            styles: { zLayersEnabled: false },
            templates: { requireInputIds: false },
            agentPlugin: { enabled: false }
          })
        );

        const badAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const badResult = await badAuditor.audit();
        expect(badResult.status).toBe('failed');
        expect(badResult.findings.some((f) => f.ruleId === 'fallow-duplicate-export-alias')).toBe(
          true
        );
        expect(badResult.findings.some((f) => f.ruleId === 'fallow-circular-dependencies')).toBe(
          true
        );

        // Clean both cycle and duplicate alias -> pass
        await fs.writeFile(path.join(tempDir, 'src/b.ts'), 'export const b = 1;\n', 'utf-8');
        await fs.writeFile(
          path.join(tempDir, 'src/index.ts'),
          'import { a } from "./a.ts";\nexport class Foo { public v = a; }\n',
          'utf-8'
        );
        const cleanAuditor = new FallowArchitectureAuditor({ projectRoot: tempDir });
        const cleanResult = await cleanAuditor.audit();
        expect(cleanResult.findings.some((f) => f.ruleId === 'fallow-duplicate-export-alias')).toBe(
          false
        );
        expect(cleanResult.findings.some((f) => f.ruleId === 'fallow-circular-dependencies')).toBe(
          false
        );
      } finally {
        if (prevHome !== undefined) {
          process.env.AUDITOR_HOME_DIR = prevHome;
        } else {
          delete process.env.AUDITOR_HOME_DIR;
        }
        if (prevPreset !== undefined) {
          process.env.AUDITOR_PRESET = prevPreset;
        } else {
          delete process.env.AUDITOR_PRESET;
        }
      }
    });
  });
});
