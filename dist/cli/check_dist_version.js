#!/usr/bin/env node
import path from "node:path";
import { styleText } from "node:util";
import { getProcessCliArgs, parseCittyArgs } from "../core/cli/cittyHarness.js";
import { checkSelfProviderDistVersion } from "../core/distVersionCheck.js";
import { isMainModule } from "./cliUtils.js";
// src/cli/check_dist_version.ts
/**
* src/cli/check_dist_version.ts
*
* Fast (<10 ms), read-only CLI verifying that compiled dist/ artifacts in
* @francogp/auditor match package.json#version before committing or tagging.
*/
const CHECK_DIST_VERSION_ARGS = {
	project: {
		type: "string",
		alias: "p",
		description: "Target project directory"
	},
	help: {
		type: "boolean",
		alias: "h",
		description: "Show usage information"
	}
};
function runDistVersionCheck(projectRoot = process.cwd()) {
	const result = checkSelfProviderDistVersion(projectRoot);
	if (!result.applicable || result.issues.length === 0) return 0;
	for (const issue of result.issues) console.error(styleText("red", `[Error] ${issue.file}:${issue.line} — ${issue.message}`));
	return 1;
}
if (isMainModule(import.meta.url)) {
	const parsed = parseCittyArgs(CHECK_DIST_VERSION_ARGS, getProcessCliArgs());
	if (parsed.help) console.log("Usage: node src/cli/check_dist_version.ts [project=<path>]");
	else {
		const projectRoot = typeof parsed.project === "string" ? path.resolve(parsed.project) : process.cwd();
		process.exitCode = runDistVersionCheck(projectRoot);
	}
}
export { runDistVersionCheck };
