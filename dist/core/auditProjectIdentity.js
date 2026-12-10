import fsSync from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { safeJsonParse, safeReadFileSync, tryOrNull } from "./safeUtils.js";
// src/core/auditProjectIdentity.ts
/**
* packages/auditor/src/core/auditProjectIdentity.ts
*
* Project identity predicates and framework self-provider detection.
*/
const AUDITOR_PACKAGE_NAME = "@francogp/auditor";
function isAuditorPackageName(name) {
	return name === AUDITOR_PACKAGE_NAME;
}
/**
* Resolves the installed `@francogp/auditor` package root from `projectRoot`,
* supporting direct `node_modules`, hoisted monorepos, and pnpm/yarn workspaces.
*/
function resolveAuditorPackageRoot(projectRoot) {
	const directRoot = path.join(projectRoot, "node_modules", ...AUDITOR_PACKAGE_NAME.split("/"));
	if (fsSync.existsSync(path.join(directRoot, "package.json")) || fsSync.existsSync(path.join(directRoot, ".agents", "skills")) || fsSync.existsSync(path.join(directRoot, "skills-lock.json"))) return directRoot;
	const pkgJsonAnchor = path.join(projectRoot, "package.json");
	if (fsSync.existsSync(pkgJsonAnchor)) {
		const resolved = tryOrNull(() => {
			const req = createRequire(pkgJsonAnchor);
			return path.dirname(req.resolve(`${AUDITOR_PACKAGE_NAME}/package.json`));
		});
		if (resolved && fsSync.existsSync(path.join(resolved, ".agents", "skills"))) return resolved;
	}
	return null;
}
/**
* Determines whether the specified project root is the @francogp/auditor provider repository itself.
*/
function isSelfProviderProject(projectRoot) {
	const hostPkgPath = path.join(projectRoot, "package.json");
	const content = safeReadFileSync(hostPkgPath);
	if (!content) return false;
	if (isAuditorPackageName(safeJsonParse(content)?.name)) {
		const hasPluginJson = fsSync.existsSync(path.join(projectRoot, "plugin.json"));
		const hasSkillMd = fsSync.existsSync(path.join(projectRoot, ".agents/skills/auditor/SKILL.md")) || fsSync.existsSync(path.join(projectRoot, "skills/auditor/SKILL.md")) || fsSync.existsSync(path.join(projectRoot, "skills/auditor-framework/SKILL.md"));
		return hasPluginJson && hasSkillMd;
	}
	return false;
}
export { AUDITOR_PACKAGE_NAME, isAuditorPackageName, isSelfProviderProject, resolveAuditorPackageRoot };
