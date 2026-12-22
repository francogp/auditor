/**
 * src/core/distVersionCheck.ts
 *
 * Pure, AST-free verification helper ensuring compiled dist/ artifacts in the
 * @francogp/auditor provider repository match package.json#version.
 */

import path from 'node:path';

import { isSelfProviderProject } from './auditProjectIdentity.ts';
import { safeJsonParse, safeReadFileSync } from './safeUtils.ts';

export interface DistVersionIssue {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export interface DistVersionCheckResult {
  readonly applicable: boolean;
  readonly pkgVersion?: string;
  readonly distVersion?: string;
  readonly scannedFiles: readonly string[];
  readonly issues: readonly DistVersionIssue[];
}

const AUDITOR_VERSION_REGEX = /(?:export\s+)?const\s+AUDITOR_VERSION\s*=\s*['"]([^'"]+)['"]/;
const BOOTSTRAP_SYNC_VERSION_REGEX =
  /syncAuditorVersionInConfigFile\s*\(\s*[^,]+,\s*['"]([^'"]+)['"]\s*\)/g;

const DIST_VERSION_JS_REL = 'dist/core/version.js';
const DIST_BOOTSTRAP_JS_REL = 'dist/core/auditBootstrap.js';

function readPackageJsonVersion(projectRoot: string): string | undefined {
  const pkgPath = path.join(projectRoot, 'package.json');
  const raw = safeReadFileSync(pkgPath);
  if (!raw) return undefined;
  const parsed = safeJsonParse<{ version?: unknown }>(raw);
  return typeof parsed?.version === 'string' && parsed.version.trim().length > 0
    ? parsed.version.trim()
    : undefined;
}

export function readCompiledDistVersion(projectRoot: string): string | undefined {
  const content = safeReadFileSync(path.join(projectRoot, DIST_VERSION_JS_REL));
  if (!content) return undefined;
  const match = content.match(AUDITOR_VERSION_REGEX);
  return match?.[1];
}

export function checkSelfProviderDistVersion(projectRoot: string): DistVersionCheckResult {
  if (!isSelfProviderProject(projectRoot)) {
    return { applicable: false, scannedFiles: [], issues: [] };
  }

  const pkgVersion = readPackageJsonVersion(projectRoot);
  if (!pkgVersion) {
    return {
      applicable: true,
      scannedFiles: [],
      issues: [
        {
          file: 'package.json',
          line: 1,
          message: 'package.json is missing or does not contain a valid non-empty "version" string.'
        }
      ]
    };
  }

  const scannedFiles: string[] = [];
  const issues: DistVersionIssue[] = [];
  const versionContent = safeReadFileSync(path.join(projectRoot, DIST_VERSION_JS_REL));
  let distVersion: string | undefined;

  if (versionContent === null) {
    issues.push({
      file: DIST_VERSION_JS_REL,
      line: 1,
      message: `Missing compiled ${DIST_VERSION_JS_REL} (expected AUDITOR_VERSION "${pkgVersion}"). Run "npm run build" before committing or tagging.`
    });
  } else {
    scannedFiles.push(DIST_VERSION_JS_REL);
    distVersion = versionContent.match(AUDITOR_VERSION_REGEX)?.[1];
    if (!distVersion || distVersion !== pkgVersion) {
      issues.push({
        file: DIST_VERSION_JS_REL,
        line: 1,
        message: `Compiled ${DIST_VERSION_JS_REL} (${distVersion ?? 'missing AUDITOR_VERSION'}) does not match package.json (${pkgVersion}). Run "npm run build" before committing or tagging.`
      });
    }
  }

  const bootstrapContent = safeReadFileSync(path.join(projectRoot, DIST_BOOTSTRAP_JS_REL));
  if (bootstrapContent === null) {
    issues.push({
      file: DIST_BOOTSTRAP_JS_REL,
      line: 1,
      message: `Missing compiled ${DIST_BOOTSTRAP_JS_REL} (expected version "${pkgVersion}"). Run "npm run build" before committing or tagging.`
    });
  } else {
    scannedFiles.push(DIST_BOOTSTRAP_JS_REL);
    let matchCount = 0;
    for (const match of bootstrapContent.matchAll(BOOTSTRAP_SYNC_VERSION_REGEX)) {
      matchCount++;
      const embeddedVersion = match[1];
      if (embeddedVersion !== pkgVersion) {
        const prefix = bootstrapContent.slice(0, match.index ?? 0);
        const line = prefix.split('\n').length;
        issues.push({
          file: DIST_BOOTSTRAP_JS_REL,
          line,
          message: `Compiled ${DIST_BOOTSTRAP_JS_REL} embeds stale version (${embeddedVersion}) instead of package.json (${pkgVersion}). Run "npm run build" before committing or tagging.`
        });
      }
    }
    if (matchCount === 0) {
      issues.push({
        file: DIST_BOOTSTRAP_JS_REL,
        line: 1,
        message: `Could not locate embedded syncAuditorVersionInConfigFile version in ${DIST_BOOTSTRAP_JS_REL} (expected "${pkgVersion}"). Verify the compiled bundle format.`
      });
    }
  }

  return {
    applicable: true,
    pkgVersion,
    distVersion,
    scannedFiles,
    issues
  };
}
