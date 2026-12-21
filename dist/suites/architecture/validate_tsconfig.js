import fsSync from "node:fs";
import { enableCompileCache } from "node:module";
import path from "node:path";
import ts from "typescript";
import "../../core/auditConfig.js";
import { CANONICAL_ES_TARGET, CANONICAL_TS_TARGET, DEFAULT_AUDIT_CONFIG, isEsTargetYearCompliant } from "../../core/auditConfigDefaults.js";
import { getAuditConfig } from "../../core/auditConfigLoader.js";
import { BaseAuditor, createRuleCapabilities, createUniformRemediationPhases } from "../../core/auditorBase.js";
import { getEffectiveIgnoreGlobs } from "../../core/canonicalIgnoreRegistry.js";
import { safeReadFileSync, tryOrNull } from "../../core/safeUtils.js";
import { getAllowedSatellitePathExcludes, validateSatelliteUndeclaredEntries } from "../../core/satelliteGlobMatcher.js";
// src/suites/architecture/validate_tsconfig.ts
/**
* src/suites/architecture/validate_tsconfig.ts
*
* TSCONFIG CONFIGURATION & MANDATORY STRICT BASELINE AUDITOR (Node.js 26+ Native)
*
* Enforces strict, uncompromised TypeScript compiler configuration:
*   1. Guarantees tsconfig.json exists on disk; auto-scaffolds in --fix mode.
*   2. Guarantees valid JSON syntax without corruption.
*   3. Enforces the Anti-Castration Mandate: strict: true, noImplicitAny: true,
*      noUncheckedIndexedAccess: true, and moduleResolution: "bundler" | "node16" | "nodenext".
*   4. Barred permissive or deprecated options (suppressImplicitAnyIndexErrors, noImplicitThis: false).
*   5. Guarantees that include covers the primary source directory (src).
*/
enableCompileCache();
const TSCONFIG_RULES = [
	"tsconfig-missing",
	"tsconfig-syntax",
	"tsconfig-missing-strict-compiler-option",
	"tsconfig-banned-option",
	"tsconfig-missing-source-include",
	"tsconfig-dead-include-entry",
	"tsconfig-undeclared-config-entry"
];
const CANONICAL_TSCONFIG = {
	compilerOptions: {
		target: CANONICAL_TS_TARGET,
		module: "ESNext",
		moduleResolution: "bundler",
		allowImportingTsExtensions: true,
		noEmit: true,
		strict: true,
		noImplicitAny: true,
		noUncheckedIndexedAccess: true,
		verbatimModuleSyntax: true,
		useUnknownInCatchVariables: true,
		isolatedModules: true,
		incremental: true,
		tsBuildInfoFile: "node_modules/.cache/tsbuildinfo",
		skipLibCheck: true,
		esModuleInterop: true,
		resolveJsonModule: true
	},
	include: [...DEFAULT_AUDIT_CONFIG.paths.srcRoots.map((r) => `${r}/**/*`), ...DEFAULT_AUDIT_CONFIG.paths.testRoots.map((r) => `${r}/**/*`)],
	exclude: [
		"node_modules",
		"dist",
		"scratch"
	]
};
const MANDATORY_STRICT_OPTIONS = [
	"strict",
	"noImplicitAny",
	"noUncheckedIndexedAccess",
	"verbatimModuleSyntax",
	"useUnknownInCatchVariables"
];
const VALID_MODULE_RESOLUTIONS = [
	"bundler",
	"node16",
	"nodenext"
];
const VALID_TARGETS = [CANONICAL_ES_TARGET];
function isTsTargetCompliant(target) {
	return typeof target === "string" && isEsTargetYearCompliant(target);
}
function isSolutionStyleTsconfig(cfg) {
	return Array.isArray(cfg.files) && cfg.files.length === 0 && Array.isArray(cfg.references) && cfg.references.length > 0;
}
const BANNED_COMPILER_OPTIONS = ["suppressImplicitAnyIndexErrors"];
const TSCONFIG_REQUIREMENT = {
	id: "tsconfig-config",
	file: "tsconfig.json",
	candidateFiles: ["tsconfig.json"],
	description: "Strict TypeScript compiler configuration",
	ruleId: "tsconfig-missing",
	generateDefaultContent: () => JSON.stringify(CANONICAL_TSCONFIG, null, 2) + "\n"
};
var ValidateTsconfigAuditor = class extends BaseAuditor {
	constructor(options = {}) {
		const projectRoot = options.projectRoot ?? process.cwd();
		const configRequirement = {
			...TSCONFIG_REQUIREMENT,
			...options.configFile ? {
				file: options.configFile,
				candidateFiles: [options.configFile]
			} : {}
		};
		super({
			ruleFixers: {},
			fixableRuleIds: [
				"tsconfig-missing-strict-compiler-option",
				"tsconfig-banned-option",
				"tsconfig-missing-source-include",
				"tsconfig-dead-include-entry"
			],
			usesThirdPartyTool: false,
			requiredPermissions: [],
			ruleCapabilities: createRuleCapabilities(TSCONFIG_RULES, {
				speed: "light",
				phase: "setup",
				md: false,
				ast: false,
				changedOnly: false,
				critical: false
			}),
			configFiles: [configRequirement],
			id: "validate_tsconfig",
			name: "TypeScript Configuration Validator",
			description: "Validates tsconfig.json strict baseline",
			icon: "📘",
			family: "architecture",
			ruleIds: TSCONFIG_RULES,
			ruleRemediationPhases: createUniformRemediationPhases(TSCONFIG_RULES, "setup"),
			packageName: "TSConfig",
			configKey: "paths",
			defaultConfig: {},
			criticalConfig: {},
			ruleDescriptions: {
				"tsconfig-missing": "Missing tsconfig.json file",
				"tsconfig-syntax": "Syntax error in tsconfig.json",
				"tsconfig-missing-strict-compiler-option": "Missing strict compiler option",
				"tsconfig-banned-option": "Banned option in tsconfig",
				"tsconfig-missing-source-include": "Include does not cover src sources",
				"tsconfig-dead-include-entry": "Dead literal path in include or files",
				"tsconfig-undeclared-config-entry": "Undeclared entry in config"
			},
			ruleRemediations: {
				"tsconfig-missing": "📖 REMEDIATION GUIDE: tsconfig-missing\n1. Root Cause: The `tsconfig.json` file is missing from the root of the project.\n2. Diagnosis: Check project root for `tsconfig.json`.\n3. Canonical Solution: Run `npm run auditor:fix` or `auditor fix` to auto-scaffold the strict canonical TypeScript configuration.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"tsconfig-syntax": "📖 REMEDIATION GUIDE: tsconfig-syntax\n1. Root Cause: `tsconfig.json` contains JSON syntax errors or invalid characters.\n2. Diagnosis: Inspect `tsconfig.json`, checking for trailing commas or mismatched quotes.\n3. Canonical Solution: Fix JSON syntax errors in `tsconfig.json` or run `npm run fmt`.\n4. Example / Auto-fix command:\n   Validate syntax with JSON parser or `npm run fmt`.",
				"tsconfig-missing-strict-compiler-option": "📖 REMEDIATION GUIDE: tsconfig-missing-strict-compiler-option\n1. Root Cause: Mandatory strict options are omitted or downgraded (`strict`, `noImplicitAny`, `noUncheckedIndexedAccess`, `target >= ES2025`, and `ESNext` preview target is prohibited).\n2. Diagnosis: Check `compilerOptions` in `tsconfig.json` against required strict settings.\n3. Canonical Solution: Run `npm run auditor:fix` to re-inject strict compiler defaults, or configure them manually.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"tsconfig-banned-option": "📖 REMEDIATION GUIDE: tsconfig-banned-option\n1. Root Cause: A banned permissive option was detected (e.g., `suppressImplicitAnyIndexErrors`, `noImplicitThis: false`).\n2. Diagnosis: Look for permissive overrides in `compilerOptions`.\n3. Canonical Solution: Run `npm run auditor:fix` to remove banned options and resolve underlying type errors properly.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"tsconfig-missing-source-include": "📖 REMEDIATION GUIDE: tsconfig-missing-source-include\n1. Root Cause: The `include` array in `tsconfig.json` does not cover primary source directories (`src/**/*`).\n2. Diagnosis: Check the `include` glob patterns in `tsconfig.json`.\n3. Canonical Solution: Add `\"src/**/*\"` to `include` in `tsconfig.json` or run `npm run auditor:fix`.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"tsconfig-dead-include-entry": "📖 REMEDIATION GUIDE: tsconfig-dead-include-entry\n1. Root Cause: `tsconfig.json` (or `tsconfig.*.json`) references a literal file/path in `include` or `files` that no longer exists on disk.\n2. Diagnosis: Inspect the reported path in `include` or `files`.\n3. Canonical Solution: Run `npm run auditor:fix` to prune dead literal paths automatically.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"tsconfig-undeclared-config-entry": "📖 REMEDIATION GUIDE: tsconfig-undeclared-config-entry\n1. Root Cause: tsconfig.json declares exclusions in `exclude` that are not authorized in .auditor/audit.config.ts (SSoT violation).\n2. Diagnosis: Inspect the diagnostic message to identify the undeclared exclusion pattern in tsconfig.json.\n3. Canonical Solution: If the exclusion is genuine, declare it in .auditor/audit.config.ts under `paths.ignoreGlobs`. Otherwise, remove it from tsconfig.json.\n4. Example / Auto-fix command:\n   Declare in .auditor/audit.config.ts: paths: { ignoreGlobs: ['path/**'] }"
			},
			coverage: { include: ["tsconfig*.json"] },
			cachePaths: [".tsbuildinfo"],
			projectRoot,
			...options
		});
	}
	async runAudit() {
		const isFix = this.isFixActive();
		let configFile = null;
		this.runSubAuditorSync("tsconfig-missing", () => {
			configFile = this.resolveConfigFile(TSCONFIG_REQUIREMENT);
		});
		if (!configFile) {
			const ensured = await this.runSubAuditor("tsconfig-missing", () => this.ensureConfigFile(TSCONFIG_REQUIREMENT));
			if (!ensured) {
				this.markRuleNotApplicable("tsconfig-syntax", "Missing tsconfig.json file");
				this.markRuleNotApplicable("tsconfig-missing-strict-compiler-option", "Missing tsconfig.json file");
				this.markRuleNotApplicable("tsconfig-banned-option", "Missing tsconfig.json file");
				this.markRuleNotApplicable("tsconfig-missing-source-include", "Missing tsconfig.json file");
				this.markRuleNotApplicable("tsconfig-dead-include-entry", "Missing tsconfig.json file");
				this.markRuleNotApplicable("tsconfig-undeclared-config-entry", "Missing tsconfig.json file");
				return;
			}
			configFile = ensured.resolvedPath;
		}
		const resolvedPath = configFile;
		const relPath = path.relative(this.projectRoot, resolvedPath) || TSCONFIG_REQUIREMENT.file;
		this.recordScanned(relPath);
		const extraTsconfigs = [];
		const entries = tryOrNull(() => fsSync.readdirSync(this.projectRoot)) ?? [];
		for (const entry of entries) if (/^tsconfig\..+\.json$/.test(entry)) {
			this.recordScanned(entry);
			extraTsconfigs.push(entry);
		}
		const rawContent = safeReadFileSync(resolvedPath);
		if (!rawContent) {
			this.markRuleNotApplicable("tsconfig-syntax", "Could not read file");
			this.markRuleNotApplicable("tsconfig-missing-strict-compiler-option", "Could not read file");
			this.markRuleNotApplicable("tsconfig-banned-option", "Could not read file");
			this.markRuleNotApplicable("tsconfig-missing-source-include", "Could not read file");
			this.markRuleNotApplicable("tsconfig-dead-include-entry", "Could not read file");
			this.markRuleNotApplicable("tsconfig-undeclared-config-entry", "Could not read file");
			return;
		}
		let parsed;
		const extraParsed = /* @__PURE__ */ new Map();
		this.runSubAuditorSync("tsconfig-syntax", () => {
			const parseRes = ts.parseConfigFileTextToJson(relPath, rawContent);
			if (parseRes.error || !parseRes.config || typeof parseRes.config !== "object") this.addViolation({
				ruleId: "tsconfig-syntax",
				severity: "error",
				file: relPath,
				line: 1,
				message: `JSON syntax error in ${relPath}.`
			});
			else parsed = parseRes.config;
			for (const extraFile of extraTsconfigs) {
				const extraFullPath = path.resolve(this.projectRoot, extraFile);
				try {
					const extraRaw = fsSync.readFileSync(extraFullPath, "utf8");
					const extraRes = ts.parseConfigFileTextToJson(extraFile, extraRaw);
					if (extraRes.error || !extraRes.config || typeof extraRes.config !== "object") this.addViolation({
						ruleId: "tsconfig-syntax",
						severity: "error",
						file: extraFile,
						line: 1,
						message: `JSON syntax error in ${extraFile}.`
					});
					else extraParsed.set(extraFile, extraRes.config);
				} catch {
					this.addViolation({
						ruleId: "tsconfig-syntax",
						severity: "error",
						file: extraFile,
						line: 1,
						message: `JSON syntax error in ${extraFile}.`
					});
				}
			}
		});
		if (!parsed) {
			this.markRuleNotApplicable("tsconfig-missing-strict-compiler-option", "Invalid JSON syntax");
			this.markRuleNotApplicable("tsconfig-banned-option", "Invalid JSON syntax");
			this.markRuleNotApplicable("tsconfig-missing-source-include", "Invalid JSON syntax");
			this.markRuleNotApplicable("tsconfig-dead-include-entry", "Invalid JSON syntax");
			this.markRuleNotApplicable("tsconfig-undeclared-config-entry", "Invalid JSON syntax");
			return;
		}
		let modified = false;
		const modifiedExtras = /* @__PURE__ */ new Set();
		const parsedConfig = parsed;
		const compilerOptions = parsedConfig.compilerOptions ?? {};
		const rootIsSolutionStyle = isSolutionStyleTsconfig(parsedConfig);
		this.runSubAuditorSync("tsconfig-missing-strict-compiler-option", () => {
			if (!rootIsSolutionStyle && this.auditRootStrictOptions(compilerOptions, relPath, isFix)) modified = true;
			this.auditExtraTsconfigStrictOptions(extraParsed, modifiedExtras, isFix);
		});
		this.runSubAuditorSync("tsconfig-banned-option", () => {
			for (const banned of BANNED_COMPILER_OPTIONS) if (compilerOptions[banned] !== void 0) {
				if (isFix) {
					delete compilerOptions[banned];
					modified = true;
				} else this.addViolation({
					ruleId: "tsconfig-banned-option",
					severity: "error",
					file: relPath,
					line: 1,
					message: `compilerOptions.${banned} is prohibited by repository quality standards.`
				});
			}
			if (this.auditNoImplicitThisBannedOption(compilerOptions, relPath, isFix)) modified = true;
			for (const [extraFile, extraCfg] of extraParsed.entries()) {
				const extraOpts = extraCfg.compilerOptions ?? {};
				let extraModified = false;
				for (const banned of BANNED_COMPILER_OPTIONS) if (extraOpts[banned] !== void 0) {
					if (isFix) {
						delete extraOpts[banned];
						extraModified = true;
					} else this.addViolation({
						ruleId: "tsconfig-banned-option",
						severity: "error",
						file: extraFile,
						line: 1,
						message: `compilerOptions.${banned} is prohibited by repository quality standards.`
					});
				}
				if (this.auditNoImplicitThisBannedOption(extraOpts, extraFile, isFix)) extraModified = true;
				if (extraModified) {
					extraCfg.compilerOptions = extraOpts;
					modifiedExtras.add(extraFile);
				}
			}
		});
		this.runSubAuditorSync("tsconfig-missing-source-include", () => {
			if (parsedConfig.include && Array.isArray(parsedConfig.include)) {
				if (!parsedConfig.include.some((p) => p === "src" || p.startsWith("src/") || p === "./src" || p.startsWith("./src/"))) {
					if (isFix) {
						parsedConfig.include.unshift("src/**/*");
						modified = true;
					} else this.addViolation({
						ruleId: "tsconfig-missing-source-include",
						severity: "error",
						file: relPath,
						line: 1,
						message: "The include array in tsconfig.json must cover the src/ directory."
					});
				}
			} else if (parsedConfig.include !== void 0) {
				if (isFix) {
					parsedConfig.include = ["src/**/*", "tests/**/*"];
					modified = true;
				} else this.addViolation({
					ruleId: "tsconfig-missing-source-include",
					severity: "error",
					file: relPath,
					line: 1,
					message: "The include property must be an array of glob patterns."
				});
			}
		});
		this.runSubAuditorSync("tsconfig-dead-include-entry", () => {
			if (auditDeadTsconfigPathEntries(parsedConfig, {
				fullPath: resolvedPath,
				relFile: relPath,
				isFix
			}, this)) modified = true;
			for (const [extraFile, extraCfg] of extraParsed.entries()) {
				const extraModified = auditDeadTsconfigPathEntries(extraCfg, {
					fullPath: path.resolve(this.projectRoot, extraFile),
					relFile: extraFile,
					isFix
				}, this);
				if (isFix && extraModified) modifiedExtras.add(extraFile);
			}
		});
		this.runSubAuditorSync("tsconfig-undeclared-config-entry", () => {
			validateUndeclaredTsconfigEntries(parsedConfig, relPath, this);
			for (const [extraFile, extraCfg] of extraParsed.entries()) validateUndeclaredTsconfigEntries(extraCfg, extraFile, this);
		});
		if (isFix && modified) {
			if (!rootIsSolutionStyle) parsedConfig.compilerOptions = compilerOptions;
			fsSync.writeFileSync(resolvedPath, JSON.stringify(parsedConfig, null, 2) + "\n", "utf8");
		}
		if (isFix) for (const extraFile of modifiedExtras) {
			const extraCfg = extraParsed.get(extraFile);
			if (!extraCfg) continue;
			fsSync.writeFileSync(path.resolve(this.projectRoot, extraFile), JSON.stringify(extraCfg, null, 2) + "\n", "utf8");
		}
	}
	auditRootStrictOptions(compilerOptions, relPath, isFix) {
		let modified = false;
		for (const opt of MANDATORY_STRICT_OPTIONS) {
			if (compilerOptions[opt] === true) continue;
			if (isFix) {
				compilerOptions[opt] = true;
				modified = true;
			} else this.addViolation({
				ruleId: "tsconfig-missing-strict-compiler-option",
				severity: "error",
				file: relPath,
				line: 1,
				message: `compilerOptions.${opt} must be true according to the strict baseline.`
			});
		}
		const modRes = compilerOptions.moduleResolution ? String(compilerOptions.moduleResolution).toLowerCase() : "";
		if (fsSync.existsSync(path.resolve(this.projectRoot, "vite.config.ts")) || fsSync.existsSync(path.resolve(this.projectRoot, ".auditor/audit.config.ts"))) {
			if (this.verifyVitePlusCompilerOptions(compilerOptions, modRes, relPath, isFix)) modified = true;
		} else if (!VALID_MODULE_RESOLUTIONS.some((v) => v === modRes)) {
			if (isFix) {
				compilerOptions.moduleResolution = "bundler";
				modified = true;
			} else this.addViolation({
				ruleId: "tsconfig-missing-strict-compiler-option",
				severity: "error",
				file: relPath,
				line: 1,
				message: `compilerOptions.moduleResolution must be "bundler", "node16", or "nodenext".`
			});
		}
		if (this.auditTsconfigTarget(compilerOptions, relPath, {
			hasExtends: false,
			isFix
		})) modified = true;
		return modified;
	}
	auditExtraTsconfigStrictOptions(extraParsed, modifiedExtras, isFix) {
		for (const [extraFile, extraCfg] of extraParsed.entries()) {
			if (isSolutionStyleTsconfig(extraCfg)) continue;
			const extraOpts = extraCfg.compilerOptions ?? {};
			const hasExtends = Boolean(extraCfg.extends);
			let extraModified = false;
			for (const opt of MANDATORY_STRICT_OPTIONS) {
				if (!(hasExtends ? extraOpts[opt] === false : extraOpts[opt] !== true)) continue;
				if (isFix) {
					extraOpts[opt] = true;
					extraModified = true;
				} else this.addViolation({
					ruleId: "tsconfig-missing-strict-compiler-option",
					severity: "error",
					file: extraFile,
					line: 1,
					message: `compilerOptions.${opt} must be true according to the strict baseline.`
				});
			}
			if (this.auditTsconfigTarget(extraOpts, extraFile, {
				hasExtends,
				isFix
			})) extraModified = true;
			if (extraModified) {
				extraCfg.compilerOptions = extraOpts;
				modifiedExtras.add(extraFile);
			}
		}
	}
	auditTsconfigTarget(compilerOptions, relFile, options) {
		if (compilerOptions.target === void 0 && options.hasExtends) return false;
		if (isTsTargetCompliant(compilerOptions.target)) return false;
		if (options.isFix) {
			compilerOptions.target = CANONICAL_TS_TARGET;
			return true;
		}
		const found = compilerOptions.target === void 0 ? "<missing>" : `"${String(compilerOptions.target)}"`;
		this.addViolation({
			ruleId: "tsconfig-missing-strict-compiler-option",
			severity: "error",
			file: relFile,
			line: 1,
			message: `compilerOptions.target must be explicit stable >= "${CANONICAL_TS_TARGET}" (found ${found}; "ESNext" preview and targets below ${CANONICAL_TS_TARGET} are prohibited).`
		});
		return false;
	}
	auditNoImplicitThisBannedOption(compilerOptions, relFile, isFix) {
		if (compilerOptions.noImplicitThis !== false) return false;
		if (isFix) {
			delete compilerOptions.noImplicitThis;
			return true;
		}
		this.addViolation({
			ruleId: "tsconfig-banned-option",
			severity: "error",
			file: relFile,
			line: 1,
			message: "compilerOptions.noImplicitThis: false is prohibited. Must be true or removed."
		});
		return false;
	}
	verifyVitePlusCompilerOptions(compilerOptions, modRes, relPath, isFix) {
		if (modRes !== "bundler") {
			if (isFix) {
				compilerOptions.moduleResolution = "bundler";
				compilerOptions.allowImportingTsExtensions = true;
				compilerOptions.noEmit = true;
				return true;
			}
			this.addViolation({
				ruleId: "tsconfig-missing-strict-compiler-option",
				severity: "error",
				file: relPath,
				line: 1,
				message: `compilerOptions.moduleResolution must be "bundler" in Vite+ projects to allow direct TypeScript imports (.ts).`
			});
			return false;
		}
		if (compilerOptions.allowImportingTsExtensions !== true || compilerOptions.noEmit !== true) {
			if (isFix) {
				compilerOptions.allowImportingTsExtensions = true;
				compilerOptions.noEmit = true;
				return true;
			}
			this.addViolation({
				ruleId: "tsconfig-missing-strict-compiler-option",
				severity: "error",
				file: relPath,
				line: 1,
				message: `compilerOptions.allowImportingTsExtensions and compilerOptions.noEmit must be true in Vite+ projects.`
			});
			return false;
		}
		return false;
	}
};
function validateUndeclaredTsconfigEntries(config, relFile, auditor) {
	if (!Array.isArray(config.exclude)) return;
	const auditConfig = getAuditConfig(auditor.projectRoot);
	const effectiveGlobs = getEffectiveIgnoreGlobs(auditor.projectRoot);
	const allowedExcludes = getAllowedSatellitePathExcludes(auditConfig, auditor.projectRoot);
	validateSatelliteUndeclaredEntries(config.exclude, allowedExcludes, effectiveGlobs, (entry) => {
		auditor.addViolation({
			ruleId: "tsconfig-undeclared-config-entry",
			severity: "error",
			file: relFile,
			line: 1,
			message: `Undeclared exclusion '${entry}' in ${path.basename(relFile)}. To legitimize this exclusion, declare it in .auditor/audit.config.ts under 'paths.ignoreGlobs', or remove it from ${path.basename(relFile)}.`,
			context: entry
		});
	});
}
function isDeadLiteralTsconfigEntry(entry, baseDir) {
	return typeof entry === "string" && entry.trim().length > 0 && !/[*?[{]/u.test(entry) && !fsSync.existsSync(path.resolve(baseDir, entry));
}
function auditDeadTsconfigField(entries, target, auditor) {
	const baseDir = path.dirname(target.fullPath);
	const kept = [];
	let changed = false;
	for (const entry of entries) {
		if (typeof entry !== "string") continue;
		if (!isDeadLiteralTsconfigEntry(entry, baseDir)) {
			kept.push(entry);
			continue;
		}
		if (target.isFix) {
			changed = true;
			continue;
		}
		auditor.addViolation({
			ruleId: "tsconfig-dead-include-entry",
			severity: "error",
			file: target.relFile,
			line: 1,
			message: `Dead literal path '${entry}' in '${target.field}' of ${path.basename(target.relFile)} does not exist on disk. Remove it or run 'npm run auditor:fix'.`,
			context: entry
		});
		kept.push(entry);
	}
	return {
		changed,
		kept
	};
}
function auditDeadTsconfigPathEntries(config, target, auditor) {
	let changed = false;
	for (const field of ["include", "files"]) {
		const entries = config[field];
		if (!Array.isArray(entries)) continue;
		const result = auditDeadTsconfigField(entries, {
			...target,
			field
		}, auditor);
		if (!target.isFix || !result.changed) continue;
		config[field] = result.kept;
		changed = true;
	}
	return changed;
}
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateTsconfigAuditor());
export { BANNED_COMPILER_OPTIONS, CANONICAL_TSCONFIG, MANDATORY_STRICT_OPTIONS, TSCONFIG_REQUIREMENT, TSCONFIG_RULES, VALID_MODULE_RESOLUTIONS, VALID_TARGETS, ValidateTsconfigAuditor, isSolutionStyleTsconfig, isTsTargetCompliant };
