import { execFileSync, execSync } from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";
import { styleText } from "node:util";
import { isPathContained } from "../safePath.js";
import { safeRmSync, tryOrNull } from "../safeUtils.js";
// src/core/refactor/worktreeSandbox.ts
/**
* src/core/refactor/worktreeSandbox.ts
*
* EPHEMERAL GIT WORKTREE MANAGER (Node.js 26+ Native)
* Provides fast, isolated worktrees for previewing and verifying code refactorings
* without mutating the working tree or risking git regressions.
*/
const CWE_PATH_TRAVERSAL_ID = "22";
const GIT_EXEC_OPTIONS = {
	encoding: "utf8",
	stdio: [
		"pipe",
		"pipe",
		"pipe"
	]
};
function runGit(args) {
	execFileSync("git", args, GIT_EXEC_OPTIONS);
}
function assertWorktreeInsideSandbox(worktreeDir, sandboxBase) {
	const resolvedWorktree = path.resolve(worktreeDir);
	const resolvedBase = path.resolve(sandboxBase);
	if (resolvedWorktree === resolvedBase || !isPathContained(resolvedBase, resolvedWorktree)) throw new Error(`Security Violation CWE-${CWE_PATH_TRAVERSAL_ID}: Worktree directory '${resolvedWorktree}' escapes sandbox '${resolvedBase}'`);
}
var WorktreeSandboxManager = class {
	/**
	* Creates an isolated detached worktree from target repository HEAD.
	* Links node_modules via directory junction (Windows) or symlink (Unix).
	*/
	static createSession(repoRoot, sessionName = `refactor-wt-${Temporal.Now.instant().epochMilliseconds}`) {
		const absRepo = path.resolve(repoRoot);
		const sandboxBase = path.resolve(process.cwd(), "scratch", "refactor-sandbox");
		fsSync.mkdirSync(sandboxBase, { recursive: true });
		const worktreeDir = path.resolve(sandboxBase, sessionName);
		assertWorktreeInsideSandbox(worktreeDir, sandboxBase);
		if (fsSync.existsSync(worktreeDir)) this.forceClean(absRepo, worktreeDir, sandboxBase);
		runGit([
			"-C",
			absRepo,
			"worktree",
			"add",
			"--detach",
			worktreeDir,
			"HEAD"
		]);
		const originalNodeModules = path.join(absRepo, "node_modules");
		const targetNodeModules = path.join(worktreeDir, "node_modules");
		if (fsSync.existsSync(originalNodeModules) && !fsSync.existsSync(targetNodeModules)) try {
			const isWindows = process.platform === "win32";
			fsSync.symlinkSync(originalNodeModules, targetNodeModules, isWindows ? "junction" : "dir");
		} catch (err) {
			console.warn(`[WorktreeSandbox] Warning linking node_modules: ${err.message}`);
		}
		const reset = () => {
			try {
				runGit([
					"-C",
					worktreeDir,
					"checkout",
					"--",
					"."
				]);
				runGit([
					"-C",
					worktreeDir,
					"clean",
					"-fd",
					"-e",
					"node_modules"
				]);
			} catch (e) {
				console.warn(`[WorktreeSandbox] Warning resetting worktree: ${e.message}`);
			}
		};
		const cleanup = () => {
			this.forceClean(absRepo, worktreeDir, sandboxBase);
		};
		return {
			repoRoot: absRepo,
			worktreeDir,
			cleanup,
			reset
		};
	}
	static forceClean(absRepo, worktreeDir, sandboxBase) {
		assertWorktreeInsideSandbox(worktreeDir, sandboxBase);
		const targetNodeModules = path.join(worktreeDir, "node_modules");
		tryOrNull(() => {
			if (fsSync.lstatSync(targetNodeModules).isSymbolicLink()) fsSync.unlinkSync(targetNodeModules);
			else safeRmSync(targetNodeModules, {
				recursive: true,
				force: true
			});
		});
		tryOrNull(() => runGit([
			"-C",
			absRepo,
			"worktree",
			"remove",
			"--force",
			worktreeDir
		]));
		if (fsSync.existsSync(worktreeDir)) safeRmSync(worktreeDir, {
			recursive: true,
			force: true
		});
		tryOrNull(() => runGit([
			"-C",
			absRepo,
			"worktree",
			"prune"
		]));
	}
};
/**
* Executes a mutation function safely inside an ephemeral Git worktree,
* runs typechecking/compilation verification, and applies to host only on success.
*/
async function executeInWorktreeWithVerification(projectRoot, applyFn, options = {}) {
	const verifyCommand = options.verifyCommand || "npm run typecheck";
	const session = WorktreeSandboxManager.createSession(projectRoot);
	try {
		await applyFn(session.worktreeDir);
		try {
			execSync(verifyCommand, {
				cwd: session.worktreeDir,
				stdio: "inherit"
			});
			await applyFn(projectRoot);
		} catch (err) {
			throw new Error(`TypeScript verification failed in worktree sandbox: ${err.message}`);
		}
	} finally {
		session.cleanup();
	}
}
/**
* Loads a refactor plan JSON file and executes it with optional worktree sandboxing.
*/
async function applyPlanFileWithWorktreeVerification(projectRoot, rawPlanPath, useWorktree, applyFn, commandHelpHint, options = {}) {
	if (!rawPlanPath || !fsSync.existsSync(rawPlanPath)) {
		console.error(styleText("red", `❌ Error: You must specify a plan file: ${commandHelpHint}`));
		process.exit(1);
	}
	const plan = JSON.parse(fsSync.readFileSync(rawPlanPath, "utf8"));
	if (useWorktree) {
		console.log(styleText("cyan", "🌿 Creating ephemeral Git Worktree for isolated verification..."));
		try {
			await executeInWorktreeWithVerification(projectRoot, async (dir) => {
				await applyFn(dir, plan);
			}, options);
			console.log(styleText("green", "✅ Verification successful in Worktree and changes applied to repository."));
		} catch (err) {
			console.error(styleText("red", `❌ Worktree verification failed: ${err.message}`));
			process.exit(1);
		}
	} else {
		console.log(styleText("yellow", "⚡ Applying refactor directly in working tree..."));
		await applyFn(projectRoot, plan);
	}
}
export { WorktreeSandboxManager, applyPlanFileWithWorktreeVerification, executeInWorktreeWithVerification };
