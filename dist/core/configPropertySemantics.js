import { createDomainSet } from "./domainCollections.js";
// src/core/configPropertySemantics.ts
/**
* src/core/configPropertySemantics.ts
*
* Single Source of Truth (SSoT) for classifying audit.config.ts property keys
* across configuration validation, config advising, and config ratcheting.
* Pure, O(1) per-key classification with zero filesystem or CLI dependencies.
*/
const EXEMPTION_ARRAY_KEY_PATTERN = /^(?:exempt|ignore|allowed|allowList|allows|disabled|safe|acknowledged)|(?:Exemptions|ExemptTokens|Whitelist|AllowList)$/;
const PATH_SUFFIX_PATTERN = /(?:Roots|Paths|Files|Globs|Patterns|Dirs)$/;
const EXPLICIT_PATH_EXEMPTION_FIELDS = createDomainSet([
	"dataRoots",
	"demoRoots",
	"cliRoots",
	"languageExemptions"
]);
/**
* Returns true if the property key represents an exemption, exclusion, or allowlist array.
*/
function isExemptionArrayKey(key) {
	return EXEMPTION_ARRAY_KEY_PATTERN.test(key);
}
/**
* Returns true if the property key represents a spatial path or glob exemption field
* evaluated via path/glob containment rather than discrete string equality.
*/
function isPathExemptionField(key) {
	if (EXPLICIT_PATH_EXEMPTION_FIELDS.has(key)) return true;
	return isExemptionArrayKey(key) && PATH_SUFFIX_PATTERN.test(key);
}
/**
* Returns true if the property key is protected against unauthorized additions
* by the Unidirectional Config Ratchet.
*
* Invariant: isRatchetedExemptionField(k) === (isPathExemptionField(k) || isExemptionArrayKey(k)).
*/
function isRatchetedExemptionField(key) {
	return isPathExemptionField(key) || isExemptionArrayKey(key);
}
function sortObjectKeys(value) {
	if (Array.isArray(value)) return value.map(sortObjectKeys);
	if (typeof value === "object" && value !== null) {
		const sorted = {};
		for (const key of Object.keys(value).sort()) sorted[key] = sortObjectKeys(Reflect.get(value, key));
		return sorted;
	}
	return value;
}
/**
* Deterministically serializes an exemption array item (string, primitive, or object)
* for set comparison without `[object Object]` collisions or key-order sensitivity.
*/
function serializeExemptionItem(item) {
	if (typeof item === "string") return item;
	if (typeof item === "object" && item !== null) return JSON.stringify(sortObjectKeys(item)) ?? "";
	if (typeof item === "number" || typeof item === "boolean" || typeof item === "bigint" || item === null || item === void 0) return String(item);
	return "";
}
export { isExemptionArrayKey, isPathExemptionField, isRatchetedExemptionField, serializeExemptionItem };
