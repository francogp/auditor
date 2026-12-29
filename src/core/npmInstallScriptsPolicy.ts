import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import type { AuditFinding } from './auditContract.ts';
import { safeJsonParse } from './safeUtils.ts';

export interface UnreviewedInstallScript {
  readonly name: string;
  readonly keys: readonly string[];
}

interface NpmInstallScriptChange {
  readonly key?: string;
  readonly change?: string;
}

interface NpmInstallScriptsJson {
  readonly allowScripts?: readonly {
    readonly name?: string;
    readonly changes?: readonly NpmInstallScriptChange[];
  }[];
}

const NPM_CLI_TIMEOUT_MS = 15_000;

/**
 * Parses JSON output from `npm install-scripts ls --json`, returning packages with `pending`
 * install-script approvals that have not yet been recorded in `package.json#allowScripts`.
 */
export function parseNpmInstallScriptsOutput(
  rawStdout: string
): readonly UnreviewedInstallScript[] {
  const parsed = safeJsonParse<NpmInstallScriptsJson>(rawStdout.trim());
  if (!parsed || !Array.isArray(parsed.allowScripts)) return [];

  const pending: UnreviewedInstallScript[] = [];
  for (const entry of parsed.allowScripts) {
    if (!entry?.name || !Array.isArray(entry.changes)) continue;
    const keys = entry.changes
      .filter(
        (change: NpmInstallScriptChange) =>
          change.change === 'pending' && typeof change.key === 'string'
      )
      .map((change: NpmInstallScriptChange) => change.key as string);
    if (keys.length > 0) {
      pending.push({ name: entry.name, keys });
    }
  }
  return pending;
}

function runNpmInstallScripts(projectRoot: string, args: readonly string[]): string {
  const npmBin = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npmBin, ['install-scripts', ...args], {
    cwd: projectRoot,
    encoding: 'utf-8',
    shell: process.platform === 'win32',
    timeout: NPM_CLI_TIMEOUT_MS,
    windowsHide: true
  });
  if (result.error) {
    throw new Error(
      `Failed to execute "npm install-scripts ${args.join(' ')}": ${result.error.message}`,
      { cause: result.error }
    );
  }
  const stdout = typeof result.stdout === 'string' ? result.stdout : '';
  const stderr = typeof result.stderr === 'string' ? result.stderr.trim() : '';
  if (result.status !== 0) {
    throw new Error(
      `"npm install-scripts ${args.join(' ')}" exited with status ${String(result.status)}${stderr ? `: ${stderr}` : ''}`
    );
  }
  return stdout;
}

/**
 * Audits npm 12+ `allowScripts` coverage via `npm install-scripts ls --json`.
 * When `isFix` is true, applies default-deny (`npm install-scripts deny <pkgs>`) so npm's default
 * block is codified in `package.json#allowScripts` without executing untrusted lifecycle scripts.
 */
export function verifyInstallScriptsPolicy(projectRoot: string, isFix = false): AuditFinding[] {
  const pkgPath = path.resolve(projectRoot, 'package.json');
  const nodeModulesPath = path.resolve(projectRoot, 'node_modules');
  if (!fs.existsSync(pkgPath) || !fs.existsSync(nodeModulesPath)) return [];

  const initialStdout = runNpmInstallScripts(projectRoot, ['ls', '--json']);
  let pending = parseNpmInstallScriptsOutput(initialStdout);
  if (isFix && pending.length > 0) {
    runNpmInstallScripts(projectRoot, ['deny', ...pending.map((item) => item.name)]);
    const recheckStdout = runNpmInstallScripts(projectRoot, ['ls', '--json']);
    pending = parseNpmInstallScriptsOutput(recheckStdout);
  }

  return pending.map((item) => ({
    suiteId: 'validate_package_hygiene',
    suiteName: 'Package & Dependency Hygiene Auditor',
    ruleId: 'package-unreviewed-install-scripts',
    ruleDescription: 'Dependencies: Unreviewed npm install scripts',
    severity: 'error',
    file: 'package.json',
    line: 1,
    col: 1,
    context: item.name,
    message:
      `Dependency "${item.name}" (${item.keys.join(', ')}) has unreviewed npm install scripts not covered by package.json#allowScripts. ` +
      `Run "npm run auditor:fix" to record default-deny ("npm install-scripts deny ${item.name}"), or "npm install-scripts approve ${item.name}" if lifecycle execution is required.`
  }));
}
