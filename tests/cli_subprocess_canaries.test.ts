/**
 * tests/cli_subprocess_canaries.test.ts
 *
 * Real subprocess canaries executing core `@francogp/auditor` CLIs under
 * Node.js 26+ `--permission` to verify startup, bounded task execution, and CLI contracts.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

const HELP_CLI_SCRIPTS = [
  'src/cli/report_config_recommendations.ts',
  'src/cli/report_dependencies.ts'
] as const;

describe('Core CLI Real Subprocess Canaries (node --permission)', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cli-subprocess-canary-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it.each(HELP_CLI_SCRIPTS)(
    'CANARY: %s executes --help cleanly under node --permission',
    (relScript) => {
      const absScript = path.resolve(process.cwd(), relScript);
      const run = spawnSync(
        process.execPath,
        ['--disable-warning=PERM0002', '--permission', '--allow-fs-read=*', absScript, '--help'],
        {
          cwd: process.cwd(),
          encoding: 'utf-8',
          timeout: 15000
        }
      );

      expect(run.status).toBe(0);
      expect(`${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim().length).toBeGreaterThan(0);
    }
  );

  it('CANARY: src/cli/audit_full.ts executes bounded task=validate_file_encoding in a sandbox under node --permission', () => {
    const absScript = path.resolve(process.cwd(), 'src/cli/audit_full.ts');
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'cli-sandbox-canary', version: '1.0.0', type: 'module' }),
      'utf-8'
    );
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'src/clean.ts'), 'export const ok = true;\n', 'utf-8');

    const run = spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        '--allow-fs-write=*',
        '--allow-child-process',
        absScript,
        'task=validate_file_encoding',
        `project=${tmpDir}`
      ],
      {
        cwd: process.cwd(),
        encoding: 'utf-8',
        timeout: 25000
      }
    );

    expect(run.status).toBe(0);
    expect(`${run.stdout ?? ''}\n${run.stderr ?? ''}`).toContain('AUDIT PASSED');
  });

  it('CANARY: refactor_hygiene.ts and refactor_domain.ts run real discover on a sandbox under node --permission', () => {
    fs.mkdirSync(path.join(tmpDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'src/sample.ts'),
      "export const COLORS = ['red', 'blue'];\nexport class Demo { run(): void { window.setTimeout(() => {}, 10); } }\n",
      'utf-8'
    );

    for (const script of ['src/cli/refactor_hygiene.ts', 'src/cli/refactor_domain.ts']) {
      const absScript = path.resolve(process.cwd(), script);
      const run = spawnSync(
        process.execPath,
        [
          '--disable-warning=PERM0002',
          '--permission',
          '--allow-fs-read=*',
          absScript,
          'discover',
          '--project',
          tmpDir,
          '--json'
        ],
        {
          cwd: process.cwd(),
          encoding: 'utf-8',
          timeout: 15000
        }
      );
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('sample.ts');
    }
  });

  it('CANARY: src/cli/report_findings.ts rules executes under node --permission (prints rules or fail-loud staleness guard)', () => {
    const absScript = path.resolve(process.cwd(), 'src/cli/report_findings.ts');
    const run = spawnSync(
      process.execPath,
      ['--disable-warning=PERM0002', '--permission', '--allow-fs-read=*', absScript, 'rules'],
      {
        cwd: process.cwd(),
        encoding: 'utf-8',
        timeout: 15000
      }
    );

    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    if (run.status === 0) {
      expect(output).toMatch(/\[ByRule\]|No findings match active filters/);
    } else {
      expect(run.status).toBe(1);
      expect(output).toContain('latest_audit.json');
    }
  });

  it('CANARY: src/cli/init_project.ts bootstraps an empty directory under node --permission', () => {
    const absScript = path.resolve(process.cwd(), 'src/cli/init_project.ts');
    const run = spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        '--allow-fs-write=*',
        '--allow-child-process',
        absScript,
        '--project',
        tmpDir,
        '--no-install',
        '--quiet'
      ],
      {
        cwd: process.cwd(),
        encoding: 'utf-8',
        timeout: 30000
      }
    );

    expect(run.status).toBe(0);
    expect(fs.existsSync(path.join(tmpDir, '.auditor', 'audit.config.ts'))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'package.json'))).toBe(true);
  });
});
