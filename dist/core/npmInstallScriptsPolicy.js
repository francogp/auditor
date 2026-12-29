import { spawnSync } from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";
import { safeJsonParse } from "./safeUtils.js";
// src/core/npmInstallScriptsPolicy.ts
const NPM_CLI_TIMEOUT_MS = 15e3;
/**
* Parses JSON output from `npm install-scripts ls --json`, returning packages with `pending`
* install-script approvals that have not yet been recorded in `package.json#allowScripts`.
*/
function parseNpmInstallScriptsOutput(rawStdout) {
	const parsed = safeJsonParse(rawStdout.trim());
	if (!parsed || !Array.isArray(parsed.allowScripts)) return [];
	const pending = [];
	for (const entry of parsed.allowScripts) {
		if (!entry?.name || !Array.isArray(entry.changes)) continue;
		const keys = entry.changes.filter((change) => change.change === "pending" && typeof change.key === "string").map((change) => change.key);
		if (keys.length > 0) pending.push({
			name: entry.name,
			keys
		});
	}
	return pending;
}
function runNpmInstallScripts(projectRoot, args) {
	const npmBin = process.platform === "win32" ? "npm.cmd" : "npm";
	const result = spawnSync(npmBin, ["install-scripts", ...args], {
		cwd: projectRoot,
		encoding: "utf-8",
		shell: process.platform === "win32",
		timeout: NPM_CLI_TIMEOUT_MS,
		windowsHide: true
	});
	if (result.error) throw new Error(`Failed to execute "npm install-scripts ${args.join(" ")}": ${result.error.message}`, { cause: result.error });
	const stdout = typeof result.stdout === "string" ? result.stdout : "";
	const stderr = typeof result.stderr === "string" ? result.stderr.trim() : "";
	if (result.status !== 0) throw new Error(`"npm install-scripts ${args.join(" ")}" exited with status ${String(result.status)}${stderr ? `: ${stderr}` : ""}`);
	return stdout;
}
/**
* Audits npm 12+ `allowScripts` coverage via `npm install-scripts ls --json`.
* When `isFix` is true, applies default-deny (`npm install-scripts deny <pkgs>`) so npm's default
* block is codified in `package.json#allowScripts` without executing untrusted lifecycle scripts.
*/
function verifyInstallScriptsPolicy(projectRoot, isFix = false) {
	const pkgPath = path.resolve(projectRoot, "package.json");
	const nodeModulesPath = path.resolve(projectRoot, "node_modules");
	if (!fsSync.existsSync(pkgPath) || !fsSync.existsSync(nodeModulesPath)) return [];
	let pending = parseNpmInstallScriptsOutput(runNpmInstallScripts(projectRoot, ["ls", "--json"]));
	if (isFix && pending.length > 0) {
		runNpmInstallScripts(projectRoot, ["deny", ...pending.map((item) => item.name)]);
		pending = parseNpmInstallScriptsOutput(runNpmInstallScripts(projectRoot, ["ls", "--json"]));
	}
	return pending.map((item) => ({
		suiteId: "validate_package_hygiene",
		suiteName: "Package & Dependency Hygiene Auditor",
		ruleId: "package-unreviewed-install-scripts",
		ruleDescription: "Dependencies: Unreviewed npm install scripts",
		severity: "error",
		file: "package.json",
		line: 1,
		col: 1,
		context: item.name,
		message: `Dependency "${item.name}" (${item.keys.join(", ")}) has unreviewed npm install scripts not covered by package.json#allowScripts. Run "npm run auditor:fix" to record default-deny ("npm install-scripts deny ${item.name}"), or "npm install-scripts approve ${item.name}" if lifecycle execution is required.`
	}));
}
export { parseNpmInstallScriptsOutput, verifyInstallScriptsPolicy };
