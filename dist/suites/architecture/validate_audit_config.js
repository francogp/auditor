import fsSync from "node:fs";
import { enableCompileCache } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { collectAllGitIgnoreRequirements, discoverAuditors } from "../../cli/auditScanner.js";
import { normalizePosixPath } from "../../core/reportUtils.js";
import { migrateLegacyAuditConfig } from "../../cli/migrateAuditConfig.js";
import { AUDITOR_DIR, AUDIT_CONFIG_FILE, LEGACY_ROOT_CONFIG_FILES, isSupabaseExclusivePersistenceKey } from "../../core/auditConfigTypes.js";
import { dtoValueToTsExpression, formatTsNodeTwoSpaceIndent } from "../../core/astContext.js";
import "../../core/auditConfig.js";
import { DEFAULT_AUDIT_CONFIG, isConfigurableSectionEntry } from "../../core/auditConfigDefaults.js";
import { detectUnacknowledgedDegradations } from "../../core/auditConfigDegradations.js";
import { loadAuditConfig, resetAuditConfig } from "../../core/auditConfigLoader.js";
import { AuditedDocument } from "../../core/auditedDocument.js";
import { BaseAuditor, collectRepositoryFiles, createRuleCapabilities, createUniformRemediationPhases, hasNonPlaceholderFile } from "../../core/auditorBase.js";
import { auditConfigRatchet } from "../../core/configRatchet.js";
import { appendGitIgnoreEntries, findMissingGitIgnoreRequirements } from "../../core/gitignoreMatcher.js";
import { resolveGitIgnoreRequirement } from "../../core/gitIgnoreRegistry.js";
import { getPackageJson } from "../../core/packageJson.js";
import { isPathContained, stripGlobSuffix } from "../../core/safePath.js";
import { tryOrNull } from "../../core/safeUtils.js";
import { AUDITOR_VERSION } from "../../core/version.js";
import { validateSupabaseDockerConfig } from "../../supabase/supabaseConfigTypes.js";
import { appendMissingSectionsToConfigFile, deduplicateArrayElementsInFileAst, injectMissingEnabledAst, migrateLegacyEslintSectionAst, migrateLegacyTypeCheckSectionAst, removeAuditConfigPropertyAst, syncAuditorVersionInTsFile } from "../../core/auditConfigAst.js";
import { validateAuditConfigAst } from "../../core/auditConfigAstValidator.js";
// src/suites/architecture/validate_audit_config.ts
/**
* packages/auditor/src/suites/architecture/validate_audit_config.ts
*
* AUDIT CONFIGURATION INTEGRITY VALIDATOR (Node.js 26+)
*
* Validates that 100% of files, paths, directories, modules, and extensions
* declared in audit.config.ts physically exist on disk.
* Emits severity: 'error' if any referenced path is missing.
*/
enableCompileCache();
function resolveConfigPath(obj, pathStr) {
	if (typeof obj !== "object" || obj === null) return void 0;
	const parts = pathStr.split(".");
	let curr = obj;
	for (const p of parts) {
		if (typeof curr !== "object" || curr === null) return void 0;
		curr = Reflect.get(curr, p);
	}
	return curr;
}
function setDeepProperty(obj, pathStr, value) {
	const parts = pathStr.split(".");
	let curr = obj;
	for (let i = 0; i < parts.length - 1; i++) {
		const p = parts[i];
		if (typeof curr[p] !== "object" || curr[p] === null) curr[p] = {};
		curr = curr[p];
	}
	curr[parts[parts.length - 1]] = value;
}
function deepMergeDefaultsObject(target, defaults) {
	for (const [key, val] of Object.entries(defaults)) {
		if (val === void 0) continue;
		if (typeof val === "object" && val !== null && !Array.isArray(val) && typeof target[key] === "object" && target[key] !== null && !Array.isArray(target[key])) deepMergeDefaultsObject(target[key], val);
		else if (target[key] === void 0) target[key] = typeof val === "object" && val !== null ? structuredClone(val) : val;
	}
}
function buildTaskExpectedConfigTree(tasks) {
	const byRoot = /* @__PURE__ */ new Map();
	for (const task of tasks) {
		if (!task.configKey || task.configKey === "none" || task.configKey === "core") continue;
		if (!task.defaultConfig || typeof task.defaultConfig !== "object" || Object.keys(task.defaultConfig).length === 0) continue;
		const parts = task.configKey.split(".");
		const rootKey = parts[0];
		let entry = byRoot.get(rootKey);
		if (!entry) {
			entry = {
				tasks: [],
				expectedTree: {}
			};
			byRoot.set(rootKey, entry);
		}
		entry.tasks.push(task);
		const subParts = parts.slice(1);
		if (subParts.length > 0) {
			if (subParts[subParts.length - 1] in task.defaultConfig) subParts.pop();
		}
		let targetContainer = entry.expectedTree;
		for (const sub of subParts) {
			if (typeof targetContainer[sub] !== "object" || targetContainer[sub] === null || Array.isArray(targetContainer[sub])) targetContainer[sub] = {};
			targetContainer = targetContainer[sub];
		}
		deepMergeDefaultsObject(targetContainer, task.defaultConfig);
	}
	return byRoot;
}
function collectConfigSectionsFromTasks(tasks) {
	const sections = {};
	const byRoot = buildTaskExpectedConfigTree(tasks);
	for (const [rootKey, { expectedTree }] of byRoot.entries()) sections[rootKey] = expectedTree;
	return sections;
}
function buildUnifiedExpectedConfigTree(tasks) {
	const unified = {};
	for (const [key, val] of Object.entries(DEFAULT_AUDIT_CONFIG)) if (isConfigurableSectionEntry(key, val)) unified[key] = structuredClone(val);
	const taskSections = collectConfigSectionsFromTasks(tasks);
	for (const [rootKey, taskTree] of Object.entries(taskSections)) if (!unified[rootKey]) unified[rootKey] = structuredClone(taskTree);
	else deepMergeDefaultsObject(unified[rootKey], taskTree);
	return unified;
}
function filterPathsArrayOnDisk(container, key, projectRoot, predicate = fsSync.existsSync) {
	const val = container[key];
	if (!Array.isArray(val)) return;
	container[key] = val.filter((item) => typeof item === "string" && predicate(path.resolve(projectRoot, item)));
}
function pruneEmptyFilteredPaths(container, key, projectRoot) {
	filterPathsArrayOnDisk(container, key, projectRoot);
	if (Array.isArray(container[key]) && container[key].length === 0) delete container[key];
}
function applyFilesystemConstraintsToExpectedTree(unified, rawConfig, projectRoot) {
	if (!projectRoot) return;
	const rawObj = typeof rawConfig === "object" && rawConfig !== null ? rawConfig : {};
	const rawPersistence = typeof rawObj.persistence === "object" && rawObj.persistence !== null ? rawObj.persistence : {};
	const engine = typeof rawPersistence.engine === "string" ? rawPersistence.engine : void 0;
	const pathsTree = unified.paths;
	if (pathsTree) {
		const hasRealRootContent = (resolvedPath) => hasNonPlaceholderFile(resolvedPath, projectRoot);
		for (const rootKey of PATH_ROOT_KEYS) filterPathsArrayOnDisk(pathsTree, String(rootKey), projectRoot, hasRealRootContent);
		filterPathsArrayOnDisk(pathsTree, "toolingFiles", projectRoot);
		const rawMigrationsDir = typeof pathsTree.migrationsDir === "string" ? pathsTree.migrationsDir : "";
		const expectedMigrations = engine === "sqlite" ? "database/migrations" : rawMigrationsDir;
		if (engine === "none" || !expectedMigrations || !fsSync.existsSync(path.resolve(projectRoot, expectedMigrations))) delete pathsTree.migrationsDir;
		else pathsTree.migrationsDir = expectedMigrations;
	}
	const persistenceTree = unified.persistence;
	if (persistenceTree) {
		const supabaseDir = typeof persistenceTree.supabaseDir === "string" ? persistenceTree.supabaseDir : "supabase";
		if (!fsSync.existsSync(path.resolve(projectRoot, supabaseDir))) delete persistenceTree.supabaseDir;
		for (const dbPathKey of ["allowedDatabaseDirs", "allowedDatabaseFiles"]) pruneEmptyFilteredPaths(persistenceTree, dbPathKey, projectRoot);
	}
}
function syncAuditorVersionInConfigFile(configFilePath, version) {
	if (!fsSync.existsSync(configFilePath)) return false;
	if (configFilePath.endsWith(".json")) try {
		const content = fsSync.readFileSync(configFilePath, "utf8");
		const json = JSON.parse(content);
		if (json.auditorVersion === version) return false;
		json.auditorVersion = version;
		fsSync.writeFileSync(configFilePath, JSON.stringify(json, null, 2) + "\n", "utf8");
		return true;
	} catch {
		return false;
	}
	return syncAuditorVersionInTsFile(configFilePath, version);
}
function createDefaultAuditConfigContent(packageName = "Project", tasks = [], projectRoot) {
	const unified = buildUnifiedExpectedConfigTree(tasks);
	applyFilesystemConstraintsToExpectedTree(unified, {}, projectRoot);
	const defaultDto = {
		name: packageName,
		auditorVersion: AUDITOR_VERSION,
		...unified
	};
	const importDecl = ts.factory.createImportDeclaration(void 0, ts.factory.createImportClause(false, void 0, ts.factory.createNamedImports([ts.factory.createImportSpecifier(false, void 0, ts.factory.createIdentifier("defineAuditConfig"))])), ts.factory.createStringLiteral("@francogp/auditor", true));
	const exportDecl = ts.factory.createExportAssignment(void 0, false, ts.factory.createCallExpression(ts.factory.createIdentifier("defineAuditConfig"), void 0, [dtoValueToTsExpression(defaultDto)]));
	return `${formatTsNodeTwoSpaceIndent(importDecl)}\n\n${formatTsNodeTwoSpaceIndent(exportDecl)}\n`;
}
const EXEMPTION_ARRAY_KEY_PATTERN = /^(?:exempt|ignore|allowed|allowList|allows|disabled|safe|acknowledged)|(?:Exemptions|ExemptTokens|Whitelist|AllowList)$/;
function computePropertyMissingDiff(expectedVal, currentVal, rootKey) {
	if (currentVal === void 0) {
		if (typeof expectedVal === "object" && expectedVal !== null && !Array.isArray(expectedVal)) return computeMissingConfigDiff(expectedVal, void 0, false, rootKey);
		return expectedVal;
	}
	if (Array.isArray(expectedVal) && Array.isArray(currentVal)) {
		const missingElements = expectedVal.filter((item) => !currentVal.includes(item));
		return missingElements.length > 0 ? missingElements : void 0;
	}
	if (typeof expectedVal === "object" && expectedVal !== null && !Array.isArray(expectedVal)) return computeMissingConfigDiff(expectedVal, currentVal, false, rootKey);
}
const EMPTY_ARRAY_MATERIALIZED_SECTIONS = /* @__PURE__ */ new Set(["paths"]);
function shouldPreserveEmptyArrays(rootKey) {
	return rootKey !== void 0 && EMPTY_ARRAY_MATERIALIZED_SECTIONS.has(rootKey);
}
function filterEmptyDefaults(expected, preserveEmptyArrays = false) {
	const filtered = {};
	for (const [k, v] of Object.entries(expected)) {
		if (v === void 0) continue;
		if (!preserveEmptyArrays && Array.isArray(v) && v.length === 0) continue;
		if (typeof v === "object" && v !== null && !Array.isArray(v) && Object.keys(v).length === 0) continue;
		filtered[k] = structuredClone(v);
	}
	return Object.keys(filtered).length > 0 ? filtered : void 0;
}
function isSectionDisabled(current) {
	if (typeof current !== "object" || current === null) return false;
	const c = current;
	return c.enabled === false || c.engine === "none";
}
function isSupabaseExclusiveKey(key, current, rootKey) {
	if (rootKey !== "persistence") return false;
	const engine = typeof current.engine === "string" ? current.engine : void 0;
	return isSupabaseExclusivePersistenceKey(key, engine);
}
function diffObjectProperties(expected, current, rootKey) {
	const missingObj = {};
	const preserveEmptyArrays = shouldPreserveEmptyArrays(rootKey);
	for (const [key, expectedVal] of Object.entries(expected)) {
		if (expectedVal === void 0) continue;
		if (!preserveEmptyArrays && Array.isArray(expectedVal) && expectedVal.length === 0) continue;
		if (typeof expectedVal === "object" && expectedVal !== null && !Array.isArray(expectedVal) && Object.keys(expectedVal).length === 0) continue;
		if (isSupabaseExclusiveKey(key, current, rootKey)) continue;
		const currentVal = Reflect.get(current, key);
		if (Array.isArray(expectedVal) && Array.isArray(currentVal) && EXEMPTION_ARRAY_KEY_PATTERN.test(key)) continue;
		const diff = computePropertyMissingDiff(expectedVal, currentVal, rootKey);
		if (diff !== void 0) missingObj[key] = diff;
	}
	return Object.keys(missingObj).length > 0 ? missingObj : void 0;
}
function computeMissingConfigDiff(expected, current, _isRootLevel = true, rootKey) {
	if (current === void 0) {
		if (typeof expected === "object" && expected !== null && !Array.isArray(expected)) return filterEmptyDefaults(expected, shouldPreserveEmptyArrays(rootKey));
		return expected;
	}
	if (isSectionDisabled(current)) return;
	if (typeof expected === "object" && expected !== null && !Array.isArray(expected) && typeof current === "object" && current !== null && !Array.isArray(current)) return diffObjectProperties(expected, current, rootKey);
}
function extractMissingConfigPaths(prefix, missingTree, currentVal) {
	const paths = [];
	for (const [key, val] of Object.entries(missingTree)) {
		const fullPath = prefix ? `${prefix}.${key}` : key;
		const currentChild = typeof currentVal === "object" && currentVal !== null ? Reflect.get(currentVal, key) : void 0;
		if (currentChild === void 0) paths.push(fullPath);
		else if (typeof val === "object" && val !== null && !Array.isArray(val)) {
			const subPaths = extractMissingConfigPaths(fullPath, val, currentChild);
			if (subPaths.length > 0) paths.push(...subPaths);
			else paths.push(fullPath);
		} else paths.push(fullPath);
	}
	return paths;
}
function collectMissingSections(tasks, rawConfig, projectRoot) {
	const missingByRootKey = /* @__PURE__ */ new Map();
	const byRoot = buildTaskExpectedConfigTree(tasks);
	const unified = buildUnifiedExpectedConfigTree(tasks);
	applyFilesystemConstraintsToExpectedTree(unified, rawConfig, projectRoot);
	for (const [rootKey, expectedTree] of Object.entries(unified)) {
		const rootTasks = byRoot.get(rootKey)?.tasks ?? [];
		let currentVal;
		if (typeof rawConfig === "object" && rawConfig !== null) {
			if (rootKey === "stylelint") {
				const stylesConfig = Reflect.get(rawConfig, "styles");
				const stylelintConfig = Reflect.get(rawConfig, "stylelint");
				currentVal = stylelintConfig !== void 0 ? stylelintConfig : stylesConfig && typeof stylesConfig === "object" ? stylesConfig.stylelint ?? stylesConfig : void 0;
			} else currentVal = Reflect.get(rawConfig, rootKey);
		}
		const missingDiff = computeMissingConfigDiff(expectedTree, currentVal, true, rootKey);
		if (missingDiff && Object.keys(missingDiff).length > 0) {
			const missingPaths = extractMissingConfigPaths(rootKey, missingDiff, currentVal);
			missingByRootKey.set(rootKey, {
				tasks: rootTasks,
				defaultConfig: expectedTree,
				missingTree: missingDiff,
				missingPaths
			});
		}
	}
	return missingByRootKey;
}
const AUDIT_CONFIG_RULES = [
	"audit-config-missing-path",
	"audit-config-missing-file",
	"audit-config-invalid-extension",
	"audit-config-missing-gitignore-entry",
	"audit-config-missing-section",
	"audit-config-unknown-field",
	"audit-config-critical-violation",
	"audit-config-unacknowledged-degradation",
	"audit-config-ratchet-relaxation",
	"audit-config-duplicate-key",
	"audit-config-duplicate-entry",
	"audit-config-missing-enabled",
	"audit-config-untracked-style-root",
	"audit-config-invalid-supabase-docker"
];
const PATH_ROOT_KEYS = [
	"srcRoots",
	"testRoots",
	"e2eRoots",
	"integrationRoots",
	"scriptsRoots",
	"codeRoots",
	"dataRoots",
	"componentsRoots",
	"viewsRoots",
	"storesRoots",
	"composablesRoots",
	"typesRoots",
	"stylesRoots",
	"logicRoots",
	"cliRoots"
];
const AUDIT_CONFIG_REQUIREMENT = {
	id: "audit-config",
	file: AUDIT_CONFIG_FILE,
	candidateFiles: [AUDIT_CONFIG_FILE, ".auditor/audit.config.json"],
	description: "Auditor configuration in .auditor/",
	ruleId: "audit-config-missing-file",
	generateDefaultContent: async (ctx) => {
		if (LEGACY_ROOT_CONFIG_FILES.find((f) => fsSync.existsSync(path.resolve(ctx.projectRoot, f)))) {
			migrateLegacyAuditConfig(ctx.projectRoot);
			const migratedPath = path.resolve(ctx.projectRoot, AUDIT_CONFIG_FILE);
			if (fsSync.existsSync(migratedPath)) return fsSync.readFileSync(migratedPath, "utf-8");
		}
		return createDefaultAuditConfigContent(tryOrNull(() => getPackageJson(ctx.projectRoot))?.name ?? ctx.packageName ?? "Project", await import("../../cli/auditScanner.js").then((m) => m.discoverAuditors({
			projectRoot: ctx.projectRoot,
			withBuild: true,
			speed: "full"
		})).catch(() => []), ctx.projectRoot);
	},
	customMissingMessage: (ctx, file) => {
		const legacy = LEGACY_ROOT_CONFIG_FILES.find((f) => fsSync.existsSync(path.resolve(ctx.projectRoot, f)));
		if (legacy) return `Configuration error: root-level ${legacy} is no longer supported. Run "auditor fix" to move it to ${file}.`;
		return `Configuration error: ${file} does not exist. Run "auditor fix" to initialize default configuration.`;
	},
	customMissingFile: (ctx, defaultFile) => {
		return LEGACY_ROOT_CONFIG_FILES.find((f) => fsSync.existsSync(path.resolve(ctx.projectRoot, f))) ?? defaultFile;
	}
};
var ValidateAuditConfigAuditor = class extends BaseAuditor {
	allowConfigLoadFailure = true;
	providedTasks;
	constructor(options = {}) {
		const projectRoot = options.projectRoot || process.cwd();
		super({
			ruleFixers: {},
			fixableRuleIds: [
				"audit-config-missing-section",
				"audit-config-missing-file",
				"audit-config-missing-gitignore-entry",
				"audit-config-critical-violation",
				"audit-config-unknown-field",
				"audit-config-missing-enabled",
				"audit-config-duplicate-entry"
			],
			usesThirdPartyTool: false,
			requiredPermissions: [],
			ruleCapabilities: createRuleCapabilities(AUDIT_CONFIG_RULES, {
				speed: "light",
				phase: "setup",
				md: false,
				ast: false,
				changedOnly: false,
				critical: false
			}),
			configFiles: [AUDIT_CONFIG_REQUIREMENT],
			id: "validate_audit_config",
			name: "Audit Configuration Integrity Validator",
			description: "Validates auditor configuration in .auditor/",
			family: "architecture",
			ruleIds: AUDIT_CONFIG_RULES,
			ruleRemediationPhases: createUniformRemediationPhases(AUDIT_CONFIG_RULES, "setup"),
			packageName: "Config",
			icon: "⚙️",
			configKey: "gitIgnore.enabled",
			defaultConfig: {
				enabled: true,
				extraRequiredEntries: []
			},
			criticalConfig: {},
			ruleDescriptions: {
				"audit-config-missing-path": "Configured path does not exist",
				"audit-config-missing-file": "Configured file does not exist",
				"audit-config-invalid-extension": "Configured extension does not exist",
				"audit-config-missing-gitignore-entry": "Missing entry in .gitignore",
				"audit-config-missing-section": "Missing section in audit.config",
				"audit-config-unknown-field": "Unrecognized field in config",
				"audit-config-critical-violation": "Critical configuration violation",
				"audit-config-unacknowledged-degradation": "Undocumented coverage degradation",
				"audit-config-ratchet-relaxation": "Unauthorized rule relaxation (ratchet)",
				"audit-config-duplicate-key": "Duplicate property in config",
				"audit-config-duplicate-entry": "Duplicate entry in array",
				"audit-config-missing-enabled": "Subsystem missing enabled",
				"audit-config-untracked-style-root": "Untracked style root outside config",
				"audit-config-invalid-supabase-docker": "Invalid supabaseDocker configuration"
			},
			ruleRemediations: {
				"audit-config-missing-path": "📖 REMEDIATION GUIDE: audit-config-missing-path\n1. Root Cause: A directory path declared in `config.paths` does not exist on the project filesystem.\n2. Diagnosis: Compare the paths defined in `.auditor/audit.config.ts` against actual folders in your repository.\n3. Canonical Solution: If the directory was renamed or moved, update `.auditor/audit.config.ts`. If optional or not yet created, remove it from configuration (or create the directory with real files before declaring it).\n4. Example / Auto-fix command:\n   Update `.auditor/audit.config.ts` with correct paths.",
				"audit-config-missing-file": "📖 REMEDIATION GUIDE: audit-config-missing-file\n1. Root Cause: The primary auditor configuration file `.auditor/audit.config.ts` (or `audit.config.json`) was not found.\n2. Diagnosis: Check whether `.auditor/audit.config.ts` exists in the project root.\n3. Canonical Solution: Run `npm run auditor:fix` or `auditor fix` to automatically generate the canonical configuration file with default settings.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"audit-config-invalid-extension": "📖 REMEDIATION GUIDE: audit-config-invalid-extension\n1. Root Cause: An extension or plugin declared in `config.extensions` could not be resolved on disk, fails compilation, or violates BaseAuditor constructor contracts.\n2. Diagnosis: Inspect the target extension file reported in the violation and its runtime compilation/instantiation error message.\n3. Canonical Solution: Ensure the extension file exists, compiles cleanly, and subclasses `BaseAuditor`. If missing `requiredPermissions`, declare `requiredPermissions: []` in constructor options. If using `hasLineSuppression`, replace it with `hasPrecedingComment`.\n4. Example / Auto-fix command:\n   Verify `extensions: [\"./scripts/auditors/my_audit.ts\"]` in `.auditor/audit.config.ts` and ensure `super({ ..., requiredPermissions: [] })`.",
				"audit-config-missing-gitignore-entry": "📖 REMEDIATION GUIDE: audit-config-missing-gitignore-entry\n1. Root Cause: Mandatory entries governed by the auditor (e.g., `scratch/`, `coverage/`) are missing from `.gitignore`.\n2. Diagnosis: Inspect `.gitignore` against required auditor artifact paths.\n3. Canonical Solution: Run `auditor fix` to automatically inject missing gitignore entries, or add them manually.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"audit-config-missing-section": "📖 REMEDIATION GUIDE: audit-config-missing-section\n1. Root Cause: An active sub-auditor requires a specific configuration section in `.auditor/audit.config.ts` that is currently missing.\n2. Diagnosis: Identify the missing configuration section mentioned in the report.\n3. Canonical Solution: Run `npm run auditor:fix` to automatically inject the missing section with canonical default values via TypeScript AST.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"audit-config-unknown-field": "📖 REMEDIATION GUIDE: audit-config-unknown-field\n1. Root Cause: An unrecognized property or key was found in `.auditor/audit.config.ts` (obsolete or misspelled key).\n2. Diagnosis: Review the field name reported in `.auditor/audit.config.ts` for typographical errors.\n3. Canonical Solution: Remove obsolete keys or rename them to the canonical modern schema.\n4. Example / Auto-fix command:\n   Remove unknown property from `.auditor/audit.config.ts`.",
				"audit-config-critical-violation": "📖 REMEDIATION GUIDE: audit-config-critical-violation\n1. Root Cause: Configuration violates an immutable framework policy (e.g. omitting mandatory strict values or setting prohibited overrides).\n2. Diagnosis: Read the technical explanation in the violation message.\n3. Canonical Solution: Run `npm run auditor:fix` to restore the immutable required baseline, or update the configuration accordingly.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"audit-config-unacknowledged-degradation": "📖 REMEDIATION GUIDE: audit-config-unacknowledged-degradation\n1. Root Cause: Paths declared in `config.paths` contain files whose silenced rules are not documented in `coverage.acknowledgedDegradations`.\n2. Diagnosis: Check unacknowledged degradation paths reported by the auditor.\n3. Canonical Solution: Declare acknowledged degradation policies with canonical globs and rationales in `coverage.acknowledgedDegradations`, or remove the silenced rules from source code.\n4. Example / Auto-fix command:\n   Review and declare in `coverage.acknowledgedDegradations` manually if strictly justified.",
				"audit-config-ratchet-relaxation": "📖 REMEDIATION GUIDE: audit-config-ratchet-relaxation\n1. Root Cause: Configuration rules or exemptions were relaxed relative to online origin/main without explicit user authorization.\n2. Diagnosis: Check the generated RELAX-<8hex> code and the list of relaxed rules, added exemptions, lowered floors, or raised ceilings.\n3. Canonical Solution: Hardening rules is permitted with zero friction. To accept a relaxation genuinely requested by the human programmer, confirm the RELAX-<8hex> code directly in Antigravity chat.\n4. Example / Auto-fix command:\n   Revert the relaxed configuration or ask the human user to confirm RELAX-<8hex> in chat.",
				"audit-config-duplicate-key": "📖 REMEDIATION GUIDE: audit-config-duplicate-key\n1. Root Cause: A configuration property was declared multiple times in the same object literal in `.auditor/audit.config.ts`. In JavaScript, later properties silently overwrite earlier declarations, wiping out configurations.\n2. Diagnosis: Inspect the lines reported in the violation to locate the duplicate key and its original declaration.\n3. Canonical Solution: Merge the options into a single consolidated configuration block and delete the duplicate declaration.\n4. Example / Auto-fix command:\n   Consolidate all properties of the section into a single block.",
				"audit-config-duplicate-entry": "📖 REMEDIATION GUIDE: audit-config-duplicate-entry\n1. Root Cause: An array property (such as `paths.srcRoots`, `coverage.exemptGlobs`, or `vitePlusConfig.lint.plugins`) contains duplicate entries.\n2. Diagnosis: Inspect the reported array and locate the duplicate element.\n3. Canonical Solution: Remove redundant elements so each entry is unique, or run `npm run auditor:fix`.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"audit-config-missing-enabled": "📖 REMEDIATION GUIDE: audit-config-missing-enabled\n1. Root Cause: A declared configuration subsystem in `.auditor/audit.config.ts` omits the mandatory `enabled: boolean` property.\n2. Diagnosis: Check the subsystem on the reported line to see if `enabled: true` or `enabled: false` is missing.\n3. Canonical Solution: Add `enabled: true` (or `enabled: false`) to the subsystem block, or run `npm run auditor:fix` to auto-inject it.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"audit-config-untracked-style-root": "📖 REMEDIATION GUIDE: audit-config-untracked-style-root\n1. Root Cause: `.scss` or `.css` files exist on disk outside `paths.stylesRoots` and `paths.srcRoots` without an explicit entry in `paths.ignoreGlobs` or `coverage.exemptGlobs`, causing style/GSAP auditors to silently skip them.\n2. Diagnosis: Inspect the untracked stylesheet directory reported in the violation.\n3. Canonical Solution: Either add the directory to `paths.stylesRoots` (to audit it) or explicitly exclude it in `paths.ignoreGlobs` / `coverage.exemptGlobs`.\n4. Example:\n   `paths: { stylesRoots: [\"src/styles\", \"public/css\"] }` or `paths: { ignoreGlobs: [\"public/css/**\"] }`",
				"audit-config-invalid-supabase-docker": "📖 REMEDIATION GUIDE: audit-config-invalid-supabase-docker\n1. Root Cause: `supabaseDocker.enabled` is true in `.auditor/audit.config.ts`, but required fields for the active profiles (`projectSlug`, `upstreamRef`, `supabaseDir`, `masterEnvFile`, `postgres.expectedMajor`, or active profile ports/volumes/images) are missing or invalid.\n2. Diagnosis: Review each reported field error.\n3. Canonical Solution: Provide explicit, non-empty values for every active `supabaseDocker` field in `.auditor/audit.config.ts`."
			},
			coverage: { include: [path.posix.join(AUDITOR_DIR, "*.{ts,json}"), ".gitignore"] },
			projectRoot
		});
		this.providedTasks = options.tasks;
	}
	async runAudit() {
		let ensured = null;
		await this.runSubAuditor("audit-config-missing-file", async () => {
			const requirement = this.configFiles[0] ?? AUDIT_CONFIG_REQUIREMENT;
			ensured = await this.ensureConfigFile(requirement);
		});
		if (!ensured) return;
		this.recordScanned(AUDIT_CONFIG_FILE);
		if (fsSync.existsSync(path.resolve(this.projectRoot, ".gitignore"))) this.recordScanned(".gitignore");
		this.cachedAstViolations = null;
		if (this.isFixActive()) {
			const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
			if (fsSync.existsSync(configFilePath)) appendMissingSectionsToConfigFile(configFilePath, {});
		}
		this.runSubAuditorSync("audit-config-duplicate-key", () => {
			this.verifyAstDuplicateKeys();
		});
		this.runSubAuditorSync("audit-config-duplicate-entry", () => {
			this.verifyAstDuplicateEntries();
		});
		this.runSubAuditorSync("audit-config-missing-enabled", () => {
			this.verifyAstMissingEnabled();
		});
		let config;
		try {
			config = await loadAuditConfig(this.projectRoot);
		} catch {
			return;
		}
		const baselineFile = config.ratchet?.baselineFile ?? path.posix.join(".auditor", "audit-baseline.json");
		if (fsSync.existsSync(path.resolve(this.projectRoot, baselineFile))) this.recordScanned(baselineFile);
		const tasks = this.providedTasks ?? await discoverAuditors({
			projectRoot: this.projectRoot,
			withBuild: true,
			speed: "full"
		}).catch(() => []);
		await this.runSubAuditor("audit-config-missing-section", async () => {
			await this.verifyRequiredSections(config, tasks);
		});
		await this.runSubAuditor("audit-config-critical-violation", async () => {
			await this.verifyCriticalConfigurations(config, tasks);
		});
		this.runSubAuditorSync("audit-config-unacknowledged-degradation", () => {
			this.verifyUnacknowledgedDegradations(config);
		});
		this.runSubAuditorSync("audit-config-unknown-field", () => {
			this.verifyUnknownFields(config, tasks);
		});
		this.runSubAuditorSync("audit-config-missing-path", () => {
			this.verifyPathRoots(config);
			this.verifyPersistencePaths(config);
			this.verifyDomainAndStylePaths(config);
		});
		await this.runSubAuditor("audit-config-invalid-extension", async () => {
			await this.verifyExtensionPaths(config);
		});
		await this.runSubAuditor("audit-config-missing-gitignore-entry", async () => {
			await this.verifyGitIgnore(config);
		});
		this.runSubAuditorSync("audit-config-ratchet-relaxation", () => {
			this.verifyConfigRatchet(config);
		});
		this.runSubAuditorSync("audit-config-untracked-style-root", () => {
			this.verifyUntrackedStyleRoots(config);
		});
		this.runSubAuditorSync("audit-config-invalid-supabase-docker", () => {
			if (!config.supabaseDocker?.enabled) return;
			const errors = validateSupabaseDockerConfig(config.supabaseDocker);
			for (const message of errors) this.addViolation({
				ruleId: "audit-config-invalid-supabase-docker",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message
			});
		});
	}
	cachedAstViolations = null;
	getAstViolations() {
		if (this.cachedAstViolations !== null) return this.cachedAstViolations;
		const configPath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
		if (!fsSync.existsSync(configPath)) {
			this.cachedAstViolations = [];
			return [];
		}
		try {
			const sourceText = fsSync.readFileSync(configPath, "utf-8");
			this.cachedAstViolations = validateAuditConfigAst(sourceText, AUDIT_CONFIG_FILE);
			return this.cachedAstViolations;
		} catch {
			this.cachedAstViolations = [];
			return [];
		}
	}
	verifyAstDuplicateKeys() {
		const violations = this.getAstViolations().filter((v) => v.ruleId === "audit-config-duplicate-key");
		for (const v of violations) this.addViolation({
			ruleId: "audit-config-duplicate-key",
			severity: "error",
			file: AUDIT_CONFIG_FILE,
			line: v.line,
			message: v.message,
			context: v.key
		});
	}
	processFixableAstViolations(ruleId, fixFn) {
		const configPath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
		const violations = this.getAstViolations().filter((v) => v.ruleId === ruleId);
		for (const v of violations) {
			if (this.isFixActive()) {
				if (fixFn(configPath, v)) {
					this.cachedAstViolations = null;
					continue;
				}
			}
			this.addViolation({
				ruleId,
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: v.line,
				message: v.message,
				context: v.key,
				fixable: true
			});
		}
	}
	verifyAstDuplicateEntries() {
		this.processFixableAstViolations("audit-config-duplicate-entry", (configPath, v) => deduplicateArrayElementsInFileAst(configPath, v.path));
	}
	verifyAstMissingEnabled() {
		this.processFixableAstViolations("audit-config-missing-enabled", (configPath, v) => injectMissingEnabledAst(configPath, v.key));
	}
	verifyConfigRatchet(config) {
		const ratchetRes = auditConfigRatchet(this.projectRoot, config._rawConfig ?? config);
		if (!ratchetRes.passed) for (const rel of ratchetRes.relaxations) this.addViolation({
			ruleId: "audit-config-ratchet-relaxation",
			severity: "error",
			file: rel.file,
			line: 1,
			message: `[Config Ratchet] Unauthorized rule relaxation detected in ${rel.path}: ${rel.description}. Authorization code: '${ratchetRes.relaxationCode}'. Confirm in Antigravity chat to proceed.`,
			context: rel.path
		});
	}
	verifyUnknownFields(config, tasks) {
		const rawConfig = config._rawConfig ?? {};
		if (typeof rawConfig !== "object" || rawConfig === null) return;
		this.verifyUnknownTopLevelSections(rawConfig, tasks);
		this.verifyUnknownSubSectionFields("paths", rawConfig.paths, new Set(Object.keys(DEFAULT_AUDIT_CONFIG.paths)));
		this.verifyUnknownSubSectionFields("constants", rawConfig.constants, new Set(Object.keys(DEFAULT_AUDIT_CONFIG.constants ?? {})));
		this.verifyUnknownBundleFields(rawConfig);
	}
	verifyUnknownBundleFields(rawConfig) {
		const rawBundle = rawConfig.bundle;
		if (typeof rawBundle !== "object" || rawBundle === null) return;
		const validBundleKeys = /* @__PURE__ */ new Set([
			"enabled",
			"statsFile",
			"distDir",
			"exemptChunkPrefixes",
			"maxClientChunkWarnBytes",
			"maxClientChunkErrorBytes",
			"budgets",
			"duplicateModuleThresholdBytes",
			"topModulesLimit",
			"forbiddenUiImports"
		]);
		for (const key of Object.keys(rawBundle)) if (!validBundleKeys.has(key)) this.addViolation({
			ruleId: "audit-config-unknown-field",
			severity: "error",
			file: AUDIT_CONFIG_FILE,
			line: 1,
			message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown or legacy field "bundle.${key}". This field is not supported. Please remove it.`,
			context: `bundle.${key}`
		});
		const budgets = rawBundle.budgets;
		if (Array.isArray(budgets)) {
			const validBudgetKeys = /* @__PURE__ */ new Set([
				"name",
				"prefix",
				"matcher",
				"limitBytes"
			]);
			budgets.forEach((budgetEntry, idx) => {
				if (typeof budgetEntry !== "object" || budgetEntry === null) return;
				for (const bKey of Object.keys(budgetEntry)) if (!validBudgetKeys.has(bKey)) this.addViolation({
					ruleId: "audit-config-unknown-field",
					severity: "error",
					file: AUDIT_CONFIG_FILE,
					line: 1,
					message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown field "bundle.budgets[${idx}].${bKey}". Canonical fields for ChunkBudgetConfig are 'name', 'prefix', 'matcher', and 'limitBytes'.`,
					context: `bundle.budgets.${bKey}`
				});
			});
		}
	}
	verifyUnknownTopLevelSections(rawConfig, tasks) {
		const validTopLevelKeys = new Set(Object.keys(DEFAULT_AUDIT_CONFIG).filter((k) => !k.startsWith("_")));
		for (const task of tasks) if (task.configKey && task.configKey !== "paths" && task.configKey !== "core" && task.configKey !== "none") {
			const rootKey = task.configKey.split(".")[0];
			if (rootKey) validTopLevelKeys.add(rootKey);
		}
		const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
		for (const key of Object.keys(rawConfig)) {
			if (key.startsWith("_") || validTopLevelKeys.has(key)) continue;
			if (this.isFixActive()) {
				if (key === "eslint" ? migrateLegacyEslintSectionAst(configFilePath) : key === "typeCheck" || key === "validate_type_check" ? migrateLegacyTypeCheckSectionAst(configFilePath) : removeAuditConfigPropertyAst(configFilePath, key)) continue;
			}
			this.addViolation({
				ruleId: "audit-config-unknown-field",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown or legacy top-level section "${key}". This section is not supported by @francogp/auditor. Please remove it.`,
				context: key,
				fixable: true
			});
		}
	}
	verifyUnknownSubSectionFields(sectionName, rawSection, validKeys) {
		if (typeof rawSection !== "object" || rawSection === null) return;
		const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
		for (const key of Object.keys(rawSection)) {
			if (validKeys.has(key)) continue;
			const fieldPath = `${sectionName}.${key}`;
			if (this.isFixActive() && removeAuditConfigPropertyAst(configFilePath, fieldPath)) continue;
			this.addViolation({
				ruleId: "audit-config-unknown-field",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message: `Configuration error in ${AUDIT_CONFIG_FILE}: Unknown or legacy field "${fieldPath}". This field is not supported. Please remove it.`,
				context: fieldPath,
				fixable: true
			});
		}
	}
	async verifyRequiredSections(config, tasks) {
		if (tasks.length === 0) return;
		const rawConfig = config._rawConfig ?? {};
		const missingByRootKey = collectMissingSections(tasks, rawConfig, this.projectRoot);
		if (missingByRootKey.size === 0) return;
		if (this.isFixActive()) {
			this.applyMissingSectionsFix(missingByRootKey);
			return;
		}
		this.reportMissingSectionViolations(missingByRootKey, rawConfig);
	}
	applyMissingSectionsFix(missingByRootKey) {
		const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
		if (!fsSync.existsSync(configFilePath)) return;
		const sectionsToInsert = {};
		for (const [rootKey, entry] of missingByRootKey.entries()) sectionsToInsert[rootKey] = Object.keys(entry.missingTree).length > 0 ? entry.missingTree : Object.keys(entry.defaultConfig).length > 0 ? entry.defaultConfig : { enabled: true };
		appendMissingSectionsToConfigFile(configFilePath, sectionsToInsert);
		resetAuditConfig();
	}
	reportMissingSectionViolations(missingByRootKey, rawConfig) {
		for (const [rootKey, entry] of missingByRootKey.entries()) {
			const suiteNames = entry.tasks.map((t) => t.id).join(", ") || "framework core";
			if (typeof rawConfig !== "object" || rawConfig === null || Reflect.get(rawConfig, rootKey) === void 0) this.addViolation({
				ruleId: "audit-config-missing-section",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message: `Configuration error in ${AUDIT_CONFIG_FILE}: Missing required section "${rootKey}" declared by ${suiteNames}. Run "auditor fix" to add automatically.`,
				context: rootKey,
				fixable: true
			});
			else for (const missingPath of entry.missingPaths) this.addViolation({
				ruleId: "audit-config-missing-section",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message: `Configuration error in ${AUDIT_CONFIG_FILE}: Missing required sub-configuration "${missingPath}" declared by ${suiteNames}. Run "auditor fix" to add automatically.`,
				context: missingPath,
				fixable: true
			});
		}
	}
	resolveTaskSectionContext(task, rawConfig) {
		const rootKey = task.configKey && task.configKey !== "paths" && task.configKey !== "core" && task.configKey !== "none" ? task.configKey.split(".")[0] : void 0;
		return {
			rootKey,
			sectionConfig: rootKey ? rawConfig[rootKey] : void 0
		};
	}
	async repairCriticalMinimum(sectionConfig, rawConfig, rootKey, propPath, configuredList, missing, repair) {
		if (repair) {
			await repair(sectionConfig ?? rawConfig, this.projectRoot);
			return;
		}
		if (rootKey && typeof sectionConfig === "object" && sectionConfig !== null) {
			setDeepProperty(sectionConfig, propPath, Array.from(/* @__PURE__ */ new Set([...configuredList, ...missing])));
			const configFilePath = path.resolve(this.projectRoot, AUDIT_CONFIG_FILE);
			if (fsSync.existsSync(configFilePath)) appendMissingSectionsToConfigFile(configFilePath, { [rootKey]: sectionConfig });
		}
	}
	async verifyTaskMinimumProperty(task, propPath, minList, sectionConfig, rawConfig, rootKey, rationale, repair) {
		const configuredVal = resolveConfigPath(sectionConfig, propPath) ?? resolveConfigPath(rawConfig, propPath);
		if (configuredVal === void 0) return;
		const configuredList = Array.isArray(configuredVal) ? configuredVal : [];
		const missing = minList.filter((item) => !configuredList.includes(item));
		if (missing.length === 0) return;
		if (this.isFixActive()) await this.repairCriticalMinimum(sectionConfig, rawConfig, rootKey, propPath, configuredList, missing, repair);
		else this.addViolation({
			ruleId: "audit-config-critical-violation",
			severity: "error",
			file: AUDIT_CONFIG_FILE,
			line: 1,
			message: `Configuration error in ${AUDIT_CONFIG_FILE}: [${task.id}] missing required minimum values for "${propPath}": [${missing.join(", ")}]. Rationale: ${rationale}`,
			context: `${task.id}:${propPath}`
		});
	}
	async verifyTaskCriticalMinimums(task, requiredMinimums, sectionConfig, rawConfig, rootKey, rationale, repair) {
		for (const [propPath, minList] of Object.entries(requiredMinimums)) await this.verifyTaskMinimumProperty(task, propPath, minList, sectionConfig, rawConfig, rootKey, rationale, repair);
	}
	async verifyTaskForbiddenOverrides(task, forbiddenOverrides, sectionConfig, rawConfig, rationale, repair) {
		for (const [propPath, disallowedList] of Object.entries(forbiddenOverrides)) {
			const actualVal = resolveConfigPath(sectionConfig, propPath) ?? resolveConfigPath(rawConfig, propPath);
			if (actualVal !== void 0 && disallowedList.includes(actualVal)) {
				if (this.isFixActive() && repair) await repair(sectionConfig ?? rawConfig, this.projectRoot);
				else this.addViolation({
					ruleId: "audit-config-critical-violation",
					severity: "error",
					file: AUDIT_CONFIG_FILE,
					line: 1,
					message: `Configuration error in ${AUDIT_CONFIG_FILE}: [${task.id}] field "${propPath}" is set to disallowed value "${typeof actualVal === "string" ? actualVal : typeof actualVal === "number" || typeof actualVal === "boolean" ? String(actualVal) : JSON.stringify(actualVal)}". Rationale: ${rationale}`,
					context: `${task.id}:${propPath}`
				});
			}
		}
	}
	async verifyTaskCustomValidation(task, validate, sectionConfig, rawConfig, rationale, repair) {
		const errorMsg = validate(sectionConfig ?? rawConfig, this.projectRoot);
		if (typeof errorMsg === "string" && errorMsg.trim().length > 0) {
			if (this.isFixActive() && repair) await repair(sectionConfig ?? rawConfig, this.projectRoot);
			else this.addViolation({
				ruleId: "audit-config-critical-violation",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message: `Configuration error in ${AUDIT_CONFIG_FILE}: [${task.id}] ${errorMsg}. Rationale: ${rationale}`,
				context: task.id
			});
		}
	}
	async verifyTaskCriticalConfig(task, rawConfig) {
		if (!task.criticalConfig) return;
		const { rationale, requiredMinimums, forbiddenOverrides, validate, repair } = task.criticalConfig;
		const { rootKey, sectionConfig } = this.resolveTaskSectionContext(task, rawConfig);
		if (requiredMinimums) await this.verifyTaskCriticalMinimums(task, requiredMinimums, sectionConfig, rawConfig, rootKey, rationale, repair);
		if (forbiddenOverrides) await this.verifyTaskForbiddenOverrides(task, forbiddenOverrides, sectionConfig, rawConfig, rationale, repair);
		if (validate) await this.verifyTaskCustomValidation(task, validate, sectionConfig, rawConfig, rationale, repair);
	}
	async verifyCriticalConfigurations(config, tasks) {
		const rawConfig = config._rawConfig ?? {};
		for (const task of tasks) await this.verifyTaskCriticalConfig(task, rawConfig);
	}
	handleMissingGitIgnoreFile(gitignorePath, requirements) {
		if (this.isFixActive()) {
			const contentLines = [
				"# Auditor tool caches (Added by @francogp/auditor)",
				...requirements.map((e) => e.pattern),
				""
			];
			fsSync.writeFileSync(gitignorePath, contentLines.join("\n"), "utf8");
			return;
		}
		this.addViolation({
			ruleId: "audit-config-missing-file",
			severity: "error",
			file: ".gitignore",
			line: 1,
			message: "Configuration error: .gitignore does not exist in project root.",
			context: ".gitignore"
		});
	}
	appendMissingGitIgnoreEntries(gitignorePath, missing) {
		appendGitIgnoreEntries(gitignorePath, missing.map((e) => e.pattern));
	}
	async verifyGitIgnore(config) {
		const gitignorePath = path.resolve(this.projectRoot, ".gitignore");
		const applicable = (await collectAllGitIgnoreRequirements(this.projectRoot, config)).filter((req) => req.isApplicable ? req.isApplicable(config) : true).map((req) => resolveGitIgnoreRequirement(req, config));
		if (!fsSync.existsSync(gitignorePath)) {
			this.handleMissingGitIgnoreFile(gitignorePath, applicable);
			return;
		}
		const missing = findMissingGitIgnoreRequirements(this.projectRoot, gitignorePath, applicable);
		if (missing.length === 0) return;
		if (this.isFixActive()) {
			this.appendMissingGitIgnoreEntries(gitignorePath, missing);
			return;
		}
		for (const req of missing) this.addViolation({
			ruleId: "audit-config-missing-gitignore-entry",
			severity: "error",
			file: ".gitignore",
			line: 1,
			message: `Missing required .gitignore entry for ${req.id} (${req.reason}). Expected "${req.pattern}" in .gitignore.`,
			context: req.pattern
		});
	}
	verifyUnacknowledgedDegradations(config) {
		const missing = detectUnacknowledgedDegradations(config, this.projectRoot);
		if (missing.length === 0) return;
		for (const item of missing) this.addViolation({
			ruleId: "audit-config-unacknowledged-degradation",
			severity: "error",
			file: AUDIT_CONFIG_FILE,
			line: 1,
			message: `Configuration error in ${AUDIT_CONFIG_FILE}: Path '${item.rootOrFile}' contains ${item.filesCount} code file(s) with silenced rules under policy '${item.policy}', but no matching entry exists in coverage.acknowledgedDegradations. Resolve the silenced rules in source code or declare the degradation manually.`,
			context: `coverage.acknowledgedDegradations.${item.policy}`
		});
	}
	checkPathExists(relPath, ruleId, description) {
		const normalized = relPath.trim();
		if (!normalized) return true;
		const resolved = path.resolve(this.projectRoot, normalized);
		if (!fsSync.existsSync(resolved)) {
			this.addViolation({
				ruleId,
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				message: `Configuration error in ${AUDIT_CONFIG_FILE}: Referenced ${description} "${normalized}" does not exist on disk.`,
				context: normalized
			});
			return false;
		}
		return true;
	}
	verifyPathRoots(config) {
		const rawPaths = config._rawPaths ?? config.paths;
		if (!rawPaths) return;
		for (const key of PATH_ROOT_KEYS) {
			const val = rawPaths[key];
			if (Array.isArray(val)) {
				for (const item of val) if (typeof item === "string") this.checkPathExists(item, "audit-config-missing-path", `directory in paths.${String(key)}`);
			}
		}
	}
	verifyPersistencePaths(config) {
		const rawPersistence = config._rawConfig?.persistence;
		if (config.paths?.migrationsDir && config.persistence?.engine !== "none") {
			if (config._rawPaths?.migrationsDir) this.checkPathExists(config.paths.migrationsDir, "audit-config-missing-path", "migrations directory");
		}
		if (rawPersistence?.supabaseDir) this.checkPathExists(rawPersistence.supabaseDir, "audit-config-missing-path", "supabase directory");
		if (Array.isArray(rawPersistence?.allowedDatabaseDirs)) for (const d of rawPersistence.allowedDatabaseDirs) this.checkPathExists(d, "audit-config-missing-path", "database directory");
		if (Array.isArray(rawPersistence?.allowedDatabaseFiles)) for (const f of rawPersistence.allowedDatabaseFiles) this.checkPathExists(f, "audit-config-missing-file", "database file");
		if (Array.isArray(rawPersistence?.authorizedSaveFiles)) for (const f of rawPersistence.authorizedSaveFiles) this.checkPathExists(f, "audit-config-missing-file", "authorized save file");
	}
	verifyDomainPaths(config) {
		const rawDomain = config._rawConfig?.domain;
		if (rawDomain?.zLayersFile) this.checkPathExists(rawDomain.zLayersFile, "audit-config-missing-file", "domain z-layers file");
		if (rawDomain?.timezoneHelperModule) this.checkPathExists(rawDomain.timezoneHelperModule, "audit-config-missing-file", "timezone helper module");
		if (rawDomain?.loggerModule) this.checkPathExists(rawDomain.loggerModule, "audit-config-missing-file", "logger module");
		if (Array.isArray(rawDomain?.o1CatalogPatterns)) {
			for (const pattern of rawDomain.o1CatalogPatterns) if (pattern.definingFile) this.checkPathExists(pattern.definingFile, "audit-config-missing-file", `O(1) pattern defining file for '${pattern.name}'`);
		}
	}
	verifyStylesPaths(config) {
		const rawStyles = config._rawConfig?.styles;
		if (config.styles?.zLayersEnabled !== false && rawStyles) {
			if (rawStyles.baseScssFile) this.checkPathExists(rawStyles.baseScssFile, "audit-config-missing-file", "styles base SCSS file");
			if (rawStyles.zLayersScssFile) this.checkPathExists(rawStyles.zLayersScssFile, "audit-config-missing-file", "styles z-layers SCSS file");
			if (rawStyles.zLayersTsFile) this.checkPathExists(rawStyles.zLayersTsFile, "audit-config-missing-file", "styles z-layers TS file");
		}
		if (rawStyles?.buttonGovernance?.buttonsScssFile) this.checkPathExists(rawStyles.buttonGovernance.buttonsScssFile, "audit-config-missing-file", "button governance SCSS file");
		if (Array.isArray(rawStyles?.heavyEffectPaths)) for (const p of rawStyles.heavyEffectPaths) this.checkPathExists(p, "audit-config-missing-path", "heavy effect path");
	}
	verifyDomainAndStylePaths(config) {
		this.verifyDomainPaths(config);
		this.verifyStylesPaths(config);
	}
	verifyUntrackedStyleRoots(config) {
		const exemptGlobs = (config.coverage?.exemptGlobs ?? []).map((entry) => typeof entry === "string" ? entry : entry.glob);
		const styleFiles = collectRepositoryFiles(this.projectRoot, this.projectRoot, exemptGlobs, /* @__PURE__ */ new Set([".scss", ".css"]));
		if (styleFiles.length === 0) return;
		const coveredRoots = [
			...config.paths?.stylesRoots ?? [],
			...config.paths?.srcRoots ?? [],
			...config.paths?.testRoots ?? [],
			...config.paths?.e2eRoots ?? [],
			...config.paths?.demoRoots ?? []
		].map((root) => stripGlobSuffix(normalizePosixPath(root))).filter((root) => root.length > 0);
		const untrackedByDir = /* @__PURE__ */ new Map();
		for (const absOrRel of styleFiles) {
			const relPosix = normalizePosixPath(path.isAbsolute(absOrRel) ? path.relative(this.projectRoot, absOrRel) : absOrRel);
			if (coveredRoots.some((root) => isPathContained(root, relPosix, this.projectRoot))) continue;
			const dirRoot = path.posix.dirname(relPosix);
			if (!untrackedByDir.has(dirRoot)) untrackedByDir.set(dirRoot, relPosix);
		}
		const sortedRoots = [...untrackedByDir.keys()].sort();
		for (const dirRoot of sortedRoots) {
			const sampleFile = untrackedByDir.get(dirRoot);
			this.addViolation({
				ruleId: "audit-config-untracked-style-root",
				severity: "error",
				file: AUDIT_CONFIG_FILE,
				line: 1,
				context: dirRoot,
				message: `Untracked stylesheet root '${dirRoot}' (e.g. '${sampleFile}') is outside paths.stylesRoots and paths.srcRoots. Add '${dirRoot}' to paths.stylesRoots or exclude it via paths.ignoreGlobs / coverage.exemptGlobs.`
			});
		}
	}
	resolveExtensionFiles(resolved) {
		const stat = fsSync.statSync(resolved);
		if (stat.isDirectory()) return fsSync.readdirSync(resolved).filter((f) => (f.endsWith(".ts") || f.endsWith(".js")) && !f.endsWith(".d.ts")).map((f) => path.join(resolved, f));
		if (stat.isFile() && (resolved.endsWith(".ts") || resolved.endsWith(".js"))) return [resolved];
		return [];
	}
	reportInvalidExtension(relTarget, normalized, detail) {
		this.addViolation({
			ruleId: "audit-config-invalid-extension",
			severity: "error",
			file: AUDIT_CONFIG_FILE,
			line: 1,
			message: `Configuration error in ${AUDIT_CONFIG_FILE}: Extension '${relTarget}' ${detail}`,
			context: normalized
		});
	}
	validateConstructorParams(member, sourceFile, relTarget, normalized) {
		if (member.parameters.length > 1) {
			this.reportInvalidExtension(relTarget, normalized, "violates Sub-Auditor Constructor Options Object Mandate (/architecture). Constructors must accept a single typed options object (e.g. 'options: FileScanRootsOptions = {}'). Positional constructor arguments are strictly prohibited.");
			return false;
		}
		if (member.parameters.length === 1) {
			const paramName = member.parameters[0]?.name.getText(sourceFile);
			if (paramName === "roots" || paramName === "projectRoot") {
				this.reportInvalidExtension(relTarget, normalized, "violates Sub-Auditor Constructor Options Object Mandate (/architecture). Constructors must accept a single typed options object (e.g. 'options: FileScanRootsOptions = {}'). Positional constructor arguments are strictly prohibited.");
				return false;
			}
		}
		return true;
	}
	inspectSuperObjectLiteral(arg, sourceFile) {
		let hasPhases = false;
		let hasManualFix = false;
		for (const prop of arg.properties) {
			if (!ts.isPropertyAssignment(prop) && !ts.isShorthandPropertyAssignment(prop)) continue;
			const propName = prop.name.getText(sourceFile);
			if (propName === "remediationPhase" || propName === "ruleRemediationPhases") hasPhases = true;
			else if (propName === "fix") hasManualFix = true;
			else if ((propName === "capabilities" || propName === "ruleCapabilities") && ts.isPropertyAssignment(prop) && ts.isObjectLiteralExpression(prop.initializer)) {
				for (const capProp of prop.initializer.properties) if (capProp.name?.getText(sourceFile) === "fix") hasManualFix = true;
			}
		}
		return {
			hasPhases,
			hasManualFix
		};
	}
	extractSuperCallProperties(bodyNode, sourceFile) {
		let hasPhases = false;
		let hasManualFix = false;
		if (ts.isCallExpression(bodyNode) && bodyNode.expression.kind === ts.SyntaxKind.SuperKeyword) {
			const firstArg = bodyNode.arguments[0];
			if (firstArg && ts.isObjectLiteralExpression(firstArg)) {
				const inspected = this.inspectSuperObjectLiteral(firstArg, sourceFile);
				hasPhases = hasPhases || inspected.hasPhases;
				hasManualFix = hasManualFix || inspected.hasManualFix;
			}
		}
		ts.forEachChild(bodyNode, (child) => {
			const childProps = this.extractSuperCallProperties(child, sourceFile);
			hasPhases = hasPhases || childProps.hasPhases;
			hasManualFix = hasManualFix || childProps.hasManualFix;
		});
		return {
			hasPhases,
			hasManualFix
		};
	}
	validateConstructorSuperCall(member, sourceFile, relTarget, normalized) {
		if (!member.body) return true;
		const { hasPhases, hasManualFix } = this.extractSuperCallProperties(member.body, sourceFile);
		if (hasManualFix) {
			this.reportInvalidExtension(relTarget, normalized, "violates Zero Manual Fix Booleans Mandate (/architecture). Prohibited manual 'fix' declaration detected in constructor options or capabilities. Remove manual fix booleans; fixability is derived dynamically by BaseAuditor from registered 'ruleFixers'.");
			return false;
		}
		if (!hasPhases) {
			this.reportInvalidExtension(relTarget, normalized, "is missing mandatory 'remediationPhase' or 'ruleRemediationPhases' in its constructor options. Every extension must declare its strategic remediation classification. To remediate: add \"remediationPhase: 'contracts'\" (or 'setup' | 'prune' | 'dedup' | 'contracts' | 'behavior' | 'hygiene' | 'polish') inside super({ ... }) in '" + relTarget + "'.");
			return false;
		}
		return true;
	}
	isAuditorClassDeclaration(node, sourceFile) {
		if (!node.heritageClauses) return false;
		for (const clause of node.heritageClauses) if (clause.token === ts.SyntaxKind.ExtendsKeyword) for (const type of clause.types) {
			const typeText = type.expression.getText(sourceFile);
			if (typeText.includes("Auditor") || typeText === "BaseAuditor" || typeText === "FileScanAuditor") return true;
		}
		return false;
	}
	checkExtensionStaticContract(targetFile, relTarget, normalized) {
		const fileContent = tryOrNull(() => fsSync.readFileSync(targetFile, "utf-8"));
		if (!fileContent) return true;
		const sourceFile = new AuditedDocument(targetFile, fileContent).getAst();
		if (!sourceFile) return true;
		const visit = (node) => {
			if (ts.isClassDeclaration(node)) {
				if (!this.isAuditorClassDeclaration(node, sourceFile)) return true;
				for (const member of node.members) {
					if (!ts.isConstructorDeclaration(member)) continue;
					if (!this.validateConstructorParams(member, sourceFile, relTarget, normalized)) return false;
					if (!this.validateConstructorSuperCall(member, sourceFile, relTarget, normalized)) return false;
				}
			}
			let valid = true;
			ts.forEachChild(node, (child) => {
				if (!valid) return;
				if (!visit(child)) valid = false;
			});
			return valid;
		};
		return visit(sourceFile);
	}
	isAuditorConstructor(val) {
		if (typeof val !== "function" || !val.prototype) return false;
		return val.prototype instanceof BaseAuditor || typeof val.prototype.runAudit === "function" || val.name.endsWith("Auditor");
	}
	async verifyExtensionRuntime(targetFile, relTarget, normalized) {
		try {
			const mod = await import(pathToFileURL(targetFile).href);
			for (const val of Object.values(mod)) {
				if (!this.isAuditorConstructor(val)) continue;
				new val({ projectRoot: this.projectRoot });
			}
		} catch (err) {
			const errorMsg = err instanceof Error ? err.message : String(err);
			let hint = "";
			if (errorMsg.includes("requiredPermissions")) hint = " Hint: declare 'requiredPermissions: []' in constructor options.";
			else if (errorMsg.includes("hasLineSuppression")) hint = " Hint: 'hasLineSuppression' was eradicated by Zero-Ignore Mandate; replace it with 'hasPrecedingComment'.";
			this.addViolation({
				ruleId: "audit-config-invalid-extension",
				severity: "error",
				file: relTarget,
				line: 1,
				message: `Extension '${relTarget}' failed compilation or runtime instantiation: ${errorMsg}.${hint} Fix the extension before continuing.`,
				context: normalized
			});
		}
	}
	async verifySingleExtensionFile(targetFile, normalized) {
		const relTarget = normalizePosixPath(path.relative(this.projectRoot, targetFile));
		if (!this.checkExtensionStaticContract(targetFile, relTarget, normalized)) return;
		await this.verifyExtensionRuntime(targetFile, relTarget, normalized);
	}
	async verifyExtensionPaths(config) {
		const rawExtensions = config._rawConfig?.extensions ?? config.extensions;
		if (!Array.isArray(rawExtensions)) return;
		for (const ext of rawExtensions) {
			if (typeof ext !== "string") continue;
			const normalized = ext.trim();
			if (!normalized) continue;
			if (!this.checkPathExists(normalized, "audit-config-invalid-extension", "extension file or directory")) continue;
			const resolved = path.resolve(this.projectRoot, normalized);
			let targetFiles;
			try {
				targetFiles = this.resolveExtensionFiles(resolved);
			} catch (err) {
				this.addViolation({
					ruleId: "audit-config-invalid-extension",
					severity: "error",
					file: AUDIT_CONFIG_FILE,
					line: 1,
					message: `Configuration error in ${AUDIT_CONFIG_FILE}: Failed to inspect extension '${normalized}': ${err instanceof Error ? err.message : String(err)}.`,
					context: normalized
				});
				continue;
			}
			for (const targetFile of targetFiles) await this.verifySingleExtensionFile(targetFile, normalized);
		}
	}
};
async function enforceCriticalConfigurations(projectRoot, tasks) {
	try {
		const auditor = new ValidateAuditConfigAuditor({ projectRoot });
		auditor.setStepLogger(() => {});
		auditor.setProgressLogger(() => {});
		await auditor.fix();
		const config = await loadAuditConfig(projectRoot);
		await auditor.verifyCriticalConfigurations(config, tasks);
		return true;
	} catch {
		return false;
	}
}
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateAuditConfigAuditor());
export { AUDIT_CONFIG_REQUIREMENT, AUDIT_CONFIG_RULES, PATH_ROOT_KEYS, ValidateAuditConfigAuditor, applyFilesystemConstraintsToExpectedTree, buildTaskExpectedConfigTree, buildUnifiedExpectedConfigTree, collectConfigSectionsFromTasks, collectMissingSections, computeMissingConfigDiff, createDefaultAuditConfigContent, deepMergeDefaultsObject, enforceCriticalConfigurations, extractMissingConfigPaths, syncAuditorVersionInConfigFile };
