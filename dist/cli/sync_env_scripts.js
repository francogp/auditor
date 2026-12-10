#!/usr/bin/env node
import fsSync from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isSelfProviderProject } from "../core/auditProjectIdentity.js";
import { COMMON_CLI_ARGS, getProcessCliArgs, parseCittyArgs } from "../core/cli/cittyHarness.js";
import { tryCatchSync } from "../core/safeUtils.js";
import { bootstrapCliProject, isMainModule } from "./cliUtils.js";
// src/cli/sync_env_scripts.ts
/**
* src/cli/sync_env_scripts.ts
*
* Environment Scripts Synchronizer (Node.js 26+ Native)
* Synchronizes the canonical setup-linux.sh and setup-windows.ps1 from @francogp/auditor
* into the host project root, ensuring zero code divergence.
*/
function syncCanonicalScriptFile(file, packageRootDir, targetDir, dryRun) {
	const srcPath = path.resolve(packageRootDir, file);
	const destPath = path.resolve(targetDir, file);
	if (srcPath === destPath || !fsSync.existsSync(srcPath)) return false;
	if (!dryRun) {
		fsSync.copyFileSync(srcPath, destPath);
		if (file.endsWith(".sh")) tryCatchSync(() => {
			fsSync.chmodSync(destPath, 493);
		});
	}
	return true;
}
function ensurePluginsDirectory(targetDir, dryRun) {
	const pluginsDir = path.join(targetDir, "scripts/setup/plugins");
	if (fsSync.existsSync(pluginsDir) || dryRun) return;
	fsSync.mkdirSync(pluginsDir, { recursive: true });
	fsSync.writeFileSync(path.join(pluginsDir, ".gitkeep"), "", "utf8");
	const sampleSh = `#!/usr/bin/env bash
# Project-specific initialization plugin (Linux/macOS)
# Place post-install tasks here (e.g. copy templates, configure DB)
# echo "Running local configuration plugin..."
`;
	const samplePs1 = `# Project-specific initialization plugin (Windows)
# Place post-install tasks here (e.g. copy templates, configure DB)
# Write-Host "Running local configuration plugin..." -ForegroundColor Cyan
`;
	fsSync.writeFileSync(path.join(pluginsDir, "01_sample.sh.sample"), sampleSh, "utf8");
	fsSync.writeFileSync(path.join(pluginsDir, "01_sample.ps1.sample"), samplePs1, "utf8");
}
function syncEnvScripts(options = {}) {
	const targetDir = path.resolve(options.targetDir || process.cwd());
	const currentDir = path.dirname(fileURLToPath(import.meta.url));
	const packageRootDir = path.resolve(currentDir, "../../");
	const filesToSync = [
		"setup-linux.sh",
		"setup-windows.ps1",
		"update-linux.sh",
		"update-windows.ps1"
	];
	const filesUpdated = [];
	for (const file of filesToSync) if (syncCanonicalScriptFile(file, packageRootDir, targetDir, options.dryRun)) filesUpdated.push(file);
	const isSelfProvider = isSelfProviderProject(targetDir);
	if (!isSelfProvider) ensurePluginsDirectory(targetDir, options.dryRun);
	return {
		success: true,
		filesUpdated,
		pluginsDirectoryEnsured: !isSelfProvider && !options.dryRun,
		message: `Synchronized canonical environment scripts in ${targetDir}`
	};
}
const SYNC_ENV_ARGS = {
	...COMMON_CLI_ARGS,
	"dry-run": {
		type: "boolean",
		default: false,
		description: "Preview synchronization without writing"
	}
};
if (isMainModule(import.meta.url)) {
	bootstrapCliProject();
	const parsed = parseCittyArgs(SYNC_ENV_ARGS, getProcessCliArgs());
	const isDryRun = Boolean(parsed["dry-run"]);
	console.log("\n┌────────────────────────────────────────────────────────┐");
	console.log("│  Environment Scripts Synchronizer (@francogp/auditor) │");
	console.log("└────────────────────────────────────────────────────────┘\n");
	const result = syncEnvScripts({ dryRun: isDryRun });
	if (result.success) {
		console.log(`[OK] ${result.message}`);
		for (const f of result.filesUpdated) console.log(`  - ${f}`);
		if (result.pluginsDirectoryEnsured) console.log("\nPlugin structure initialized in scripts/setup/plugins/");
		console.log("Zero divergence from official @francogp/auditor standard.\n");
	} else {
		console.error(`[Error] Failed to synchronize: ${result.message}`);
		process.exit(1);
	}
}
export { syncEnvScripts };
