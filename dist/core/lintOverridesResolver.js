import { CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES, CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES, CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES, CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES, CANONICAL_DYNAMIC_TOOLING_OVERRIDE_RULES } from "./auditConfigDefaults.js";
import { isPathExempt, normalizePosixPath } from "./reportUtils.js";
import { stripGlobSuffix } from "./safePath.js";
// src/core/lintOverridesResolver.ts
function toCanonicalLintRuleName(ruleName) {
	if (ruleName === "@typescript-eslint/no-unused-vars") return "no-unused-vars";
	if (ruleName.startsWith("@typescript-eslint/")) return `typescript/${ruleName.slice(19)}`;
	return ruleName;
}
function candidateRootsToExemptGlobs(roots) {
	const globs = [];
	for (const root of roots) {
		const cleanRoot = stripGlobSuffix(normalizePosixPath(root));
		if (cleanRoot && cleanRoot !== ".") globs.push(`**/${cleanRoot}/**`);
	}
	return Array.from(new Set(globs));
}
function resolveDynamicTestExemptGlobs(auditConfig) {
	const paths = auditConfig.paths;
	if (!paths) return [];
	return candidateRootsToExemptGlobs([
		...paths.testRoots ?? [],
		...paths.e2eRoots ?? [],
		...paths.integrationRoots ?? []
	]);
}
function resolveDynamicScriptExemptGlobs(auditConfig) {
	const paths = auditConfig.paths;
	if (!paths) return [];
	return candidateRootsToExemptGlobs([...paths.scriptsRoots ?? [], ...paths.cliRoots ?? []]);
}
function resolveDynamicDemoExemptGlobs(auditConfig) {
	const paths = auditConfig.paths;
	if (!paths) return [];
	return candidateRootsToExemptGlobs([...paths.demoRoots ?? []]);
}
function mergeDynamicOverride(effective, globs, canonicalRules, discriminatorRule) {
	if (globs.length === 0) return;
	const existingIndex = effective.findIndex((ov) => Boolean(ov.rules && discriminatorRule in ov.rules && (discriminatorRule === "vitest/prefer-to-be-truthy" || ov.files.some((f) => globs.includes(f)))));
	const existing = existingIndex >= 0 ? effective[existingIndex] : void 0;
	if (existing) effective[existingIndex] = {
		...existing,
		files: Array.from(/* @__PURE__ */ new Set([...existing.files, ...globs])),
		rules: {
			...canonicalRules,
			...existing.rules
		}
	};
	else effective.push({
		files: globs,
		rules: { ...canonicalRules }
	});
}
function resolveEffectiveLintOverrides(auditConfig, hasGsap = false) {
	const effective = (auditConfig.vitePlusConfig?.lint?.overrides ?? []).map((ov) => {
		if (!ov.rules) return { files: ov.files };
		const canonicalRules = {};
		for (const [k, v] of Object.entries(ov.rules)) canonicalRules[toCanonicalLintRuleName(k)] = v;
		return {
			files: ov.files,
			rules: canonicalRules
		};
	});
	const testOverrideRules = hasGsap ? {
		...CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES,
		...CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES
	} : CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES;
	mergeDynamicOverride(effective, resolveDynamicTestExemptGlobs(auditConfig), testOverrideRules, "vitest/prefer-to-be-truthy");
	mergeDynamicOverride(effective, resolveDynamicScriptExemptGlobs(auditConfig), CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES, "no-console");
	const demoOverrideRules = hasGsap ? {
		...CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES,
		...CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES
	} : CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES;
	mergeDynamicOverride(effective, resolveDynamicDemoExemptGlobs(auditConfig), demoOverrideRules, "no-console");
	const toolingFiles = auditConfig.paths?.toolingFiles ?? [];
	if (toolingFiles.length > 0) mergeDynamicOverride(effective, toolingFiles, CANONICAL_DYNAMIC_TOOLING_OVERRIDE_RULES, "typescript/no-floating-promises");
	const loggerFiles = auditConfig.paths?.loggerFiles ?? [];
	if (loggerFiles.length > 0) mergeDynamicOverride(effective, loggerFiles, { "no-console": "off" }, "no-console");
	const integrationGlobs = candidateRootsToExemptGlobs(auditConfig.paths?.integrationRoots ?? []);
	if (integrationGlobs.length > 0) {
		const existingIntegrationIdx = effective.findIndex((ov) => ov.rules && ov.rules["@francogp/domain-type/no-tautological-integration-mocks"] === "error" && ov.files.some((f) => integrationGlobs.includes(f)));
		const existingIntegration = existingIntegrationIdx >= 0 ? effective[existingIntegrationIdx] : void 0;
		if (existingIntegration) effective[existingIntegrationIdx] = {
			...existingIntegration,
			files: Array.from(/* @__PURE__ */ new Set([...existingIntegration.files, ...integrationGlobs])),
			rules: {
				...existingIntegration.rules,
				"@francogp/domain-type/no-tautological-integration-mocks": "error"
			}
		};
		else effective.push({
			files: integrationGlobs,
			rules: { "@francogp/domain-type/no-tautological-integration-mocks": "error" }
		});
	}
	return effective;
}
/**
* Evaluates resolved lint overrides in order (last-wins) to check whether `ruleId` is off for `relPath`.
*/
function isLintRuleDisabledForFile(relPath, ruleId, overrides) {
	const canonicalRuleId = toCanonicalLintRuleName(ruleId);
	let resolvedValue;
	for (const ov of overrides) {
		if (!ov.rules || !(canonicalRuleId in ov.rules)) continue;
		if (isPathExempt(relPath, ov.files)) resolvedValue = ov.rules[canonicalRuleId];
	}
	if (resolvedValue === "off") return true;
	if (Array.isArray(resolvedValue) && resolvedValue[0] === "off") return true;
	return false;
}
export { isLintRuleDisabledForFile, resolveDynamicTestExemptGlobs, resolveEffectiveLintOverrides, toCanonicalLintRuleName };
