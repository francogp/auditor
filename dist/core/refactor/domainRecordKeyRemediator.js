import fsSync from "node:fs";
import path from "node:path";
import ts from "typescript";
import { createUnifiedAstSourceFile } from "../astScriptExtractor.js";
import { getPackageJson } from "../packageJson.js";
import { toPosixRelative } from "../safePath.js";
// src/core/refactor/domainRecordKeyRemediator.ts
/**
* src/core/refactor/domainRecordKeyRemediator.ts
*
* CANONICAL DOMAIN RECORD KEY REMEDIATOR (Node.js 26+ Native)
* Provides standalone AST discovery and deterministic remediation for prohibited open Record<string, T>
* contracts, transforming them to nominal domain keys or DisplayText primitives.
*/
const AUDIT_CONTRACT_REL_PATH = "src/core/auditContract.ts";
/**
* Resolves the import specifier for DisplayText: relative path inside @francogp/auditor,
* null for auditContract.ts itself, and '@francogp/auditor' for consumer projects.
*/
function resolveDisplayTextImportSpecifier(filePath, projectRoot) {
	if (!projectRoot) return "@francogp/auditor";
	if (getPackageJson(projectRoot)?.name !== "@francogp/auditor") return "@francogp/auditor";
	const relFile = toPosixRelative(projectRoot, filePath);
	if (relFile === AUDIT_CONTRACT_REL_PATH) return null;
	const fromDir = path.posix.dirname(relFile);
	const relImport = path.posix.relative(fromDir, AUDIT_CONTRACT_REL_PATH);
	return relImport.startsWith(".") ? relImport : `./${relImport}`;
}
/**
* Builds the canonical import statement for DisplayText, or null when no import is needed.
*/
function buildDisplayTextImportStatement(filePath, projectRoot) {
	const specifier = resolveDisplayTextImportSpecifier(filePath, projectRoot);
	if (!specifier) return null;
	return `import type { DisplayText } from '${specifier}';`;
}
/**
* Discovers Record<string, T> and Record<PropertyKey, T> declarations via TypeScript AST.
*/
function discoverRecordKeyFindings(filePath, sourceText, preParsedSourceFile) {
	const sourceFile = preParsedSourceFile ?? createUnifiedAstSourceFile(filePath, sourceText).sourceFile;
	const findings = [];
	function visitRecord(node) {
		if (ts.isTypeReferenceNode(node)) {
			if (node.typeName.getText(sourceFile) === "Record") {
				const typeArgs = node.typeArguments;
				if (typeArgs && typeArgs.length >= 2) {
					const firstArg = typeArgs[0];
					const secondArg = typeArgs[1];
					const firstArgText = firstArg.getText(sourceFile);
					const secondArgKind = secondArg.kind;
					if ((firstArg.kind === ts.SyntaxKind.StringKeyword || firstArgText === "PropertyKey") && secondArgKind !== ts.SyntaxKind.UnknownKeyword && secondArgKind !== ts.SyntaxKind.AnyKeyword) {
						const startPos = node.getStart(sourceFile);
						const line = ts.getLineAndCharacterOfPosition(sourceFile, startPos).line + 1;
						const originalSnippet = node.getText(sourceFile);
						const suggestedReplacement = `Record<DisplayText, ${secondArg.getText(sourceFile)}>`;
						findings.push({
							filePath,
							line,
							originalSnippet,
							suggestedReplacement
						});
					}
				}
			}
		}
		ts.forEachChild(node, visitRecord);
	}
	visitRecord(sourceFile);
	return findings;
}
/**
* Safely injects an import statement into source code, handling Vue SFC, shebangs, and TS files.
*/
function injectImportStatement(content, importToAdd, isVue) {
	if (content.includes(importToAdd)) return content;
	const importedSymbol = importToAdd.match(/\{\s*(?:type\s+)?([A-Za-z0-9_$]+)\s*\}/)?.[1];
	if (importedSymbol && new RegExp(`\\bimport\\b[\\s\\S]*?\\b${importedSymbol}\\b[\\s\\S]*?\\bfrom\\b`).test(content)) return content;
	if (isVue) {
		const scriptMatch = content.match(/<script\b[^>]*>/);
		if (scriptMatch && scriptMatch.index !== void 0) {
			const insertPos = scriptMatch.index + scriptMatch[0].length;
			return content.slice(0, insertPos) + `\n${importToAdd}` + content.slice(insertPos);
		}
		return content;
	}
	if (content.startsWith("#!")) {
		const newlineIdx = content.indexOf("\n");
		return `${content.slice(0, newlineIdx + 1)}${importToAdd}\n${content.slice(newlineIdx + 1)}`;
	}
	return `${importToAdd}\n${content}`;
}
/**
* Remediates Record<string, T> occurrences in a target contract file.
*/
function remediateRecordKeysInFile(fullPath, projectRoot) {
	if (!fsSync.existsSync(fullPath)) return {
		changed: false,
		replacementCount: 0
	};
	const content = fsSync.readFileSync(fullPath, "utf-8");
	const findings = discoverRecordKeyFindings(fullPath, content);
	if (findings.length === 0) return {
		changed: false,
		replacementCount: 0
	};
	let currentContent = content;
	let count = 0;
	for (const f of findings) if (currentContent.includes(f.originalSnippet)) {
		currentContent = currentContent.replace(f.originalSnippet, f.suggestedReplacement);
		count++;
	}
	const isVue = fullPath.endsWith(".vue");
	const isDts = fullPath.endsWith(".d.ts");
	if (count > 0 && !isDts) {
		const importToAdd = buildDisplayTextImportStatement(fullPath, projectRoot);
		if (importToAdd) currentContent = injectImportStatement(currentContent, importToAdd, isVue);
	}
	if (currentContent !== content) {
		fsSync.writeFileSync(fullPath, currentContent, "utf-8");
		return {
			changed: true,
			replacementCount: count
		};
	}
	return {
		changed: false,
		replacementCount: 0
	};
}
export { buildDisplayTextImportStatement, discoverRecordKeyFindings, injectImportStatement, remediateRecordKeysInFile, resolveDisplayTextImportSpecifier };
