import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import type { AuditEngineConfig } from '../src/core/auditConfigTypes.ts';
import {
  CANONICAL_PREVENT_DESTRUCTIVE_GIT_SCRIPT,
  evaluateCommandExecutionHygiene,
  evaluateReleaseTagBranchGuard,
  inspectGitSafetyHook,
  isDestructiveGitCommand,
  isGitSafetyHookActive,
  normalizePrimaryBranchName,
  syncGitSafetyHook
} from '../src/core/gitSafetyHook.ts';

describe('gitSafetyHook', () => {
  describe('isDestructiveGitCommand', () => {
    it('detects git checkout discarding changes with --', () => {
      const res = isDestructiveGitCommand('git checkout -- package.json package-lock.json');
      expect(res.isDestructive).toBe(true);
      expect(res.reason).toContain('[GIT SAFETY GATE]');
      expect(res.reason).toContain('INSTRUCTION FOR AI AGENT');
      expect(res.reason).toContain('git checkout -- package.json package-lock.json');
    });

    it('detects git checkout on files with known extensions', () => {
      expect(isDestructiveGitCommand('git checkout package.json').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git checkout src/app.ts').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git checkout App.vue').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git checkout styles.scss').isDestructive).toBe(true);
    });

    it('detects git checkout . and forced checkout', () => {
      expect(isDestructiveGitCommand('git checkout .').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git checkout -f').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git checkout --force').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git checkout HEAD -- file.ts').isDestructive).toBe(true);
    });

    it('detects git restore commands', () => {
      expect(isDestructiveGitCommand('git restore .').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git restore package.json').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git restore --staged file.ts').isDestructive).toBe(true);
    });

    it('detects git reset hard/merge/keep', () => {
      expect(isDestructiveGitCommand('git reset --hard').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git reset --hard HEAD~1').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git reset --merge').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git reset --keep').isDestructive).toBe(true);
    });

    it('detects git clean with force', () => {
      expect(isDestructiveGitCommand('git clean -f').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git clean -fd').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git clean -xdf').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git clean --force').isDestructive).toBe(true);
    });

    it('detects git push with force', () => {
      expect(isDestructiveGitCommand('git push origin main --force').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git push -f').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git push origin main --force-with-lease').isDestructive).toBe(
        true
      );
    });

    it('detects git branch delete', () => {
      expect(isDestructiveGitCommand('git branch -D feature-branch').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git branch -d old-branch').isDestructive).toBe(true);
      expect(isDestructiveGitCommand('git branch --delete old-branch').isDestructive).toBe(true);
    });

    it('detects destructive commands with global flags like -C', () => {
      expect(
        isDestructiveGitCommand('git -C c:/foo/bar checkout -- package.json').isDestructive
      ).toBe(true);
      expect(isDestructiveGitCommand('git -C /tmp restore file.ts').isDestructive).toBe(true);
    });

    it('detects destructive commands chained with other commands', () => {
      expect(
        isDestructiveGitCommand('npm test && git checkout -- package.json').isDestructive
      ).toBe(true);
      expect(isDestructiveGitCommand('cd project; git reset --hard').isDestructive).toBe(true);
    });

    it('allows non-destructive git commands', () => {
      expect(isDestructiveGitCommand('git status').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git diff').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git diff HEAD').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git add .').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git add package.json').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git commit -m "feat: safe commit"').isDestructive).toBe(
        false
      );
      expect(isDestructiveGitCommand('git checkout main').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git checkout -b feature/test').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git checkout -B hotfix/test').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git log -n 5').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git push origin main').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git pull').isDestructive).toBe(false);
      expect(isDestructiveGitCommand('git fetch origin').isDestructive).toBe(false);
    });
  });

  describe('isGitSafetyHookActive', () => {
    it('is active by default', () => {
      const config = { name: 'test' } as unknown as AuditEngineConfig;
      expect(isGitSafetyHookActive(config)).toBe(true);
    });

    it('is active when gitSafety.enabled is true', () => {
      const config = {
        name: 'test',
        gitSafety: { enabled: true }
      } as unknown as AuditEngineConfig;
      expect(isGitSafetyHookActive(config)).toBe(true);
    });

    it('is active when agentPlugin.gitSafetyHook is true', () => {
      const config = {
        name: 'test',
        agentPlugin: { enabled: true, gitSafetyHook: true }
      } as unknown as AuditEngineConfig;
      expect(isGitSafetyHookActive(config)).toBe(true);
    });

    it('is disabled when gitSafety.enabled is false', () => {
      const config = {
        name: 'test',
        gitSafety: { enabled: false }
      } as unknown as AuditEngineConfig;
      expect(isGitSafetyHookActive(config)).toBe(false);
    });

    it('is disabled when agentPlugin.gitSafetyHook is false', () => {
      const config = {
        name: 'test',
        agentPlugin: { enabled: true, gitSafetyHook: false }
      } as unknown as AuditEngineConfig;
      expect(isGitSafetyHookActive(config)).toBe(false);
    });
  });

  describe('syncGitSafetyHook and inspectGitSafetyHook', () => {
    let tempDir: string;

    beforeEach(() => {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-git-safety-test-'));
    });

    afterEach(() => {
      fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it('inspects empty directory as incomplete', () => {
      const res = inspectGitSafetyHook(tempDir);
      expect(res.isComplete).toBe(false);
      expect(res.isScriptValid).toBe(false);
      expect(res.isHookRegistered).toBe(false);
    });

    it('syncs hook and script cleanly into clean directory', () => {
      const syncResult = syncGitSafetyHook(tempDir);
      expect(syncResult.scriptWritten).toBe(true);
      expect(syncResult.hookMerged).toBe(true);

      const inspection = inspectGitSafetyHook(tempDir);
      expect(inspection.isComplete).toBe(true);
      expect(inspection.isScriptValid).toBe(true);
      expect(inspection.isHookRegistered).toBe(true);

      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');
      expect(fs.existsSync(scriptPath)).toBe(true);
      expect(fs.readFileSync(scriptPath, 'utf8')).toBe(CANONICAL_PREVENT_DESTRUCTIVE_GIT_SCRIPT);

      const hooksPath = path.join(tempDir, '.agents', 'hooks.json');
      expect(fs.existsSync(hooksPath)).toBe(true);
      const hooksJson = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
      expect(hooksJson['git-safety-gate']).toBeDefined();
      expect(hooksJson['git-safety-gate'].PreToolUse[0].matcher).toBe(
        'run_command|write_file|edit_file'
      );
    });

    it('preserves existing user hooks when syncing', () => {
      const agentsDir = path.join(tempDir, '.agents');
      fs.mkdirSync(agentsDir, { recursive: true });
      const hooksPath = path.join(agentsDir, 'hooks.json');

      const initialHooks = {
        'my-custom-hook': {
          PreToolUse: [{ matcher: 'run_command', hooks: [{ command: './custom.sh' }] }]
        }
      };
      fs.writeFileSync(hooksPath, JSON.stringify(initialHooks, null, 2), 'utf8');

      syncGitSafetyHook(tempDir);

      const updated = JSON.parse(fs.readFileSync(hooksPath, 'utf8'));
      expect(updated['my-custom-hook']).toEqual(initialHooks['my-custom-hook']);
      expect(updated['git-safety-gate']).toBeDefined();
    });

    it('executes prevent_destructive_git.js via child process and denies destructive command', () => {
      syncGitSafetyHook(tempDir);
      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');

      const destructivePayload = JSON.stringify({
        toolCall: {
          name: 'run_command',
          args: { CommandLine: 'git checkout -- package.json' }
        }
      });

      const out = execSync(`node "${scriptPath}"`, {
        input: destructivePayload,
        encoding: 'utf8'
      });

      const parsed = JSON.parse(out);
      expect(parsed.decision).toBe('deny');
      expect(parsed.reason).toContain('[GIT SAFETY GATE]');
      expect(parsed.reason).toContain('git checkout -- package.json');
      expect(parsed.reason).toContain('INSTRUCTION FOR AI AGENT');
    });

    it('executes prevent_destructive_git.js via child process and allows safe command', () => {
      syncGitSafetyHook(tempDir);
      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');

      const safePayload = JSON.stringify({
        toolCall: {
          name: 'run_command',
          args: { CommandLine: 'git status' }
        }
      });

      const out = execSync(`node "${scriptPath}"`, {
        input: safePayload,
        encoding: 'utf8'
      });

      const parsed = JSON.parse(out);
      expect(parsed.decision).toBe('allow');
    });

    it('executes prevent_destructive_git.js and denies write_file / edit_file targeting satellite configs', () => {
      syncGitSafetyHook(tempDir);
      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');

      const satelliteFiles = [
        '.fallowrc.json',
        'vite.config.ts',
        '.stylelintrc.json',
        'tsconfig.json'
      ];

      for (const file of satelliteFiles) {
        const payload = JSON.stringify({
          toolCall: {
            name: 'write_file',
            args: { Path: path.resolve(tempDir, file), Content: '{}' }
          }
        });

        const out = execSync(`node "${scriptPath}"`, {
          input: payload,
          encoding: 'utf8'
        });

        const parsed = JSON.parse(out);
        expect(parsed.decision).toBe('deny');
        expect(parsed.reason).toContain('[SATELLITE CONFIG SOVEREIGNTY GATE]');
        expect(parsed.reason).toContain(file);
        expect(parsed.reason).toContain('npm run auditor:fix');

        if (file === 'vite.config.ts') {
          expect(parsed.reason).toContain('vite.plugins.ts');
          expect(parsed.reason).toContain('TS2321');
        }
      }
    });

    it('executes prevent_destructive_git.js and allows write_file on vite.plugins.ts (developer-owned)', () => {
      syncGitSafetyHook(tempDir);
      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');

      const payload = JSON.stringify({
        toolCall: {
          name: 'write_file',
          args: {
            Path: path.resolve(tempDir, 'vite.plugins.ts'),
            Content:
              "import type { PluginOption } from 'vite-plus';\nexport const plugins: PluginOption[] = [];"
          }
        }
      });

      const out = execSync(`node "${scriptPath}"`, {
        input: payload,
        encoding: 'utf8'
      });

      const parsed = JSON.parse(out);
      expect(parsed.decision).toBe('allow');
    });

    it('executes prevent_destructive_git.js and allows write_file on standard source files', () => {
      syncGitSafetyHook(tempDir);
      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');

      const payload = JSON.stringify({
        toolCall: {
          name: 'write_file',
          args: {
            Path: path.resolve(tempDir, 'src', 'logic', 'battle.ts'),
            Content: 'export const x = 1;'
          }
        }
      });

      const out = execSync(`node "${scriptPath}"`, {
        input: payload,
        encoding: 'utf8'
      });

      const parsed = JSON.parse(out);
      expect(parsed.decision).toBe('allow');
    });

    it('executes prevent_destructive_git.js and denies shell redirection into satellite configs', () => {
      syncGitSafetyHook(tempDir);
      const scriptPath = path.join(tempDir, '.agents', 'scripts', 'prevent_destructive_git.js');

      const payload = JSON.stringify({
        toolCall: {
          name: 'run_command',
          args: { CommandLine: 'echo "{}" > .fallowrc.json' }
        }
      });

      const out = execSync(`node "${scriptPath}"`, {
        input: payload,
        encoding: 'utf8'
      });

      const parsed = JSON.parse(out);
      expect(parsed.decision).toBe('deny');
      expect(parsed.reason).toContain('[SATELLITE CONFIG SOVEREIGNTY GATE]');
    });

    it('blocks unconditional semicolon chaining, && on win32, and redundant npm command pairs', () => {
      expect(
        evaluateCommandExecutionHygiene('npm run auditor:fix; npm run fmt; npm run build').blocked
      ).toBe(true);
      expect(evaluateCommandExecutionHygiene('npm run fmt; npm run auditor:lint').blocked).toBe(
        true
      );
      expect(evaluateCommandExecutionHygiene('npm run fmt && npm run build', 'win32').blocked).toBe(
        true
      );
      expect(
        evaluateCommandExecutionHygiene(
          'npm run auditor:lint ; if ($LASTEXITCODE -eq 0) { npm run build }'
        ).blocked
      ).toBe(true);
      expect(
        evaluateCommandExecutionHygiene(
          'npm run fmt ; if ($LASTEXITCODE -eq 0) { npm run test:coverage }'
        ).blocked
      ).toBe(false);
      expect(
        evaluateCommandExecutionHygiene(
          'Set-Location c:\\repo\\video-organizer ; npm run auditor:update'
        ).blocked
      ).toBe(false);
      expect(evaluateCommandExecutionHygiene('node -e "const a = 1; const b = 2;"').blocked).toBe(
        false
      );
      expect(
        evaluateCommandExecutionHygiene('git commit -m "avoid npm run fmt; npm run build"').blocked
      ).toBe(false);
    });

    it('allows npm test + test:coverage when package.json declares separate test:e2e, and blocks it when unit-only (CANARY)', () => {
      const e2eDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-hook-e2e-'));
      const unitOnlyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-hook-unit-'));
      const hookDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-hook-script-'));
      try {
        fs.writeFileSync(
          path.join(e2eDir, 'package.json'),
          JSON.stringify({
            name: 'e2e-app',
            scripts: {
              test: 'vp test run && npm run test:e2e',
              'test:coverage': 'vp test --coverage',
              'test:e2e': 'playwright test'
            }
          }),
          'utf-8'
        );
        fs.writeFileSync(
          path.join(unitOnlyDir, 'package.json'),
          JSON.stringify({
            name: 'unit-only-app',
            scripts: {
              test: 'vp test run',
              'test:coverage': 'vp test --coverage'
            }
          }),
          'utf-8'
        );

        const cmd = 'npm test ; if ($LASTEXITCODE -eq 0) { npm run test:coverage }';
        expect(evaluateCommandExecutionHygiene(cmd, 'win32', e2eDir).blocked).toBe(false);
        expect(evaluateCommandExecutionHygiene(cmd, 'win32', unitOnlyDir).blocked).toBe(true);

        syncGitSafetyHook(hookDir);
        const hookScript = path.join(hookDir, '.agents', 'scripts', 'prevent_destructive_git.js');
        const payload = JSON.stringify({
          toolCall: { name: 'run_command', args: { CommandLine: cmd } }
        });

        const e2eOut = execFileSync(process.execPath, [hookScript], {
          input: payload,
          cwd: e2eDir,
          encoding: 'utf-8'
        });
        expect((JSON.parse(e2eOut) as { decision: string }).decision).toBe('allow');

        const unitOut = execFileSync(process.execPath, [hookScript], {
          input: payload,
          cwd: unitOnlyDir,
          encoding: 'utf-8'
        });
        const unitParsed = JSON.parse(unitOut) as { decision: string; reason?: string };
        expect(unitParsed.decision).toBe('deny');
        expect(unitParsed.reason).toContain('test:coverage');
      } finally {
        fs.rmSync(e2eDir, { recursive: true, force: true });
        fs.rmSync(unitOnlyDir, { recursive: true, force: true });
        fs.rmSync(hookDir, { recursive: true, force: true });
      }
    });
  });

  describe('Release Tag Branch Guard', () => {
    it('normalizes primary branch names from remote refs', () => {
      expect(normalizePrimaryBranchName('origin/main')).toBe('main');
      expect(normalizePrimaryBranchName('refs/remotes/origin/develop')).toBe('develop');
      expect(normalizePrimaryBranchName('refs/heads/trunk')).toBe('trunk');
      expect(normalizePrimaryBranchName('main')).toBe('main');
      expect(normalizePrimaryBranchName('')).toBeNull();
      expect(normalizePrimaryBranchName(undefined)).toBeNull();
    });

    it('blocks release tag creation and tag pushes outside primary branch while allowing read-only and non-release commands', () => {
      const offBranch = { currentBranch: 'rodrigo', primaryBranch: 'origin/main' };
      expect(
        evaluateReleaseTagBranchGuard('git tag -a v0.7.0 -m "release"', offBranch).blocked
      ).toBe(true);
      expect(evaluateReleaseTagBranchGuard('git -C . tag v1.2.3', offBranch).blocked).toBe(true);
      expect(evaluateReleaseTagBranchGuard('git tag --annotate v1.2.3', offBranch).blocked).toBe(
        true
      );
      expect(
        evaluateReleaseTagBranchGuard('git push origin rodrigo --follow-tags', offBranch).blocked
      ).toBe(true);
      expect(evaluateReleaseTagBranchGuard('git push origin --tags', offBranch).blocked).toBe(true);
      expect(
        evaluateReleaseTagBranchGuard('git push origin HEAD:refs/tags/v1.2.3', offBranch).blocked
      ).toBe(true);
      expect(
        evaluateReleaseTagBranchGuard('git update-ref refs/tags/v1.2.3 HEAD', offBranch).blocked
      ).toBe(true);
      // Detached HEAD must also be blocked
      expect(
        evaluateReleaseTagBranchGuard('git tag -a v1.0.0 -m "x"', {
          currentBranch: null,
          primaryBranch: 'main'
        }).blocked
      ).toBe(true);

      // Short-form tag pushes (without refs/tags/ prefix) must also be blocked off primary branch
      expect(evaluateReleaseTagBranchGuard('git push origin v0.8.0', offBranch).blocked).toBe(true);
      expect(evaluateReleaseTagBranchGuard('git push origin +v0.8.0', offBranch).blocked).toBe(
        true
      );
      expect(evaluateReleaseTagBranchGuard('git push origin v0.8.0-rc.1', offBranch).blocked).toBe(
        true
      );
      expect(evaluateReleaseTagBranchGuard('git push origin HEAD:v0.8.0', offBranch).blocked).toBe(
        true
      );
      expect(
        evaluateReleaseTagBranchGuard('git push origin +refs/tags/v0.8.0', offBranch).blocked
      ).toBe(true);
      // Normal branch pushes must remain allowed
      expect(evaluateReleaseTagBranchGuard('git push origin rodrigo', offBranch).blocked).toBe(
        false
      );

      // PowerShell guarded blocks (if ($LASTEXITCODE -eq 0) { ... }), call operator &, and || / newline
      expect(
        evaluateReleaseTagBranchGuard(
          'git add . ; if ($LASTEXITCODE -eq 0) { git commit -F scratch/release_notes.txt } ; if ($LASTEXITCODE -eq 0) { git tag -a v0.7.1 -F scratch/release_notes.txt }',
          offBranch
        ).blocked
      ).toBe(true);
      expect(
        evaluateReleaseTagBranchGuard(
          'if ($LASTEXITCODE -eq 0) { git push origin v0.7.1 }',
          offBranch
        ).blocked
      ).toBe(true);
      expect(evaluateReleaseTagBranchGuard('& git tag -a v0.7.1 -m "x"', offBranch).blocked).toBe(
        true
      );
      expect(
        evaluateReleaseTagBranchGuard('git status || git tag -a v0.7.1 -m "x"', offBranch).blocked
      ).toBe(true);
      expect(
        evaluateReleaseTagBranchGuard(
          'if ($LASTEXITCODE -eq 0) { git commit -m "safe" }',
          offBranch
        ).blocked
      ).toBe(false);
      expect(
        evaluateReleaseTagBranchGuard(
          'git commit -m "if ($LASTEXITCODE -eq 0) { git tag -a v1.0.0 }"',
          offBranch
        ).blocked
      ).toBe(false);

      // Allowed on primary branch
      const onMain = { currentBranch: 'main', primaryBranch: 'origin/main' };
      expect(
        evaluateReleaseTagBranchGuard(
          'git add . ; if ($LASTEXITCODE -eq 0) { git commit -F scratch/release_notes.txt } ; if ($LASTEXITCODE -eq 0) { git tag -a v0.7.1 -F scratch/release_notes.txt }',
          onMain
        ).blocked
      ).toBe(false);
      expect(evaluateReleaseTagBranchGuard('git tag -a v0.7.0 -m "release"', onMain).blocked).toBe(
        false
      );
      expect(
        evaluateReleaseTagBranchGuard('git push origin main --follow-tags', onMain).blocked
      ).toBe(false);
      expect(evaluateReleaseTagBranchGuard('git push origin v0.8.0', onMain).blocked).toBe(false);

      // Read-only, delete, non-SemVer tag, and quoted text inside commit message must NOT be blocked
      expect(evaluateReleaseTagBranchGuard('git tag -l v0.7.0', offBranch).blocked).toBe(false);
      expect(evaluateReleaseTagBranchGuard('git tag --list', offBranch).blocked).toBe(false);
      expect(evaluateReleaseTagBranchGuard('git tag -d v0.7.0', offBranch).blocked).toBe(false);
      expect(
        evaluateReleaseTagBranchGuard('git commit -m "block git tag -a v1.0.0"', offBranch).blocked
      ).toBe(false);
      expect(
        evaluateReleaseTagBranchGuard('git tag -a draft-note -m "ok"', offBranch).blocked
      ).toBe(false);
    });

    it('CANARY: executes real prevent_destructive_git.js with cwd in .agents/ against isolated git repo', () => {
      const repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-tag-guard-canary-'));
      try {
        execSync('git init -b rodrigo', { cwd: repoDir, stdio: 'ignore' });
        syncGitSafetyHook(repoDir, '.agents', 'origin/main');
        const scriptPath = path.join(repoDir, '.agents', 'scripts', 'prevent_destructive_git.js');
        const agentsCwd = path.join(repoDir, '.agents');

        const runHook = (commandLine: string): { decision: string; reason?: string } => {
          const payload = JSON.stringify({
            toolCall: { name: 'run_command', args: { CommandLine: commandLine } }
          });
          const out = execSync(`node "${scriptPath}"`, {
            cwd: agentsCwd,
            input: payload,
            encoding: 'utf8'
          });
          return JSON.parse(out) as { decision: string; reason?: string };
        };

        const deniedTag = runHook('git tag -a v0.7.0 -m "release"');
        expect(deniedTag.decision).toBe('deny');
        expect(deniedTag.reason).toContain('[RELEASE TAG BRANCH GATE]');

        const deniedPush = runHook('git push origin rodrigo --follow-tags');
        expect(deniedPush.decision).toBe('deny');
        expect(deniedPush.reason).toContain('[RELEASE TAG BRANCH GATE]');

        const deniedShortPush = runHook('git push origin v0.8.0');
        expect(deniedShortPush.decision).toBe('deny');
        expect(deniedShortPush.reason).toContain('[RELEASE TAG BRANCH GATE]');

        const deniedGuardedTag = runHook(
          'git add . ; if ($LASTEXITCODE -eq 0) { git commit -F scratch/release_notes.txt } ; if ($LASTEXITCODE -eq 0) { git tag -a v0.7.1 -F scratch/release_notes.txt }'
        );
        expect(deniedGuardedTag.decision).toBe('deny');
        expect(deniedGuardedTag.reason).toContain('[RELEASE TAG BRANCH GATE]');

        expect(runHook('git push origin rodrigo').decision).toBe('allow');
        expect(runHook('git tag -l').decision).toBe('allow');
        expect(runHook('git commit -m "feat: safe commit"').decision).toBe('allow');

        // Switching to primary branch allows release tag, --follow-tags & short-form tag push
        execSync('git checkout -b main', { cwd: repoDir, stdio: 'ignore' });
        expect(runHook('git tag -a v0.7.0 -m "release"').decision).toBe('allow');
        expect(runHook('git push origin main --follow-tags').decision).toBe('allow');
        expect(runHook('git push origin v0.8.0').decision).toBe('allow');
        expect(
          runHook(
            'git add . ; if ($LASTEXITCODE -eq 0) { git commit -F scratch/release_notes.txt } ; if ($LASTEXITCODE -eq 0) { git tag -a v0.7.1 -F scratch/release_notes.txt }'
          ).decision
        ).toBe('allow');
      } finally {
        fs.rmSync(repoDir, { recursive: true, force: true });
      }
    });
  });
});
