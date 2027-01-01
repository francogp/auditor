#!/usr/bin/env node
import { execSync, spawnSync } from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";
import { styleText } from "node:util";
import "../core/auditConfig.js";
import { getAuditConfig } from "../core/auditConfigLoader.js";
import { COMMON_CLI_ARGS, getProcessCliArgs, parseCittyArgs, resolveHumanModeFromArgs } from "../core/cli/cittyHarness.js";
import { normalizePosixPath, parseJsonObjectOutput } from "../core/reportUtils.js";
import { isInCodeRoots } from "../core/auditCodeRoots.js";
import { toPosixRelative } from "../core/safePath.js";
import { renderBanner, renderBoxTable } from "../core/unifiedTheme.js";
import { resolveFallowBinary } from "../suites/architecture/validate_similar_code.js";
import { DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES, bootstrapCliProject, isMainModule, resolveCoverageArgs } from "./cliUtils.js";
import { runFlagsReport } from "./report_flags.js";
import { runGuardReport } from "./report_guard.js";
// src/cli/report_fallow.ts
/**
* src/cli/report_fallow.ts
*/
const DEFAULT_TOP_LIMIT = 20;
const RADIX_DECIMAL = 10;
const VALID_CATEGORY_ALIASES = /* @__PURE__ */ new Set([
	"dupes",
	"duplicates",
	"security",
	"cwe",
	"dead-code",
	"deadcode",
	"unused",
	"complexity",
	"circular",
	"exports",
	"orphans",
	"boundaries",
	"architecture",
	"boundary",
	"coverage-gaps",
	"coverage_gaps",
	"gaps",
	"guard",
	"flags",
	"suppressions",
	"stale-suppressions",
	"viz",
	"cloud",
	"inspect",
	"doctor",
	"aliases",
	"shared-state",
	"sharedstate",
	"mutation",
	"mutation-tasks",
	"mutants",
	"all"
]);
const FALLOW_REPORT_ARGS = {
	...COMMON_CLI_ARGS,
	category: {
		type: "string",
		description: "Fallow analysis category"
	},
	categoryPos: {
		type: "positional",
		required: false,
		description: "Fallow analysis category"
	},
	top: {
		type: "string",
		default: "20",
		description: "Maximum items to display"
	},
	retirement: {
		type: "boolean",
		default: false,
		description: "Show retirement candidates for flags"
	},
	cloud: {
		type: "boolean",
		default: false,
		description: "Fetch analysis or metrics from Fallow Cloud"
	},
	repo: {
		type: "string",
		description: "Target GitHub repository slug (e.g. owner/repo) for Cloud inspection"
	},
	mutant: {
		type: "string",
		description: "Mutant ID to inspect (fallow mutation inspect <id>)"
	},
	base: {
		type: "string",
		description: "Base git ref for mutation plan/run (e.g. main)"
	},
	"allow-dirty": {
		type: "boolean",
		default: false,
		description: "Pass --allow-dirty to fallow mutation run/recheck"
	}
};
function parseOptionalTrimmedString(value) {
	return typeof value === "string" && value.trim().length > 0 ? value.trim() : void 0;
}
function parseCommandLineArgs() {
	const parsed = parseCittyArgs(FALLOW_REPORT_ARGS, getProcessCliArgs());
	const positionals = parsed._.map(String);
	const rawPosCategory = typeof parsed.categoryPos === "string" && VALID_CATEGORY_ALIASES.has(parsed.categoryPos.toLowerCase()) ? parsed.categoryPos.toLowerCase() : "";
	let category = typeof parsed.category === "string" ? parsed.category.toLowerCase() : rawPosCategory;
	const rawTopStr = String(parsed.top || "20");
	const top = rawTopStr === "all" ? Number.MAX_SAFE_INTEGER : parseInt(rawTopStr, RADIX_DECIMAL) || DEFAULT_TOP_LIMIT;
	const jsonOutput = Boolean(parsed.json);
	const human = resolveHumanModeFromArgs(parsed);
	for (const pos of positionals) {
		const cleanPos = pos.toLowerCase();
		if (!category && VALID_CATEGORY_ALIASES.has(cleanPos)) category = cleanPos;
	}
	if (!category && parsed.cloud) category = "cloud";
	return {
		category: category.length > 0 ? category : "all",
		top,
		jsonOutput,
		human,
		retirement: Boolean(parsed.retirement),
		cloud: Boolean(parsed.cloud),
		repo: parseOptionalTrimmedString(parsed.repo),
		mutation: {
			mutant: parseOptionalTrimmedString(parsed.mutant),
			base: parseOptionalTrimmedString(parsed.base),
			allowDirty: Boolean(parsed["allow-dirty"])
		},
		positionals
	};
}
let customFallowRunner = null;
function setFallowCommandRunner(runner) {
	customFallowRunner = runner;
}
function runFallowCommand(command, extraArgs = []) {
	if (customFallowRunner) return customFallowRunner(command, extraArgs);
	const effectiveExtra = [...extraArgs];
	if (command.startsWith("health")) {
		if (!effectiveExtra.includes("--report-only")) effectiveExtra.push("--report-only");
		if (!effectiveExtra.includes("--coverage")) {
			const covArgs = resolveCoverageArgs();
			if (covArgs.length > 0) effectiveExtra.push(...covArgs);
		}
	}
	const args = [
		"--format",
		"json",
		...effectiveExtra
	];
	const fallowBin = resolveFallowBinary(process.cwd()) ?? path.resolve(process.cwd(), "node_modules/fallow/bin/fallow");
	const result = spawnSync(process.execPath, [
		fallowBin,
		command,
		...args
	], {
		encoding: "utf8",
		stdio: [
			"pipe",
			"pipe",
			"pipe"
		],
		maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES
	});
	if (result.error) {
		console.error(`[Fallow] ${result.error.message}`);
		return null;
	}
	const parsed = parseJsonObjectOutput(result.stdout ?? "");
	if (result.status !== 0 && parsed === null) {
		const stderrText = (result.stderr ?? "").trim();
		if (stderrText.length > 0) console.error(`[Fallow] ${stderrText}`);
		return null;
	}
	return parsed;
}
function getV4Findings(data) {
	return Array.isArray(data?.findings) ? data.findings : [];
}
function getV4DetailsByRules(data, rules) {
	const result = [];
	for (const entry of getV4Findings(data)) if (entry.rule && rules.has(entry.rule) && entry.details) result.push(entry.details);
	return result;
}
function getV4FindingsByRules(data, rules) {
	return getV4Findings(data).filter((entry) => Boolean(entry.rule && rules.has(entry.rule)));
}
const DUPE_RULES = /* @__PURE__ */ new Set(["code-duplication"]);
const UNUSED_DEP_RULES = /* @__PURE__ */ new Set([
	"unused-dependency",
	"unused-dev-dependency",
	"unused-optional-dependency"
]);
const CYCLE_RULES = /* @__PURE__ */ new Set([
	"circular-dependency",
	"re-export-cycle",
	"package-cycle"
]);
const BOUNDARY_RULES = /* @__PURE__ */ new Set([
	"boundary-violation",
	"boundary-coverage",
	"boundary-call-violation",
	"policy-violation"
]);
const COMPLEXITY_RULES = /* @__PURE__ */ new Set([
	"high-cognitive-complexity",
	"high-cyclomatic-complexity",
	"high-crap-score",
	"long-file"
]);
function reportDupes(top, json, human = false) {
	const data = runFallowCommand("duplication");
	const groups = getV4DetailsByRules(data, DUPE_RULES);
	const mirroredDirectories = Array.isArray(data?.mirrored_directories) ? data.mirrored_directories : [];
	if (json) {
		console.log(JSON.stringify({
			totalGroups: groups.length,
			groups: groups.slice(0, top),
			mirrored_directories: mirroredDirectories
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Clone groups: ${groups.length}`);
		for (const g of groups.slice(0, top)) {
			const locs = (g.instances || []).map((i) => `${path.basename(i.path || i.file || "")}:${i.start_line || i.line || 0}`).join(", ");
			console.log(`  [Clone] tokens=${g.token_count || g.duplicated_tokens || 0} locations=${locs}`);
		}
		if (mirroredDirectories.length > 0) {
			console.log(`[Fallow] Mirrored directories: ${mirroredDirectories.length}`);
			for (const m of mirroredDirectories) console.log(`  [Mirrored] ${m.dir_a} <-> ${m.dir_b} (${m.shared_files.length} files, ${m.total_lines} lines)`);
		}
		return;
	}
	console.log("\n" + renderBanner("CODE DUPLICATION & CLONES (FALLOW)", `Detected groups: ${groups.length}`));
	if (groups.length === 0 && mirroredDirectories.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] Zero duplicate code blocks found.\n"));
		return;
	}
	if (groups.length > 0) {
		console.log(`\n[Notice] Top ${Math.min(top, groups.length)} duplicate groups:\n`);
		const dupeCols = [
			{
				header: "#",
				width: 3,
				align: "center",
				key: "index"
			},
			{
				header: "TYPE",
				width: 14,
				align: "center",
				key: "type"
			},
			{
				header: "TOKENS",
				width: 8,
				align: "right",
				key: "tokens"
			},
			{
				header: "CLONED CODE LOCATIONS",
				width: 41,
				align: "left",
				key: "locations"
			}
		];
		const dupeRows = groups.slice(0, top).map((g, idx) => {
			const tokens = g.token_count || g.duplicated_tokens || 0;
			const instances = g.instances || [];
			const typeLabel = instances.length >= 3 ? styleText("yellow", "TRIPLICATE") : styleText("cyan", "DUPLICATE");
			const locs = instances.map((i) => `${path.basename(i.path || i.file || "")}:${i.start_line || i.line || 0}`).join(", ");
			return {
				index: String(idx + 1),
				type: typeLabel,
				tokens: String(tokens),
				locations: locs
			};
		});
		console.log(renderBoxTable(dupeCols, dupeRows));
		console.log("");
	}
	if (mirroredDirectories.length > 0) {
		console.log(`\n[Notice] Mirrored directories (${mirroredDirectories.length}):\n`);
		for (const m of mirroredDirectories) console.log(`  • ${m.dir_a} <-> ${m.dir_b} (${m.shared_files.length} shared files, ${m.total_lines} lines)`);
		console.log("");
	}
}
function reportSecurity(top, json, human = false) {
	const data = runFallowCommand("security");
	const rawFindings = (Array.isArray(data?.findings) ? data.findings : []).map((entry) => ({
		path: entry.location.path,
		line: entry.location.line ?? 1,
		cwe: entry.details.cwe ?? void 0,
		kind: entry.details.category ?? entry.rule,
		evidence: entry.details.evidence
	}));
	const config = getAuditConfig();
	const findings = rawFindings.filter((f) => {
		const norm = toPosixRelative(process.cwd(), f.path || "");
		return isInCodeRoots(norm, config);
	});
	if (json) {
		console.log(JSON.stringify({
			totalSecurity: findings.length,
			findings: findings.slice(0, top)
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Security findings: ${findings.length}`);
		for (const f of findings.slice(0, top)) console.log(`  [Security] ${f.path}:${f.line} [CWE-${f.cwe || "?"}] ${f.evidence || f.kind || ""}`);
		return;
	}
	console.log("\n" + renderBanner("SECURITY & CWE VULNERABILITIES (FALLOW)", `Source code findings: ${findings.length}`));
	if (findings.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] 0 security vulnerabilities detected in source code.\n"));
		return;
	}
	console.log(`\n[Notice] Top ${Math.min(top, findings.length)} CWE findings:\n`);
	const secCols = [
		{
			header: "#",
			width: 3,
			align: "center",
			key: "index"
		},
		{
			header: "CWE",
			width: 9,
			align: "center",
			key: "cwe"
		},
		{
			header: "LOCATION",
			width: 25,
			align: "left",
			key: "location"
		},
		{
			header: "DESCRIPTION",
			width: 29,
			align: "left",
			key: "description"
		}
	];
	const secRows = findings.slice(0, top).map((f, idx) => ({
		index: String(idx + 1),
		cwe: styleText("red", `CWE-${f.cwe || "?"}`),
		location: `${f.path}:${f.line}`,
		description: f.evidence || f.kind || ""
	}));
	console.log(renderBoxTable(secCols, secRows));
	console.log("");
}
function formatCycleString(c) {
	const filesList = Array.isArray(c.files) && c.files.length > 0 ? c.files : Array.isArray(c.cycle) ? c.cycle : [];
	return filesList.length > 0 ? filesList.join(" → ") : c.path || "";
}
function printCircularCycles(circular) {
	circular.forEach((c, idx) => {
		console.log(`  [${idx + 1}] ${formatCycleString(c)}`);
	});
}
function parseDeadCodeStructural(data, archData) {
	return {
		unusedFiles: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-file"])),
		unusedExports: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-export"])),
		unusedDeps: getV4DetailsByRules(data, UNUSED_DEP_RULES),
		circular: getV4DetailsByRules(archData, CYCLE_RULES),
		boundaryViolations: getV4DetailsByRules(archData, BOUNDARY_RULES),
		unresolvedImports: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unresolved-import"])),
		unlistedBinaries: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unlisted-binary"]))
	};
}
function extractDuplicateExportAliases(data) {
	return getV4DetailsByRules(data, /* @__PURE__ */ new Set(["duplicate-export-alias"])).map((a) => ({
		export_name: a.export_names?.[0] ?? a.local_name ?? "",
		alias_name: a.export_names?.[1] ?? a.export_names?.[0] ?? "",
		path: a.path,
		line: a.line
	}));
}
function parseDeadCodeComponent(data) {
	return {
		unusedStoreMembers: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-store-member"])),
		unusedClassMembers: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-class-member"])),
		unusedNamespaceMembers: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-namespace-member"])),
		unusedTypes: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-type"])),
		unusedEmits: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-component-emit"])),
		unlistedDeps: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unlisted-dependency"])),
		duplicateExports: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["duplicate-export"])),
		duplicateExportAliases: extractDuplicateExportAliases(data),
		unusedProps: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unused-component-prop"])),
		unrenderedComponents: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unrendered-component"])),
		unprovidedInjects: getV4DetailsByRules(data, /* @__PURE__ */ new Set(["unprovided-inject"]))
	};
}
function parseDeadCodeReportData(data, archData) {
	const structural = parseDeadCodeStructural(data, archData);
	const component = parseDeadCodeComponent(data);
	const totalGranular = structural.unusedFiles.length + structural.unusedExports.length + structural.unusedDeps.length + structural.circular.length + structural.boundaryViolations.length + structural.unlistedBinaries.length + component.unusedStoreMembers.length + component.unusedClassMembers.length + component.unusedNamespaceMembers.length + component.unusedTypes.length + component.unusedEmits.length + component.unlistedDeps.length + component.duplicateExports.length + component.duplicateExportAliases.length + component.unusedProps.length + component.unrenderedComponents.length + component.unprovidedInjects.length;
	return {
		...structural,
		...component,
		totalGranular
	};
}
function renderDeadCodeJson(report, top) {
	console.log(JSON.stringify({
		totalIssues: report.totalGranular,
		unusedFilesCount: report.unusedFiles.length,
		unusedExportsCount: report.unusedExports.length,
		unusedDepsCount: report.unusedDeps.length,
		circularDepsCount: report.circular.length,
		unusedStoreMembersCount: report.unusedStoreMembers.length,
		unusedClassMembersCount: report.unusedClassMembers.length,
		unusedTypesCount: report.unusedTypes.length,
		unusedEmitsCount: report.unusedEmits.length,
		unlistedDepsCount: report.unlistedDeps.length,
		unlistedBinariesCount: report.unlistedBinaries.length,
		duplicateExportsCount: report.duplicateExports.length,
		duplicateExportAliasesCount: report.duplicateExportAliases.length,
		boundaryViolationsCount: report.boundaryViolations.length,
		unusedPropsCount: report.unusedProps.length,
		unusedNamespaceMembersCount: report.unusedNamespaceMembers.length,
		unrenderedComponentsCount: report.unrenderedComponents.length,
		unprovidedInjectsCount: report.unprovidedInjects.length,
		unusedFiles: report.unusedFiles.slice(0, top),
		unusedExports: report.unusedExports.slice(0, top),
		unusedStoreMembers: report.unusedStoreMembers.slice(0, top),
		unusedClassMembers: report.unusedClassMembers.slice(0, top),
		unusedNamespaceMembers: report.unusedNamespaceMembers.slice(0, top),
		unusedTypes: report.unusedTypes.slice(0, top),
		unusedEmits: report.unusedEmits.slice(0, top),
		unlistedDeps: report.unlistedDeps.slice(0, top),
		unlistedBinaries: report.unlistedBinaries.slice(0, top),
		duplicateExports: report.duplicateExports.slice(0, top),
		duplicateExportAliases: report.duplicateExportAliases.slice(0, top),
		boundaryViolations: report.boundaryViolations,
		unusedProps: report.unusedProps.slice(0, top),
		unrenderedComponents: report.unrenderedComponents.slice(0, top),
		unprovidedInjects: report.unprovidedInjects.slice(0, top),
		unusedDeps: report.unusedDeps,
		circular: report.circular
	}, null, 2));
}
function renderDeadCodeSummaryTable(report) {
	const deadCodeCols = [
		{
			header: "CATEGORY / FINDING TYPE",
			width: 49,
			align: "left",
			key: "category"
		},
		{
			header: "FINDINGS",
			width: 13,
			align: "right",
			key: "count"
		},
		{
			header: "STATUS",
			width: 8,
			align: "center",
			key: "status"
		}
	];
	const deadCodeRows = [
		{
			category: "Circular dependencies",
			count: String(report.circular.length),
			status: report.circular.length === 0 ? styleText("green", "OK") : styleText("red", "FAIL")
		},
		{
			category: "Architectural boundaries",
			count: String(report.boundaryViolations.length),
			status: report.boundaryViolations.length === 0 ? styleText("green", "OK") : styleText("red", "FAIL")
		},
		{
			category: "Orphan files",
			count: String(report.unusedFiles.length),
			status: report.unusedFiles.length === 0 ? styleText("green", "OK") : styleText("red", "FAIL")
		},
		{
			category: "Unresolved imports",
			count: String(report.unresolvedImports.length),
			status: report.unresolvedImports.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused dependencies",
			count: String(report.unusedDeps.length),
			status: report.unusedDeps.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused value exports",
			count: String(report.unusedExports.length),
			status: report.unusedExports.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused store members",
			count: String(report.unusedStoreMembers.length),
			status: report.unusedStoreMembers.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused class members",
			count: String(report.unusedClassMembers.length),
			status: report.unusedClassMembers.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused exported types",
			count: String(report.unusedTypes.length),
			status: report.unusedTypes.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unlisted dependencies",
			count: String(report.unlistedDeps.length),
			status: report.unlistedDeps.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unlisted script binaries",
			count: String(report.unlistedBinaries.length),
			status: report.unlistedBinaries.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Duplicate exports",
			count: String(report.duplicateExports.length),
			status: report.duplicateExports.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Duplicate export aliases",
			count: String(report.duplicateExportAliases.length),
			status: report.duplicateExportAliases.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused namespace members",
			count: String(report.unusedNamespaceMembers.length),
			status: report.unusedNamespaceMembers.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Component emits (Vue)",
			count: String(report.unusedEmits.length),
			status: report.unusedEmits.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unused props (Vue SFC)",
			count: String(report.unusedProps.length),
			status: report.unusedProps.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unrendered components",
			count: String(report.unrenderedComponents.length),
			status: report.unrenderedComponents.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		},
		{
			category: "Unprovided injections",
			count: String(report.unprovidedInjects.length),
			status: report.unprovidedInjects.length === 0 ? styleText("green", "OK") : styleText("yellow", "WARN")
		}
	];
	console.log("\n" + renderBoxTable(deadCodeCols, deadCodeRows));
}
function printDeadCodeStructural(report, top) {
	if (report.boundaryViolations.length > 0) {
		console.log("\n[FAIL] Architectural Boundary Violations:");
		report.boundaryViolations.forEach((b, idx) => {
			console.log(`  [${idx + 1}] '${b.from_zone}' -> '${b.to_zone}' in ${b.from_path}:${b.line}`);
			console.log(`       Import: ${b.import_specifier || b.to_path}`);
		});
	}
	if (report.circular.length > 0) {
		console.log("\n[FAIL] Critical Circular Dependencies:");
		printCircularCycles(report.circular);
	}
	if (report.unusedFiles.length > 0) {
		console.log(`\n[WARN] Orphan Files (${report.unusedFiles.length}):`);
		report.unusedFiles.slice(0, top).forEach((f, idx) => console.log(`  [${idx + 1}] ${f.path}`));
	}
	if (report.unusedDeps.length > 0) {
		console.log(`\n[WARN] Unused package.json Dependencies (${report.unusedDeps.length}):`);
		report.unusedDeps.forEach((d) => console.log(`  • ${d.package_name}`));
	}
	if (report.duplicateExports.length > 0) {
		console.log(`\n[WARN] Duplicate Exports (${report.duplicateExports.length}):`);
		report.duplicateExports.forEach((d, idx) => {
			const locs = d.locations?.map((l) => `${l.path}:${l.line}`).join(", ") || "";
			console.log(`  [${idx + 1}] '${d.export_name}' in: ${locs}`);
		});
	}
	if (report.unlistedDeps.length > 0) {
		console.log(`\n[FAIL] Unlisted Dependencies in package.json (${report.unlistedDeps.length}):`);
		report.unlistedDeps.forEach((d, idx) => {
			const firstLoc = d.imported_from?.[0] ? ` (imported in ${d.imported_from[0].path}:${d.imported_from[0].line})` : "";
			console.log(`  [${idx + 1}] '${d.package_name}'${firstLoc}`);
		});
	}
}
function printDeadCodeSymbols(report, top) {
	if (report.unusedEmits.length > 0) {
		console.log(`\n[INFO] Unused Component Emits (${report.unusedEmits.length}):`);
		report.unusedEmits.forEach((e, idx) => {
			console.log(`  [${idx + 1}] ${e.path}:${e.line} -> '${e.component_name}' emit '${e.emit_name}'`);
		});
	}
	if (report.unusedStoreMembers.length > 0) {
		console.log(`\n[INFO] Top Unused Store Members (${Math.min(top, report.unusedStoreMembers.length)} of ${report.unusedStoreMembers.length}):`);
		report.unusedStoreMembers.slice(0, top).forEach((sm, idx) => console.log(`  [${idx + 1}] ${sm.path}:${sm.line} -> ${sm.parent_name}.${sm.member_name}`));
	}
	if (report.unusedClassMembers.length > 0) {
		console.log(`\n[INFO] Top Unused Class Members (${Math.min(top, report.unusedClassMembers.length)} of ${report.unusedClassMembers.length}):`);
		report.unusedClassMembers.slice(0, top).forEach((cm, idx) => console.log(`  [${idx + 1}] ${cm.path}:${cm.line} -> ${cm.parent_name}.${cm.member_name}`));
	}
	if (report.unusedTypes.length > 0) {
		console.log(`\n[INFO] Top Unused Exported Types (${Math.min(top, report.unusedTypes.length)} of ${report.unusedTypes.length}):`);
		report.unusedTypes.slice(0, top).forEach((ut, idx) => console.log(`  [${idx + 1}] ${ut.path}:${ut.line} -> type '${ut.export_name}'`));
	}
	if (report.unusedExports.length > 0) {
		console.log(`\n[INFO] Top Unused Value Exports (${Math.min(top, report.unusedExports.length)} of ${report.unusedExports.length}):`);
		report.unusedExports.slice(0, top).forEach((x, idx) => console.log(`  [${idx + 1}] ${x.path}:${x.line} -> export '${x.export_name}'`));
	}
}
function reportDeadCode(top, json, human = false) {
	const report = parseDeadCodeReportData(runFallowCommand("dead-code"), runFallowCommand("architecture"));
	if (json) {
		renderDeadCodeJson(report, top);
		return;
	}
	if (!human) {
		console.log(`[Fallow] Dead code findings: ${report.totalGranular} (circular: ${report.circular.length}, boundaries: ${report.boundaryViolations.length}, orphan files: ${report.unusedFiles.length}, unused exports: ${report.unusedExports.length})`);
		if (report.boundaryViolations.length > 0) {
			console.log(`  [Boundaries] ${report.boundaryViolations.length} boundary violation(s):`);
			for (const b of report.boundaryViolations.slice(0, top)) console.log(`    • ${b.from_zone} -> ${b.to_zone} in ${b.from_path}:${b.line}`);
		}
		if (report.circular.length > 0) {
			console.log(`  [Circular] ${report.circular.length} cycle(s):`);
			for (const c of report.circular.slice(0, top)) console.log(`    • ${(c.files || c.cycle || []).join(" -> ")}`);
		}
		if (report.unusedFiles.length > 0) {
			console.log(`  [Orphans] ${report.unusedFiles.length} orphan file(s):`);
			for (const f of report.unusedFiles.slice(0, top)) console.log(`    • ${f.path}`);
		}
		return;
	}
	console.log("\n" + renderBanner("DEAD CODE & DEPENDENCIES (FALLOW)", `Total findings: ${report.totalGranular}`));
	renderDeadCodeSummaryTable(report);
	printDeadCodeStructural(report, top);
	printDeadCodeSymbols(report, top);
	console.log("");
}
function reportCircular(json, human = false) {
	const circular = getV4DetailsByRules(runFallowCommand("architecture", ["--only-rules", "cycles"]), CYCLE_RULES);
	if (json) {
		console.log(JSON.stringify({
			circularDepsCount: circular.length,
			circular
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Circular dependencies: ${circular.length}`);
		for (const c of circular) console.log(`  [Circular] ${(c.files || c.cycle || []).join(" -> ")}`);
		return;
	}
	console.log("\n" + renderBanner("CIRCULAR DEPENDENCIES (FALLOW)", `Detected cycles: ${circular.length}`));
	if (circular.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] Zero circular dependencies detected in the project.\n"));
		return;
	}
	console.log("\n[Notice] Detected cycles:\n");
	printCircularCycles(circular);
	console.log("");
}
function reportExports(top, json, human = false) {
	const unusedExports = getV4DetailsByRules(runFallowCommand("dead-code", ["--only-rules", "unused-export"]), /* @__PURE__ */ new Set(["unused-export"]));
	if (json) {
		console.log(JSON.stringify({
			unusedExportsCount: unusedExports.length,
			unusedExports: unusedExports.slice(0, top)
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Unused exports: ${unusedExports.length}`);
		for (const x of unusedExports.slice(0, top)) console.log(`  [Export] ${x.path}:${x.line} -> ${x.export_name}`);
		return;
	}
	console.log("\n" + renderBanner("UNUSED EXPORTS (FALLOW)", `Total unused: ${unusedExports.length}`));
	if (unusedExports.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] 0 unused exports detected.\n"));
		return;
	}
	const showCount = Math.min(top, unusedExports.length);
	console.log(`\n[Notice] Top Unused Exports (${showCount} of ${unusedExports.length}):\n`);
	const expCols = [
		{
			header: "#",
			width: 3,
			align: "center",
			key: "index"
		},
		{
			header: "UNUSED EXPORT",
			width: 28,
			align: "left",
			key: "exportName"
		},
		{
			header: "CODE LOCATION",
			width: 39,
			align: "left",
			key: "location"
		}
	];
	const expRows = unusedExports.slice(0, top).map((x, idx) => ({
		index: String(idx + 1),
		exportName: x.export_name,
		location: `${x.path}:${x.line}`
	}));
	console.log(renderBoxTable(expCols, expRows));
	console.log("");
}
function reportAliases(top, json, human = false) {
	const aliases = extractDuplicateExportAliases(runFallowCommand("dead-code", ["--only-rules", "duplicate-export-alias"]));
	if (json) {
		console.log(JSON.stringify({
			duplicateExportAliasesCount: aliases.length,
			duplicateExportAliases: aliases.slice(0, top)
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Duplicate export aliases: ${aliases.length}`);
		for (const a of aliases.slice(0, top)) console.log(`  [Alias] ${a.path}:${a.line} -> ${a.export_name} as ${a.alias_name}`);
		return;
	}
	console.log("\n" + renderBanner("DUPLICATE EXPORT ALIASES (FALLOW)", `Total aliases: ${aliases.length}`));
	if (aliases.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] 0 duplicate export aliases detected.\n"));
		return;
	}
	const showCount = Math.min(top, aliases.length);
	console.log(`\n[Notice] Top Duplicate Export Aliases (${showCount} of ${aliases.length}):\n`);
	const aliasCols = [
		{
			header: "#",
			width: 3,
			align: "center",
			key: "index"
		},
		{
			header: "ORIGINAL EXPORT",
			width: 22,
			align: "left",
			key: "exportName"
		},
		{
			header: "ALIAS NAME",
			width: 22,
			align: "left",
			key: "aliasName"
		},
		{
			header: "LOCATION",
			width: 25,
			align: "left",
			key: "location"
		}
	];
	const aliasRows = aliases.slice(0, top).map((a, idx) => ({
		index: String(idx + 1),
		exportName: a.export_name,
		aliasName: a.alias_name,
		location: `${a.path}:${a.line}`
	}));
	console.log(renderBoxTable(aliasCols, aliasRows));
	console.log("");
}
function reportBoundaries(json, human = false) {
	const boundaries = getV4DetailsByRules(runFallowCommand("architecture", ["--only-rules", "boundaries"]), BOUNDARY_RULES);
	if (json) {
		console.log(JSON.stringify({
			totalBoundaries: boundaries.length,
			violations: boundaries
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Architectural boundary violations: ${boundaries.length}`);
		for (const b of boundaries) console.log(`  [Boundary] ${b.from_zone} -> ${b.to_zone} in ${b.from_path}:${b.line} (${b.import_specifier || b.to_path})`);
		return;
	}
	console.log("\n" + renderBanner("ARCHITECTURAL BOUNDARIES (FALLOW)", `Violations detected: ${boundaries.length}`));
	if (boundaries.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] 0 architectural boundary violations. Layer architecture is 100% isolated.\n"));
		return;
	}
	console.log("\n[Notice] Detected violations:\n");
	const bndCols = [
		{
			header: "#",
			width: 3,
			align: "center",
			key: "index"
		},
		{
			header: "LAYER TRANSITION",
			width: 28,
			align: "left",
			key: "transition"
		},
		{
			header: "CODE LOCATION",
			width: 39,
			align: "left",
			key: "location"
		}
	];
	const bndRows = boundaries.map((b, idx) => ({
		index: String(idx + 1),
		transition: `${b.from_zone} → ${b.to_zone}`,
		location: `${b.from_path}:${b.line}`
	}));
	console.log(renderBoxTable(bndCols, bndRows));
	console.log("");
}
function reportSharedState(options) {
	const json = options.json;
	const human = options.human ?? false;
	const data = runFallowCommand("architecture", ["--shared-state"]);
	const importedWrites = data?.imported_writes || [];
	const globals = data?.globals || [];
	const totalFindings = importedWrites.length + globals.length;
	if (json) {
		console.log(JSON.stringify({
			totalSharedStateFindings: totalFindings,
			imported_writes: importedWrites,
			globals
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Shared state findings: ${totalFindings}`);
		for (const w of importedWrites) console.log(`  [ImportedWrite] ${(w.property ?? []).join(".")} modified in ${w.writer?.path}:${w.writer?.line}`);
		for (const g of globals) console.log(`  [SharedGlobal] ${g.name} (readers: ${g.readers?.length ?? 0}, writers: ${g.writers?.length ?? 0})`);
		return;
	}
	console.log("\n" + renderBanner("SHARED STATE ARCHITECTURE (FALLOW)", `Findings: ${totalFindings}`));
	if (totalFindings === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] 0 shared mutable state issues detected across architecture boundaries.\n"));
		return;
	}
	if (importedWrites.length > 0) {
		console.log("\n[Notice] Imported property writes:\n");
		const writeCols = [
			{
				header: "#",
				width: 4,
				align: "center",
				key: "index"
			},
			{
				header: "PROPERTY PATH",
				width: 34,
				align: "left",
				key: "property"
			},
			{
				header: "WRITER LOCATION",
				width: 34,
				align: "left",
				key: "location"
			}
		];
		const writeRows = importedWrites.map((w, idx) => ({
			index: String(idx + 1),
			property: (w.property ?? []).join("."),
			location: `${w.writer?.path || "unknown"}:${w.writer?.line ?? 0}`
		}));
		console.log(renderBoxTable(writeCols, writeRows));
	}
	if (globals.length > 0) {
		console.log("\n[Notice] Shared global variables:\n");
		const globalCols = [
			{
				header: "#",
				width: 4,
				align: "center",
				key: "index"
			},
			{
				header: "GLOBAL NAME",
				width: 28,
				align: "left",
				key: "name"
			},
			{
				header: "READERS",
				width: 18,
				align: "center",
				key: "readers"
			},
			{
				header: "WRITERS",
				width: 18,
				align: "center",
				key: "writers"
			}
		];
		const globalRows = globals.map((g, idx) => ({
			index: String(idx + 1),
			name: g.name || "unknown",
			readers: String(g.readers?.length ?? 0),
			writers: String(g.writers?.length ?? 0)
		}));
		console.log(renderBoxTable(globalCols, globalRows));
	}
	console.log("");
}
function resolveMutationMode(category, options) {
	const pos = options.positionals ?? [];
	if (category === "mutation-tasks" || pos.includes("tasks")) return "tasks";
	if (pos.includes("inspect") || options.mutation?.mutant) return "inspect";
	if (pos.includes("recheck")) return "recheck";
	if (pos.includes("run")) return "run";
	if (pos.includes("export")) return "export";
	return "plan";
}
function buildMutationSubArgs(mode, mutationOptions) {
	if (mode === "tasks") return ["tasks"];
	if (mode === "export") return ["export"];
	if (mode === "inspect" && mutationOptions?.mutant) return ["inspect", mutationOptions.mutant];
	if (mode === "recheck") return mutationOptions?.allowDirty ? ["--recheck", "--allow-dirty"] : ["--recheck"];
	if (mode === "run") {
		const args = [];
		if (mutationOptions?.base) args.push("--base", mutationOptions.base);
		if (mutationOptions?.allowDirty) args.push("--allow-dirty");
		return args;
	}
	return mutationOptions?.base ? [
		"--plan",
		"--base",
		mutationOptions.base
	] : ["--plan"];
}
function emitMutationError(errorMessage, json, data) {
	if (json) console.log(JSON.stringify(data ?? {
		error: true,
		message: errorMessage
	}, null, 2));
	else console.error(`[Error] ${errorMessage}`);
	process.exitCode = 1;
}
function buildMutationFallowConfigPath(projectRoot) {
	const fallowRcPath = path.join(projectRoot, ".fallowrc.json");
	if (!fsSync.existsSync(fallowRcPath)) return null;
	let parsed;
	try {
		const raw = fsSync.readFileSync(fallowRcPath, "utf8");
		const obj = JSON.parse(raw);
		if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
		parsed = obj;
	} catch {
		return null;
	}
	const ignorePatterns = parsed.ignorePatterns;
	if (!Array.isArray(ignorePatterns) || ignorePatterns.length === 0) return null;
	const testRoots = (getAuditConfig(projectRoot).paths?.testRoots ?? []).map((r) => normalizePosixPath(r).replace(/\/+$/, "")).filter(Boolean);
	if (testRoots.length === 0) return null;
	const testIgnoreGlobs = testRoots.flatMap((root) => [root, `${root}/**`]);
	const filtered = ignorePatterns.filter((entry) => typeof entry === "string" && !testIgnoreGlobs.includes(entry));
	if (filtered.length === ignorePatterns.length) return null;
	const scratchDir = path.join(projectRoot, "scratch");
	fsSync.mkdirSync(scratchDir, { recursive: true });
	const tempPath = path.join(scratchDir, `fallow-mutation-${process.pid}-${Temporal.Now.instant().epochMilliseconds}.json`);
	const nextConfig = {
		...parsed,
		ignorePatterns: filtered
	};
	fsSync.writeFileSync(tempPath, JSON.stringify(nextConfig, null, 2), "utf8");
	return tempPath;
}
function reportMutation(category, options) {
	const json = options.json;
	const human = options.human ?? false;
	const mode = resolveMutationMode(category, options);
	if (mode === "inspect" && !options.mutation?.mutant) {
		emitMutationError("Missing required mutant=<id> for mutation inspect mode.", json);
		return;
	}
	if ((mode === "recheck" || mode === "run") && !json) console.log(`[Warning] Running fallow mutation (${mode}) executes the project test suite against mutants.`);
	const subArgs = buildMutationSubArgs(mode, options.mutation);
	const mutationConfigPath = !customFallowRunner && !subArgs.includes("--config") ? buildMutationFallowConfigPath(process.cwd()) : null;
	if (mutationConfigPath) subArgs.push("--config", mutationConfigPath);
	let data = null;
	try {
		data = runFallowCommand("mutation", subArgs);
	} finally {
		if (mutationConfigPath) try {
			fsSync.unlinkSync(mutationConfigPath);
		} catch {}
	}
	if (!data || data.error) {
		emitMutationError(data?.message ?? "Fallow mutation command failed.", json, data);
		return;
	}
	if (json) {
		console.log(JSON.stringify(data, null, 2));
		return;
	}
	const kind = data.kind ?? `mutation-${mode}`;
	const counts = data.counts ?? data.summary?.counts;
	const totalPlanned = counts?.planned ?? counts?.total ?? data.summary?.tasks ?? (data.mutant_id ? 1 : 0);
	const scoreValue = data.summary?.score ?? data.score;
	if (!human) {
		console.log(`[Fallow] Mutation mode: ${kind} | Planned: ${totalPlanned} | Pending: ${counts?.pending ?? data.summary?.tasks ?? 0}`);
		return;
	}
	console.log("\n" + renderBanner("TEST MUTATION ANALYSIS (FALLOW)", `Mode: ${kind} | Planned: ${totalPlanned} | Score: ${scoreValue ?? "N/A"}`));
	const listMutants = data.mutants ?? data.tasks ?? [];
	const flatInspectMutant = data.mutant_id ? [data] : [];
	const mutants = listMutants.length > 0 ? listMutants : flatInspectMutant;
	if (mutants.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] 0 open mutation tasks. Test suite coverage matches current change scope.\n"));
		return;
	}
	const mutCols = [
		{
			header: "#",
			width: 4,
			align: "center",
			key: "index"
		},
		{
			header: "OPERATOR",
			width: 24,
			align: "left",
			key: "operator"
		},
		{
			header: "LOCATION",
			width: 32,
			align: "left",
			key: "location"
		},
		{
			header: "STATUS",
			width: 14,
			align: "center",
			key: "status"
		}
	];
	const mutRows = mutants.slice(0, DEFAULT_TOP_LIMIT).map((m, idx) => ({
		index: String(idx + 1),
		operator: m.operator || "unknown",
		location: `${m.file || "unknown"}:${m.line ?? 0}`,
		status: m.report_status ?? m.disposition ?? m.status ?? "planned"
	}));
	console.log(renderBoxTable(mutCols, mutRows));
	console.log("");
}
function countArrayItems(record, key) {
	if (!record) return 0;
	const val = record[key];
	return Array.isArray(val) ? val.length : 0;
}
function extractHealthMetrics(healthData) {
	return {
		maintainability: (healthData && typeof healthData.vital_signs === "object" && healthData.vital_signs !== null ? healthData.vital_signs : null)?.maintainability_avg ?? 0,
		complexityCount: getV4FindingsByRules(healthData, COMPLEXITY_RULES).length,
		largeCount: countArrayItems(healthData, "large_functions"),
		targetsCount: countArrayItems(healthData, "targets"),
		hotspotsCount: countArrayItems(healthData, "hotspots")
	};
}
function extractDeadCodeMetrics(deadCodeData, archData) {
	const unusedDeps = getV4FindingsByRules(deadCodeData, UNUSED_DEP_RULES).length;
	return {
		circularCount: getV4FindingsByRules(archData, CYCLE_RULES).length,
		boundaryCount: getV4FindingsByRules(archData, BOUNDARY_RULES).length,
		unusedFilesCount: getV4FindingsByRules(deadCodeData, /* @__PURE__ */ new Set(["unused-file"])).length,
		unusedExportsCount: getV4FindingsByRules(deadCodeData, /* @__PURE__ */ new Set(["unused-export"])).length,
		unresolvedImportsCount: getV4FindingsByRules(deadCodeData, /* @__PURE__ */ new Set(["unresolved-import"])).length,
		unusedDepsCount: unusedDeps
	};
}
function collectSummaryMetrics() {
	const health = extractHealthMetrics(runFallowCommand("health"));
	const archData = runFallowCommand("architecture");
	const deadCode = extractDeadCodeMetrics(runFallowCommand("dead-code"), archData);
	const dupesData = runFallowCommand("duplication");
	const securityData = runFallowCommand("security");
	const dupeGroupsCount = getV4FindingsByRules(dupesData, DUPE_RULES).length;
	const securityCount = getV4Findings(securityData).length;
	const totalWarnings = health.complexityCount + health.largeCount + health.targetsCount + deadCode.unusedFilesCount + deadCode.unusedExportsCount + deadCode.unresolvedImportsCount + deadCode.unusedDepsCount + dupeGroupsCount + securityCount;
	return {
		...health,
		...deadCode,
		dupeGroupsCount,
		securityCount,
		totalWarnings
	};
}
function printJsonSummary(m) {
	console.log(JSON.stringify({
		maintainability: m.maintainability,
		totalQualityIndicators: m.totalWarnings,
		health: {
			complexityHotspots: m.complexityCount,
			largeFunctions: m.largeCount,
			refactoringTargets: m.targetsCount,
			churnHotspots: m.hotspotsCount
		},
		deadCode: {
			circularDependencies: m.circularCount,
			boundaryViolations: m.boundaryCount,
			unusedFiles: m.unusedFilesCount,
			unusedExports: m.unusedExportsCount,
			unresolvedImports: m.unresolvedImportsCount,
			unusedDependencies: m.unusedDepsCount
		},
		dupes: { cloneGroups: m.dupeGroupsCount },
		security: { findings: m.securityCount }
	}, null, 2));
}
function printTableSummary(m, human = false) {
	const maintStr = m.maintainability > 0 ? `${m.maintainability.toFixed(1)} / 100` : "-";
	if (!human) {
		console.log(`[Fallow] Maintainability: ${maintStr} | Quality Indicators: ${m.totalWarnings}`);
		console.log(`  • Complexity: ${m.complexityCount} hotspots | Large functions: ${m.largeCount} | Refactor targets: ${m.targetsCount} | Churn: ${m.hotspotsCount}`);
		console.log(`  • Dead code: ${m.unusedFilesCount} orphan files | ${m.unusedExportsCount} unused exports | ${m.unusedDepsCount} unused deps`);
		console.log(`  • Architecture: ${m.boundaryCount} boundary violations | ${m.circularCount} circular deps | ${m.dupeGroupsCount} clone groups | ${m.securityCount} security findings`);
		return;
	}
	console.log("\n" + renderBanner("CODEBASE INTELLIGENCE DASHBOARD (FALLOW)", `Maintainability Index: ${maintStr}`));
	const sumCols = [{
		header: "PROJECT METRIC / INDICATOR",
		width: 56,
		align: "left",
		key: "metric"
	}, {
		header: "VALUE",
		width: 14,
		align: "right",
		key: "value"
	}];
	const sumRows = [
		{
			metric: "Code maintainability index (Fallow)",
			value: maintStr
		},
		{
			metric: "High complexity functions (cognitive/cyclomatic)",
			value: String(m.complexityCount)
		},
		{
			metric: "Large functions (>60 LOC)",
			value: String(m.largeCount)
		},
		{
			metric: "Files with high churn / change hotspots",
			value: String(m.hotspotsCount)
		},
		{
			metric: "Recommended refactoring targets",
			value: String(m.targetsCount)
		},
		{
			metric: "Orphan / unreachable files",
			value: String(m.unusedFilesCount)
		},
		{
			metric: "Unused value exports",
			value: String(m.unusedExportsCount)
		},
		{
			metric: "Unresolved imports",
			value: String(m.unresolvedImportsCount)
		},
		{
			metric: "Unused package.json dependencies",
			value: String(m.unusedDepsCount)
		},
		{
			metric: "Critical circular dependencies",
			value: String(m.circularCount)
		},
		{
			metric: "Architectural boundary violations",
			value: String(m.boundaryCount)
		},
		{
			metric: "Duplicated / cloned code blocks",
			value: String(m.dupeGroupsCount)
		},
		{
			metric: "Security candidates (CWE in src/)",
			value: String(m.securityCount)
		}
	];
	console.log("\n" + renderBoxTable(sumCols, sumRows));
	console.log("\nAVAILABLE COMMANDS IN NPM:");
	console.log("─────────────────────────────────────────────────────────────────────────────");
	console.log("  • npm run auditor:complexity         → Cyclomatic and cognitive complexity report");
	console.log("  • npm run auditor:fallow:dupes       → Cloned code detection");
	console.log("  • npm run auditor:fallow:circular    → Circular dependency detection");
	console.log("  • npm run auditor:fallow:exports     → Unused exports detection");
	console.log("  • npm run auditor:fallow:security    → Security and CWE audit");
	console.log("  • npm run auditor:fallow:dead-code   → Dead code and dependencies detection");
	console.log("  • npm run auditor:fallow:boundaries  → Architectural boundaries audit");
	console.log("  • npm run auditor:fallow:cloud       → Fallow Cloud device login and status");
	console.log("  • npm run auditor                    → Unified audit suite");
	console.log("─────────────────────────────────────────────────────────────────────────────\n");
}
function reportAllSummary(json, human = false) {
	const metrics = collectSummaryMetrics();
	if (json) printJsonSummary(metrics);
	else printTableSummary(metrics, human);
}
function reportCoverageGaps(top, json, human = false) {
	const rawGaps = runFallowCommand("health", ["--coverage-gaps"])?.coverage_gaps;
	const isArray = Array.isArray(rawGaps);
	const gaps = isArray ? rawGaps : rawGaps?.exports ?? [];
	const summary = !isArray ? rawGaps?.summary : void 0;
	if (json) {
		console.log(JSON.stringify({
			summary,
			totalGaps: gaps.length,
			gaps: gaps.slice(0, top)
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Coverage gaps: ${gaps.length}`);
		for (const g of gaps.slice(0, top)) console.log(`  [Gap] ${g.path || "General"}:${g.line || 1} -> ${g.export_name || "export"} (${g.actions?.[0]?.note || "Runtime export without test references"})`);
		return;
	}
	const subtitle = summary?.file_coverage_pct !== void 0 ? `Coverage: ${summary.file_coverage_pct}% (${summary.covered_files}/${summary.runtime_files} files) • Gaps: ${gaps.length}` : `Reachable exports without tests: ${gaps.length}`;
	console.log("\n" + renderBanner("TEST COVERAGE GAPS (FALLOW COVERAGE GAPS)", subtitle));
	if (gaps.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] No coverage gaps detected in reachable exports.\n"));
		return;
	}
	const rows = gaps.slice(0, top).map((item, idx) => {
		const loc = `${item.path || "General"}:${item.line || 1}`;
		const name = styleText("cyan", item.export_name || "export");
		const note = item.actions?.[0]?.note || "Runtime export without test references";
		return {
			index: String(idx + 1),
			location: loc,
			name,
			note
		};
	});
	console.log("\n" + renderBoxTable([
		{
			header: "#",
			width: 3,
			align: "center",
			key: "index"
		},
		{
			header: "LOCATION",
			width: 38,
			align: "left",
			key: "location"
		},
		{
			header: "SYMBOL / EXPORT",
			width: 24,
			align: "left",
			key: "name"
		},
		{
			header: "COVERAGE STATUS",
			width: 44,
			align: "left",
			key: "note"
		}
	], rows));
	console.log();
}
function executeComplexityReport(jsonOutput) {
	const currentDir = import.meta.filename ? path.dirname(import.meta.filename) : path.resolve(process.cwd(), "src/cli");
	const compScript = path.resolve(currentDir, "report_complexity.ts");
	execSync(`node --permission --allow-fs-read=* --allow-child-process "${compScript}" ${jsonOutput ? "json" : ""}`, { stdio: "inherit" });
}
function reportSuppressions(top, json, human = false) {
	const data = runFallowCommand("suppressions");
	const files = data?.files ?? [];
	const summary = data?.summary;
	const flattened = [];
	for (const f of files) for (const s of f.suppressions || []) flattened.push({
		path: f.path,
		suppression: s
	});
	if (json) {
		console.log(JSON.stringify({
			summary,
			total: flattened.length,
			suppressions: flattened.slice(0, top)
		}, null, 2));
		return;
	}
	if (!human) {
		console.log(`[Fallow] Active suppressions: ${flattened.length} (unjustified: ${summary?.without_reason ?? 0}, stale: ${summary?.stale ?? 0})`);
		for (const item of flattened.slice(0, top)) console.log(`  [Suppression] ${item.path}:${item.suppression.line} [${item.suppression.kind}] reason: ${item.suppression.reason || "unjustified"}`);
		return;
	}
	const sub = summary ? `Total: ${summary.total ?? flattened.length} • Without justification: ${summary.without_reason ?? 0} • Stale: ${summary.stale ?? 0}` : `Total: ${flattened.length}`;
	console.log("\n" + renderBanner("ACTIVE SUPPRESSIONS INVENTORY (FALLOW SUPPRESSIONS)", sub));
	if (flattened.length === 0) {
		console.log("\n  " + styleText(["bold", "green"], "[OK] No active suppression comments or rules found.\n"));
		return;
	}
	const cols = [
		{
			header: "#",
			width: 3,
			align: "center",
			key: "index"
		},
		{
			header: "LOCATION",
			width: 32,
			align: "left",
			key: "location"
		},
		{
			header: "TYPE / RULE",
			width: 18,
			align: "left",
			key: "kind"
		},
		{
			header: "LEVEL",
			width: 8,
			align: "center",
			key: "level"
		},
		{
			header: "JUSTIFICATION",
			width: 38,
			align: "left",
			key: "reason"
		}
	];
	const rows = flattened.slice(0, top).map((item, idx) => {
		const loc = `${item.path}:${item.suppression.line}`;
		const kind = styleText("cyan", item.suppression.kind || "unknown");
		const level = item.suppression.level || "line";
		const reasonText = item.suppression.reason ? item.suppression.reason : styleText("yellow", "Unjustified");
		return {
			index: String(idx + 1),
			location: loc,
			kind,
			level,
			reason: reasonText
		};
	});
	console.log("\n" + renderBoxTable(cols, rows));
	console.log();
}
function reportViz(json, human = false) {
	const fallowBin = resolveFallowBinary(process.cwd()) ?? path.resolve(process.cwd(), "node_modules/fallow/bin/fallow");
	const scratchDir = path.resolve(process.cwd(), "scratch");
	const targetHtml = path.resolve(scratchDir, "fallow_map.html");
	const defaultHtml = path.resolve(process.cwd(), "fallow-viz.html");
	if (!fsSync.existsSync(scratchDir)) fsSync.mkdirSync(scratchDir, { recursive: true });
	try {
		if (customFallowRunner) {
			fsSync.writeFileSync(targetHtml, "<html><body>Mock Viz</body></html>", "utf-8");
			if (json) console.log(JSON.stringify({
				success: true,
				outputPath: "scratch/fallow_map.html",
				message: "Mock viz generated"
			}, null, 2));
			else console.log("[Fallow] Visual map generated at: scratch/fallow_map.html");
			return;
		}
		const cmd = `node "${fallowBin}" viz --no-open --out "${targetHtml}"`;
		const stdout = execSync(cmd, {
			cwd: process.cwd(),
			encoding: "utf8",
			stdio: [
				"pipe",
				"pipe",
				"pipe"
			],
			maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES
		});
		if (fsSync.existsSync(defaultHtml)) {
			if (!fsSync.existsSync(targetHtml)) fsSync.copyFileSync(defaultHtml, targetHtml);
			fsSync.unlinkSync(defaultHtml);
		}
		if (json) {
			console.log(JSON.stringify({
				success: true,
				outputPath: "scratch/fallow_map.html",
				message: stdout.trim()
			}, null, 2));
			return;
		}
		if (!human) {
			console.log("[Fallow] Interactive codebase map generated at: scratch/fallow_map.html");
			return;
		}
		console.log("\n" + renderBanner("INTERACTIVE CODEBASE MAP (FALLOW VIZ)", "Interactive HTML visualization"));
		console.log("\n  " + styleText(["bold", "green"], "[OK] Interactive map generated successfully!\n"));
		console.log(`  Generated file: ${styleText("cyan", "scratch/fallow_map.html")}`);
		console.log(`  Open it in your browser to inspect.\n`);
	} catch (err) {
		if (json) {
			console.log(JSON.stringify({
				success: false,
				error: err instanceof Error ? err.message : String(err)
			}, null, 2));
			return;
		}
		console.error(styleText("red", `Error generating fallow viz: ${err instanceof Error ? err.message : String(err)}`));
	}
}
function runCustomCloudRunner(subAction, extra, flags) {
	const { json, human } = flags;
	if (!customFallowRunner) return false;
	const extraArgs = [subAction, ...extra.repo ? ["--repo", extra.repo] : []];
	const res = customFallowRunner("cloud", extraArgs);
	if (res === null) {
		process.exitCode = 1;
		if (json) console.log(JSON.stringify({
			success: false,
			error: "Cloud operation failed"
		}, null, 2));
		else console.error(styleText("red", "[Fallow Cloud] Operation failed"));
		return true;
	}
	if (json) console.log(JSON.stringify(res, null, 2));
	else {
		if (human) console.log("\n" + renderBanner("FALLOW CLOUD & PRODUCTION TELEMETRY", "Device-flow authentication and status"));
		console.log(`[Fallow Cloud] Executing '${subAction}'${extra.repo ? ` for repo '${extra.repo}'` : ""} via Fallow CLI...`);
	}
	return true;
}
function executeCloudJson(options) {
	try {
		const args = [
			options.fallowBin,
			"cloud",
			options.subAction,
			...options.repo ? ["--repo", options.repo] : [],
			"--format",
			"json"
		];
		const proc = spawnSync(process.execPath, args, {
			cwd: process.cwd(),
			encoding: "utf8",
			stdio: [
				"pipe",
				"pipe",
				"pipe"
			]
		});
		if (proc.status !== 0) {
			process.exitCode = 1;
			const errorMsg = proc.stderr?.trim() || proc.error?.message || "Cloud operation failed";
			console.log(JSON.stringify({
				success: false,
				error: errorMsg
			}, null, 2));
			return;
		}
		console.log((proc.stdout ?? "").trim());
	} catch (e) {
		process.exitCode = 1;
		console.log(JSON.stringify({
			success: false,
			error: e instanceof Error ? e.message : String(e)
		}, null, 2));
	}
}
function executeCloudTerminal(options) {
	if (options.human) console.log("\n" + renderBanner("FALLOW CLOUD & PRODUCTION TELEMETRY", "Device-flow authentication and status"));
	console.log(`[Fallow Cloud] Executing '${options.subAction}'${options.repo ? ` for repo '${options.repo}'` : ""} via Fallow CLI...`);
	try {
		const args = [
			options.fallowBin,
			"cloud",
			options.subAction,
			...options.repo ? ["--repo", options.repo] : []
		];
		const proc = spawnSync(process.execPath, args, {
			cwd: process.cwd(),
			stdio: "inherit"
		});
		if (proc.status !== 0) {
			process.exitCode = 1;
			console.error(styleText("red", `[Fallow Cloud] Operation failed: ${proc.error?.message ?? `Exit code ${proc.status}`}`));
		}
	} catch (err) {
		process.exitCode = 1;
		console.error(styleText("red", `[Fallow Cloud] Operation failed: ${err instanceof Error ? err.message : String(err)}`));
	}
}
function reportCloud(json, human = false, extra = { positionals: [] }) {
	const fallowBin = resolveFallowBinary(process.cwd()) ?? path.resolve(process.cwd(), "node_modules/fallow/bin/fallow");
	const subAction = extra.positionals.find((p) => p === "logout" || p === "login") ?? "login";
	if (runCustomCloudRunner(subAction, extra, {
		json,
		human
	})) return;
	const options = {
		fallowBin,
		subAction,
		repo: extra.repo,
		json,
		human
	};
	if (json) {
		executeCloudJson(options);
		return;
	}
	executeCloudTerminal(options);
}
function reportDoctor(json, human = false) {
	const data = runFallowCommand("doctor");
	if (json) {
		console.log(JSON.stringify(data ?? {}, null, 2));
		return data?.status === "fail" ? 2 : 0;
	}
	const checks = data?.checks ?? [];
	const summary = data?.summary ?? {
		pass: 0,
		warn: 0,
		fail: 0
	};
	const overallStatus = data?.status ?? "pass";
	if (!human) {
		console.log(`[Fallow Doctor] Status: ${overallStatus.toUpperCase()} (pass: ${summary.pass}, warn: ${summary.warn}, fail: ${summary.fail})`);
		for (const c of checks) if (c.status !== "pass") {
			const rem = c.remediation?.command ? ` | Remediation: ${c.remediation.command}` : "";
			console.log(`  [${c.status.toUpperCase()}] ${c.id}: ${c.message}${rem}`);
		}
		return overallStatus === "fail" ? 2 : 0;
	}
	console.log("\n" + renderBanner("PROJECT SETUP HEALTH & PREFLIGHT (FALLOW DOCTOR)", `Status: ${overallStatus.toUpperCase()} | Pass: ${summary.pass} | Warn: ${summary.warn} | Fail: ${summary.fail}`));
	const doctorCols = [
		{
			header: "CHECK ID",
			width: 14,
			align: "left",
			key: "id"
		},
		{
			header: "STATUS",
			width: 10,
			align: "center",
			key: "status"
		},
		{
			header: "MESSAGE & REMEDIATION",
			width: 54,
			align: "left",
			key: "message"
		}
	];
	const doctorRows = checks.map((c) => {
		let statusText;
		if (c.status === "pass") statusText = styleText("green", "PASS");
		else if (c.status === "warn") statusText = styleText("yellow", "WARN");
		else if (c.status === "fail") statusText = styleText("red", "FAIL");
		else statusText = styleText("dim", "SKIPPED");
		const rem = c.remediation?.command ? `\n   -> Fix: ${c.remediation.command}` : "";
		return {
			id: c.id,
			status: statusText,
			message: `${c.message}${rem}`
		};
	});
	console.log("\n" + renderBoxTable(doctorCols, doctorRows) + "\n");
	return overallStatus === "fail" ? 2 : 0;
}
const handleMutationReport = (_top, json, human, extra) => reportMutation("mutation", {
	json,
	human,
	positionals: extra.positionals,
	mutation: extra.mutation
});
const REPORT_DISPATCH_MAP = {
	doctor: (_top, json, human) => reportDoctor(json, human),
	aliases: (top, json, human) => reportAliases(top, json, human),
	dupes: (top, json, human) => reportDupes(top, json, human),
	duplicates: (top, json, human) => reportDupes(top, json, human),
	security: (top, json, human) => reportSecurity(top, json, human),
	cwe: (top, json, human) => reportSecurity(top, json, human),
	circular: (_top, json, human) => reportCircular(json, human),
	"circular-deps": (_top, json, human) => reportCircular(json, human),
	exports: (top, json, human) => reportExports(top, json, human),
	"unused-exports": (top, json, human) => reportExports(top, json, human),
	"dead-code": (top, json, human) => reportDeadCode(top, json, human),
	deadcode: (top, json, human) => reportDeadCode(top, json, human),
	unused: (top, json, human) => reportDeadCode(top, json, human),
	boundaries: (_top, json, human) => reportBoundaries(json, human),
	architecture: (_top, json, human) => reportBoundaries(json, human),
	boundary: (_top, json, human) => reportBoundaries(json, human),
	"shared-state": (_top, json, human) => reportSharedState({
		json,
		human
	}),
	sharedstate: (_top, json, human) => reportSharedState({
		json,
		human
	}),
	mutation: handleMutationReport,
	"mutation-tasks": (_top, json, human, extra) => reportMutation("mutation-tasks", {
		json,
		human,
		positionals: extra.positionals,
		mutation: extra.mutation
	}),
	mutants: handleMutationReport,
	"coverage-gaps": (top, json, human) => reportCoverageGaps(top, json, human),
	coverage_gaps: (top, json, human) => reportCoverageGaps(top, json, human),
	gaps: (top, json, human) => reportCoverageGaps(top, json, human),
	guard: (_top, json, _human, extra) => {
		const posArgs = extra.positionals.filter((a) => a !== "guard");
		return runGuardReport(process.cwd(), posArgs, { json });
	},
	flags: (top, json, _human, extra) => {
		return runFlagsReport(process.cwd(), {
			retirement: extra.retirement,
			top,
			json
		});
	},
	suppressions: (top, json, human) => reportSuppressions(top, json, human),
	"stale-suppressions": (top, json, human) => reportSuppressions(top, json, human),
	viz: (_top, json, human) => reportViz(json, human),
	cloud: (_top, json, human, extra) => reportCloud(json, human, extra),
	complexity: (_top, json) => executeComplexityReport(json)
};
function runFallowReportCli() {
	const { category, top, jsonOutput, human, retirement, positionals, repo, mutation } = parseCommandLineArgs();
	const handler = REPORT_DISPATCH_MAP[category];
	const exitCode = handler ? handler(top, jsonOutput, human, {
		retirement,
		positionals,
		repo,
		mutation
	}) ?? process.exitCode ?? 0 : (reportAllSummary(jsonOutput, human), process.exitCode ?? 0);
	if (exitCode !== 0) process.exit(exitCode);
}
if (isMainModule(import.meta.url)) {
	bootstrapCliProject();
	runFallowReportCli();
}
export { buildMutationFallowConfigPath, runFallowReportCli, setFallowCommandRunner };
