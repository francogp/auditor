/**
 * tests/cli_utils.test.ts
 *
 * Unit tests for CLI utilities.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  isMainModule,
  resolvePackageBin,
  resolveNodeModuleBin,
  executeCliToFile,
  executeCliAndReadJson,
  resolveCoverageArgs
} from '../src/cli/cliUtils.ts';
import { formatShellCommandLine, resolveNpmCliScript } from '../src/core/npmCommandUtils.ts';

describe('cliUtils', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-cli-utils-test-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      /* non-fatal test cleanup */
    }
  });

  describe('isMainModule', () => {
    it('returns true when metaUrl matches process.argv[1]', () => {
      const originalArgv1 = process.argv[1] ?? '';
      try {
        const scriptPath = path.resolve('/workspace/test-script.ts');
        process.argv[1] = scriptPath;
        const metaUrl = pathToFileURL(scriptPath).href;
        expect(isMainModule(metaUrl)).toBe(true);
      } finally {
        process.argv[1] = originalArgv1;
      }
    });

    it('returns false when metaUrl does not match process.argv[1]', () => {
      const originalArgv1 = process.argv[1] ?? '';
      try {
        const scriptPath = path.resolve('/workspace/other-script.ts');
        const targetPath = path.resolve('/workspace/test-script.ts');
        process.argv[1] = scriptPath;
        const metaUrl = pathToFileURL(targetPath).href;
        expect(isMainModule(metaUrl)).toBe(false);
      } finally {
        process.argv[1] = originalArgv1;
      }
    });

    it('correctly resolves relative paths to the main module', () => {
      const originalArgv1 = process.argv[1] ?? '';
      try {
        const scriptPath = path.resolve('test-script.ts');
        process.argv[1] = './test-script.ts';
        const metaUrl = pathToFileURL(scriptPath).href;
        expect(isMainModule(metaUrl)).toBe(true);
      } finally {
        process.argv[1] = originalArgv1;
      }
    });

    it('returns false when scriptArg is undefined', () => {
      const originalArgv1 = process.argv[1] ?? '';
      try {
        (process.argv as Array<string | undefined>)[1] = undefined;
        expect(isMainModule(pathToFileURL(path.resolve('/workspace/script.ts')).href)).toBe(false);
      } finally {
        process.argv[1] = originalArgv1;
      }
    });

    it('returns true when target and script match across .ts vs .js extension variance', () => {
      const originalArgv1 = process.argv[1] ?? '';
      try {
        const scriptPath = path.resolve('/workspace/dist/cli/refactor_types.js');
        const targetPath = path.resolve('/workspace/src/cli/refactor_types.ts');
        process.argv[1] = scriptPath;
        const metaUrl = pathToFileURL(targetPath).href;
        expect(isMainModule(metaUrl)).toBe(true);
      } finally {
        process.argv[1] = originalArgv1;
      }
    });

    it('returns true when binary aliases match script base name', () => {
      const originalArgv1 = process.argv[1] ?? '';
      try {
        const scriptPath = path.resolve('/workspace/node_modules/.bin/auditor-types');
        const targetPath = path.resolve('/workspace/src/cli/refactor_types.ts');
        process.argv[1] = scriptPath;
        const metaUrl = pathToFileURL(targetPath).href;
        expect(isMainModule(metaUrl, ['auditor-types'])).toBe(true);
      } finally {
        process.argv[1] = originalArgv1;
      }
    });

    it('returns false when metaUrl is invalid URL', () => {
      expect(isMainModule('invalid-url-string')).toBe(false);
    });
  });

  describe('resolveNodeModuleBin', () => {
    it('resolves binary path within node_modules', () => {
      const resolved = resolveNodeModuleBin(tempDir, 'stylelint/bin/stylelint.mjs');
      expect(resolved).toBe(path.resolve(tempDir, 'node_modules/stylelint/bin/stylelint.mjs'));
    });
  });

  describe('resolvePackageBin', () => {
    it('resolves binary from existing installed package', () => {
      const bin = resolvePackageBin('typescript', { projectRoot: process.cwd() });
      expect(bin).toBeDefined();
    });

    it('returns null for non-existent package', () => {
      const bin = resolvePackageBin('non_existent_fake_package_xyz');
      expect(bin).toBeNull();
    });
  });

  describe('executeCliToFile & executeCliAndReadJson', () => {
    it('executes command and pipes output directly to file', () => {
      const outPath = path.join(tempDir, 'output.json');
      executeCliToFile(
        process.execPath,
        ['-e', 'console.log(JSON.stringify({ ok: true }))'],
        outPath,
        { shell: false }
      );

      expect(fs.existsSync(outPath)).toBe(true);
      const content = fs.readFileSync(outPath, 'utf-8');
      expect(content).toContain('"ok":true');
    });

    it('executes command and reads structured JSON payload cleanly', () => {
      const outPath = path.join(tempDir, 'parsed.json');
      const data = executeCliAndReadJson<{ count: number }>(
        process.execPath,
        ['-e', 'console.log(JSON.stringify({ count: 42 }))'],
        outPath,
        { shell: false }
      );

      expect(data).toEqual({ count: 42 });
    });

    it('returns null when tool outputs invalid JSON', () => {
      const outPath = path.join(tempDir, 'invalid.txt');
      const data = executeCliAndReadJson<{ count: number }>(
        process.execPath,
        ['-e', 'console.log("NOT A JSON")'],
        outPath,
        { shell: false }
      );

      expect(data).toBeNull();
    });
  });

  describe('resolveCoverageArgs', () => {
    it('returns empty array when coverage file is absent', () => {
      const args = resolveCoverageArgs(tempDir);
      expect(args).toEqual([]);
    });

    it('returns --coverage argument when coverage file exists in projectRoot', () => {
      const covDir = path.join(tempDir, 'coverage');
      fs.mkdirSync(covDir, { recursive: true });
      fs.writeFileSync(path.join(covDir, 'coverage-final.json'), '{}', 'utf-8');

      const args = resolveCoverageArgs(tempDir);
      expect(args).toContain('--coverage');
      expect(args[1]).toBe(path.resolve(covDir, 'coverage-final.json'));
    });
  });

  describe('DEP0190-free npm and shell command execution', () => {
    it('formatShellCommandLine quotes empty strings, empty-arg paths, and metacharacters safely per platform', () => {
      expect(formatShellCommandLine('npm.cmd', ['run', 'auditor:fix'], 'win32')).toBe(
        'npm.cmd run auditor:fix'
      );
      expect(formatShellCommandLine('C:\\Program Files\\tool.cmd', [], 'win32')).toBe(
        '"C:\\Program Files\\tool.cmd"'
      );
      expect(
        formatShellCommandLine(
          'C:\\Program Files\\tool.cmd',
          ['a b', '', 'x&y', '"quoted"'],
          'win32'
        )
      ).toBe('"C:\\Program Files\\tool.cmd" "a b" "" "x&y" "quoted"');
      expect(
        formatShellCommandLine('echo', ['a|b', 'c"d', '$(id)', "it's", 'a;id', ''], 'linux')
      ).toBe("echo 'a|b' 'c\"d' '$(id)' 'it'\\''s' 'a;id' ''");
      expect(() => formatShellCommandLine('echo', ['line1\nline2'])).toThrow(/newline/i);
      expect(() => formatShellCommandLine('echo', ['a" & calc'], 'win32')).toThrow(
        /double quotes/i
      );
    });

    it('resolveNpmCliScript locates an existing npm-cli.js script and ignores non-npm npm_execpath', () => {
      const npmCli = resolveNpmCliScript();
      expect(npmCli).not.toBeNull();
      if (!npmCli) {
        throw new Error('Expected resolveNpmCliScript() to locate npm-cli.js');
      }
      expect(npmCli).toMatch(/npm-cli\.(?:c|m)?js$/i);
      expect(fs.existsSync(npmCli)).toBe(true);

      const fakePnpmPath = path.join(tempDir, 'pnpm.cjs');
      fs.writeFileSync(fakePnpmPath, '// fake pnpm', 'utf-8');
      const prevNpmExecPath = process.env['npm_execpath'];
      process.env['npm_execpath'] = fakePnpmPath;
      try {
        expect(resolveNpmCliScript()).not.toBe(fakePnpmPath);
      } finally {
        if (prevNpmExecPath !== undefined) {
          process.env['npm_execpath'] = prevNpmExecPath;
        } else {
          delete process.env['npm_execpath'];
        }
      }
    });

    it('CANARY: node --throw-deprecation executes runNpmCommandSync and executeCliToFile(shell: true) with zero DEP0190', () => {
      const outFile = path.join(tempDir, 'echo.out');
      const npmUtilsUrl = pathToFileURL(
        path.resolve(process.cwd(), 'src/core/npmCommandUtils.ts')
      ).href;
      const cliUtilsUrl = pathToFileURL(path.resolve(process.cwd(), 'src/cli/cliUtils.ts')).href;
      const script = [
        `import { runNpmCommandSync } from ${JSON.stringify(npmUtilsUrl)};`,
        `import { executeCliToFile } from ${JSON.stringify(cliUtilsUrl)};`,
        `const res = runNpmCommandSync(['--version']);`,
        `if (res.status !== 0) { console.error('npm failed:', res.error, res.stderr); process.exit(1); }`,
        `if (!/\\d+\\.\\d+\\.\\d+/.test((res.stdout ?? '').trim())) { console.error('unexpected npm version:', res.stdout); process.exit(1); }`,
        `executeCliToFile('echo', ['dep0190-ok'], ${JSON.stringify(outFile)}, { shell: true });`
      ].join('\n');
      const proc = spawnSync(
        process.execPath,
        ['--throw-deprecation', '--input-type=module', '-e', script],
        {
          cwd: process.cwd(),
          encoding: 'utf-8',
          shell: false
        }
      );
      expect(proc.stderr).not.toContain('DEP0190');
      expect(proc.status).toBe(0);
      expect(fs.readFileSync(outFile, 'utf-8').trim()).toBe('dep0190-ok');
    });
  });
});
