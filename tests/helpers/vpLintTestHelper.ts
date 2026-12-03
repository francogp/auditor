/**
 * tests/helpers/vpLintTestHelper.ts
 *
 * Shared cross-platform helper for running real `vp lint -f json` in canaries.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { parseOxlintResults } from '../../src/suites/architecture/validate_oxlint.ts';

export function resolveVpBin(projectRoot: string = process.cwd()): string {
  return path.join(
    projectRoot,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vp.cmd' : 'vp'
  );
}

export function runRealVpLintJson(
  files: readonly string[],
  options: {
    readonly cwd?: string;
    readonly configPath?: string;
    readonly pluginRoot?: string;
  } = {}
): Set<string> {
  const cwd = options.cwd ?? process.cwd();
  const pluginRoot = options.pluginRoot ?? process.cwd();
  const pluginDistPath = path.resolve(pluginRoot, 'dist/core/domainTypeOxlintPlugin.js');
  if (!fs.existsSync(pluginDistPath)) {
    throw new Error(`Missing built Oxlint plugin at ${pluginDistPath}. Run vp pack first.`);
  }
  const vpBin = resolveVpBin(pluginRoot);
  const args = options.configPath
    ? ['lint', '-c', options.configPath, '-f', 'json', ...files]
    : ['lint', '-f', 'json', ...files];
  const run = spawnSync(vpBin, args, {
    cwd,
    encoding: 'utf-8',
    shell: process.platform === 'win32'
  });
  const findings = parseOxlintResults(`${run.stdout ?? ''}\n${run.stderr ?? ''}`, cwd);
  return new Set(findings.map((f) => f.context ?? ''));
}
