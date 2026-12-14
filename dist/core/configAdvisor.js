import fsSync from "node:fs";
import path from "node:path";
import { discoverAuditors } from "../cli/auditScanner.js";
import { buildUnifiedExpectedConfigTree } from "../suites/architecture/validate_audit_config.js";
import { validateAuditConfigAst } from "./auditConfigAstValidator.js";
import { isSupabaseExclusivePersistenceKey } from "./auditConfigTypes.js";
import { isExemptionArrayKey, isPathExemptionField, serializeExemptionItem } from "./configPropertySemantics.js";
import { parseAuditConfigTextToRecord } from "./configRatchet.js";
import { safeReadFileSync } from "./safeUtils.js";
// src/core/configAdvisor.ts
/**
* packages/auditor/src/core/configAdvisor.ts
*
* 100% DYNAMIC & AGNOSTIC CONFIGURATION ADVISOR ENGINE (Node.js 26+ Native)
*
* Evaluates target project configuration against canonical defaults and dynamically
* discovered subauditor contracts under the Unidirectional Config Ratchet principle:
*
* 1. 100% Dynamic Auto-Discovery: Discovers all active subauditors and host extensions
*    via `discoverAuditors()`. Whenever new tools or suites are added, the advisor
*    automatically inspects and advises on them with zero hardcoding.
* 2. Unidirectional Hardening: Suggests activating disabled suites, adding missing canonical
*    plugins/elements, lowering excessive complexity ceilings, and raising coverage floors.
* 3. Strictness Preserved: When a project configuration is stricter than canonical defaults
*    (lower ceilings, higher floors, extra enabled suites), it NEVER recommends relaxing them.
* 4. Non-Destructive AST Patch Generation: Generates additive TypeScript diffs for .auditor/audit.config.ts.
*/
function parseAuditConfigFileToRecord(configFilePath) {
	const code = safeReadFileSync(configFilePath);
	if (!code) return null;
	return parseAuditConfigTextToRecord(code);
}
/**
* Heuristically detects whether a numeric property represents a maximum ceiling
* (where lower is stricter, higher is more permissive).
*/
function isNumericCeiling(key, dotPath) {
	const lowerKey = key.toLowerCase();
	const lowerPath = dotPath.toLowerCase();
	if (lowerKey.startsWith("min") || lowerPath.includes(".min")) return false;
	return lowerKey.startsWith("max") || lowerKey.includes("depth") || lowerKey.includes("limit") || lowerKey.includes("lines") || lowerPath.includes("chunk") || lowerPath.includes("cognitive") || lowerPath.includes("cyclomatic") || lowerPath.includes("complexity");
}
/**
* Heuristically detects whether a numeric property represents a minimum floor
* (where higher is stricter, lower is more permissive).
*/
function isNumericFloor(key, dotPath) {
	const lowerKey = key.toLowerCase();
	const lowerPath = dotPath.toLowerCase();
	return lowerKey.startsWith("min") || lowerKey.includes("threshold") || lowerKey.includes("atleast") || lowerKey.includes("floor") || lowerPath.includes("coverage") || lowerPath.includes("similarity.threshold");
}
function handleMissingProperty(subsystem, currentPath, expectedVal, recommendations, projectRoot) {
	if (expectedVal === null || expectedVal === void 0) return;
	if (Array.isArray(expectedVal) && expectedVal.length === 0) return;
	if (typeof expectedVal === "object" && expectedVal !== null && !Array.isArray(expectedVal) && Object.keys(expectedVal).length === 0) return;
	const isPathProperty = subsystem === "paths" || currentPath.startsWith("paths.") || currentPath.includes("Roots") || currentPath.endsWith("Dir") || currentPath.endsWith("Dirs") || currentPath.endsWith("Files");
	let valToRecommend = expectedVal;
	if (isPathProperty && projectRoot) {
		if (typeof expectedVal === "string") {
			if (!fsSync.existsSync(path.resolve(projectRoot, expectedVal))) return;
		} else if (Array.isArray(expectedVal)) {
			const existingItems = expectedVal.filter((p) => typeof p === "string" && fsSync.existsSync(path.resolve(projectRoot, p)));
			if (existingItems.length === 0) return;
			valToRecommend = existingItems;
		}
	}
	recommendations.push({
		path: currentPath,
		subsystem,
		kind: "missing_property",
		currentValue: void 0,
		recommendedValue: valToRecommend,
		rationale: `Property '${currentPath}' is not configured in audit.config.ts. Setting canonical default ensures deterministic suite behavior.`,
		impact: "hygiene"
	});
}
function isOptInStrictBoolean(dotPath) {
	const leaf = dotPath.split(".").pop() ?? dotPath;
	return leaf === "enabled" || leaf === "typeAware" || leaf === "sharedState" || leaf === "nearMiss" || /^(enforce|strict|require|check|verify|include)[A-Z]/.test(leaf) || leaf === "strict";
}
function handleBooleanProperty(subsystem, currentPath, values, recommendations, hardenedSettings) {
	const { expectedVal, localVal } = values;
	if (expectedVal === true && localVal === false) recommendations.push({
		path: currentPath,
		subsystem,
		kind: "relaxed_boolean",
		currentValue: false,
		recommendedValue: true,
		rationale: `Setting '${currentPath}' is disabled. Enabling it satisfies canonical @francogp/auditor active-by-default standards.`,
		impact: "hardening"
	});
	else if (expectedVal === false && localVal === true) {
		if (isOptInStrictBoolean(currentPath)) hardenedSettings.push({
			path: currentPath,
			subsystem,
			currentValue: true,
			defaultValue: false,
			reason: `Setting '${currentPath}' is explicitly enabled by the project (stricter than default). NEVER relax.`
		});
		else recommendations.push({
			path: currentPath,
			subsystem,
			kind: "default_drift",
			currentValue: true,
			recommendedValue: false,
			rationale: `Setting '${currentPath}' is true while canonical recommended default is false. Consider aligning if this is not an intentional override.`,
			impact: "hygiene"
		});
	}
}
function handleArrayProperty(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings) {
	const leaf = currentPath.split(".").pop() ?? currentPath;
	const isPluginArray = currentPath.endsWith("plugins");
	if (subsystem === "paths" || isPathExemptionField(leaf) || currentPath.includes("Roots") || currentPath.endsWith("Dir") || currentPath.endsWith("Dirs") || currentPath.endsWith("extensions") || currentPath.endsWith("Files") || currentPath.endsWith("Globs")) return;
	const localSet = new Set(localVal.map(serializeExemptionItem));
	if (isExemptionArrayKey(leaf)) {
		const removedDefaults = expectedVal.filter((item) => !localSet.has(serializeExemptionItem(item)));
		if (removedDefaults.length > 0) hardenedSettings.push({
			path: currentPath,
			subsystem,
			currentValue: localVal,
			defaultValue: expectedVal,
			reason: `Project removed/narrowed ${removedDefaults.length} default exemption(s) in '${currentPath}'. Stricter than default baseline.`
		});
		return;
	}
	const missingItems = expectedVal.filter((item) => !localSet.has(serializeExemptionItem(item)));
	if (missingItems.length > 0) recommendations.push({
		path: currentPath,
		subsystem,
		kind: isPluginArray ? "missing_plugin" : "missing_elements",
		currentValue: localVal,
		recommendedValue: [...localVal, ...missingItems],
		rationale: isPluginArray ? `Missing ${missingItems.length} canonical plugin(s): [${missingItems.map(serializeExemptionItem).join(", ")}]. Adding them enforces modern Node.js, Vitest, Vue, and Promise standards without altering custom plugins.` : `Missing ${missingItems.length} canonical default element(s) in '${currentPath}': [${missingItems.map(serializeExemptionItem).join(", ")}].`,
		impact: "hardening"
	});
	if (isPluginArray) {
		const expectedKeys = new Set(expectedVal.map(serializeExemptionItem));
		const extraItems = localVal.filter((item) => !expectedKeys.has(serializeExemptionItem(item)));
		if (extraItems.length > 0) {
			const formattedSummary = extraItems.length <= 3 && extraItems.every((i) => typeof i !== "object" || i === null) ? `[${extraItems.map(serializeExemptionItem).join(", ")}]` : `[+${extraItems.length} custom item(s)]`;
			hardenedSettings.push({
				path: currentPath,
				subsystem,
				currentValue: localVal,
				defaultValue: expectedVal,
				reason: `Project configured ${extraItems.length} additional custom item(s): ${formattedSummary}. Stricter than default baseline.`
			});
		}
	}
}
function handleNumericProperty(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings) {
	const pathTokens = currentPath.split(".");
	const propKey = pathTokens[pathTokens.length - 1] ?? currentPath;
	if (isNumericCeiling(propKey, currentPath)) {
		if (localVal > expectedVal) recommendations.push({
			path: currentPath,
			subsystem,
			kind: "relaxed_ceiling",
			currentValue: localVal,
			recommendedValue: expectedVal,
			rationale: `Maximum ceiling '${currentPath}' (${localVal}) is higher than canonical standard (${expectedVal}). Lowering hardens code quality.`,
			impact: "hardening"
		});
		else if (localVal < expectedVal) hardenedSettings.push({
			path: currentPath,
			subsystem,
			currentValue: localVal,
			defaultValue: expectedVal,
			reason: `Maximum ceiling '${currentPath}' (${localVal}) is stricter than canonical default (${expectedVal}). NEVER relax.`
		});
		return;
	}
	if (isNumericFloor(propKey, currentPath)) {
		if (localVal < expectedVal) recommendations.push({
			path: currentPath,
			subsystem,
			kind: "relaxed_floor",
			currentValue: localVal,
			recommendedValue: expectedVal,
			rationale: `Minimum floor '${currentPath}' (${localVal}) is lower than canonical standard (${expectedVal}). Raising increases verification rigor.`,
			impact: "hardening"
		});
		else if (localVal > expectedVal) hardenedSettings.push({
			path: currentPath,
			subsystem,
			currentValue: localVal,
			defaultValue: expectedVal,
			reason: `Minimum floor '${currentPath}' (${localVal}) is stricter than canonical standard (${expectedVal}). NEVER relax.`
		});
	}
}
/**
* Ordered strictness scales (higher numeric rank = stricter).
* Note: Fallow clone sensitivity ranks `semantic` (4) broadest/strictest because it detects
* renamed-variable clones, whereas `strict` (1) only matches exact tokens.
*/
const ORDERED_ENUM_SCALES = [
	{
		error: 3,
		warning: 2,
		suggestion: 1
	},
	{
		error: 3,
		warn: 2,
		off: 1
	},
	{
		all: 6,
		info: 5,
		low: 4,
		medium: 3,
		moderate: 3,
		high: 2,
		critical: 1
	},
	{
		semantic: 4,
		weak: 3,
		mild: 2,
		strict: 1
	}
];
/**
* Compares `localVal` strictness against `expectedVal` across known ordered enum scales.
*
* @param expectedVal Canonical default enum value.
* @param localVal Project-configured enum value.
*/
function compareOrderedEnumStrictness(expectedVal, localVal) {
	if (localVal === expectedVal) return "equal";
	for (const rankMap of ORDERED_ENUM_SCALES) {
		const expRank = rankMap[expectedVal];
		const locRank = rankMap[localVal];
		if (expRank === void 0 || locRank === void 0) continue;
		if (locRank > expRank) return "stricter";
		if (locRank < expRank) return "relaxed";
		return "equal";
	}
	return "unknown";
}
const FREEFORM_STRING_EXACT_KEYS = /* @__PURE__ */ new Set([
	"name",
	"language",
	"chatLanguage",
	"engine",
	"packageManager",
	"runtime",
	"outputPath",
	"version",
	"preset"
]);
function isFreeformProjectString(dotPath) {
	const leaf = dotPath.split(".").pop() ?? dotPath;
	if (FREEFORM_STRING_EXACT_KEYS.has(leaf)) return true;
	if (dotPath.startsWith("paths.")) return true;
	return /(Path|File|Dir|Root|Roots|Url|Glob|Globs|Pattern|Patterns|Command|Commands|Cmd|Container|Slug|Ref|Branch|Tag|Host|Image|Repo|Repository)$/.test(leaf);
}
function handleStringProperty(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings) {
	if (localVal === expectedVal) return;
	const cmp = compareOrderedEnumStrictness(expectedVal, localVal);
	if (cmp === "equal") return;
	if (cmp === "relaxed") {
		recommendations.push({
			path: currentPath,
			subsystem,
			kind: "relaxed_severity",
			currentValue: localVal,
			recommendedValue: expectedVal,
			rationale: `Severity level '${currentPath}' ('${localVal}') is more permissive than canonical default ('${expectedVal}'). Raising to '${expectedVal}' prevents defect accumulation.`,
			impact: "hardening"
		});
		return;
	}
	if (cmp === "stricter") {
		hardenedSettings.push({
			path: currentPath,
			subsystem,
			currentValue: localVal,
			defaultValue: expectedVal,
			reason: `Severity level '${currentPath}' ('${localVal}') is stricter than default ('${expectedVal}'). NEVER relax.`
		});
		return;
	}
	if (expectedVal === "" && localVal.trim().length > 0) return;
	if (isFreeformProjectString(currentPath)) return;
	recommendations.push({
		path: currentPath,
		subsystem,
		kind: "default_drift",
		currentValue: localVal,
		recommendedValue: expectedVal,
		rationale: `Setting '${currentPath}' is '${localVal}' while canonical recommended default is '${expectedVal}'. Consider aligning if this is not an intentional override.`,
		impact: "hygiene"
	});
}
/**
* Fully agnostic, recursive property evaluator. Works across ANY subsystem,
* current or future, inspecting objects, arrays, numbers, booleans, and severities.
*/
function evaluateAgnosticPropertyTree(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings, projectRoot) {
	if (localVal === void 0) {
		handleMissingProperty(subsystem, currentPath, expectedVal, recommendations, projectRoot);
		return;
	}
	if (typeof expectedVal === "boolean" && typeof localVal === "boolean") {
		handleBooleanProperty(subsystem, currentPath, {
			expectedVal,
			localVal
		}, recommendations, hardenedSettings);
		return;
	}
	if (Array.isArray(expectedVal) && Array.isArray(localVal)) {
		handleArrayProperty(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings);
		return;
	}
	if (typeof expectedVal === "number" && typeof localVal === "number") {
		handleNumericProperty(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings);
		return;
	}
	if (typeof expectedVal === "string" && typeof localVal === "string") {
		handleStringProperty(subsystem, currentPath, expectedVal, localVal, recommendations, hardenedSettings);
		return;
	}
	if (typeof expectedVal === "object" && expectedVal !== null && !Array.isArray(expectedVal) && typeof localVal === "object" && localVal !== null && !Array.isArray(localVal)) {
		const expRecord = expectedVal;
		const locRecord = localVal;
		for (const [subKey, subExpected] of Object.entries(expRecord)) {
			if (subExpected === void 0) continue;
			evaluateAgnosticPropertyTree(subsystem, `${currentPath}.${subKey}`, subExpected, locRecord[subKey], recommendations, hardenedSettings, projectRoot);
		}
	}
}
/**
* 100% Dynamic Project Configuration Evaluator.
* Accepts sync tasks when provided, or dynamically loads them via `discoverAuditors`.
*/
async function evaluateProjectConfigAsync(projectRoot = process.cwd(), options = {}) {
	const configFile = path.join(projectRoot, ".auditor", "audit.config.ts");
	return evaluateProjectConfigFromData(projectRoot, configFile, options.rawConfigOverride ?? parseAuditConfigFileToRecord(configFile) ?? {}, options.tasks ?? await discoverAuditors({
		projectRoot,
		withBuild: true,
		speed: "full"
	}).catch(() => []), options);
}
/**
* Synchronous project config evaluator (when tasks are provided or loaded synchronously).
*/
function evaluateProjectConfig(projectRoot = process.cwd(), options = {}) {
	const configFile = path.join(projectRoot, ".auditor", "audit.config.ts");
	return evaluateProjectConfigFromData(projectRoot, configFile, options.rawConfigOverride ?? parseAuditConfigFileToRecord(configFile) ?? {}, options.tasks ?? [], options);
}
function handleMissingSection(sectionKey, sectionExpected, recommendations) {
	if (typeof sectionExpected === "object" && sectionExpected !== null && Object.keys(sectionExpected).length === 0) return;
	recommendations.push({
		path: sectionKey,
		subsystem: sectionKey,
		kind: "missing_section",
		currentValue: void 0,
		recommendedValue: sectionExpected,
		rationale: `Subsystem '${sectionKey}' is discovered from active auditor suites but not declared in audit.config.ts. Configuring defaults enables full architectural governance.`,
		impact: "feature"
	});
}
function evaluateExistingSectionProperties(sectionKey, sectionExpected, sectionRecord, recommendations, hardenedSettings, projectRoot) {
	if (sectionRecord.enabled === false) {
		if (sectionExpected.enabled === true) recommendations.push({
			path: `${sectionKey}.enabled`,
			subsystem: sectionKey,
			kind: "relaxed_boolean",
			currentValue: false,
			recommendedValue: true,
			rationale: `Subsystem '${sectionKey}' is currently disabled. Activating it enables architectural analysis.`,
			impact: "hardening"
		});
		return;
	}
	const engine = sectionKey === "persistence" && typeof sectionRecord.engine === "string" ? sectionRecord.engine : void 0;
	for (const [key, expectedVal] of Object.entries(sectionExpected)) {
		if (expectedVal === void 0) continue;
		if (sectionKey === "persistence" && isSupabaseExclusivePersistenceKey(key, engine)) continue;
		if (key === "enabled" && sectionRecord[key] === void 0) continue;
		evaluateAgnosticPropertyTree(sectionKey, `${sectionKey}.${key}`, expectedVal, sectionRecord[key], recommendations, hardenedSettings, projectRoot);
	}
}
function evaluateProjectConfigFromData(projectRoot, configFile, rawLocalConfig, tasks, options) {
	const unifiedExpectedTree = buildUnifiedExpectedConfigTree(tasks);
	const recommendations = [];
	const hardenedSettings = [];
	let totalChecked = 0;
	for (const [sectionKey, sectionExpected] of Object.entries(unifiedExpectedTree)) {
		if (options.targetSubsystem && options.targetSubsystem !== sectionKey) continue;
		totalChecked++;
		const localSection = rawLocalConfig[sectionKey];
		if (localSection === void 0) {
			handleMissingSection(sectionKey, sectionExpected, recommendations);
			continue;
		}
		if (typeof localSection === "object" && localSection !== null && !Array.isArray(localSection)) evaluateExistingSectionProperties(sectionKey, sectionExpected, localSection, recommendations, hardenedSettings, projectRoot);
	}
	const optimalCount = Math.max(0, totalChecked - recommendations.length - hardenedSettings.length);
	const astViolations = fsSync.existsSync(configFile) ? validateAuditConfigAst(safeReadFileSync(configFile) ?? "", ".auditor/audit.config.ts") : [];
	return {
		projectRoot,
		configFile,
		totalChecked,
		optimalCount,
		hardenedCount: hardenedSettings.length,
		recommendationsCount: recommendations.length,
		recommendations,
		hardenedSettings,
		astViolations
	};
}
export { buildUnifiedExpectedConfigTree, evaluateAgnosticPropertyTree, evaluateProjectConfig, evaluateProjectConfigAsync, isNumericCeiling, isNumericFloor, parseAuditConfigFileToRecord };
