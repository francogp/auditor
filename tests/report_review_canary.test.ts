/**
 * tests/report_review_canary.test.ts
 *
 * Real Fallow 4.2.0 binary canary verifying report_review.ts passthrough JSON
 * emits review brief schema_version === 2.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

const REPORT_REVIEW_CLI = path.resolve(process.cwd(), 'src/cli/report_review.ts');

describe('report_review real Fallow 4.2.0 canary', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-review-canary-'));
    execFileSync('git', ['init'], { cwd: tempDir, stdio: 'ignore' });
    execFileSync('git', ['config', 'user.email', 'canary@example.com'], {
      cwd: tempDir,
      stdio: 'ignore'
    });
    execFileSync('git', ['config', 'user.name', 'Canary'], { cwd: tempDir, stdio: 'ignore' });
    fs.writeFileSync(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'review-canary', version: '1.0.0', type: 'module' }, null, 2),
      'utf8'
    );
    fs.mkdirSync(path.join(tempDir, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(tempDir, 'src', 'index.ts'),
      'export function greet(): string {\n  return "hello";\n}\n',
      'utf8'
    );
    execFileSync('git', ['add', '.'], { cwd: tempDir, stdio: 'ignore' });
    execFileSync('git', ['commit', '-m', 'init'], { cwd: tempDir, stdio: 'ignore' });
    fs.writeFileSync(
      path.join(tempDir, 'src', 'index.ts'),
      'export function greet(name = "world"): string {\n  return `hello ${name}`;\n}\n',
      'utf8'
    );
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on Windows
    }
  });

  it('CANARY: emits fallow review brief JSON with schema_version === 2', () => {
    const run = spawnSync(process.execPath, [REPORT_REVIEW_CLI, 'HEAD', '--json'], {
      cwd: tempDir,
      encoding: 'utf8',
      timeout: 30000
    });

    expect(run.status).toBe(0);
    const parsed = JSON.parse(run.stdout) as { schema_version?: number };
    expect(parsed.schema_version).toBe(2);
  });
});
