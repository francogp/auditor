import fsSync from "node:fs";
import { Node, Project, SyntaxKind } from "ts-morph";
import { deduplicateArrayLiteralElements, deduplicateObjectLiteralProperties, findTargetAuditConfigObject, getNormalizedPropName, syncArrayElementsWithTsMorph, syncMissingPropsWithTsMorph, valueToTsMorphInitializer } from "./auditConfigAstMutation.js";
import { appendMissingSectionsToJsonFile, deepMergeMissingJson } from "./auditConfigJson.js";
// src/core/auditConfigAst.ts
/**
* src/core/auditConfigAst.ts
* AST parsing and configuration rewrite utilities for .auditor/audit.config.ts and .json.
*/
function mutateAuditConfigFileAst(configFilePath, mutator) {
	try {
		const sourceFile = new Project({
			skipAddingFilesFromTsConfig: true,
			skipFileDependencyResolution: true,
			compilerOptions: { allowJs: true }
		}).addSourceFileAtPath(configFilePath);
		const targetObj = findTargetAuditConfigObject(sourceFile);
		if (!targetObj || !mutator(targetObj, sourceFile)) return false;
		sourceFile.formatText({ indentSize: 2 });
		sourceFile.saveSync();
		return true;
	} catch {
		return false;
	}
}
function syncAuditorVersionInTsFile(configFilePath, version) {
	return mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const existingProp = targetObj.getProperty("auditorVersion");
		if (existingProp && existingProp.isKind(SyntaxKind.PropertyAssignment)) {
			if (existingProp.getInitializer()?.getText().replace(/^['"]|['"]$/g, "") === version) return false;
			existingProp.setInitializer(`'${version}'`);
			return true;
		}
		const nameProp = targetObj.getProperty("name");
		const idx = nameProp && nameProp.isKind(SyntaxKind.PropertyAssignment) ? nameProp.getChildIndex() + 1 : 0;
		targetObj.insertPropertyAssignment(idx, {
			name: "auditorVersion",
			initializer: `'${version}'`
		});
		return true;
	});
}
function appendMissingSectionsToConfigFile(configFilePath, sectionsToInsert) {
	if (configFilePath.endsWith(".json")) {
		appendMissingSectionsToJsonFile(configFilePath, sectionsToInsert);
		return;
	}
	mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const dedupMutated = deduplicateObjectLiteralProperties(targetObj);
		const syncMutated = syncMissingPropsWithTsMorph(targetObj, sectionsToInsert);
		return dedupMutated || syncMutated;
	});
}
function mutateJsonConfigFile(configFilePath, mutator) {
	try {
		const text = fsSync.readFileSync(configFilePath, "utf8");
		const json = JSON.parse(text);
		const modified = mutator(json);
		if (modified) fsSync.writeFileSync(configFilePath, JSON.stringify(json, null, 2) + "\n", "utf8");
		return modified;
	} catch {
		return false;
	}
}
function migrateLegacyEslintSectionAst(configFilePath) {
	if (!fsSync.existsSync(configFilePath)) return false;
	if (configFilePath.endsWith(".json")) return mutateJsonConfigFile(configFilePath, (json) => {
		if (!("eslint" in json)) return false;
		json.oxlint = json.eslint;
		delete json.eslint;
		if (!("vitePlusConfig" in json)) json.vitePlusConfig = { enabled: true };
		return true;
	});
	return mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const eslintProp = targetObj.getProperty("eslint");
		if (!eslintProp) return false;
		if (Node.isPropertyAssignment(eslintProp)) eslintProp.getNameNode().replaceWithText("oxlint");
		if (!targetObj.getProperty("vitePlusConfig")) targetObj.addPropertyAssignment({
			name: "vitePlusConfig",
			initializer: "{ enabled: true }"
		});
		return true;
	});
}
function ensureVitePlusLintTypeCheck(vpcProp, isExplicitlyDisabled) {
	if (!Node.isPropertyAssignment(vpcProp)) return;
	const vpcInit = vpcProp.getInitializer();
	if (!Node.isObjectLiteralExpression(vpcInit)) return;
	const lintProp = vpcInit.getProperty("lint");
	if (!lintProp) {
		vpcInit.addPropertyAssignment({
			name: "lint",
			initializer: `{ typeCheck: ${!isExplicitlyDisabled} }`
		});
		return;
	}
	if (!Node.isPropertyAssignment(lintProp)) return;
	const lintInit = lintProp.getInitializer();
	if (!Node.isObjectLiteralExpression(lintInit)) return;
	const tcProp = lintInit.getProperty("typeCheck");
	if (!tcProp) {
		lintInit.addPropertyAssignment({
			name: "typeCheck",
			initializer: `${!isExplicitlyDisabled}`
		});
		return;
	}
	if (Node.isPropertyAssignment(tcProp)) tcProp.setInitializer(`${!isExplicitlyDisabled}`);
}
function migrateLegacyTypeCheckSectionAst(configFilePath) {
	if (!fsSync.existsSync(configFilePath)) return false;
	if (configFilePath.endsWith(".json")) return mutateJsonConfigFile(configFilePath, (json) => {
		const legacyKey = "typeCheck" in json ? "typeCheck" : "validate_type_check" in json ? "validate_type_check" : null;
		if (!legacyKey) return false;
		const isExplicitlyDisabled = json[legacyKey]?.enabled === false;
		delete json[legacyKey];
		if (!("vitePlusConfig" in json)) json.vitePlusConfig = { enabled: true };
		const vpc = json.vitePlusConfig;
		if (!vpc.lint || typeof vpc.lint !== "object") vpc.lint = {};
		const lint = vpc.lint;
		lint.typeCheck = !isExplicitlyDisabled;
		return true;
	});
	return mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const legacyProp = targetObj.getProperty("typeCheck") ?? targetObj.getProperty("validate_type_check");
		if (!legacyProp) return false;
		let isExplicitlyDisabled = false;
		if (Node.isPropertyAssignment(legacyProp)) {
			const init = legacyProp.getInitializer();
			if (Node.isObjectLiteralExpression(init)) {
				const enabledProp = init.getProperty("enabled");
				if (Node.isPropertyAssignment(enabledProp)) isExplicitlyDisabled = enabledProp.getInitializer()?.getText() === "false";
			}
		}
		legacyProp.remove();
		const vpcProp = targetObj.getProperty("vitePlusConfig");
		if (!vpcProp) {
			targetObj.addPropertyAssignment({
				name: "vitePlusConfig",
				initializer: `{ enabled: true, lint: { typeCheck: ${!isExplicitlyDisabled} } }`
			});
			return true;
		}
		ensureVitePlusLintTypeCheck(vpcProp, isExplicitlyDisabled);
		return true;
	});
}
function resolveNestedObjectLiteral(targetObj, ancestorParts) {
	let currentObj = targetObj;
	for (const part of ancestorParts) {
		if (!currentObj) return null;
		const prop = currentObj.getProperty(part);
		if (!prop || !Node.isPropertyAssignment(prop)) return null;
		currentObj = prop.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression) ?? null;
	}
	return currentObj;
}
function findTargetPropertyByPath(targetObj, dotPath) {
	const parts = dotPath.split(".");
	const parentObj = resolveNestedObjectLiteral(targetObj, parts.slice(0, -1));
	if (!parentObj) return null;
	const lastKey = parts.at(-1);
	return parentObj.getProperty(lastKey) ?? null;
}
function removeAuditConfigPropertyAst(configFilePath, propertyPath) {
	if (!fsSync.existsSync(configFilePath)) return false;
	if (configFilePath.endsWith(".json")) return mutateJsonConfigFile(configFilePath, (json) => {
		const parts = propertyPath.split(".");
		let cur = json;
		for (let i = 0; i < parts.length - 1; i++) {
			const sub = cur[parts[i]];
			if (typeof sub === "object" && sub !== null) cur = sub;
			else return false;
		}
		const lastKey = parts.at(-1);
		if (lastKey in cur) {
			delete cur[lastKey];
			return true;
		}
		return false;
	});
	return mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const targetProp = findTargetPropertyByPath(targetObj, propertyPath);
		if (targetProp && "remove" in targetProp && typeof targetProp.remove === "function") {
			targetProp.remove();
			return true;
		}
		return false;
	});
}
function injectMissingEnabledAst(configFilePath, subsystemKey) {
	if (!fsSync.existsSync(configFilePath)) return false;
	return mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const prop = targetObj.getProperty(subsystemKey);
		if (!prop || !Node.isPropertyAssignment(prop)) return false;
		const subObj = prop.getInitializerIfKind(SyntaxKind.ObjectLiteralExpression);
		if (!subObj) return false;
		if (!subObj.getProperty("enabled")) {
			subObj.insertPropertyAssignment(0, {
				name: "enabled",
				initializer: "true"
			});
			return true;
		}
		return false;
	});
}
function deduplicateArrayElementsInFileAst(configFilePath, arrayPropertyPath) {
	if (!fsSync.existsSync(configFilePath)) return false;
	return mutateAuditConfigFileAst(configFilePath, (targetObj) => {
		const targetProp = findTargetPropertyByPath(targetObj, arrayPropertyPath);
		if (!targetProp || !Node.isPropertyAssignment(targetProp)) return false;
		const arr = targetProp.getInitializerIfKind(SyntaxKind.ArrayLiteralExpression);
		return arr ? deduplicateArrayLiteralElements(arr) : false;
	});
}
export { appendMissingSectionsToConfigFile, appendMissingSectionsToJsonFile, deduplicateArrayElementsInFileAst, deduplicateArrayLiteralElements, deduplicateObjectLiteralProperties, deepMergeMissingJson, findTargetAuditConfigObject, getNormalizedPropName, injectMissingEnabledAst, migrateLegacyEslintSectionAst, migrateLegacyTypeCheckSectionAst, mutateAuditConfigFileAst, removeAuditConfigPropertyAst, syncArrayElementsWithTsMorph, syncAuditorVersionInTsFile, syncMissingPropsWithTsMorph, valueToTsMorphInitializer };
