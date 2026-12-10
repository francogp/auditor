/**
 * packages/auditor/src/core/auditProjectIdentity.ts
 *
 * Project identity predicates and framework self-provider detection.
 */

import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { safeReadFileSync, safeJsonParse, tryOrNull } from './safeUtils.ts';

export const AUDITOR_PACKAGE_NAME = '@francogp/auditor';

export function isAuditorPackageName(name: string | undefined): boolean {
  return name === AUDITOR_PACKAGE_NAME;
}

/**
 * Resolves the installed `@francogp/auditor` package root from `projectRoot`,
 * supporting direct `node_modules`, hoisted monorepos, and pnpm/yarn workspaces.
 */
export function resolveAuditorPackageRoot(projectRoot: string): string | null {
  const directRoot = path.join(projectRoot, 'node_modules', ...AUDITOR_PACKAGE_NAME.split('/'));
  if (
    fs.existsSync(path.join(directRoot, 'package.json')) ||
    fs.existsSync(path.join(directRoot, '.agents', 'skills')) ||
    fs.existsSync(path.join(directRoot, 'skills-lock.json'))
  ) {
    return directRoot;
  }

  const pkgJsonAnchor = path.join(projectRoot, 'package.json');
  if (fs.existsSync(pkgJsonAnchor)) {
    const resolved = tryOrNull(() => {
      const req = createRequire(pkgJsonAnchor);
      return path.dirname(req.resolve(`${AUDITOR_PACKAGE_NAME}/package.json`));
    });
    if (resolved && fs.existsSync(path.join(resolved, '.agents', 'skills'))) {
      return resolved;
    }
  }

  return null;
}

/**
 * Determines whether the specified project root is the @francogp/auditor provider repository itself.
 */
export function isSelfProviderProject(projectRoot: string): boolean {
  const hostPkgPath = path.join(projectRoot, 'package.json');
  const content = safeReadFileSync(hostPkgPath);
  if (!content) return false;

  const pkgData = safeJsonParse<{ name?: string }>(content);
  if (isAuditorPackageName(pkgData?.name)) {
    const hasPluginJson = fs.existsSync(path.join(projectRoot, 'plugin.json'));
    const hasSkillMd =
      fs.existsSync(path.join(projectRoot, '.agents/skills/auditor/SKILL.md')) ||
      fs.existsSync(path.join(projectRoot, 'skills/auditor/SKILL.md')) ||
      fs.existsSync(path.join(projectRoot, 'skills/auditor-framework/SKILL.md'));
    return hasPluginJson && hasSkillMd;
  }
  return false;
}
