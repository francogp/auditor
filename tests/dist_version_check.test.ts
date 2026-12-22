/**
 * tests/dist_version_check.test.ts
 *
 * Unit tests and real CLI canary for distVersionCheck and check_dist_version.ts.
 */

import childProcess from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  checkSelfProviderDistVersion,
  readCompiledDistVersion
} from '../src/core/distVersionCheck.ts';

const CLI_SCRIPT = path.resolve(import.meta.dirname, '..', 'src', 'cli', 'check_dist_version.ts');

async function scaffoldSelfProvider(
  rootDir: string,
  pkgVersion: string,
  options: {
    versionJs?: string | null;
    bootstrapJs?: string | null;
  } = {}
): Promise<void> {
  await fs.mkdir(path.join(rootDir, '.agents', 'skills', 'auditor'), { recursive: true });
  await fs.mkdir(path.join(rootDir, 'dist', 'core'), { recursive: true });
  await fs.writeFile(
    path.join(rootDir, 'package.json'),
    JSON.stringify({ name: '@francogp/auditor', version: pkgVersion }, null, 2),
    'utf-8'
  );
  await fs.writeFile(path.join(rootDir, 'plugin.json'), '{}', 'utf-8');
  await fs.writeFile(
    path.join(rootDir, '.agents', 'skills', 'auditor', 'SKILL.md'),
    '# Auditor\n',
    'utf-8'
  );

  if (options.versionJs !== null) {
    const versionContent =
      options.versionJs ??
      `const AUDITOR_VERSION = "${pkgVersion}";\nexport { AUDITOR_VERSION };\n`;
    await fs.writeFile(path.join(rootDir, 'dist', 'core', 'version.js'), versionContent, 'utf-8');
  }

  if (options.bootstrapJs !== null) {
    const bootstrapContent =
      options.bootstrapJs ??
      `if (syncAuditorVersionInConfigFile(targetConfigPath, "${pkgVersion}")) {}\n`;
    await fs.writeFile(
      path.join(rootDir, 'dist', 'core', 'auditBootstrap.js'),
      bootstrapContent,
      'utf-8'
    );
  }
}

describe('distVersionCheck', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'dist-version-check-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('returns not applicable for consumer repos', async () => {
    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'consumer-app', version: '1.0.0' }),
      'utf-8'
    );

    const result = checkSelfProviderDistVersion(tempDir);
    expect(result.applicable).toBe(false);
    expect(result.issues).toEqual([]);
  });

  it('reads compiled AUDITOR_VERSION matching real vp pack output (no export keyword)', async () => {
    await scaffoldSelfProvider(tempDir, '10.24.14-build.20261222-110000');
    expect(readCompiledDistVersion(tempDir)).toBe('10.24.14-build.20261222-110000');
  });

  it('passes clean when dist/core/version.js and auditBootstrap.js match package.json', async () => {
    await scaffoldSelfProvider(tempDir, '10.24.14-build.20261222-110000');

    const result = checkSelfProviderDistVersion(tempDir);
    expect(result.applicable).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('reports issues when dist/core/version.js or auditBootstrap.js are missing', async () => {
    await scaffoldSelfProvider(tempDir, '10.24.14-build.20261222-110000', {
      versionJs: null,
      bootstrapJs: null
    });

    const result = checkSelfProviderDistVersion(tempDir);
    expect(result.issues.map((i) => i.file)).toEqual([
      'dist/core/version.js',
      'dist/core/auditBootstrap.js'
    ]);
  });

  it('detects stale version even when bundler renames target variable in auditBootstrap.js', async () => {
    await scaffoldSelfProvider(tempDir, '10.24.14-build.20261222-110000', {
      bootstrapJs: `if (syncAuditorVersionInConfigFile(cfgPath, '10.24.12-build.20261222-094745')) {}\n`
    });

    const result = checkSelfProviderDistVersion(tempDir);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.file).toBe('dist/core/auditBootstrap.js');
    expect(result.issues[0]?.message).toContain('10.24.12-build.20261222-094745');
  });

  it('fails loudly when auditBootstrap.js has no syncAuditorVersionInConfigFile version match', async () => {
    await scaffoldSelfProvider(tempDir, '10.24.14-build.20261222-110000', {
      bootstrapJs: `export const placeholder = true;\n`
    });

    const result = checkSelfProviderDistVersion(tempDir);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]?.file).toBe('dist/core/auditBootstrap.js');
    expect(result.issues[0]?.message).toContain('Could not locate embedded');
  });

  it('CLI canary covers clean, consumer, stale version.js, stale auditBootstrap.js, and missing dist/', async () => {
    const version = '10.24.14-build.20261222-110000';
    await scaffoldSelfProvider(tempDir, version);

    const cleanRun = childProcess.spawnSync(process.execPath, [CLI_SCRIPT], {
      cwd: tempDir,
      encoding: 'utf-8'
    });
    expect(cleanRun.status).toBe(0);

    await fs.writeFile(
      path.join(tempDir, 'dist', 'core', 'version.js'),
      `const AUDITOR_VERSION = "10.24.12-build.20261222-094745";\nexport { AUDITOR_VERSION };\n`,
      'utf-8'
    );
    const staleVersionRun = childProcess.spawnSync(process.execPath, [CLI_SCRIPT], {
      cwd: tempDir,
      encoding: 'utf-8'
    });
    expect(staleVersionRun.status).toBe(1);
    expect(staleVersionRun.stderr).toContain('dist/core/version.js');

    await fs.writeFile(
      path.join(tempDir, 'dist', 'core', 'version.js'),
      `const AUDITOR_VERSION = "${version}";\nexport { AUDITOR_VERSION };\n`,
      'utf-8'
    );
    await fs.writeFile(
      path.join(tempDir, 'dist', 'core', 'auditBootstrap.js'),
      `if (syncAuditorVersionInConfigFile(cfgPath, "10.24.12-build.20261222-094745")) {}\n`,
      'utf-8'
    );
    const staleBootstrapRun = childProcess.spawnSync(process.execPath, [CLI_SCRIPT], {
      cwd: tempDir,
      encoding: 'utf-8'
    });
    expect(staleBootstrapRun.status).toBe(1);
    expect(staleBootstrapRun.stderr).toContain('dist/core/auditBootstrap.js');

    await fs.unlink(path.join(tempDir, 'dist', 'core', 'version.js'));
    const missingRun = childProcess.spawnSync(process.execPath, [CLI_SCRIPT], {
      cwd: tempDir,
      encoding: 'utf-8'
    });
    expect(missingRun.status).toBe(1);
    expect(missingRun.stderr).toContain('Missing compiled dist/core/version.js');

    await fs.writeFile(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'consumer-app', version: '1.0.0' }),
      'utf-8'
    );
    const consumerRun = childProcess.spawnSync(process.execPath, [CLI_SCRIPT], {
      cwd: tempDir,
      encoding: 'utf-8'
    });
    expect(consumerRun.status).toBe(0);
  });
});
