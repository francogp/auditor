import fsSync from "node:fs";
import path from "node:path";
import { COMMON_CLI_ARGS, getProcessCliArgs, parseCittyArgs } from "../core/cli/cittyHarness.js";
import { tryCatchSync } from "../core/safeUtils.js";
import { isMainModule } from "./cliUtils.js";
// src/cli/make_executable.ts
/**
* src/cli/make_executable.ts
*
* Cross-platform CLI utility to ensure compiled binaries in dist/cli/ have executable permissions (0o755)
* and purge orphaned distribution files in dist/ whose corresponding source files in src/ were deleted.
* Native Node.js 26+ execution: works cross-platform on Windows, Linux, and macOS without relying on POSIX chmod.
*/
function extractDistBaseName(fileName) {
	let name = fileName;
	while (true) {
		const ext = path.extname(name);
		if (!ext) break;
		name = path.basename(name, ext);
	}
	return name;
}
function purgeOrphanedDistFiles(distDir = path.resolve(process.cwd(), "dist"), srcDir = path.resolve(process.cwd(), "src")) {
	if (!fsSync.existsSync(distDir) || !fsSync.existsSync(srcDir)) return;
	function traverseAndClean(currentDist, currentSrc) {
		const entries = fsSync.readdirSync(currentDist, { withFileTypes: true });
		for (const entry of entries) {
			const distPath = path.join(currentDist, entry.name);
			if (entry.isDirectory()) {
				const srcSubdir = path.join(currentSrc, entry.name);
				if (!fsSync.existsSync(srcSubdir)) fsSync.rmSync(distPath, {
					recursive: true,
					force: true
				});
				else traverseAndClean(distPath, srcSubdir);
			} else if (entry.isFile()) {
				const baseName = extractDistBaseName(entry.name);
				if (baseName === "index") continue;
				const candidateTs = path.join(currentSrc, `${baseName}.ts`);
				const candidateIndexTs = path.join(currentSrc, baseName, "index.ts");
				if (!fsSync.existsSync(candidateTs) && !fsSync.existsSync(candidateIndexTs)) fsSync.rmSync(distPath, { force: true });
			}
		}
	}
	traverseAndClean(distDir, srcDir);
}
function makeCliBinariesExecutable(distDir = path.resolve(process.cwd(), "dist/cli")) {
	if (!fsSync.existsSync(distDir)) return;
	const entries = fsSync.readdirSync(distDir);
	for (const entry of entries) if (entry.endsWith(".js")) {
		const fullPath = path.join(distDir, entry);
		tryCatchSync(() => {
			fsSync.chmodSync(fullPath, 493);
		});
	}
}
if (isMainModule(import.meta.url)) {
	parseCittyArgs(COMMON_CLI_ARGS, getProcessCliArgs());
	purgeOrphanedDistFiles();
	makeCliBinariesExecutable();
}
export { makeCliBinariesExecutable, purgeOrphanedDistFiles };
