import fsSync from "node:fs";
import { enableCompileCache } from "node:module";
import path from "node:path";
import { executeNodeCli, resolvePackageBin } from "../../cli/cliUtils.js";
import { SATELLITE_CONFIG_EXPLANATIONS } from "../../core/auditContract.js";
import { BaseAuditor, createRuleCapabilities, createUniformRemediationPhases } from "../../core/auditorBase.js";
import { buildSmartAppControlViolationFields, detectWindowsSmartAppControlBlock } from "../../core/auditorEnvironment.js";
import { normalizePosixPath } from "../../core/reportUtils.js";
import { getVitePlusDefaultExcludeGlobs } from "../../core/vitePlusConfigSync.js";
// src/suites/architecture/validate_oxfmt.ts
/**
* src/suites/architecture/validate_oxfmt.ts
*
* OXFMT & VITE+ CODE FORMATTING HYGIENE AUDITOR (Node.js 26+ Native)
*
* Validates project-wide source code formatting hygiene using Oxfmt via Vite+ (`vp fmt`).
* In check mode, detects files with formatting deviations.
* In fix mode (`auditor fix` or `auditor:fix`), automatically formats the files according
* to the canonical format options configured in `audit.config.ts` and `vite.config.ts`.
*
* Usage:
*   node src/suites/architecture/validate_oxfmt.ts
*   vp fmt --check
*/
enableCompileCache();
const OXFMT_RULES = ["oxfmt-violation"];
function stripAnsiEscapes(text) {
	const esc = String.fromCharCode(27);
	if (!text.includes(esc)) return text;
	return text.replaceAll(new RegExp(`${esc}\\[[0-9;]*[a-zA-Z]`, "g"), "");
}
const MAX_BUFFER_BYTES = 52428800;
const EXECUTION_TIMEOUT_MS = 0;
function parseOxfmtResults(checkOutput, projectRoot, options = {}) {
	const sacBlock = detectWindowsSmartAppControlBlock(checkOutput);
	if (sacBlock.blocked && sacBlock.diagnosticMessage) return [{
		ruleId: "oxfmt-violation",
		...buildSmartAppControlViolationFields(sacBlock.diagnosticMessage)
	}];
	const findings = [];
	const rawLines = checkOutput.split(/\r?\n/);
	for (const rawLine of rawLines) {
		const line = rawLine.trim();
		if (!line) continue;
		const plainLine = stripAnsiEscapes(line).trim();
		if (!plainLine || plainLine.startsWith("(node:") || plainLine.startsWith("[WARN]") || plainLine.startsWith("ExperimentalWarning") || plainLine.includes("permission") || plainLine.startsWith("error:") || plainLine.startsWith("warn:") || plainLine.includes("Package not found") || plainLine.includes("Finished in")) continue;
		let fullCandidate = path.isAbsolute(plainLine) ? plainLine : path.resolve(projectRoot, plainLine);
		if (!fsSync.existsSync(fullCandidate)) {
			const fromCwd = path.resolve(process.cwd(), plainLine);
			if (fsSync.existsSync(fromCwd)) fullCandidate = fromCwd;
		}
		let exists;
		try {
			exists = fsSync.existsSync(fullCandidate) && fsSync.statSync(fullCandidate).isFile();
		} catch {
			exists = false;
		}
		if (!exists) continue;
		const cleanFile = normalizePosixPath(fullCandidate, projectRoot);
		if (options.isExcluded?.(cleanFile)) continue;
		findings.push({
			ruleId: "oxfmt-violation",
			severity: "error",
			file: cleanFile,
			line: 1,
			col: 1,
			context: "oxfmt",
			message: `File ${cleanFile} does not match canonical Oxfmt formatting. Run 'npm run fmt' or 'auditor fix'.`,
			fixable: !options.isFixMode
		});
	}
	return findings;
}
var OxfmtAuditor = class extends BaseAuditor {
	constructor(options = {}) {
		const effectiveRoot = options.projectRoot || process.cwd();
		super({
			ruleFixers: {},
			fixableRuleIds: OXFMT_RULES,
			usesThirdPartyTool: true,
			requiredPermissions: ["--allow-child-process", "--allow-fs-write=*"],
			thirdPartyToolPolicy: {
				toolName: "Vite+ Oxfmt",
				fallbackBehavior: "violation",
				fallbackRuleId: "oxfmt-violation",
				explainSatelliteConfig: SATELLITE_CONFIG_EXPLANATIONS.vitePlus
			},
			ruleCapabilities: createRuleCapabilities(OXFMT_RULES, {
				speed: "light",
				phase: "normal",
				md: false,
				ast: false,
				changedOnly: false,
				critical: true
			}),
			id: "validate_oxfmt",
			name: "Vite+ Oxfmt Code Formatting Validator",
			description: "Validates code formatting with Vite+ Oxfmt",
			family: "architecture",
			packageName: "Oxfmt",
			configKey: "oxfmt.enabled",
			defaultConfig: { enabled: true },
			criticalConfig: {},
			icon: "✨",
			ruleIds: OXFMT_RULES,
			ruleRemediationPhases: createUniformRemediationPhases(OXFMT_RULES, "polish"),
			ruleDescriptions: { "oxfmt-violation": "Code format deviation" },
			ruleRemediations: { "oxfmt-violation": "1. Root Cause:\nThe file deviates from the canonical code formatting style governed by Oxfmt (Vite+).\nOxfmt enforces indentation, quotes, semicolons, import sorting (\"sortImports\"), and package.json key sorting (\"sortPackageJson\") at Rust-native speeds.\n\n2. Diagnosis:\nThe formatting linter detected stylistic differences between the file on disk and the canonical formatting specification.\n\n3. Canonical Solution:\n1. Run \"npm run fmt\" or \"vp fmt\" to reformat the entire repository automatically.\n2. Alternatively, run \"npm run auditor:fix\" or \"auditor fix\", which executes a deterministic final Oxfmt pass.\n\n4. Example / Auto-fix command:\nnpm run fmt" },
			coverage: {
				include: ["**/*.{js,ts,mjs,cjs,vue,json,md,css,scss}"],
				exclude: getVitePlusDefaultExcludeGlobs(effectiveRoot),
				source: "declared-only"
			},
			projectRoot: effectiveRoot
		});
	}
	async runAudit() {
		if (this.isSuiteGatingDisabled("Oxfmt disabled in config")) return;
		const excludeGlobs = getVitePlusDefaultExcludeGlobs(this.projectRoot);
		this.redeclareCoverage({
			include: ["**/*.{js,ts,mjs,cjs,vue,json,md,css,scss}"],
			exclude: excludeGlobs,
			source: "declared-only"
		});
		const isFixMode = this.isFixActive();
		const vpBin = resolvePackageBin("vite-plus", {
			projectRoot: this.projectRoot,
			fallbackRelativeBin: "bin/vp"
		}) ?? path.resolve(this.projectRoot, "node_modules/vite-plus/bin/vp");
		if (isFixMode) executeNodeCli(vpBin, ["fmt"], {
			cwd: this.projectRoot,
			maxBuffer: MAX_BUFFER_BYTES,
			timeout: EXECUTION_TIMEOUT_MS
		});
		const checkOutput = executeNodeCli(vpBin, ["fmt", "--list-different"], {
			cwd: this.projectRoot,
			maxBuffer: MAX_BUFFER_BYTES,
			timeout: EXECUTION_TIMEOUT_MS
		});
		this.recordExternalScanCount(1);
		const parsedFindings = parseOxfmtResults(checkOutput, this.projectRoot, {
			isFixMode,
			isExcluded: (cleanFile) => this.isPathIgnored(cleanFile) || this.isPathExempt(cleanFile)
		});
		const violationsCount = parsedFindings.length;
		await this.runSubAuditor("oxfmt-violation", async () => {
			for (const finding of parsedFindings) this.addViolation(finding);
		});
		this.context.setMetric("oxfmt_violations", violationsCount);
		this.context.setMetric("mode", isFixMode ? "fix" : "check");
	}
};
await BaseAuditor.runCliIfMain(import.meta.url, new OxfmtAuditor());
export { OXFMT_RULES, OxfmtAuditor, parseOxfmtResults };
