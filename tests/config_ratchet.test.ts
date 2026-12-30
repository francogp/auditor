import * as childProcess from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect } from 'vite-plus/test';

import {
  auditConfigRatchet,
  computeRelaxationCode,
  inspectAuditConfigChanges,
  readGitFile,
  type ConfigRelaxation,
  type RelaxationCode
} from '../src/core/configRatchet.ts';

describe('configRatchet', () => {
  it('computes deterministic RELAX-<8hex> branded code for relaxations', () => {
    const relaxations: ConfigRelaxation[] = [
      {
        file: '.auditor/audit.config.ts',
        path: 'coverage.minLineCoverage',
        description: 'Lowered coverage floor from 90 to 80',
        onlineValue: 90,
        localValue: 80
      }
    ];

    const code = computeRelaxationCode(relaxations);
    expect(code).toMatch(/^RELAX-[a-f0-9]{8}$/);

    // Verify branded type compatibility
    const typedCode: RelaxationCode = code;
    expect(typedCode.startsWith('RELAX-')).toBe(true);

    // Verify determinism: same input produces identical relaxation token
    const duplicateCode = computeRelaxationCode(relaxations);
    expect(duplicateCode).toBe(code);
  });

  it('orders relaxations stably regardless of input ordering', () => {
    const rel1: ConfigRelaxation = {
      file: 'a.json',
      path: 'foo',
      description: 'Relaxed foo'
    };
    const rel2: ConfigRelaxation = {
      file: 'b.json',
      path: 'bar',
      description: 'Relaxed bar'
    };

    const codeA = computeRelaxationCode([rel1, rel2]);
    const codeB = computeRelaxationCode([rel2, rel1]);

    expect(codeA).toBe(codeB);
  });

  it('produces different codes for different relaxation sets', () => {
    const relA: ConfigRelaxation = {
      file: 'config.json',
      path: 'rules.a',
      description: 'Relaxed a'
    };
    const relB: ConfigRelaxation = {
      file: 'config.json',
      path: 'rules.b',
      description: 'Relaxed b'
    };

    const codeA = computeRelaxationCode([relA]);
    const codeB = computeRelaxationCode([relB]);

    expect(codeA).not.toBe(codeB);
  });

  it('normalizes relative file paths cleanly when reading git files', () => {
    // Calling readGitFile with backslashes or non-existent commit fails gracefully with null
    const result = readGitFile(process.cwd(), 'non-existent-commit-hash', 'src\\core\\safePath.ts');
    expect(result).toBeNull();
  });

  it('detects unauthorized relaxations in .auditor/audit.config.ts against git HEAD', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-ratchet-test-'));
    try {
      childProcess.spawnSync('git', ['-c', 'init.defaultBranch=main', 'init'], {
        cwd: tempDir,
        stdio: 'ignore'
      });

      const auditorDir = path.join(tempDir, '.auditor');
      fs.mkdirSync(auditorDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorDir, 'audit.config.ts'),
        `import { defineAuditConfig } from '@francogp/auditor';
export default defineAuditConfig({
  name: 'ratchet-test',
  testCoverage: {
    enabled: true,
    threshold: 85
  },
  oxlint: {
    enabled: true
  }
});
`,
        'utf-8'
      );

      childProcess.spawnSync('git', ['add', '.'], { cwd: tempDir, stdio: 'ignore' });
      childProcess.spawnSync(
        'git',
        [
          '-c',
          'user.email=test@example.com',
          '-c',
          'user.name=Test User',
          'commit',
          '--no-verify',
          '--no-gpg-sign',
          '-m',
          'chore: initial audit config'
        ],
        {
          cwd: tempDir,
          stdio: 'ignore'
        }
      );

      const localRelaxedConfig = {
        name: 'ratchet-test',
        testCoverage: {
          enabled: true,
          threshold: 60
        },
        oxlint: {
          enabled: false
        }
      };

      const result = auditConfigRatchet(tempDir, localRelaxedConfig, {
        productionRef: 'HEAD',
        skipNetwork: true
      });

      expect(result.passed).toBe(false);
      expect(result.relaxations.length).toBeGreaterThanOrEqual(2);
      expect(
        result.relaxations.some(
          (r) => r.file === '.auditor/audit.config.ts' && r.path === 'oxlint.enabled'
        )
      ).toBe(true);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('hierarchical path exemptions vs discrete exemptions', () => {
    it('allows narrowing and sub-partitioning of path exemptions without triggering relaxations', () => {
      const onlineConfig = {
        paths: {
          dataRoots: ['src/data', 'test_aventura/data']
        }
      };
      const localHardenedConfig = {
        paths: {
          dataRoots: ['src/data/pokemon', 'src/data/inventory', 'test_aventura/data/fixtures']
        }
      };

      const relaxations = inspectAuditConfigChanges(onlineConfig, localHardenedConfig);
      expect(relaxations).toHaveLength(0);
    });

    it('blocks when a new path is added outside the existing online baseline', () => {
      const onlineConfig = {
        paths: {
          dataRoots: ['src/data']
        }
      };
      const localRelaxedConfig = {
        paths: {
          dataRoots: ['src/data/pokemon', 'src/services']
        }
      };

      const relaxations = inspectAuditConfigChanges(onlineConfig, localRelaxedConfig);
      expect(relaxations).toHaveLength(1);
      expect(relaxations[0]?.path).toBe('paths.dataRoots');
      expect(relaxations[0]?.description).toContain('src/services');
      expect(relaxations[0]?.description).not.toContain('src/data/pokemon');
    });

    it('enforces exact token identity for discrete non-path exemptions', () => {
      const onlineConfig = {
        magicNumbers: {
          exemptMagicNumbers: [0, 1, 2]
        },
        analyzers: {
          disabledDetectors: ['foo-detector']
        }
      };
      const localConfig = {
        magicNumbers: {
          exemptMagicNumbers: [0, 1, 2, 42]
        },
        analyzers: {
          disabledDetectors: ['foo-detector', 'bar-detector']
        }
      };

      const relaxations = inspectAuditConfigChanges(onlineConfig, localConfig);
      expect(relaxations).toHaveLength(2);
      expect(relaxations.some((r) => r.path === 'magicNumbers.exemptMagicNumbers')).toBe(true);
      expect(relaxations.some((r) => r.path === 'analyzers.disabledDetectors')).toBe(true);
    });

    it('ratchets modernWebGuidance.exemptRules additions and allows narrowing to []', () => {
      const onlineEmpty = {
        modernWebGuidance: { exemptRules: [] }
      };
      const localAdded = {
        modernWebGuidance: { exemptRules: ['js/structured-clone'] }
      };
      const addedRelaxations = inspectAuditConfigChanges(onlineEmpty, localAdded);
      expect(addedRelaxations).toHaveLength(1);
      expect(addedRelaxations[0]?.path).toBe('modernWebGuidance.exemptRules');

      const narrowedRelaxations = inspectAuditConfigChanges(localAdded, onlineEmpty);
      expect(narrowedRelaxations).toHaveLength(0);
    });

    it('does not misclassify acknowledgedDegradations, booleans, or non-array ignore objects into compareExemptionLists', () => {
      const onlineConfig = {
        coverage: {
          acknowledgedDegradations: {
            baseline: ['src/a.ts']
          }
        },
        fallow: {
          similarCode: {
            ignoreSameFile: false
          }
        },
        styles: {
          stylelint: {
            strictValues: {
              ignoreValues: {
                color: ['inherit']
              }
            }
          }
        }
      };

      const localRelaxedDegradation = {
        coverage: {
          acknowledgedDegradations: {
            baseline: ['src/a.ts', 'src/b.ts']
          }
        },
        fallow: {
          similarCode: {
            ignoreSameFile: true
          }
        },
        styles: {
          stylelint: {
            strictValues: {
              ignoreValues: {
                color: ['inherit', 'currentColor']
              }
            }
          }
        }
      };

      const relaxations = inspectAuditConfigChanges(onlineConfig, localRelaxedDegradation);
      expect(relaxations).toHaveLength(1);
      expect(relaxations[0]?.path).toBe('coverage.acknowledgedDegradations.baseline');
      expect(relaxations.some((r) => r.path === 'fallow.similarCode.ignoreSameFile')).toBe(false);
      expect(relaxations.some((r) => r.path === 'styles.stylelint.strictValues.ignoreValues')).toBe(
        false
      );
    });

    it('compares object exemption entries deterministically without [object Object] collisions', () => {
      const onlineConfig = {
        coverage: {
          exemptGlobs: [{ glob: 'src/legacy/**', reason: 'Legacy wrapper module' }]
        }
      };
      const localSame = {
        coverage: {
          exemptGlobs: [{ glob: 'src/legacy/**', reason: 'Legacy wrapper module' }]
        }
      };
      const localAdded = {
        coverage: {
          exemptGlobs: [
            { glob: 'src/legacy/**', reason: 'Legacy wrapper module' },
            { glob: 'src/other/**', reason: 'Added exemption entry' }
          ]
        }
      };

      expect(inspectAuditConfigChanges(onlineConfig, localSame)).toHaveLength(0);
      const relaxations = inspectAuditConfigChanges(onlineConfig, localAdded);
      expect(relaxations).toHaveLength(1);
      expect(relaxations[0]?.description).not.toContain('[object Object]');
    });

    it('ratchets fallow.minSplitTargetLines as a ceiling with canonical default 300 fallback', () => {
      // Explicit 300 -> 600 is a relaxation
      const explicitRaise = inspectAuditConfigChanges(
        { fallow: { minSplitTargetLines: 300 } },
        { fallow: { minSplitTargetLines: 600 } }
      );
      expect(explicitRaise).toHaveLength(1);
      expect(explicitRaise[0]?.path).toBe('fallow.minSplitTargetLines');

      // Omitted key in origin/main (with fallow block) -> 600 locally is a relaxation
      const omittedKeyRaise = inspectAuditConfigChanges(
        { fallow: { enabled: true } },
        { fallow: { enabled: true, minSplitTargetLines: 600 } }
      );
      expect(omittedKeyRaise).toHaveLength(1);
      expect(omittedKeyRaise[0]?.path).toBe('fallow.minSplitTargetLines');

      // Omitted entire fallow block in origin/main -> 600 locally is a relaxation
      const omittedBlockRaise = inspectAuditConfigChanges(
        { name: 'repo' },
        { name: 'repo', fallow: { minSplitTargetLines: 600 } }
      );
      expect(omittedBlockRaise).toHaveLength(1);
      expect(omittedBlockRaise[0]?.path).toBe('fallow.minSplitTargetLines');

      // Hardened 200 in origin/main -> omitted key locally (reverts to 300) is a relaxation
      const deletedHardenedKey = inspectAuditConfigChanges(
        { fallow: { enabled: true, minSplitTargetLines: 200 } },
        { fallow: { enabled: true } }
      );
      expect(deletedHardenedKey).toHaveLength(1);
      expect(deletedHardenedKey[0]?.path).toBe('fallow.minSplitTargetLines');

      // Hardened 200 in origin/main -> omitted entire fallow block locally is a relaxation
      const deletedHardenedBlock = inspectAuditConfigChanges(
        { name: 'repo', fallow: { minSplitTargetLines: 200 } },
        { name: 'repo' }
      );
      expect(deletedHardenedBlock).toHaveLength(1);
      expect(deletedHardenedBlock[0]?.path).toBe('fallow.minSplitTargetLines');

      // Hardening directions pass cleanly
      expect(
        inspectAuditConfigChanges(
          { fallow: { minSplitTargetLines: 300 } },
          { fallow: { minSplitTargetLines: 200 } }
        )
      ).toHaveLength(0);
      expect(
        inspectAuditConfigChanges(
          { fallow: { minSplitTargetLines: 300 } },
          { fallow: { minSplitTargetLines: 0 } }
        )
      ).toHaveLength(0);
      expect(
        inspectAuditConfigChanges(
          { fallow: { enabled: true } },
          { fallow: { enabled: true, minSplitTargetLines: 200 } }
        )
      ).toHaveLength(0);
    });
  });
});
