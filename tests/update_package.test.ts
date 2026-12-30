/**
 * tests/update_package.test.ts
 *
 * Hermetic unit tests for the auditor-update CLI tool:
 * - Host project root discovery
 * - Installed version extraction
 * - Missing declaration detection
 * - Clean execution verification
 */

import childProcess from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach, vi } from 'vite-plus/test';

import {
  findHostProjectRoot,
  readInstalledAuditorVersion,
  isUpdateAvailable,
  updateAuditorPackage,
  runAuditorFixAutoRemediation,
  runAuditorSetupCheck,
  resolveLatestAuditorTag,
  parseTagSemver,
  compareTagsDescending,
  isEresolveErrorOutput,
  extractTagsFromLsRemote,
  renderUpdateHelp,
  runCli,
  preSyncHostPackageJson
} from '../src/cli/update_package.ts';
import { getAuditorMinimumVersions, normalizeToCaretRange } from '../src/core/auditorMinimums.ts';
import { resolveNpmCliScript } from '../src/core/npmCommandUtils.ts';
import { ensureNpmrcAllowGit } from '../src/core/npmrcAllowGit.ts';

function extractNpmArgs(cmd: string, args: unknown): string[] | null {
  if (!Array.isArray(args)) return null;
  const list = args.map(String);
  if (list[0] && /npm-cli\.(?:c|m)?js$/i.test(list[0])) {
    return list.slice(1);
  }
  if (/^npm(?:\.cmd)?$/i.test(path.basename(cmd))) {
    return list;
  }
  return null;
}

describe('update_package CLI', () => {
  const sandboxDir = path.resolve(
    process.cwd(),
    'scratch/test_update_package_' + crypto.randomUUID()
  );

  beforeEach(() => {
    fs.mkdirSync(sandboxDir, { recursive: true });
  });

  afterEach(() => {
    if (fs.existsSync(sandboxDir)) {
      fs.rmSync(sandboxDir, { recursive: true, force: true });
    }
  });

  describe('findHostProjectRoot', () => {
    it('discovers project root containing package.json', () => {
      const nestedDir = path.join(sandboxDir, 'nested/child/grandchild');
      fs.mkdirSync(nestedDir, { recursive: true });
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({ name: 'host-project' })
      );

      const found = findHostProjectRoot(nestedDir);
      expect(found).toBe(sandboxDir);
    });

    it('returns start directory if no package.json exists in ancestry', () => {
      const emptyDir = path.join(sandboxDir, 'no_pkg');
      fs.mkdirSync(emptyDir, { recursive: true });

      const found = findHostProjectRoot(emptyDir);
      expect(found).toBeDefined();
    });
  });

  describe('readInstalledAuditorVersion', () => {
    it('returns (not installed) if node_modules does not exist', () => {
      const version = readInstalledAuditorVersion(sandboxDir);
      expect(version).toBe('(not installed)');
    });

    it('reads version from node_modules/@francogp/auditor/package.json', () => {
      const auditorPkgDir = path.join(sandboxDir, 'node_modules/@francogp/auditor');
      fs.mkdirSync(auditorPkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorPkgDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: '1.2.0-build.20261002-152514' })
      );

      const version = readInstalledAuditorVersion(sandboxDir);
      expect(version).toBe('1.2.0-build.20261002-152514');
    });
  });

  describe('updateAuditorPackage', () => {
    it('fails cleanly if package.json does not exist', () => {
      const result = updateAuditorPackage({ cwd: sandboxDir, stopAt: sandboxDir, silent: true });
      expect(result.success).toBe(false);
      expect(result.error).toContain('package.json not found');
    });

    it('fails cleanly if @francogp/auditor is not declared in dependencies', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({ name: 'unrelated-project', dependencies: {} })
      );

      const result = updateAuditorPackage({ cwd: sandboxDir, silent: true });
      expect(result.success).toBe(false);
      expect(result.error).toContain('not declared in dependencies');
    });

    it('executes npm install with unpinned github repo when declared in dependencies', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-consumer',
          dependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v7.1.1'
          }
        })
      );

      const auditorPkgDir = path.join(sandboxDir, 'node_modules/@francogp/auditor');
      fs.mkdirSync(auditorPkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorPkgDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: '1.2.0-build.20261002-152514' })
      );

      const spawnCalls: string[][] = [];
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        const npmArgs = extractNpmArgs(String(cmd), args);
        if (npmArgs) spawnCalls.push(npmArgs);
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const result = updateAuditorPackage({ cwd: sandboxDir, silent: true });
      const expectedTag = resolveLatestAuditorTag();
      spy.mockRestore();

      expect(result.success).toBe(true);
      expect(spawnCalls[0]).toEqual(['install', '-D', `github:francogp/auditor#${expectedTag}`]);
      expect(result.previousVersion).toBe('1.2.0-build.20261002-152514');
      expect(result.newVersion).toBe('1.2.0-build.20261002-152514');
      expect(result.updated).toBe(false);
    });

    it('executes npm install -D with pinned tag when declared in devDependencies', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-dev-consumer',
          devDependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v7.1.1'
          }
        })
      );

      const spawnCalls: string[][] = [];
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        const npmArgs = extractNpmArgs(String(cmd), args);
        if (npmArgs) spawnCalls.push(npmArgs);
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const result = updateAuditorPackage({ cwd: sandboxDir, silent: false });
      spy.mockRestore();

      expect(result.success).toBe(true);
      const expectedTag = resolveLatestAuditorTag();
      expect(spawnCalls[0]).toEqual(['install', '-D', `github:francogp/auditor#${expectedTag}`]);
    });

    it('executes npm install -D github:francogp/auditor#v9.0.0 when custom targetVersion is specified', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-dev-consumer',
          devDependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v7.1.1'
          }
        })
      );

      const spawnCalls: string[][] = [];
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        const npmArgs = extractNpmArgs(String(cmd), args);
        if (npmArgs) spawnCalls.push(npmArgs);
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const result = updateAuditorPackage({
        cwd: sandboxDir,
        targetVersion: 'v9.0.0',
        silent: false
      });
      spy.mockRestore();

      expect(result.success).toBe(true);
      expect(spawnCalls[0]).toEqual(['install', '-D', 'github:francogp/auditor#v9.0.0']);
    });

    it('handles npm update command failure cleanly', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-failing-consumer',
          dependencies: {
            '@francogp/auditor': 'github:francogp/auditor#semver:*'
          }
        })
      );

      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
        return {
          status: 1,
          stdout: Buffer.from(''),
          stderr: Buffer.from('Network error ETIMEDOUT'),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const result = updateAuditorPackage({ cwd: sandboxDir, silent: true });
      spy.mockRestore();

      expect(result.success).toBe(false);
      expect(result.error).toContain('Network error ETIMEDOUT');
    });

    it('handles childProcess spawnSync error (e.g. EINVAL on Windows) cleanly', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-einval-consumer',
          dependencies: {
            '@francogp/auditor': 'github:francogp/auditor#semver:*'
          }
        })
      );

      let passedOptions: childProcess.SpawnSyncOptions | undefined;
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((_cmd, _args, opts) => {
        passedOptions = opts as childProcess.SpawnSyncOptions;
        return {
          status: null,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 0,
          signal: null,
          error: new Error('spawnSync npm.cmd EINVAL')
        };
      });

      const result = updateAuditorPackage({ cwd: sandboxDir, silent: true });
      spy.mockRestore();

      expect(result.success).toBe(false);
      expect(result.error).toContain('spawnSync npm.cmd EINVAL');
      if (process.platform === 'win32') {
        expect(passedOptions?.shell).toBe(resolveNpmCliScript() === null);
      }
    });

    it('handles malformed package.json cleanly', () => {
      fs.writeFileSync(path.join(sandboxDir, 'package.json'), 'not valid json');

      const result = updateAuditorPackage({ cwd: sandboxDir, silent: true });
      expect(result.success).toBe(false);
      expect(result.error).toContain('Failed to read package.json');
    });

    it('executes in checkOnly mode without invoking npm install or mutating files', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-check-consumer',
          devDependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v9.0.0'
          }
        })
      );

      const auditorPkgDir = path.join(sandboxDir, 'node_modules/@francogp/auditor');
      fs.mkdirSync(auditorPkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorPkgDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: '9.0.0' })
      );

      let spawnCalled = false;
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
        spawnCalled = true;
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const result = updateAuditorPackage({
        cwd: sandboxDir,
        targetVersion: 'v10.0.0',
        silent: true,
        checkOnly: true
      });
      spy.mockRestore();

      expect(spawnCalled).toBe(false);
      expect(result.success).toBe(true);
      expect(result.previousVersion).toBe('9.0.0');
      expect(result.newVersion).toBe('v10.0.0');
      expect(result.updated).toBe(false);
      expect(result.updateAvailable).toBe(true);
    });

    it('reports updateAvailable false when installed version matches target tag in checkOnly mode', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'host-check-uptodate',
          devDependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v10.0.0'
          }
        })
      );

      const auditorPkgDir = path.join(sandboxDir, 'node_modules/@francogp/auditor');
      fs.mkdirSync(auditorPkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorPkgDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: '10.0.0' })
      );

      const result = updateAuditorPackage({
        cwd: sandboxDir,
        targetVersion: 'v10.0.0',
        silent: true,
        checkOnly: true
      });

      expect(result.success).toBe(true);
      expect(result.previousVersion).toBe('10.0.0');
      expect(result.newVersion).toBe('v10.0.0');
      expect(result.updateAvailable).toBe(false);
    });

    it('treats build-metadata installed version matching clean release tag as up-to-date in checkOnly mode', () => {
      fs.writeFileSync(
        path.join(sandboxDir, 'package.json'),
        JSON.stringify({
          name: 'consumer-app',
          devDependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v10.23.0'
          }
        })
      );

      const auditorPkgDir = path.join(sandboxDir, 'node_modules/@francogp/auditor');
      fs.mkdirSync(auditorPkgDir, { recursive: true });
      fs.writeFileSync(
        path.join(auditorPkgDir, 'package.json'),
        JSON.stringify({ name: '@francogp/auditor', version: '10.23.0-build.20261214-064955' })
      );

      const result = updateAuditorPackage({
        cwd: sandboxDir,
        targetVersion: 'v10.23.0',
        silent: true,
        checkOnly: true
      });

      expect(result.success).toBe(true);
      expect(result.previousVersion).toBe('10.23.0-build.20261214-064955');
      expect(result.newVersion).toBe('v10.23.0');
      expect(result.updateAvailable).toBe(false);
    });
  });

  describe('isUpdateAvailable', () => {
    it('evaluates SemVer and build-metadata parity accurately without false positives or downgrades', () => {
      expect(isUpdateAvailable('10.23.0-build.20261214-064955', 'v10.23.0')).toBe(false);
      expect(isUpdateAvailable('10.22.4-build.20261211-132017', 'v10.23.0')).toBe(true);
      expect(isUpdateAvailable('10.24.0-build.20261215-000000', 'v10.23.0')).toBe(false);
      expect(
        isUpdateAvailable('10.23.0-build.20261214-064955', 'v10.23.0-build.20261214-090000')
      ).toBe(true);
      expect(
        isUpdateAvailable('10.23.0-build.20261214-090000', 'v10.23.0-build.20261214-064955')
      ).toBe(false);
      expect(isUpdateAvailable('10.23.0', 'v10.23.0-build.20261214-090000')).toBe(false);
      expect(isUpdateAvailable('(not installed)', 'v10.23.0')).toBe(true);
      expect(isUpdateAvailable('(unknown)', 'v10.23.0')).toBe(true);
    });
  });

  describe('renderUpdateHelp', () => {
    it('renders usage, options and read-only guidance without errors', () => {
      const help = renderUpdateHelp();
      expect(help).toContain('USAGE:');
      expect(help).toContain('auditor-update [targetVersion] [options]');
      expect(help).toContain('--check');
      expect(help).toContain('--help');
      expect(help).toContain('npm run auditor:version');
    });
  });

  describe('runAuditorFixAutoRemediation', () => {
    it('executes auditor fix in host project successfully', () => {
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const success = runAuditorFixAutoRemediation(sandboxDir, true);
      spy.mockRestore();

      expect(success).toBe(true);
    });

    it('executes via host node binary when host auditor package exists', () => {
      const hostAuditorPkg = path.join(
        sandboxDir,
        'node_modules/@francogp/auditor/dist/cli/audit_full.js'
      );
      fs.mkdirSync(path.dirname(hostAuditorPkg), { recursive: true });
      fs.writeFileSync(hostAuditorPkg, '// runner stub');

      let executedCmd = '';
      let executedArgs: readonly string[] = [];
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        executedCmd = cmd;
        executedArgs = args ?? [];
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const success = runAuditorFixAutoRemediation(sandboxDir, false);
      spy.mockRestore();

      expect(success).toBe(true);
      expect(executedCmd).toBe(process.execPath);
      expect(executedArgs).toContain('--disable-warning=PERM0002');
      expect(executedArgs).not.toContain('--allow-addons');
    });
  });

  describe('runAuditorSetupCheck', () => {
    it('executes auditor phase=setup in host project successfully', () => {
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
        return {
          status: 0,
          stdout: Buffer.from(''),
          stderr: Buffer.from(''),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const success = runAuditorSetupCheck(sandboxDir, true);
      spy.mockRestore();

      expect(success).toBe(true);
    });

    it('returns false when phase=setup verification fails with non-zero exit code', () => {
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
        return {
          status: 1,
          stdout: Buffer.from(''),
          stderr: Buffer.from('Setup errors detected'),
          output: [],
          pid: 1234,
          signal: null
        };
      });

      const success = runAuditorSetupCheck(sandboxDir, true);
      spy.mockRestore();

      expect(success).toBe(false);
    });

    it('runs real host node --permission subprocess without PERM0001 or PERM0002 warnings', () => {
      const hostAuditorPkg = path.join(
        sandboxDir,
        'node_modules/@francogp/auditor/dist/cli/audit_full.js'
      );
      fs.mkdirSync(path.dirname(hostAuditorPkg), { recursive: true });
      fs.writeFileSync(hostAuditorPkg, 'process.exit(0);\n');

      let capturedStderr = '';
      const origSpawnSync = childProcess.spawnSync;
      const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args, opts) => {
        const res = origSpawnSync(cmd, args, opts);
        capturedStderr = res.stderr
          ? typeof res.stderr === 'string'
            ? res.stderr
            : res.stderr.toString('utf8')
          : '';
        return res;
      });

      let success = false;
      try {
        success = runAuditorSetupCheck(sandboxDir, true);
      } finally {
        spy.mockRestore();
      }

      expect(success).toBe(true);
      expect(capturedStderr).not.toContain('PERM0001');
      expect(capturedStderr).not.toContain('PERM0002');
    });
  });

  describe('runCli', () => {
    it('exits with code 1 when update fails', () => {
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => {
        throw new Error('process.exit(1)');
      });
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(() => runCli()).toThrow('process.exit(1)');
      exitSpy.mockRestore();
      errSpy.mockRestore();
    });
  });

  describe('resolveLatestAuditorTag and SemVer Tag Parsing', () => {
    it('parses clean SemVer tags correctly', () => {
      const sem = parseTagSemver('v9.7.4');
      expect(sem).toEqual({ major: 9, minor: 7, patch: 4, isClean: true });
    });

    it('parses tags without leading v', () => {
      const sem = parseTagSemver('9.7.4');
      expect(sem).toEqual({ major: 9, minor: 7, patch: 4, isClean: true });
    });

    it('parses tags with build metadata', () => {
      const sem = parseTagSemver('v9.7.4-build.20261019-195349');
      expect(sem).toEqual({ major: 9, minor: 7, patch: 4, isClean: false });
    });

    it('returns null for non-semver strings', () => {
      expect(parseTagSemver('latest')).toBeNull();
      expect(parseTagSemver('feature-branch')).toBeNull();
    });

    it('compares tags numerically across major, minor, patch and metadata', () => {
      expect(compareTagsDescending('v10.0.0', 'v9.7.4')).toBeLessThan(0); // 10 comes first
      expect(compareTagsDescending('v9.7.4', 'v10.0.0')).toBeGreaterThan(0);
      expect(compareTagsDescending('v9.8.0', 'v9.7.9')).toBeLessThan(0);
      expect(compareTagsDescending('v9.7.4', 'v9.7.3')).toBeLessThan(0);
      // Clean tag is preferred over build-metadata tag for the same version
      expect(compareTagsDescending('v9.7.4', 'v9.7.4-build.20261019-195349')).toBeLessThan(0);
      expect(compareTagsDescending('v9.7.4-build.20261019-195349', 'v9.7.4')).toBeGreaterThan(0);
    });

    it('extracts and sorts tags from git ls-remote output stripping peeled refs', () => {
      const mockLsRemote = `
24b75ba... refs/tags/v9.7.4-build.20261019-195349^{}
d455bea... refs/tags/v9.7.4-build.20261019-195349
7e233b9... refs/tags/v9.7.4^{}
7e233b9... refs/tags/v9.7.4
2382883... refs/tags/v9.7.3^{}
1917e09... refs/tags/v9.7.3
fe2bf7d... refs/tags/v9.7.0
`;
      const tags = extractTagsFromLsRemote(mockLsRemote);
      expect(tags[0]).toBe('v9.7.4');
      expect(tags[1]).toBe('v9.7.4-build.20261019-195349');
      expect(tags[2]).toBe('v9.7.3');
      expect(tags[3]).toBe('v9.7.0');
    });

    it('resolves latest tag even if only build-metadata tag exists', () => {
      const mockLsRemote = `
24b75ba... refs/tags/v9.8.0-build.20261020-100000^{}
d455bea... refs/tags/v9.8.0-build.20261020-100000
7e233b9... refs/tags/v9.7.4
`;
      const tags = extractTagsFromLsRemote(mockLsRemote);
      expect(tags[0]).toBe('v9.8.0-build.20261020-100000');
      expect(tags[1]).toBe('v9.7.4');
    });
  });
});

describe('ensureNpmrcAllowGit', () => {
  const dir = path.resolve(process.cwd(), 'scratch/test_npmrc_' + crypto.randomUUID());

  beforeEach(() => fs.mkdirSync(dir, { recursive: true }));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('creates .npmrc with allow-git=all when missing', () => {
    expect(ensureNpmrcAllowGit(dir)).toBe(true);
    expect(fs.readFileSync(path.join(dir, '.npmrc'), 'utf-8')).toBe('allow-git=all\n');
  });

  it('replaces a restrictive allow-git and preserves other lines', () => {
    fs.writeFileSync(path.join(dir, '.npmrc'), 'registry=https://example.org\nallow-git=none\n');
    expect(ensureNpmrcAllowGit(dir)).toBe(true);
    expect(fs.readFileSync(path.join(dir, '.npmrc'), 'utf-8')).toBe(
      'registry=https://example.org\nallow-git=all\n'
    );
  });

  it('is idempotent when allow-git=all already exists', () => {
    fs.writeFileSync(path.join(dir, '.npmrc'), 'allow-git=all\n');
    expect(ensureNpmrcAllowGit(dir)).toBe(false);
    expect(fs.readFileSync(path.join(dir, '.npmrc'), 'utf-8')).toBe('allow-git=all\n');
  });
});

describe('preSyncHostPackageJson', () => {
  const dir = path.join(process.cwd(), 'scratch', 'test_presync_pkg_' + crypto.randomUUID());
  const minimums = getAuditorMinimumVersions();
  const floorOf = (pkgName: string): string => normalizeToCaretRange(minimums[pkgName]!);

  beforeEach(() => fs.mkdirSync(dir, { recursive: true }));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('elevates outdated vite-plus, cleans redundant vite, and injects citty', () => {
    const initialPkg = {
      name: 'legacy-host',
      devDependencies: {
        '@francogp/auditor': 'github:francogp/auditor#v9.7.0',
        'vite-plus': '1.0.0',
        vite: 'npm:@voidzero-dev/vite-plus-core@1.0.0'
      },
      overrides: {
        braces: '^3.0.3',
        micromatch: '^4.0.8',
        vite: 'npm:@voidzero-dev/vite-plus-core@1.0.0'
      }
    };
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(initialPkg, null, 2), 'utf-8');

    const modified = preSyncHostPackageJson(dir);
    expect(modified).toBe(true);

    const updated = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'));
    expect(updated.devDependencies['vite-plus']).toBe(floorOf('vite-plus'));
    expect(updated.devDependencies['vite']).toBeUndefined();
    expect(updated.devDependencies['citty']).toBe(floorOf('citty'));
    expect(updated.overrides).toEqual(initialPkg.overrides);
  });

  it('returns false when package.json is already fully canonical', () => {
    const canonicalPkg = {
      name: 'modern-host',
      scripts: {
        check: 'npm run auditor:lint',
        'check:fix': 'auditor speed=light fix',
        fmt: 'vp fmt',
        'fmt:check': 'vp fmt --check',
        test: 'vp test run',
        'test:coverage': 'vp test run --coverage'
      },
      devDependencies: {
        '@francogp/auditor': 'github:francogp/auditor#v10.1.0',
        'vite-plus': floorOf('vite-plus'),
        '@vitest/coverage-v8': floorOf('@vitest/coverage-v8'),
        citty: floorOf('citty')
      },
      overrides: {
        'custom-override': '^1.0.0'
      }
    };
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify(canonicalPkg, null, 2),
      'utf-8'
    );

    const modified = preSyncHostPackageJson(dir);
    expect(modified).toBe(false);
  });

  it('elevates all governed minimums and prunes stale vitest/vite-plus cluster from package-lock.json to prevent ERESOLVE', () => {
    const initialPkg = {
      name: 'consumer-web-app',
      dependencies: {
        gsap: '^1.0.0',
        pinia: floorOf('pinia'),
        vue: '^3.0.0'
      },
      devDependencies: {
        '@francogp/auditor': 'github:francogp/auditor#v10.7.13',
        '@playwright/test': '^1.0.0',
        '@vitest/coverage-v8': '^1.0.0',
        fallow: '^1.0.0',
        'html-validate': '^1.0.0',
        sass: '^1.0.0',
        'vite-plus': '^1.0.0',
        vitest: '^1.0.0'
      }
    };
    const initialLock = {
      name: 'consumer-web-app',
      lockfileVersion: 3,
      packages: {
        '': {
          name: 'consumer-web-app',
          devDependencies: {
            'vite-plus': '^1.0.0',
            vitest: '^1.0.0',
            '@vitest/coverage-v8': '^1.0.0'
          }
        },
        'node_modules/pinia': { version: floorOf('pinia').replace(/^\^/, '') },
        'node_modules/vite-plus': { version: '1.0.0' },
        'node_modules/vite-plus/node_modules/vite': { version: '1.0.0' },
        'node_modules/vitest': {
          version: '1.0.0',
          peerDependencies: { '@vitest/coverage-v8': '1.0.0', '@vitest/ui': '1.0.0' }
        },
        'node_modules/@vitest/coverage-v8': {
          version: '1.0.0',
          peerDependencies: { vitest: '1.0.0' }
        },
        'node_modules/@vitest/browser': {
          version: '1.0.0',
          peerDependencies: { vitest: '1.0.0' }
        },
        'node_modules/sub-pkg/node_modules/@vitest/browser-preview': {
          version: '1.0.0',
          peerDependencies: { vitest: '1.0.0' }
        },
        'node_modules/@vitest/ui': {
          version: '1.0.0',
          peerDependencies: { vitest: '1.0.0' }
        }
      }
    };

    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(initialPkg, null, 2), 'utf-8');
    fs.writeFileSync(
      path.join(dir, 'package-lock.json'),
      JSON.stringify(initialLock, null, 2),
      'utf-8'
    );

    const modified = preSyncHostPackageJson(dir);
    expect(modified).toBe(true);

    const updatedPkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8'));
    expect(updatedPkg.dependencies.gsap).toBe(floorOf('gsap'));
    expect(updatedPkg.dependencies.vue).toBe(floorOf('vue'));
    expect(updatedPkg.devDependencies['@playwright/test']).toBe(floorOf('@playwright/test'));
    expect(updatedPkg.devDependencies.fallow).toBe(floorOf('fallow'));
    expect(updatedPkg.devDependencies['html-validate']).toBe(floorOf('html-validate'));
    expect(updatedPkg.devDependencies.sass).toBe(floorOf('sass'));
    expect(updatedPkg.devDependencies['vite-plus']).toBe(floorOf('vite-plus'));
    expect(updatedPkg.devDependencies['@vitest/coverage-v8']).toBe(floorOf('@vitest/coverage-v8'));
    expect(updatedPkg.devDependencies.vitest).toBeUndefined();

    const updatedLock = JSON.parse(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf-8'));
    expect(updatedLock.packages['node_modules/pinia']).toEqual({
      version: floorOf('pinia').replace(/^\^/, '')
    });
    expect(updatedLock.packages['node_modules/vite-plus']).toBeUndefined();
    expect(updatedLock.packages['node_modules/vite-plus/node_modules/vite']).toBeUndefined();
    expect(updatedLock.packages['node_modules/vitest']).toBeUndefined();
    expect(updatedLock.packages['node_modules/@vitest/coverage-v8']).toBeUndefined();
    expect(updatedLock.packages['node_modules/@vitest/browser']).toBeUndefined();
    expect(
      updatedLock.packages['node_modules/sub-pkg/node_modules/@vitest/browser-preview']
    ).toBeUndefined();
    expect(updatedLock.packages['node_modules/@vitest/ui']).toBeUndefined();
  });

  it('restores original package.json, package-lock.json, and .npmrc when npm install fails mid-update', () => {
    const rawPkg =
      JSON.stringify(
        {
          name: 'rollback-host',
          devDependencies: {
            '@francogp/auditor': 'github:francogp/auditor#v10.7.13',
            'vite-plus': '^1.0.0',
            vitest: '^1.0.0',
            '@vitest/coverage-v8': '^1.0.0'
          }
        },
        null,
        2
      ) + '\n';
    const rawLock =
      JSON.stringify(
        {
          name: 'rollback-host',
          lockfileVersion: 3,
          packages: {
            'node_modules/vite-plus': { version: '1.0.0' },
            'node_modules/vitest': { version: '1.0.0' },
            'node_modules/@vitest/coverage-v8': { version: '1.0.0' }
          }
        },
        null,
        2
      ) + '\n';

    fs.writeFileSync(path.join(dir, 'package.json'), rawPkg, 'utf-8');
    fs.writeFileSync(path.join(dir, 'package-lock.json'), rawLock, 'utf-8');

    const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation(() => ({
      status: 1,
      stdout: Buffer.from(''),
      stderr: Buffer.from('npm error code ERESOLVE'),
      output: [],
      pid: 4321,
      signal: null
    }));

    const result = updateAuditorPackage({ cwd: dir, targetVersion: 'v10.9.0', silent: true });
    spy.mockRestore();

    expect(result.success).toBe(false);
    expect(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')).toBe(rawPkg);
    expect(fs.readFileSync(path.join(dir, 'package-lock.json'), 'utf-8')).toBe(rawLock);
    expect(fs.existsSync(path.join(dir, '.npmrc'))).toBe(false);
  });

  it('forces npm install of outdated minimums declared by newly installed @francogp/auditor including vitest cluster upgrades', () => {
    const hostPkg = {
      name: 'minimums-enforcement-host',
      dependencies: {
        gsap: '^99.0.0'
      },
      devDependencies: {
        '@francogp/auditor': 'github:francogp/auditor#v10.9.0',
        fallow: '^99.0.0',
        'vite-plus': floorOf('vite-plus'),
        '@vitest/coverage-v8': floorOf('@vitest/coverage-v8'),
        citty: floorOf('citty')
      }
    };
    const hostLock = {
      name: 'minimums-enforcement-host',
      lockfileVersion: 3,
      packages: {
        'node_modules/gsap': { version: '1.0.0' },
        'node_modules/fallow': { version: '1.0.0' },
        'node_modules/vite-plus': { version: floorOf('vite-plus').replace(/^\^/, '') },
        'node_modules/@vitest/coverage-v8': {
          version: floorOf('@vitest/coverage-v8').replace(/^\^/, '')
        },
        'node_modules/citty': { version: floorOf('citty').replace(/^\^/, '') }
      }
    };
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(hostPkg, null, 2), 'utf-8');
    fs.writeFileSync(
      path.join(dir, 'package-lock.json'),
      JSON.stringify(hostLock, null, 2),
      'utf-8'
    );

    const auditorPkgDir = path.join(dir, 'node_modules/@francogp/auditor');
    fs.mkdirSync(auditorPkgDir, { recursive: true });
    fs.writeFileSync(
      path.join(auditorPkgDir, 'package.json'),
      JSON.stringify({
        name: '@francogp/auditor',
        version: '99.0.0',
        peerDependencies: {
          gsap: '^99.0.0',
          fallow: '^99.0.0',
          'vite-plus': '^99.0.0',
          '@vitest/coverage-v8': '^99.0.0',
          citty: floorOf('citty')
        }
      }),
      'utf-8'
    );

    const npmInstallCalls: string[][] = [];
    const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
      const npmArgs = extractNpmArgs(String(cmd), args);
      if (npmArgs?.[0] === 'install') {
        npmInstallCalls.push(npmArgs);
      }
      return {
        status: 0,
        stdout: Buffer.from(''),
        stderr: Buffer.from(''),
        output: [],
        pid: 1234,
        signal: null
      };
    });

    const result = updateAuditorPackage({ cwd: dir, targetVersion: 'v99.0.0', silent: true });
    spy.mockRestore();

    expect(result.success).toBe(true);
    expect(npmInstallCalls).toContainEqual(['install', '-D', 'github:francogp/auditor#v99.0.0']);
    expect(npmInstallCalls).toContainEqual(['install', '--no-audit', '--no-fund', 'gsap@^99.0.0']);
    expect(npmInstallCalls).toContainEqual([
      'install',
      '-D',
      '--no-audit',
      '--no-fund',
      'fallow@^99.0.0',
      'vite-plus@^99.0.0',
      '@vitest/coverage-v8@^99.0.0'
    ]);
  });

  it('recovers from ERESOLVE during initial install via --legacy-peer-deps bootstrap and strict reconciliation', () => {
    expect(isEresolveErrorOutput('npm error code ERESOLVE\nConflicting peer dependency')).toBe(
      true
    );
    expect(isEresolveErrorOutput('ERR! network timeout')).toBe(false);

    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'host-eresolve-recovery',
        devDependencies: {
          '@francogp/auditor': 'github:francogp/auditor#v10.13.0',
          '@vitest/coverage-v8': '^5.1.0'
        }
      })
    );

    const npmInstallCalls: string[][] = [];
    const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
      const npmArgs = extractNpmArgs(String(cmd), args);
      if (npmArgs?.[0] === 'install') {
        npmInstallCalls.push(npmArgs);
        if (
          npmArgs.includes('github:francogp/auditor#v99.0.0') &&
          !npmArgs.includes('--legacy-peer-deps')
        ) {
          return {
            status: 1,
            stdout: Buffer.from(''),
            stderr: Buffer.from('npm error code ERESOLVE\nnpm error Conflicting peer dependency'),
            output: [],
            pid: 1234,
            signal: null
          };
        }
        const hostAuditorPkgDir = path.join(dir, 'node_modules/@francogp/auditor');
        fs.mkdirSync(hostAuditorPkgDir, { recursive: true });
        fs.writeFileSync(
          path.join(hostAuditorPkgDir, 'package.json'),
          JSON.stringify({
            name: '@francogp/auditor',
            version: '99.0.0',
            peerDependencies: { '@vitest/coverage-v8': '>=99.0.0 <99.1.0' }
          })
        );
      }
      return {
        status: 0,
        stdout: Buffer.from(''),
        stderr: Buffer.from(''),
        output: [],
        pid: 1234,
        signal: null
      };
    });

    const result = updateAuditorPackage({ cwd: dir, targetVersion: 'v99.0.0', silent: true });
    spy.mockRestore();

    expect(result.success).toBe(true);
    expect(npmInstallCalls).toContainEqual(['install', '-D', 'github:francogp/auditor#v99.0.0']);
    expect(npmInstallCalls).toContainEqual([
      'install',
      '-D',
      '--legacy-peer-deps',
      'github:francogp/auditor#v99.0.0'
    ]);
    expect(npmInstallCalls).toContainEqual(['install', '--no-audit', '--no-fund']);
  });

  it('hands off post-install pipeline via --post-install-handoff when installed dist updater exists and rolls back on failure', () => {
    const originalPkg = JSON.stringify({
      name: 'host-handoff-test',
      devDependencies: {
        '@francogp/auditor': 'github:francogp/auditor#v10.13.0'
      }
    });
    fs.writeFileSync(path.join(dir, 'package.json'), originalPkg);

    const installedUpdater = path.join(
      dir,
      'node_modules/@francogp/auditor/dist/cli/update_package.js'
    );
    const spawnCalls: { cmd: string; args: string[] }[] = [];
    let handoffShouldFail = false;

    const spy = vi.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
      const argList = Array.isArray(args) ? args.map(String) : [];
      const npmArgs = extractNpmArgs(String(cmd), argList);
      spawnCalls.push({ cmd: String(cmd), args: argList });
      if (npmArgs?.[0] === 'install') {
        fs.mkdirSync(path.dirname(installedUpdater), { recursive: true });
        fs.writeFileSync(installedUpdater, '// compiled updater stub');
        fs.writeFileSync(
          path.join(dir, 'node_modules/@francogp/auditor/package.json'),
          JSON.stringify({ name: '@francogp/auditor', version: '99.0.0' })
        );
        fs.writeFileSync(
          path.join(dir, 'package.json'),
          JSON.stringify({
            name: 'host-handoff-test',
            devDependencies: { '@francogp/auditor': 'github:francogp/auditor#v99.0.0' }
          })
        );
      }
      if (argList.includes('--post-install-handoff') && handoffShouldFail) {
        return {
          status: 1,
          stdout: Buffer.from(''),
          stderr: Buffer.from('handoff failed'),
          output: [],
          pid: 1234,
          signal: null
        };
      }
      return {
        status: 0,
        stdout: Buffer.from(''),
        stderr: Buffer.from(''),
        output: [],
        pid: 1234,
        signal: null
      };
    });

    const okResult = updateAuditorPackage({ cwd: dir, targetVersion: 'v99.0.0', silent: true });
    expect(okResult.success).toBe(true);
    expect(
      spawnCalls.some(
        (c) => c.args[0] === installedUpdater && c.args.includes('--post-install-handoff')
      )
    ).toBe(true);

    handoffShouldFail = true;
    fs.writeFileSync(path.join(dir, 'package.json'), originalPkg);
    const failResult = updateAuditorPackage({ cwd: dir, targetVersion: 'v99.0.0', silent: true });
    spy.mockRestore();

    expect(failResult.success).toBe(false);
    expect(failResult.error).toContain('handoff failed');
    expect(fs.readFileSync(path.join(dir, 'package.json'), 'utf-8')).toBe(originalPkg);
  });
});
