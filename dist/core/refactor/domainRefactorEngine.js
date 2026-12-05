import fsSync from "node:fs";
import path from "node:path";
import ts from "typescript";
import { OxlintAuditor } from "../../suites/architecture/validate_oxlint.js";
import { createUnifiedAstSourceFile } from "../astScriptExtractor.js";
import { isLintRuleDisabledForFile, resolveEffectiveLintOverrides } from "../lintOverridesResolver.js";
import { toPosixRelative } from "../safePath.js";
import { BaseRefactorEngine, assertValidRefactorEngineOptions } from "./baseRefactorEngine.js";
import { buildDisplayTextImportStatement, discoverRecordKeyFindings, injectImportStatement } from "./domainRecordKeyRemediator.js";
import { isCommentLine, isSameFilePath } from "./refactorFileScanner.js";
// src/core/refactor/domainRefactorEngine.ts
/**
* src/core/refactor/domainRefactorEngine.ts
*
* DOMAIN TYPE & BRANDED ID GOVERNANCE REFACTORING ENGINE (Node.js 26+ Native)
* Provides deterministic discovery, Dirac micro-context extraction,
* and automated plan-based remediation for naked strings, unfrozen catalogs, and unbranded IDs.
*/
const UNFROZEN_ARRAY_REGEX = /^(\s*export\s+const\s+([A-Z0-9_]+)\s*=\s*\[[^\]]+\])\s*;/m;
const UNFROZEN_OBJECT_REGEX = /^(\s*export\s+const\s+([A-Z0-9_]+)\s*=\s*\{[^}]+\})\s*;/m;
const COMPOUND_DOMAIN_PARAM_REGEX = /^[a-z0-9_$]+(?:Id|Type|Status|Category|Mode|Kind)$/;
const UNBRANDED_ID_REGEX = /^\s*export\s+type\s+([A-Za-z0-9_$]+Id)\s*=\s*string\s*;/m;
const TS_BUILTIN_UTILITY_TYPES = /* @__PURE__ */ new Set([
	"ReturnType",
	"InstanceType",
	"ThisParameterType",
	"OmitThisParameter",
	"ConstructorParameters",
	"Parameters",
	"Partial",
	"Required",
	"Readonly",
	"Record",
	"Pick",
	"Omit",
	"Exclude",
	"Extract",
	"NonNullable",
	"Awaited",
	"NoInfer",
	"Uppercase",
	"Lowercase",
	"Capitalize",
	"Uncapitalize"
]);
var DomainRefactorEngine = class DomainRefactorEngine extends BaseRefactorEngine {
	toolId = "auditor-domain";
	configSectionKey = "domain";
	cachedInfraIdWhitelist = null;
	cachedEffectiveOverrides = null;
	constructor(options = {}) {
		const opts = assertValidRefactorEngineOptions(options);
		const auditor = opts.auditor ?? new OxlintAuditor({ projectRoot: opts.projectRoot });
		super(auditor);
	}
	resolveDisabledDomainRules(filePath) {
		this.cachedEffectiveOverrides ??= resolveEffectiveLintOverrides(this.config);
		const relPath = toPosixRelative(this.projectRoot, filePath);
		const disabled = /* @__PURE__ */ new Set();
		const recordOff = isLintRuleDisabledForFile(relPath, "@francogp/domain-type/no-record-string-key", this.cachedEffectiveOverrides);
		const arrayOff = isLintRuleDisabledForFile(relPath, "@francogp/domain-type/no-broad-string-array", this.cachedEffectiveOverrides);
		const unbrandedOff = isLintRuleDisabledForFile(relPath, "@francogp/domain-type/no-unbranded-id", this.cachedEffectiveOverrides);
		if (recordOff) disabled.add("record-string-key");
		if (arrayOff) disabled.add("unfrozen-catalog");
		if (unbrandedOff) disabled.add("unbranded-id");
		if (recordOff && arrayOff && unbrandedOff) disabled.add("naked-string-parameter");
		return disabled;
	}
	discoverInFile(filePath) {
		this.cachedInfraIdWhitelist ??= new Set(this.config.domain?.infraIdWhitelist ?? []);
		return DomainRefactorEngine.discoverInFile(filePath, {
			infraIdWhitelist: this.cachedInfraIdWhitelist,
			disabledDomainRules: this.resolveDisabledDomainRules(filePath)
		});
	}
	createPlan(domainPlanId, domainFindings) {
		const targetFiles = Array.from(new Set(domainFindings.map((f) => f.file)));
		return DomainRefactorEngine.buildDomainHygienePlan(domainPlanId, targetFiles, domainFindings, this.projectRoot);
	}
	applyPlan(projectRoot, plan) {
		DomainRefactorEngine.applyPlan(projectRoot, plan);
		return { modifiedFiles: plan.targetFiles };
	}
	/**
	* Scans a file to discover domain type hygiene and branded ID opportunities.
	*/
	static discoverInFile(filePath, options = {}) {
		if (!fsSync.existsSync(filePath)) return [];
		const findings = [];
		const infraIdWhitelist = options.infraIdWhitelist;
		const disabledRules = options.disabledDomainRules;
		const sourceText = fsSync.readFileSync(filePath, "utf-8");
		const { sourceFile, textToParse } = createUnifiedAstSourceFile(filePath, sourceText);
		const lines = textToParse.split("\n");
		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			if (isCommentLine(line)) continue;
			const actualLine = i + 1;
			if (!disabledRules?.has("unbranded-id")) {
				const unbrandedMatch = UNBRANDED_ID_REGEX.exec(line);
				if (unbrandedMatch) {
					const typeName = unbrandedMatch[1];
					if (typeName && !line.includes("Brand<")) {
						const originalSnippet = unbrandedMatch[0].trim();
						findings.push({
							file: filePath,
							line: actualLine,
							kind: "unbranded-id",
							identifier: typeName,
							originalSnippet,
							suggestedReplacement: `export type ${typeName} = Brand<string, '${typeName}'>;`,
							explanation: `Type alias "${typeName}" is a raw string alias. Use nominal branding (Brand<string, '${typeName}'>) to prevent accidental duck-typing.`
						});
						continue;
					}
				}
			}
			if (!disabledRules?.has("unfrozen-catalog") && line.includes("export const ") && !line.includes("as const") && !line.includes("satisfies")) {
				const arrayMatch = UNFROZEN_ARRAY_REGEX.exec(line);
				if (arrayMatch && arrayMatch[1] && arrayMatch[2]) {
					const originalSnippet = arrayMatch[0].trim();
					const identifier = arrayMatch[2];
					findings.push({
						file: filePath,
						line: actualLine,
						kind: "unfrozen-catalog",
						identifier,
						originalSnippet,
						suggestedReplacement: `${arrayMatch[1]} as const;`,
						explanation: `Catalog array "${identifier}" is mutable. Append "as const" to freeze literal tuples and derive union types.`
					});
					continue;
				}
				const objectMatch = UNFROZEN_OBJECT_REGEX.exec(line);
				if (objectMatch && objectMatch[1] && objectMatch[2]) {
					const originalSnippet = objectMatch[0].trim();
					const identifier = objectMatch[2];
					findings.push({
						file: filePath,
						line: actualLine,
						kind: "unfrozen-catalog",
						identifier,
						originalSnippet,
						suggestedReplacement: `${objectMatch[1]} as const;`,
						explanation: `Catalog dictionary "${identifier}" is mutable. Append "as const" to derive strict key-value domain records.`
					});
					continue;
				}
			}
		}
		if (!disabledRules?.has("naked-string-parameter")) {
			const visitDomainParam = (node) => {
				ts.forEachChild(node, visitDomainParam);
				if (!ts.isParameter(node) && !ts.isPropertySignature(node)) return;
				if (!ts.isIdentifier(node.name) || node.type?.kind !== ts.SyntaxKind.StringKeyword) return;
				const paramName = node.name.text;
				if (!COMPOUND_DOMAIN_PARAM_REGEX.test(paramName) || infraIdWhitelist?.has(paramName)) return;
				const suggestedType = paramName.charAt(0).toUpperCase() + paramName.slice(1);
				if (TS_BUILTIN_UTILITY_TYPES.has(suggestedType)) return;
				const snippetStart = node.name.getStart(sourceFile);
				const typeEnd = node.type.getEnd();
				const originalSnippet = sourceFile.text.slice(snippetStart, typeEnd);
				const colonPrefix = sourceFile.text.slice(snippetStart, node.type.getStart(sourceFile));
				const line = ts.getLineAndCharacterOfPosition(sourceFile, snippetStart).line + 1;
				findings.push({
					file: filePath,
					line,
					kind: "naked-string-parameter",
					identifier: paramName,
					originalSnippet,
					suggestedReplacement: `${colonPrefix}${suggestedType}`,
					explanation: `Parameter "${paramName}" is typed as open "string". Use a canonical domain union or Branded ID instead.`
				});
			};
			visitDomainParam(sourceFile);
		}
		if (!disabledRules?.has("record-string-key")) {
			const recordFindings = discoverRecordKeyFindings(filePath, sourceText, sourceFile);
			for (const r of recordFindings) findings.push({
				file: filePath,
				line: r.line,
				kind: "record-string-key",
				identifier: "Record",
				originalSnippet: r.originalSnippet,
				suggestedReplacement: r.suggestedReplacement,
				explanation: `Prohibited Record with open string key "${r.originalSnippet}". Replace with branded key or DisplayText.`
			});
		}
		return findings;
	}
	static buildDomainHygienePlan(planId, targetFiles, findings, projectRoot) {
		const constAssertions = [];
		const brandWrappers = [];
		const parameterReplacements = [];
		const recordKeyReplacements = [];
		for (const f of findings) if (f.kind === "unfrozen-catalog") constAssertions.push({
			file: f.file,
			line: f.line,
			originalDeclaration: f.originalSnippet,
			replacementDeclaration: f.suggestedReplacement
		});
		else if (f.kind === "unbranded-id") brandWrappers.push({
			file: f.file,
			line: f.line,
			originalTypeDef: f.originalSnippet,
			replacementTypeDef: f.suggestedReplacement
		});
		else if (f.kind === "naked-string-parameter") parameterReplacements.push({
			file: f.file,
			line: f.line,
			originalParameter: f.originalSnippet,
			replacementParameter: f.suggestedReplacement
		});
		else if (f.kind === "record-string-key") {
			const importToAdd = buildDisplayTextImportStatement(f.file, projectRoot);
			recordKeyReplacements.push({
				file: f.file,
				line: f.line,
				originalTypeRef: f.originalSnippet,
				replacementTypeRef: f.suggestedReplacement,
				...importToAdd ? { importToAdd } : {}
			});
		}
		return {
			version: 1,
			planId,
			targetFiles,
			constAssertions,
			brandWrappers,
			parameterReplacements,
			recordKeyReplacements
		};
	}
	static createPlan(planId, findings) {
		const targetFiles = Array.from(new Set(findings.map((f) => f.file)));
		return DomainRefactorEngine.buildDomainHygienePlan(planId, targetFiles, findings);
	}
	static replaceOnce(opts) {
		const { content, original, replacement, line } = opts;
		if (line !== void 0 && line >= 1) {
			const lines = content.split("\n");
			const idx = line - 1;
			const targetLine = lines[idx];
			if (targetLine !== void 0 && targetLine.includes(original)) {
				lines[idx] = targetLine.replace(original, replacement);
				return {
					content: lines.join("\n"),
					replaced: true
				};
			}
		}
		if (content.includes(original)) return {
			content: content.replace(original, replacement),
			replaced: true
		};
		return {
			content,
			replaced: false
		};
	}
	static applySnippetReplacements(opts) {
		let current = opts.content;
		let count = 0;
		for (const item of opts.items) {
			if (!isSameFilePath(item.file, opts.relFile, opts.targetDir)) continue;
			const res = DomainRefactorEngine.replaceOnce({
				content: current,
				original: item.original,
				replacement: item.replacement,
				line: item.line
			});
			if (!res.replaced) continue;
			current = res.content;
			count++;
			if (item.importToAdd && !opts.relFile.endsWith(".d.ts")) current = injectImportStatement(current, item.importToAdd, opts.relFile.endsWith(".vue"));
		}
		return {
			content: current,
			count
		};
	}
	/**
	* Deterministically applies a DomainRefactorPlan across target source files.
	*/
	static applyPlan(targetDir, plan) {
		let filesChanged = 0;
		let changesApplied = 0;
		for (const relFile of plan.targetFiles ?? []) {
			const fullPath = path.resolve(targetDir, relFile);
			if (!fsSync.existsSync(fullPath)) continue;
			const initialContent = fsSync.readFileSync(fullPath, "utf-8");
			let currentContent = initialContent;
			const constItems = (plan.constAssertions ?? []).map((i) => ({
				file: i.file,
				original: i.originalDeclaration,
				replacement: i.replacementDeclaration
			}));
			const constRes = DomainRefactorEngine.applySnippetReplacements({
				content: currentContent,
				items: constItems,
				relFile,
				targetDir
			});
			currentContent = constRes.content;
			changesApplied += constRes.count;
			const brandItems = (plan.brandWrappers ?? []).map((i) => ({
				file: i.file,
				original: i.originalTypeDef,
				replacement: i.replacementTypeDef
			}));
			const brandRes = DomainRefactorEngine.applySnippetReplacements({
				content: currentContent,
				items: brandItems,
				relFile,
				targetDir
			});
			currentContent = brandRes.content;
			changesApplied += brandRes.count;
			const paramItems = (plan.parameterReplacements ?? []).map((i) => ({
				file: i.file,
				line: i.line,
				original: i.originalParameter,
				replacement: i.replacementParameter
			}));
			const paramRes = DomainRefactorEngine.applySnippetReplacements({
				content: currentContent,
				items: paramItems,
				relFile,
				targetDir
			});
			currentContent = paramRes.content;
			changesApplied += paramRes.count;
			const recordItems = (plan.recordKeyReplacements ?? []).map((i) => ({
				file: i.file,
				line: i.line,
				original: i.originalTypeRef,
				replacement: i.replacementTypeRef,
				...i.importToAdd ? { importToAdd: i.importToAdd } : {}
			}));
			const recordRes = DomainRefactorEngine.applySnippetReplacements({
				content: currentContent,
				items: recordItems,
				relFile,
				targetDir
			});
			currentContent = recordRes.content;
			changesApplied += recordRes.count;
			if (currentContent !== initialContent) {
				fsSync.writeFileSync(fullPath, currentContent, "utf-8");
				filesChanged++;
			}
		}
		return {
			filesChanged,
			changesApplied
		};
	}
};
export { DomainRefactorEngine };
