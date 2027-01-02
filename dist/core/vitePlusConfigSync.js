import childProcess from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";
import semver from "semver";
import { Project, QuoteKind, SyntaxKind } from "ts-morph";
import { executeNodeCli, resolvePackageBin } from "../cli/cliUtils.js";
import "./auditConfig.js";
import { getAuditConfig } from "./auditConfigLoader.js";
import { AUXILIARY_VITE_CONFIG_EXTENSIONS, DEFAULT_CANONICAL_LINT_RULES } from "./auditConfigDefaults.js";
import { getAuditorMinimumVersions, normalizeToCaretRange } from "./auditorMinimums.js";
import { CANONICAL_SYSTEM_IGNORE_GLOBS, getLockedSkillsIgnoreGlobs } from "./canonicalIgnoreRegistry.js";
import { getPackageJson, writePackageJson } from "./packageJson.js";
import { toPosixRelative } from "./safePath.js";
import { safeReadFileSync, safeRmSync, tryOrNull } from "./safeUtils.js";
import { buildCanonicalVitePlusAstSource, extractAstPropertyBlock, extractEslintIgnoresFromAst, extractParsedConfigSummary, extractVitePluginsToModule, migrateDeprecatedCssDevSourcemapInViteConfig, parseLegacyTestPropertyNode, rewriteModuleSpecifiersToVitePlusAst, sanitizeEmptyCatchClausesInViteConfig, syncAuxiliaryViteConfigAst, synchronizeViteConfigAst } from "./viteConfigAst.js";
// src/core/vitePlusConfigSync.ts
/**
* packages/auditor/src/core/vitePlusConfigSync.ts
*
* CANONICAL VITE+ (vp) CONFIGURATION BUILDER & SYNCHRONIZER (Node.js 26+ Native)
* Generates and synchronizes vite.config.ts from .auditor/audit.config.ts (SSoT)
* using TypeScript Compiler AST (viteConfigAst.ts) and native JSON DTOs.
*/
const LEGACY_CONFIG_FILES = [
	"eslint.config.js",
	"eslint.config.mjs",
	"eslint.config.ts",
	".eslintrc.js",
	".eslintrc.cjs",
	".eslintrc.json",
	".eslintrc.yaml",
	".eslintrc.yml",
	"vitest.config.ts",
	"vitest.config.js",
	"vitest.config.mjs",
	"tsdown.config.ts",
	"tsdown.config.js",
	"tsconfig.build.json",
	".oxlintrc.json",
	".oxfmtrc.json"
];
const STRICT_RULE_CHECKS = Object.keys(DEFAULT_CANONICAL_LINT_RULES);
/**
* Scans for legacy ESLint configuration files and extracts globalIgnores entries
* using native JSON parsing (.eslintrc.json) and TypeScript Compiler AST (.js/.mjs/.ts).
*/
function findLegacyEslintIgnores(projectRoot) {
	for (const candidate of [
		"eslint.config.js",
		"eslint.config.mjs",
		"eslint.config.ts",
		".eslintrc.json"
	]) {
		const candidatePath = path.resolve(projectRoot, candidate);
		if (!fsSync.existsSync(candidatePath)) continue;
		const raw = safeReadFileSync(candidatePath);
		if (raw) {
			let extractedGlobs;
			if (candidate.endsWith(".json")) {
				const parsed = JSON.parse(raw);
				extractedGlobs = (Array.isArray(parsed.ignorePatterns) ? parsed.ignorePatterns : Array.isArray(parsed.ignores) ? parsed.ignores : []).filter((item) => typeof item === "string");
			} else extractedGlobs = extractEslintIgnoresFromAst(raw);
			const globs = extractedGlobs.filter((candidateGlob) => !LEGACY_CONFIG_FILES.some((f) => f === candidateGlob));
			if (globs.length > 0) return globs;
		}
	}
	return [];
}
/**
* Resolves all canonical ignore globs derived from audit.config.ts (SSoT).
*
* Strict Isolation Mandate:
* Only CANONICAL_SYSTEM_IGNORE_GLOBS, config.paths (ignoreGlobs, ignoredDirs, ignoredPatterns, exemptFiles),
* and target-specific config (vitePlusConfig.lint.ignorePatterns / oxlint.ignoreGlobs for lint,
* vitePlusConfig.fmt.ignorePatterns / oxfmt.ignoreGlobs for fmt) are included.
* Cross-subsystem pollutions (dataRoots, demoRoots, testRoots, coverage.exemptGlobs, legacy ignores)
* are CATEGORICALLY EXCLUDED.
*/
function resolveAuditConfigIgnoreGlobs(config, target = "lint", projectRoot = process.cwd()) {
	const baseIgnores = [...CANONICAL_SYSTEM_IGNORE_GLOBS, "**/*.d.ts"];
	if (target === "fmt") {
		const agentsGlobIdx = baseIgnores.indexOf(".agents/**");
		if (agentsGlobIdx !== -1) baseIgnores.splice(agentsGlobIdx, 1, ".agents/hooks.json", ".agents/scripts/**", ".agents/plugins.json", ".agents/skills.json");
		baseIgnores.push("package-lock.json");
	}
	const projectIgnores = config.paths?.ignoreGlobs ?? [];
	const dirIgnores = (config.paths?.ignoredDirs ?? []).map((d) => d.endsWith("/**") ? d : `${d}/**`);
	const patternIgnores = config.paths?.ignoredPatterns ?? [];
	const exemptFiles = config.paths?.exemptFiles ?? [];
	const lockedSkillsIgnores = getLockedSkillsIgnoreGlobs(projectRoot);
	const specificTargetIgnores = target === "lint" ? [...config.vitePlusConfig?.lint?.ignorePatterns ?? [], ...config.oxlint?.ignoreGlobs ?? []] : [...config.vitePlusConfig?.fmt?.ignorePatterns ?? [], ...config.oxfmt?.ignoreGlobs ?? []];
	return Array.from(/* @__PURE__ */ new Set([
		...baseIgnores,
		...projectIgnores,
		...dirIgnores,
		...patternIgnores,
		...exemptFiles,
		...lockedSkillsIgnores,
		...specificTargetIgnores
	]));
}
/**
* Generates the canonical Vite+ unified configuration (vite.config.ts)
* using the TypeScript Compiler AST printer.
*/
function buildCanonicalVitePlusConfig(auditConfig, projectRoot = process.cwd()) {
	const lintIgnores = resolveAuditConfigIgnoreGlobs(auditConfig, "lint", projectRoot);
	const fmtIgnores = resolveAuditConfigIgnoreGlobs(auditConfig, "fmt", projectRoot);
	const lockedSkillsIgnores = getLockedSkillsIgnoreGlobs(projectRoot);
	return buildCanonicalVitePlusAstSource(auditConfig, lintIgnores, fmtIgnores, null, lockedSkillsIgnores, projectRoot);
}
function isVueProject(projectRoot = process.cwd()) {
	const pkgPath = path.resolve(projectRoot, "package.json");
	if (fsSync.existsSync(pkgPath)) try {
		const pkg = JSON.parse(fsSync.readFileSync(pkgPath, "utf8"));
		const deps = {
			...pkg.dependencies,
			...pkg.devDependencies
		};
		if (deps.vue || deps["@vitejs/plugin-vue"]) return true;
	} catch {}
	return fsSync.existsSync(path.resolve(projectRoot, "src/App.vue"));
}
function ensureVitePluginsScaffolded(projectRoot = process.cwd()) {
	const vitePluginsPath = path.resolve(projectRoot, "vite.plugins.ts");
	if (fsSync.existsSync(vitePluginsPath)) return false;
	if (isVueProject(projectRoot)) {
		fsSync.writeFileSync(vitePluginsPath, `import { vitePrecompressPlugin } from '@francogp/auditor';\nimport vue from '@vitejs/plugin-vue';\n\nexport const plugins = [\n  vue(),\n  vitePrecompressPlugin({\n    server: 'nginx',\n    spa: true,\n    report: 'summary',\n    threshold: 512\n  })\n];\n`, "utf-8");
		return true;
	}
	return false;
}
function findLegacyTestBlock(projectRoot) {
	for (const vitestCandidate of [
		"vitest.config.ts",
		"vitest.config.js",
		"vitest.config.mjs"
	]) {
		const candidatePath = path.resolve(projectRoot, vitestCandidate);
		const vitestRaw = safeReadFileSync(candidatePath);
		if (vitestRaw) {
			const extracted = extractAstPropertyBlock(vitestRaw, "test");
			if (extracted) return extracted;
		}
	}
	const gitHeadRaw = tryOrNull(() => childProcess.execSync("git show HEAD:vitest.config.ts", {
		cwd: projectRoot,
		stdio: [
			"pipe",
			"pipe",
			"ignore"
		],
		encoding: "utf-8"
	}));
	if (gitHeadRaw) {
		const extracted = extractAstPropertyBlock(gitHeadRaw, "test");
		if (extracted) return extracted;
	}
	return null;
}
function formatWrittenViteFilesWithOxfmt(projectRoot, writtenFilePaths) {
	if (writtenFilePaths.length === 0) return;
	const vpBin = resolvePackageBin("vite-plus", {
		projectRoot,
		fallbackRelativeBin: "bin/vp"
	});
	if (!vpBin || !fsSync.existsSync(vpBin)) return;
	const relFilePaths = writtenFilePaths.map((filePath) => path.relative(projectRoot, filePath));
	executeNodeCli(vpBin, ["fmt", ...relFilePaths], { cwd: projectRoot });
}
const AUXILIARY_VITE_CONFIG_PATTERN = new RegExp(`^vite\\..+\\.config\\.(${AUXILIARY_VITE_CONFIG_EXTENSIONS.join("|")})$`);
function discoverAuxiliaryViteConfigFiles(projectRoot) {
	return (tryOrNull(() => fsSync.readdirSync(projectRoot, { withFileTypes: true })) ?? []).filter((entry) => entry.isFile() && AUXILIARY_VITE_CONFIG_PATTERN.test(entry.name)).map((entry) => entry.name).sort();
}
function syncAuxiliaryViteConfigFiles(projectRoot) {
	const modifiedPaths = [];
	for (const relFile of discoverAuxiliaryViteConfigFiles(projectRoot)) {
		const fullPath = path.resolve(projectRoot, relFile);
		const raw = safeReadFileSync(fullPath);
		if (raw === null) continue;
		const synced = syncAuxiliaryViteConfigAst(raw, relFile);
		if (!synced.modified) continue;
		fsSync.writeFileSync(fullPath, synced.content, "utf-8");
		modifiedPaths.push(fullPath);
	}
	return modifiedPaths;
}
function syncViteConfigWithAuditConfig(projectRoot, auditConfig) {
	const config = auditConfig ?? getAuditConfig(projectRoot);
	const viteConfigPath = path.resolve(projectRoot, "vite.config.ts");
	const vitePluginsPath = path.resolve(projectRoot, "vite.plugins.ts");
	const legacyTestBlock = findLegacyTestBlock(projectRoot);
	const legacyTestProp = legacyTestBlock ? parseLegacyTestPropertyNode(legacyTestBlock) : null;
	const lintIgnores = resolveAuditConfigIgnoreGlobs(config, "lint", projectRoot);
	const fmtIgnores = resolveAuditConfigIgnoreGlobs(config, "fmt", projectRoot);
	const pluginsScaffolded = ensureVitePluginsScaffolded(projectRoot);
	const writtenFiles = /* @__PURE__ */ new Set();
	if (pluginsScaffolded) writtenFiles.add(vitePluginsPath);
	if (!fsSync.existsSync(viteConfigPath)) {
		const lockedSkillsIgnores = getLockedSkillsIgnoreGlobs(projectRoot);
		const content = buildCanonicalVitePlusAstSource(config, lintIgnores, fmtIgnores, legacyTestProp, lockedSkillsIgnores, projectRoot);
		fsSync.writeFileSync(viteConfigPath, content, "utf-8");
		writtenFiles.add(viteConfigPath);
		for (const auxPath of syncAuxiliaryViteConfigFiles(projectRoot)) writtenFiles.add(auxPath);
		formatWrittenViteFilesWithOxfmt(projectRoot, [...writtenFiles]);
		return {
			modified: true,
			content: fsSync.readFileSync(viteConfigPath, "utf-8")
		};
	}
	let currentContent = fsSync.readFileSync(viteConfigPath, "utf-8");
	let requiresConfigWrite = pluginsScaffolded;
	const homebrewMigration = migrateHomebrewCompressionInViteConfig(currentContent);
	if (homebrewMigration.modified) {
		currentContent = homebrewMigration.content;
		requiresConfigWrite = true;
	}
	const catchSanitized = sanitizeEmptyCatchClausesInViteConfig(currentContent);
	if (catchSanitized.modified) {
		currentContent = catchSanitized.content;
		requiresConfigWrite = true;
	}
	const cssSourcemapMigrated = migrateDeprecatedCssDevSourcemapInViteConfig(currentContent);
	if (cssSourcemapMigrated.modified) {
		currentContent = cssSourcemapMigrated.content;
		requiresConfigWrite = true;
	}
	const pluginExtraction = extractVitePluginsToModule(currentContent, projectRoot);
	if (pluginExtraction.modified) {
		if (pluginExtraction.vitePluginsContent) {
			fsSync.writeFileSync(vitePluginsPath, pluginExtraction.vitePluginsContent, "utf-8");
			writtenFiles.add(vitePluginsPath);
		}
		currentContent = pluginExtraction.viteConfigContent;
		requiresConfigWrite = true;
	}
	const synced = synchronizeViteConfigAst(currentContent, config, lintIgnores, fmtIgnores, legacyTestProp, projectRoot);
	const auxModifiedPaths = syncAuxiliaryViteConfigFiles(projectRoot);
	for (const auxPath of auxModifiedPaths) writtenFiles.add(auxPath);
	if (synced.modified || requiresConfigWrite || auxModifiedPaths.length > 0) {
		if (synced.modified || requiresConfigWrite) {
			fsSync.writeFileSync(viteConfigPath, synced.content, "utf-8");
			writtenFiles.add(viteConfigPath);
		}
		formatWrittenViteFilesWithOxfmt(projectRoot, [...writtenFiles]);
		return {
			modified: true,
			content: fsSync.readFileSync(viteConfigPath, "utf-8")
		};
	}
	return synced;
}
function cleanLegacyConfigFiles(projectRoot) {
	const viteConfigPath = path.resolve(projectRoot, "vite.config.ts");
	if (!fsSync.existsSync(viteConfigPath)) return [];
	let viteContent;
	try {
		viteContent = fsSync.readFileSync(viteConfigPath, "utf-8");
	} catch {
		return [];
	}
	const summary = extractParsedConfigSummary(viteContent);
	const hasTest = summary.hasSection("test");
	const hasLint = summary.hasSection("lint");
	const hasPack = summary.hasSection("pack");
	const removed = [];
	for (const legacy of LEGACY_CONFIG_FILES) {
		if (legacy.startsWith("vitest") && !hasTest) continue;
		if ((legacy.startsWith("eslint") || legacy.startsWith(".eslintrc")) && !hasLint) continue;
		if (legacy.startsWith("tsdown") && !hasPack) continue;
		const fullPath = path.resolve(projectRoot, legacy);
		if (fsSync.existsSync(fullPath)) {
			if (safeRmSync(fullPath, { force: true })) removed.push(legacy);
		}
	}
	return removed;
}
const BANNED_COMPRESSION_MODULES = ["vite-plugin-compression", "vite-plugin-compression2"];
/**
* Searches for homebrew compression scripts in scripts/ or other project directories.
*/
function findHomebrewCompressionFiles(projectRoot) {
	const detected = [];
	for (const d of ["scripts"]) {
		const fullDir = path.resolve(projectRoot, d);
		if (!fsSync.existsSync(fullDir)) continue;
		function walk(cur) {
			const entries = fsSync.readdirSync(cur, { withFileTypes: true });
			for (const entry of entries) {
				const entryPath = path.join(cur, entry.name);
				if (entry.isDirectory()) {
					if (entry.name !== "node_modules" && entry.name !== "dist" && entry.name !== ".git") walk(entryPath);
				} else if (entry.isFile()) {
					const lower = entry.name.toLowerCase();
					if ((lower.includes("precompress") || lower.includes("vite-plugin-compress")) && (lower.endsWith(".ts") || lower.endsWith(".js") || lower.endsWith(".mjs"))) detected.push(toPosixRelative(projectRoot, entryPath));
				}
			}
		}
		walk(fullDir);
	}
	return detected;
}
/**
* Detects homebrew or third-party compression plugin imports in vite.config.ts.
*/
function detectHomebrewCompressionImports(viteConfigContent) {
	const detected = [];
	const lines = viteConfigContent.split("\n");
	for (const line of lines) {
		const trimmed = line.trim();
		if (!trimmed.startsWith("import ") && !trimmed.startsWith("import{")) continue;
		for (const banned of BANNED_COMPRESSION_MODULES) if (line.includes(`'${banned}'`) || line.includes(`"${banned}"`)) detected.push(banned);
		const localMatch = line.match(/from\s+['"](\.[^'"]*precompress[^'"]*)['"]/i) || line.match(/from\s+['"](\.[^'"]*vite-plugin-compress[^'"]*)['"]/i);
		if (localMatch && localMatch[1]) detected.push(localMatch[1]);
	}
	return Array.from(new Set(detected));
}
/**
* Automatically migrates homebrew compression imports and calls in vite.config.ts
* to canonical vitePrecompressPlugin from @francogp/auditor.
*/
function replacePluginIdentifierInCalls(sourceFile, oldName, newName) {
	if (oldName === newName) return;
	const calls = sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression);
	for (const call of calls) {
		const expr = call.getExpression();
		if (expr.getText() === oldName) expr.replaceWithText(newName);
	}
}
function migrateHomebrewCompressionInViteConfig(viteConfigContent) {
	try {
		const sourceFile = new Project({
			useInMemoryFileSystem: true,
			compilerOptions: { allowJs: true },
			manipulationSettings: { quoteKind: QuoteKind.Single }
		}).createSourceFile("vite.config.ts", viteConfigContent);
		let modified = false;
		const imports = sourceFile.getImportDeclarations();
		for (const imp of imports) {
			const moduleSpec = imp.getModuleSpecifierValue();
			if (!(moduleSpec.includes("precompress") || moduleSpec.startsWith("vite-plugin-compression"))) continue;
			for (const named of imp.getNamedImports()) replacePluginIdentifierInCalls(sourceFile, named.getName(), "vitePrecompressPlugin");
			const idx = imp.getChildIndex();
			imp.remove();
			sourceFile.insertImportDeclaration(idx, {
				moduleSpecifier: "@francogp/auditor",
				namedImports: ["vitePrecompressPlugin"]
			});
			modified = true;
		}
		if (modified) {
			sourceFile.formatText({ indentSize: 2 });
			return {
				content: sourceFile.getFullText(),
				modified: true
			};
		}
		return {
			content: viteConfigContent,
			modified: false
		};
	} catch {
		return {
			content: viteConfigContent,
			modified: false
		};
	}
}
function removeDeletedFileFromSiblingAgentsMd(deletedFilePath) {
	const siblingAgentsPath = path.join(path.dirname(deletedFilePath), "AGENTS.md");
	if (!fsSync.existsSync(siblingAgentsPath)) return;
	tryOrNull(() => {
		const baseName = path.basename(deletedFilePath);
		const lines = fsSync.readFileSync(siblingAgentsPath, "utf8").split(/\r?\n/);
		const filtered = lines.filter((line) => {
			const trimmed = line.trim();
			return !((trimmed.startsWith("- ") || trimmed.startsWith("* ")) && line.includes(baseName));
		});
		if (filtered.length !== lines.length) fsSync.writeFileSync(siblingAgentsPath, filtered.join("\n"), "utf8");
	});
}
/**
* Removes homebrew compression scripts found on disk and cleans their stale entries
* from the sibling AGENTS.md DOX index if present.
*/
function cleanHomebrewCompressionFiles(projectRoot) {
	const files = findHomebrewCompressionFiles(projectRoot);
	const removed = [];
	for (const rel of files) {
		const fullPath = path.resolve(projectRoot, rel);
		if (fsSync.existsSync(fullPath)) {
			if (safeRmSync(fullPath, { force: true })) {
				removeDeletedFileFromSiblingAgentsMd(fullPath);
				removed.push(rel);
			}
		}
	}
	return removed;
}
function rewriteImportsToVitePlus(projectRoot, dirs = [
	"src",
	"scripts",
	"tests"
]) {
	let rewrittenCount = 0;
	function walk(dir) {
		if (!fsSync.existsSync(dir)) return;
		const entries = fsSync.readdirSync(dir, { withFileTypes: true });
		for (const entry of entries) {
			const fullPath = path.join(dir, entry.name);
			if (entry.isDirectory()) {
				if (entry.name !== "node_modules" && entry.name !== "dist" && entry.name !== "dev-dist") walk(fullPath);
			} else if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".js"))) tryOrNull(() => {
				const raw = fsSync.readFileSync(fullPath, "utf-8");
				const updated = rewriteModuleSpecifiersToVitePlusAst(raw, fullPath);
				if (updated !== raw) {
					fsSync.writeFileSync(fullPath, updated, "utf-8");
					rewrittenCount++;
				}
			});
		}
	}
	for (const dirName of dirs) walk(path.resolve(projectRoot, dirName));
	return rewrittenCount;
}
function migrateNodeVersion(projectRoot) {
	const legacyNvmrc = path.resolve(projectRoot, ".nvmrc");
	const nodeVersionPath = path.resolve(projectRoot, ".node-version");
	let migrated = false;
	if (fsSync.existsSync(legacyNvmrc)) {
		const nvmrcContent = fsSync.readFileSync(legacyNvmrc, "utf-8").trim();
		if (nvmrcContent) {
			fsSync.writeFileSync(nodeVersionPath, `${nvmrcContent}\n`, "utf-8");
			migrated = true;
		}
		safeRmSync(legacyNvmrc, { force: true });
	} else if (!fsSync.existsSync(nodeVersionPath)) {
		const nodeEngine = getPackageJson(projectRoot, true)?.engines?.node;
		if (typeof nodeEngine === "string") {
			const m = nodeEngine.match(/\d+\.\d+\.\d+/);
			if (m) {
				fsSync.writeFileSync(nodeVersionPath, `${m[0]}\n`, "utf-8");
				migrated = true;
			}
		}
	}
	return migrated;
}
function getVitePlusDefaultExcludeGlobs(projectRoot) {
	return resolveAuditConfigIgnoreGlobs(getAuditConfig(projectRoot), "lint", projectRoot);
}
const LEGACY_DEPS_TO_REMOVE = [
	"eslint",
	"@eslint/js",
	"typescript-eslint",
	"@typescript-eslint/eslint-plugin",
	"@typescript-eslint/parser",
	"eslint-formatter-codeframe",
	"eslint-plugin-unused-imports",
	"eslint-plugin-vue",
	"eslint-plugin-regexp",
	"globals",
	"vue-eslint-parser",
	"vue-tsc"
];
function removeLegacyDependencies(deps, devDeps, scripts) {
	let modified = false;
	const isVueTscUsedInScripts = scripts ? Object.values(scripts).some((cmd) => typeof cmd === "string" && /\bvue-tsc\b/.test(cmd)) : false;
	for (const dep of LEGACY_DEPS_TO_REMOVE) {
		if (dep === "vue-tsc" && isVueTscUsedInScripts) continue;
		if (devDeps && dep in devDeps) {
			delete devDeps[dep];
			modified = true;
		}
		if (deps && dep in deps) {
			delete deps[dep];
			modified = true;
		}
	}
	return modified;
}
const REQUIRED_VITE_PLUS_SCRIPTS = {
	check: "npm run auditor:lint",
	"check:fix": "auditor speed=light fix",
	fmt: "vp fmt",
	"fmt:check": "vp fmt --check",
	test: "vp test",
	"test:coverage": "vp test --coverage"
};
function migrateViteCommandsToVp(cmd) {
	let updated = cmd;
	updated = updated.replace(/(^|\s|&&|;|\|)vite\s+build\b/g, "$1vp build");
	updated = updated.replace(/(^|\s|&&|;|\|)vite\s+preview\b/g, "$1vp preview");
	updated = updated.replace(/(^|\s|&&|;|\|)vite\s+--/g, "$1vp dev --");
	updated = updated.replace(/(^|\s|&&|;|\|)vite\s+dev\b/g, "$1vp dev");
	updated = updated.replace(/(^|\s|&&|;|\|)vite(?=$|\s*(&&|;|\|))/g, "$1vp dev");
	return updated;
}
function migrateLegacyScriptCommand(sName, sCmd) {
	if (sName === "check" && sCmd === "vp check") return "npm run auditor:lint";
	if (sName === "check:fix" && sCmd === "vp check --fix") return "auditor speed=light fix";
	if ((sName === "typecheck" || sName === "type-check") && (sCmd === "vp check" || /\b(?:vue-tsc|tsc)\b/.test(sCmd))) return "npm run check";
	if (/\beslint\b/.test(sCmd)) {
		if (sName === "lint" || sName === "check") return "npm run auditor:lint";
		if (sName === "lint:fix" || sName === "check:fix") return "auditor speed=light fix";
	}
	const migrated = migrateViteCommandsToVp(sCmd);
	return migrated !== sCmd ? migrated : null;
}
function updateVitePlusScripts(scripts) {
	let modified = false;
	for (const [sName, sCmd] of Object.entries(scripts)) if (typeof sCmd === "string") {
		const migrated = migrateLegacyScriptCommand(sName, sCmd);
		if (migrated !== null) {
			scripts[sName] = migrated;
			modified = true;
		}
	}
	for (const [key, cmd] of Object.entries(REQUIRED_VITE_PLUS_SCRIPTS)) if (!scripts[key]) {
		scripts[key] = cmd;
		modified = true;
	}
	return modified;
}
function syncVitePlusDevDep(nextDeps, nextDevDeps, minVersions) {
	let modified = false;
	const vitePlusFloor = minVersions["vite-plus"];
	if (!vitePlusFloor) return false;
	const vitePlusCaret = normalizeToCaretRange(vitePlusFloor);
	if (!nextDeps?.["vite-plus"] && !nextDevDeps["vite-plus"]) {
		nextDevDeps["vite-plus"] = vitePlusCaret;
		modified = true;
	} else if (nextDevDeps["vite-plus"]) {
		const declaredMin = semver.minVersion(nextDevDeps["vite-plus"]);
		const reqMin = semver.minVersion(vitePlusCaret);
		if (declaredMin && reqMin && semver.lt(declaredMin, reqMin)) {
			nextDevDeps["vite-plus"] = vitePlusCaret;
			modified = true;
		} else if (semver.valid(nextDevDeps["vite-plus"])) {
			nextDevDeps["vite-plus"] = `^${nextDevDeps["vite-plus"]}`;
			modified = true;
		}
	}
	if (nextDevDeps["vite-plus"] || nextDeps?.["vite-plus"]) {
		if (nextDevDeps["vite"]) {
			delete nextDevDeps["vite"];
			modified = true;
		}
		if (nextDeps?.["vite"]) {
			delete nextDeps["vite"];
			modified = true;
		}
	}
	return modified;
}
function syncVitestDevDeps(nextDevDeps, nextScripts, minVersions, nextDeps) {
	let modified = false;
	const hasVitePlus = Boolean(nextDevDeps["vite-plus"] || nextDeps?.["vite-plus"]);
	if (hasVitePlus && "vitest" in nextDevDeps) {
		delete nextDevDeps.vitest;
		modified = true;
	}
	if (hasVitePlus && nextDeps && "vitest" in nextDeps) {
		delete nextDeps.vitest;
		modified = true;
	}
	const vitestFloor = minVersions["@vitest/coverage-v8"] ?? minVersions.vitest;
	if (!vitestFloor) return modified;
	const vitestCaret = normalizeToCaretRange(vitestFloor);
	const reqVitestMin = semver.minVersion(vitestCaret);
	if (nextScripts["test:coverage"] && !nextDevDeps["@vitest/coverage-v8"]) {
		nextDevDeps["@vitest/coverage-v8"] = vitestCaret;
		modified = true;
	}
	if (!hasVitePlus && nextDevDeps.vitest) {
		const declMin = semver.minVersion(nextDevDeps.vitest);
		if (declMin && reqVitestMin && semver.lt(declMin, reqVitestMin)) {
			nextDevDeps.vitest = vitestCaret;
			modified = true;
		} else if (semver.valid(nextDevDeps.vitest)) {
			nextDevDeps.vitest = `^${nextDevDeps.vitest}`;
			modified = true;
		}
	}
	if (nextDevDeps["@vitest/coverage-v8"]) {
		const declMin = semver.minVersion(nextDevDeps["@vitest/coverage-v8"]);
		if (declMin && reqVitestMin && semver.lt(declMin, reqVitestMin)) {
			nextDevDeps["@vitest/coverage-v8"] = vitestCaret;
			modified = true;
		} else if (semver.valid(nextDevDeps["@vitest/coverage-v8"])) {
			nextDevDeps["@vitest/coverage-v8"] = `^${nextDevDeps["@vitest/coverage-v8"]}`;
			modified = true;
		}
	}
	return modified;
}
function syncPackageJsonForVitePlus(projectRoot) {
	const pkg = getPackageJson(projectRoot, true);
	if (!pkg) return false;
	let modified = false;
	const nextDeps = pkg.dependencies ? { ...pkg.dependencies } : void 0;
	const nextDevDeps = { ...pkg.devDependencies };
	const nextScripts = { ...pkg.scripts };
	const minVersions = getAuditorMinimumVersions();
	if (syncVitePlusDevDep(nextDeps, nextDevDeps, minVersions)) modified = true;
	if (removeLegacyDependencies(nextDeps, nextDevDeps, nextScripts)) modified = true;
	if (updateVitePlusScripts(nextScripts)) modified = true;
	if (syncVitestDevDeps(nextDevDeps, nextScripts, minVersions, nextDeps)) modified = true;
	if (modified) writePackageJson(projectRoot, {
		...pkg,
		...nextDeps ? { dependencies: nextDeps } : {},
		devDependencies: nextDevDeps,
		scripts: nextScripts
	});
	return modified;
}
function syncVSCodeSettings(projectRoot, auditConfig) {
	const vscConfig = (auditConfig ?? getAuditConfig(projectRoot)).vitePlusConfig?.vscode;
	if (vscConfig?.enabled === false) return false;
	const vscodeDir = path.resolve(projectRoot, ".vscode");
	fsSync.mkdirSync(vscodeDir, { recursive: true });
	let modified = false;
	const extPath = path.resolve(vscodeDir, "extensions.json");
	let extJson = {};
	if (fsSync.existsSync(extPath)) try {
		extJson = JSON.parse(fsSync.readFileSync(extPath, "utf-8"));
	} catch {
		extJson = {};
	}
	const recommendations = [...extJson.recommendations ?? []];
	const unwantedRecommendations = [...extJson.unwantedRecommendations ?? []];
	if (!recommendations.includes("oxc.oxc-vscode")) {
		recommendations.push("oxc.oxc-vscode");
		modified = true;
	}
	const unwanted = vscConfig?.unwantedRecommendations ?? ["dbaeumer.vscode-eslint", "esbenp.prettier-vscode"];
	for (const unw of unwanted) if (!unwantedRecommendations.includes(unw)) {
		unwantedRecommendations.push(unw);
		modified = true;
	}
	if (modified || !fsSync.existsSync(extPath)) {
		extJson.recommendations = recommendations;
		extJson.unwantedRecommendations = unwantedRecommendations;
		fsSync.writeFileSync(extPath, JSON.stringify(extJson, null, 2) + "\n", "utf-8");
	}
	const settingsPath = path.resolve(vscodeDir, "settings.json");
	let settingsJson = {};
	if (fsSync.existsSync(settingsPath)) try {
		settingsJson = JSON.parse(fsSync.readFileSync(settingsPath, "utf-8"));
	} catch {
		settingsJson = {};
	}
	const defFormatter = vscConfig?.defaultFormatter ?? "oxc.oxc-vscode";
	if (settingsJson["editor.defaultFormatter"] !== defFormatter) {
		settingsJson["editor.defaultFormatter"] = defFormatter;
		modified = true;
	}
	if (vscConfig?.formatOnSave !== false && settingsJson["editor.formatOnSave"] !== true) {
		settingsJson["editor.formatOnSave"] = true;
		modified = true;
	}
	if (modified || !fsSync.existsSync(settingsPath)) fsSync.writeFileSync(settingsPath, JSON.stringify(settingsJson, null, 2) + "\n", "utf-8");
	return modified;
}
function repairVitePlusProject(projectRoot) {
	const config = getAuditConfig(projectRoot);
	const viteConfigSync = syncViteConfigWithAuditConfig(projectRoot, config);
	const rewrittenFiles = rewriteImportsToVitePlus(projectRoot);
	const nodeVersionMigrated = migrateNodeVersion(projectRoot);
	const packageJsonUpdated = syncPackageJsonForVitePlus(projectRoot);
	const vscodeSync = syncVSCodeSettings(projectRoot, config);
	const removedConfigs = cleanLegacyConfigFiles(projectRoot);
	const viteConfigPath = path.resolve(projectRoot, "vite.config.ts");
	if (fsSync.existsSync(viteConfigPath)) tryOrNull(() => {
		const { content, modified } = migrateHomebrewCompressionInViteConfig(fsSync.readFileSync(viteConfigPath, "utf-8"));
		if (modified) fsSync.writeFileSync(viteConfigPath, content, "utf-8");
	});
	const removedHomebrew = cleanHomebrewCompressionFiles(projectRoot);
	return {
		removedConfigs: [...removedConfigs, ...removedHomebrew],
		rewrittenFiles,
		viteConfigSync,
		nodeVersionMigrated,
		packageJsonUpdated,
		vscodeSync
	};
}
export { BANNED_COMPRESSION_MODULES, LEGACY_CONFIG_FILES, STRICT_RULE_CHECKS, buildCanonicalVitePlusConfig, cleanHomebrewCompressionFiles, cleanLegacyConfigFiles, detectHomebrewCompressionImports, discoverAuxiliaryViteConfigFiles, ensureVitePluginsScaffolded, extractAstPropertyBlock as extractObjectPropertyBlock, findHomebrewCompressionFiles, findLegacyEslintIgnores, getVitePlusDefaultExcludeGlobs, isVueProject, migrateHomebrewCompressionInViteConfig, migrateNodeVersion, migrateViteCommandsToVp, repairVitePlusProject, resolveAuditConfigIgnoreGlobs, rewriteImportsToVitePlus, syncAuxiliaryViteConfigFiles, syncPackageJsonForVitePlus, syncVSCodeSettings, syncViteConfigWithAuditConfig };
