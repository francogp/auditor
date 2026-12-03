/**
 * tests/refactor_hygiene_cli.test.ts
 *
 * Real subprocess canaries for `src/cli/refactor_hygiene.ts` (`auditor-hygiene`)
 * executed under Node.js 26+ `--permission`.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

const CLI_PATH = path.resolve(process.cwd(), 'src/cli/refactor_hygiene.ts');

describe('refactor_hygiene CLI Real Subprocess Canaries', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hygiene-cli-canary-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('CANARY: --help exits 0 under node --permission and prints auditor-hygiene usage', () => {
    const run = spawnSync(
      process.execPath,
      ['--disable-warning=PERM0002', '--permission', '--allow-fs-read=*', CLI_PATH, '--help'],
      { cwd: process.cwd(), encoding: 'utf-8' }
    );
    expect(run.status).toBe(0);
    expect(`${run.stdout ?? ''}\n${run.stderr ?? ''}`).toContain('auditor-hygiene');
  });

  it('CANARY: inspect detects member-accessibility, prefer-global-this, and no-void in a real file', () => {
    const targetFile = path.join(tmpDir, 'hygiene_bad.ts');
    fs.writeFileSync(
      targetFile,
      [
        'export class HygieneDemo {',
        '  runTask(): void {',
        '    window.setTimeout(() => {}, 10);',
        '    const x = void 42;',
        '    console.log(x);',
        '  }',
        '}',
        ''
      ].join('\n'),
      'utf-8'
    );

    const run = spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        '--allow-fs-write=*',
        CLI_PATH,
        'inspect',
        targetFile
      ],
      { cwd: process.cwd(), encoding: 'utf-8' }
    );
    expect(run.status).toBe(0);
    const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
    expect(output).toContain('MEMBER-ACCESSIBILITY');
    expect(output).toContain('PREFER-GLOBAL-THIS');
    expect(output).toContain('NO-VOID');
  });

  it('CANARY: discover and apply mutate a file on disk under node --permission', () => {
    const srcDir = path.join(tmpDir, 'src');
    fs.mkdirSync(srcDir, { recursive: true });
    const targetFile = path.join(srcDir, 'hygiene_apply.ts');
    fs.writeFileSync(
      targetFile,
      [
        'export class ApplyDemo {',
        '  runTask(): void {',
        '    window.setTimeout(() => {}, 10);',
        '  }',
        '}',
        ''
      ].join('\n'),
      'utf-8'
    );

    const discoverRun = spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        CLI_PATH,
        'discover',
        '--project',
        tmpDir,
        '--json'
      ],
      { cwd: process.cwd(), encoding: 'utf-8' }
    );
    expect(discoverRun.status).toBe(0);
    expect(discoverRun.stdout).toContain('hygiene_apply.ts');

    const planPath = path.join(tmpDir, 'hygiene-plan.json');
    fs.writeFileSync(
      planPath,
      JSON.stringify({
        version: 1,
        planId: 'cli-hygiene-apply-canary',
        targetFiles: ['src/hygiene_apply.ts'],
        accessibilityInjections: [
          {
            file: 'src/hygiene_apply.ts',
            line: 2,
            originalSnippet: 'runTask(): void {',
            replacementSnippet: 'public runTask(): void {'
          }
        ],
        globalThisReplacements: [
          {
            file: 'src/hygiene_apply.ts',
            line: 3,
            originalSnippet: 'window',
            replacementSnippet: 'globalThis'
          }
        ],
        voidReplacements: []
      }),
      'utf-8'
    );

    const applyRun = spawnSync(
      process.execPath,
      [
        '--disable-warning=PERM0002',
        '--permission',
        '--allow-fs-read=*',
        '--allow-fs-write=*',
        CLI_PATH,
        'apply',
        planPath,
        '--project',
        tmpDir
      ],
      { cwd: process.cwd(), encoding: 'utf-8' }
    );
    expect(applyRun.status).toBe(0);
    const updated = fs.readFileSync(targetFile, 'utf-8');
    expect(updated).toContain('public runTask(): void');
    expect(updated).toContain('globalThis.setTimeout');
  });
});
