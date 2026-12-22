#!/usr/bin/env node
/**
 * src/cli/check_dist_version.ts
 *
 * Fast (<10 ms), read-only CLI verifying that compiled dist/ artifacts in
 * @francogp/auditor match package.json#version before committing or tagging.
 */

import path from 'node:path';
import { styleText } from 'node:util';

import { getProcessCliArgs, parseCittyArgs, type CittyArgsDef } from '../core/cli/cittyHarness.ts';
import { checkSelfProviderDistVersion } from '../core/distVersionCheck.ts';
import { isMainModule } from './cliUtils.ts';

const CHECK_DIST_VERSION_ARGS = {
  project: { type: 'string', alias: 'p', description: 'Target project directory' },
  help: { type: 'boolean', alias: 'h', description: 'Show usage information' }
} as const satisfies CittyArgsDef;

export function runDistVersionCheck(projectRoot: string = process.cwd()): number {
  const result = checkSelfProviderDistVersion(projectRoot);
  if (!result.applicable || result.issues.length === 0) {
    return 0;
  }

  for (const issue of result.issues) {
    console.error(styleText('red', `[Error] ${issue.file}:${issue.line} — ${issue.message}`));
  }
  return 1;
}

if (isMainModule(import.meta.url)) {
  const parsed = parseCittyArgs(CHECK_DIST_VERSION_ARGS, getProcessCliArgs());
  if (parsed.help) {
    console.log('Usage: node src/cli/check_dist_version.ts [project=<path>]');
  } else {
    const projectRoot =
      typeof parsed.project === 'string' ? path.resolve(parsed.project) : process.cwd();
    process.exitCode = runDistVersionCheck(projectRoot);
  }
}
