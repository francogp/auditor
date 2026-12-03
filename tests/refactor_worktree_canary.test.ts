/**
 * tests/refactor_worktree_canary.test.ts
 *
 * Real end-to-end canary for `applyPlanFileWithWorktreeVerification(..., useWorktree=true)`
 * against a real temporary Git repository on disk (success + rollback paths).
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it, vi } from 'vite-plus/test';

import { HygieneRefactorEngine } from '../src/core/refactor/hygieneRefactorEngine.ts';
import type { HygieneRefactorPlan } from '../src/core/refactor/refactorContracts.ts';
import { applyPlanFileWithWorktreeVerification } from '../src/core/refactor/worktreeSandbox.ts';

function git(cwd: string, args: readonly string[]): string {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf-8' });
}

interface CanaryRepoFixture {
  readonly repoDir: string;
  readonly targetFile: string;
  readonly originalContent: string;
  readonly planPath: string;
}

function createCanaryGitRepoWithPlan(className: string, planId: string): CanaryRepoFixture {
  const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worktree-canary-repo-'));
  git(repoDir, ['init']);
  git(repoDir, ['config', 'user.email', 'canary@example.com']);
  git(repoDir, ['config', 'user.name', 'Canary Bot']);

  const srcDir = path.join(repoDir, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  const targetFile = path.join(srcDir, 'service.ts');
  const originalContent = [
    `export class ${className} {`,
    '  run(): void {',
    '    window.setTimeout(() => {}, 50);',
    '  }',
    '}',
    ''
  ].join('\n');
  fs.writeFileSync(targetFile, originalContent, 'utf-8');
  git(repoDir, ['add', '.']);
  git(repoDir, ['commit', '-m', `chore: initial ${planId} fixture`]);

  const findings = HygieneRefactorEngine.discoverInFile(targetFile).map((f) => ({
    ...f,
    file: path.relative(repoDir, f.file).replaceAll('\\', '/')
  }));
  expect(findings.length).toBeGreaterThanOrEqual(2);

  const plan: HygieneRefactorPlan = HygieneRefactorEngine.buildHygienePlan(planId, findings);
  const planPath = path.join(repoDir, `${planId}.json`);
  fs.writeFileSync(planPath, JSON.stringify(plan, null, 2), 'utf-8');

  return { repoDir, targetFile, originalContent, planPath };
}

describe('Refactor Worktree Sandbox E2E Canary', () => {
  it('CANARY: applies HygieneRefactorPlan in an ephemeral git worktree, verifies, mutates host, and cleans up worktree', async () => {
    const fixture = createCanaryGitRepoWithPlan('WorkerService', 'worktree-canary-plan');
    try {
      await applyPlanFileWithWorktreeVerification<HygieneRefactorPlan>(
        fixture.repoDir,
        fixture.planPath,
        true,
        async (dir, p) => {
          await HygieneRefactorEngine.applyPlan(dir, p);
        },
        'auditor-hygiene',
        { verifyCommand: 'node -v' }
      );

      const updated = fs.readFileSync(fixture.targetFile, 'utf-8');
      expect(updated).toContain('public run(): void');
      expect(updated).toContain('globalThis.setTimeout');

      const worktreeList = git(fixture.repoDir, ['worktree', 'list']);
      expect(worktreeList.trim().split('\n').filter(Boolean)).toHaveLength(1);
    } finally {
      fs.rmSync(fixture.repoDir, { recursive: true, force: true });
    }
  });

  it('CANARY: rolls back cleanly and preserves host repo when worktree verifyCommand fails', async () => {
    const fixture = createCanaryGitRepoWithPlan('RollbackService', 'worktree-rollback-plan');
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('worktree_verify_failed');
    });
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await expect(
        applyPlanFileWithWorktreeVerification<HygieneRefactorPlan>(
          fixture.repoDir,
          fixture.planPath,
          true,
          async (dir, p) => {
            await HygieneRefactorEngine.applyPlan(dir, p);
          },
          'auditor-hygiene',
          { verifyCommand: 'node -e "process.exit(1)"' }
        )
      ).rejects.toThrow('worktree_verify_failed');

      expect(fs.readFileSync(fixture.targetFile, 'utf-8')).toBe(fixture.originalContent);
      const worktreeList = git(fixture.repoDir, ['worktree', 'list']);
      expect(worktreeList.trim().split('\n').filter(Boolean)).toHaveLength(1);
    } finally {
      exitSpy.mockRestore();
      errSpy.mockRestore();
      fs.rmSync(fixture.repoDir, { recursive: true, force: true });
    }
  });
});
