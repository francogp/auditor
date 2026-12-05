import { loadAuditConfig } from "../auditConfigLoader.js";
import fsSync from "node:fs";
import path from "node:path";
import { styleText } from "node:util";
import "../auditConfig.js";
import { COMMON_CLI_ARGS, defineCommand, getProcessCliArgs, parseCittyArgs, resolveHumanModeFromArgs } from "../cli/cittyHarness.js";
import { renderBanner, renderBoxTable } from "../unifiedTheme.js";
import { scanProjectSourceFiles } from "./refactorFileScanner.js";
import { applyPlanFileWithWorktreeVerification } from "./worktreeSandbox.js";
// src/core/refactor/refactorCliHarness.ts
/**
* src/core/refactor/refactorCliHarness.ts
*
* Generic CLI execution harness for Auditor interactive refactoring tools.
* Powered by Citty (`cittyHarness.ts`) for declarative argument parsing,
* Dirac micro-context rendering, Box-Drawing tables, and safe Git Worktree application.
*/
const MAX_DISPLAY_FILE_PATH_LENGTH = 44;
const REFACTOR_SUBCOMMANDS = /* @__PURE__ */ new Set([
	"discover",
	"inspect",
	"plan",
	"apply",
	"help"
]);
const REFACTOR_POSITIONAL_CLI_ARGS = {
	subcommand: {
		type: "positional",
		required: false,
		description: "Subcommand to execute (discover, inspect, plan, apply, help)",
		default: "discover"
	},
	target: {
		type: "positional",
		required: false,
		description: "Target file to inspect/plan or plan JSON to apply"
	}
};
const REFACTOR_HARNESS_ARGS = {
	...COMMON_CLI_ARGS,
	...REFACTOR_POSITIONAL_CLI_ARGS,
	file: {
		type: "string",
		description: "Target file path to inspect or plan"
	},
	plan: {
		type: "string",
		description: "Path to declarative refactor plan JSON"
	},
	write: {
		type: "string",
		description: "Output file path to save the generated declarative plan JSON"
	},
	worktree: {
		type: "boolean",
		description: "Execute and verify mutation inside an ephemeral Git Worktree",
		default: false
	}
};
function formatCliRelativeFilePath(relPath) {
	if (relPath.length <= MAX_DISPLAY_FILE_PATH_LENGTH) return relPath;
	return `...${relPath.slice(-41)}`;
}
function renderHarnessHelp(def) {
	console.log(renderBanner(def.bannerTitle, def.bannerSubtitle));
	const scriptAlias = def.toolName.replace(/^auditor-/, "auditor:");
	console.log(`
Direct usage (binary in node_modules/.bin):
  ${def.toolName} discover [--project <path>] [--human]
  ${def.toolName} inspect <file> [--project <path>]
  ${def.toolName} plan [<file>] [--write <path>] [--project <path>]
  ${def.toolName} apply <plan.json> [--worktree] [--project <path>]
  ${def.toolName} help

Usage via project npm scripts:
  npm run ${scriptAlias} discover
  npm run ${scriptAlias} inspect <file>
  npm run ${scriptAlias} plan [<file>] [--write <path>]
  npm run ${scriptAlias} apply <plan.json>
  npm run ${scriptAlias} help

[Notice] Help via npm:
   Always run: npm run ${scriptAlias} help
   Avoid using '--help' with npm (e.g. 'npm run ${scriptAlias} -- --help') because npm
   intercepts the flag and displays generic npm help instead of this tool.

[Notice] Options with dashes (--file, --project, --worktree):
   Prefix with '--' to pass through npm:
   npm run ${scriptAlias} -- --project <path>
`);
	if (def.extendedHelp) console.log(def.extendedHelp);
}
function resolveFindingsInFile(def, fullPath, engine) {
	if (engine && typeof engine.discoverInFile === "function") return engine.discoverInFile(fullPath);
	return def.discoverInFile(fullPath);
}
function handleDiscoverCommand(def, projectRoot, engine, isHuman = false) {
	const files = engine ? engine.getScannableFiles() : scanProjectSourceFiles(projectRoot);
	const tableRows = [];
	const allFindings = [];
	const fileSummaryList = [];
	for (const file of files) {
		const fullPath = path.isAbsolute(file) ? file : path.resolve(projectRoot, file);
		const fileFindings = resolveFindingsInFile(def, fullPath, engine);
		if (fileFindings.length > 0) {
			allFindings.push(...fileFindings);
			const relFile = path.relative(projectRoot, fullPath);
			tableRows.push(def.buildTableRow(relFile, fileFindings));
			fileSummaryList.push({
				file: relFile,
				count: fileFindings.length
			});
		}
	}
	if (tableRows.length === 0) {
		if (isHuman) console.log(styleText("green", `✨ ${def.zeroFindingsMessage}\n`));
		else console.log(styleText("green", "✔ No refactoring opportunities found."));
		return;
	}
	if (isHuman) {
		console.log(styleText("cyan", `🔍 ${def.scanningMessage}: ${projectRoot}...\n`));
		console.log(renderBoxTable([...def.tableColumns], tableRows));
		console.log(styleText("yellow", `\n📊 ${def.buildSummaryMessage(tableRows.length, allFindings)}\n`));
	} else {
		console.log(`🔍 ${def.toolName} discover: ${allFindings.length} opportunity(ies) across ${tableRows.length} file(s):\n`);
		for (const item of fileSummaryList) console.log(`• ${item.file}: ${item.count} item(s)`);
		console.log(`\nNext Action: npm run ${def.toolName} inspect <file>`);
	}
}
function resolveTargetFileOrExit(projectRoot, targetFile) {
	const fullPath = path.isAbsolute(targetFile) ? path.normalize(targetFile) : path.resolve(projectRoot, targetFile);
	if (!fsSync.existsSync(fullPath)) {
		console.error(styleText("red", `[Error] File not found: ${fullPath}`));
		process.exit(1);
	}
	return fullPath;
}
function resolvePlan(def, planId, findings, engine) {
	return engine && typeof engine.createPlan === "function" ? engine.createPlan(planId, findings) : def.createPlan(planId, findings);
}
function handleInspectCommand(def, projectRoot, engine, targetFile) {
	if (!targetFile) {
		console.error(styleText("red", `[Error] You must specify a file to inspect. E.g.: ${def.toolName} inspect src/components/Modal.vue or --file <path>`));
		process.exit(1);
	}
	const findings = resolveFindingsInFile(def, resolveTargetFileOrExit(projectRoot, targetFile), engine);
	if (findings.length === 0) {
		console.log(styleText("green", `[OK] File ${targetFile} has zero findings for ${def.toolDescription}.`));
		return;
	}
	console.log(styleText("cyan", `\n[Dirac] Micro-Context for: ${targetFile} (${findings.length} item(s)):\n`));
	for (const f of findings) {
		const d = def.toDiracItem(f);
		console.log(styleText("bold", `  [Line ${d.line}] ${d.kind.toUpperCase()}`));
		console.log(`     Original:     ${styleText("red", d.originalSnippet)}`);
		console.log(`     Suggestion:   ${styleText("green", d.suggestedReplacement)}`);
		console.log(`     Explanation:  ${d.explanation}\n`);
	}
	const plan = resolvePlan(def, `${def.toolName}-plan-${Temporal.Now.instant().epochMilliseconds}`, findings, engine);
	console.log(styleText("yellow", "[Plan] Suggested declarative plan (--plan):\n"));
	console.log(JSON.stringify(plan, null, 2));
}
function handlePlanCommand(def, projectRoot, engine, targetFile, outputPath) {
	const allFindings = [];
	const filesScanned = [];
	if (targetFile) {
		const fullPath = resolveTargetFileOrExit(projectRoot, targetFile);
		const findings = resolveFindingsInFile(def, fullPath, engine);
		if (findings.length > 0) {
			filesScanned.push(fullPath);
			allFindings.push(...findings);
		}
	} else {
		const files = engine ? engine.getScannableFiles() : scanProjectSourceFiles(projectRoot);
		for (const file of files) {
			const fullPath = path.isAbsolute(file) ? file : path.resolve(projectRoot, file);
			const findings = resolveFindingsInFile(def, fullPath, engine);
			if (findings.length > 0) {
				filesScanned.push(fullPath);
				allFindings.push(...findings);
			}
		}
	}
	const plan = resolvePlan(def, `${def.toolName.replace(/^auditor[-:]/, "")}-plan-${Temporal.Now.instant().epochMilliseconds}`, allFindings, engine);
	if (outputPath) {
		const resolvedOutput = path.isAbsolute(outputPath) ? outputPath : path.resolve(projectRoot, outputPath);
		fsSync.mkdirSync(path.dirname(resolvedOutput), { recursive: true });
		fsSync.writeFileSync(resolvedOutput, JSON.stringify(plan, null, 2), "utf-8");
		console.log(styleText("green", `[OK] Plan written to ${resolvedOutput} (${allFindings.length} finding(s) across ${filesScanned.length} file(s)).`));
	} else console.log(JSON.stringify(plan, null, 2));
}
async function handleApplyCommand(def, projectRoot, planFile, worktree = false) {
	if (!planFile) {
		console.error(styleText("red", `[Error] You must specify a plan file to apply. E.g.: ${def.toolName} apply plan.json or --plan <path>`));
		process.exit(1);
	}
	await applyPlanFileWithWorktreeVerification(projectRoot, planFile, worktree, async (targetDir, plan) => {
		const res = def.applyPlan(targetDir, plan);
		console.log(styleText("green", `[OK] Plan applied successfully: ${res.filesChanged} file(s) modified (${res.changesApplied} change(s)).`));
	}, `${def.toolName} apply --plan <path-to-plan.json>`);
}
/**
* Creates a declarative Citty `CommandDef` for a refactoring CLI tool.
*/
function createRefactorCli(def) {
	return defineCommand({
		meta: {
			name: def.toolName,
			description: def.toolDescription
		},
		args: REFACTOR_HARNESS_ARGS,
		async run({ rawArgs }) {
			await runRefactorCliHarness(def, rawArgs);
		}
	});
}
function resolveTargetFileFromParsed(parsed) {
	const file = typeof parsed.file === "string" && parsed.file ? parsed.file : void 0;
	const target = typeof parsed.target === "string" && parsed.target ? parsed.target : void 0;
	return file ?? target;
}
async function dispatchRefactorCommand(command, def, projectRoot, engine, isHuman, parsed) {
	switch (command) {
		case "discover":
			handleDiscoverCommand(def, projectRoot, engine, isHuman);
			return;
		case "inspect":
			handleInspectCommand(def, projectRoot, engine, resolveTargetFileFromParsed(parsed));
			return;
		case "plan":
			handlePlanCommand(def, projectRoot, engine, resolveTargetFileFromParsed(parsed), typeof parsed.write === "string" && parsed.write ? parsed.write : void 0);
			return;
		case "apply":
			await handleApplyCommand(def, projectRoot, (typeof parsed.plan === "string" && parsed.plan ? parsed.plan : void 0) ?? resolveTargetFileFromParsed(parsed), Boolean(parsed.worktree));
			return;
		default:
			console.error(styleText("red", `[Error] Unknown command: ${command}`));
			process.exit(1);
	}
}
async function runRefactorCliHarness(def, argv = getProcessCliArgs()) {
	const parsed = parseCittyArgs(REFACTOR_HARNESS_ARGS, argv, REFACTOR_SUBCOMMANDS);
	const isHuman = resolveHumanModeFromArgs({
		human: Boolean(parsed.human),
		verbose: Boolean(parsed.verbose),
		format: typeof parsed.format === "string" ? parsed.format : void 0
	}, argv);
	const command = typeof parsed.subcommand === "string" && parsed.subcommand ? parsed.subcommand : "discover";
	if (parsed.help || command === "help") {
		renderHarnessHelp(def);
		return;
	}
	const rawProject = typeof parsed.project === "string" && parsed.project.length > 0 ? parsed.project : ".";
	const projectRoot = path.resolve(rawProject);
	await loadAuditConfig(projectRoot);
	const engine = def.engineFactory?.(projectRoot);
	if (engine && !engine.isToolEnabled()) {
		console.log(styleText("yellow", `\n[Warning] Tool '${engine.toolId}' is disabled in .auditor/audit.config.ts.\n`));
		return;
	}
	await dispatchRefactorCommand(command, def, projectRoot, engine, isHuman, parsed);
}
export { REFACTOR_POSITIONAL_CLI_ARGS, REFACTOR_SUBCOMMANDS, applyPlanFileWithWorktreeVerification, createRefactorCli, formatCliRelativeFilePath, renderBanner, renderBoxTable, runRefactorCliHarness };
