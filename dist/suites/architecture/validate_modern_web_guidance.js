import fsSync from "node:fs";
import os from "node:os";
import * as childProcess from "node:child_process";
import path from "node:path";
import { DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES, NODE_PERMISSION_WARNING_FLAGS, resolveNodeModuleBin } from "../../cli/cliUtils.js";
import "../../core/auditConfig.js";
import { DEFAULT_MODERN_WEB_GUIDANCE_CONFIG } from "../../core/auditConfigDefaults.js";
import { getAuditConfig } from "../../core/auditConfigLoader.js";
import { BaseAuditor, createRuleCapabilities, isPathIgnored } from "../../core/auditorBase.js";
import { isProductionEnvironment } from "../../core/auditorEnvironment.js";
import { runNpmCommandSync } from "../../core/npmCommandUtils.js";
import { isPathExempt } from "../../core/reportUtils.js";
import { toPosixRelative } from "../../core/safePath.js";
import { safeJsonParse, safeReadFileSync, tryOrNull } from "../../core/safeUtils.js";
// src/suites/architecture/validate_modern_web_guidance.ts
/**
* src/suites/architecture/validate_modern_web_guidance.ts
*
* MODERN WEB LEGACY-PATTERN AUDITOR (Node.js 26+ Native)
* Discovers the IDE-installed modern-web-guidance plugin, verifies version & CLI
* compatibility in phase=setup, and runs legacy-scan filtered dynamically to
* Baseline Widely available rules.
*/
const MIN_MODERN_WEB_GUIDANCE_VERSION = "1.0.4";
const MODERN_WEB_GUIDANCE_RULES = ["modern-web-guidance-setup-check", "modern-web-legacy-pattern"];
const BASELINE_MATURITIES = [
	"widely",
	"newly",
	"limited"
];
const CLI_RUNNER_KINDS = [
	"node-script",
	"global-bin",
	"npm-exec"
];
const SUBPROCESS_TIMEOUT_MS = 3e4;
const NPM_EXEC_TIMEOUT_MS = 9e4;
const PATH_PROBE_TIMEOUT_MS = 5e3;
const FALLBACK_MATURITY = "newly";
function compareSemverTuples(a, b) {
	const parse = (v) => v.replace(/^v/i, "").split("-")[0].split(".").map((part) => Number.parseInt(part, 10) || 0);
	const pa = parse(a);
	const pb = parse(b);
	const len = Math.max(pa.length, pb.length);
	for (let i = 0; i < len; i++) {
		const da = pa[i] ?? 0;
		const db = pb[i] ?? 0;
		if (da !== db) return da - db;
	}
	return 0;
}
function readPluginVersion(candidateRoot) {
	for (const rel of ["plugin.json", ".claude-plugin/plugin.json"]) {
		const raw = safeReadFileSync(path.join(candidateRoot, rel));
		if (!raw) continue;
		const parsed = safeJsonParse(raw);
		if (typeof parsed?.version === "string" && parsed.version.trim().length > 0) return parsed.version.trim();
	}
	const versionTxt = safeReadFileSync(path.join(candidateRoot, "skill-version.txt")) ?? safeReadFileSync(path.join(candidateRoot, "skills/modern-web-guidance/skill-version.txt"));
	return versionTxt && versionTxt.trim().length > 0 ? versionTxt.trim() : null;
}
function findSkillMdInRoot(candidateRoot) {
	for (const rel of ["skills/modern-web-guidance/SKILL.md", "SKILL.md"]) {
		const full = path.join(candidateRoot, rel);
		if (fsSync.existsSync(full)) return full;
	}
	return null;
}
function findBundledCliInRoot(candidateRoot) {
	for (const rel of ["skills/modern-web-guidance/modern-web.mjs", "modern-web.mjs"]) {
		const full = path.join(candidateRoot, rel);
		if (fsSync.existsSync(full)) return {
			cli: full,
			pkgRoot: path.dirname(full)
		};
	}
	return {
		cli: null,
		pkgRoot: null
	};
}
/**
* Discovers the official modern-web-guidance plugin across IDE homes and project-local skill directories.
*/
function discoverModernWebGuidancePlugin(projectRoot, homeDir = os.homedir(), extraPluginRoots = []) {
	const candidates = [
		...extraPluginRoots,
		path.join(homeDir, ".gemini", "config", "plugins", "modern-web-guidance-plugin"),
		path.join(homeDir, ".codex", "plugins", "modern-web-guidance-plugin"),
		path.join(homeDir, ".codex", "skills", "modern-web-guidance"),
		path.join(homeDir, ".claude", "plugins", "modern-web-guidance-plugin"),
		path.join(homeDir, ".claude", "skills", "modern-web-guidance"),
		path.join(homeDir, ".cursor", "plugins", "modern-web-guidance-plugin"),
		path.join(homeDir, ".cursor", "skills", "modern-web-guidance"),
		path.join(projectRoot, ".agents", "skills", "modern-web-guidance"),
		path.join(projectRoot, ".gemini", "skills", "modern-web-guidance"),
		path.join(projectRoot, ".claude", "skills", "modern-web-guidance"),
		path.join(projectRoot, ".codex", "skills", "modern-web-guidance")
	];
	for (const root of candidates) {
		const skillMdPath = findSkillMdInRoot(root);
		if (!skillMdPath) continue;
		const { cli, pkgRoot } = findBundledCliInRoot(root);
		return {
			pluginRoot: root,
			skillMdPath,
			version: readPluginVersion(root),
			bundledCliPath: cli,
			packageRoot: pkgRoot
		};
	}
	return null;
}
function parseBaselineMaturityFromMarkdown(markdown) {
	if (/Browser support for [^:]+:\s*.*Limited availability/i.test(markdown)) return "limited";
	if (/Baseline status for [^:]+:\s*Widely available/i.test(markdown)) return "widely";
	if (/Baseline status for [^:]+:\s*Newly available/i.test(markdown)) return "newly";
	return "widely";
}
function readGuideMarkdownFromPackageRoot(packageRoot, guideId) {
	const guidesJsonRaw = safeReadFileSync(path.join(packageRoot, "gen", "guides.json"));
	if (!guidesJsonRaw) return null;
	const entries = safeJsonParse(guidesJsonRaw);
	if (!Array.isArray(entries)) return null;
	const match = entries.find((e) => e.id === guideId && typeof e.category === "string");
	if (!match?.category) return null;
	return safeReadFileSync(path.join(packageRoot, "guides", match.category, `${guideId}.md`));
}
/**
* Resolves a guide's Baseline maturity dynamically from local package metadata or CLI retrieve.
*/
function resolveGuideBaselineMaturity(guideId, options = {}) {
	const cached = options.cache?.get(guideId);
	if (cached) return cached;
	let markdown = null;
	if (options.packageRoot) markdown = readGuideMarkdownFromPackageRoot(options.packageRoot, guideId);
	if (!markdown && options.retrieveGuide) markdown = options.retrieveGuide(guideId);
	const maturity = markdown ? parseBaselineMaturityFromMarkdown(markdown) : FALLBACK_MATURITY;
	options.cache?.set(guideId, maturity);
	return maturity;
}
function collectConfiguredWebRoots(projectRoot, config) {
	const candidateRoots = [
		...config.paths.componentsRoots ?? [],
		...config.paths.viewsRoots ?? [],
		...config.paths.stylesRoots ?? [],
		...config.paths.composablesRoots ?? [],
		...config.paths.logicRoots ?? [],
		...config.paths.demoRoots ?? []
	];
	const uniqueExisting = [];
	const seen = /* @__PURE__ */ new Set();
	for (const rel of candidateRoots) {
		const abs = path.resolve(projectRoot, rel);
		if (!seen.has(abs) && fsSync.existsSync(abs)) {
			seen.add(abs);
			uniqueExisting.push(rel);
		}
	}
	const rootIndexHtml = path.join(projectRoot, "index.html");
	if (!seen.has(rootIndexHtml) && fsSync.existsSync(rootIndexHtml)) {
		seen.add(rootIndexHtml);
		uniqueExisting.push("index.html");
	}
	return uniqueExisting;
}
/**
* Builds npm exec arguments using `-c` so npm never intercepts forwarded flags such as `--help`.
*/
function buildNpmExecArgs(pkgVersion, args) {
	const quoteIfNeeded = (arg) => /[\s"'$`]/.test(arg) ? JSON.stringify(arg) : arg;
	const callCmd = ["modern-web-guidance", ...args].map(quoteIfNeeded).join(" ");
	const wrappedCall = process.platform === "win32" ? `"${callCmd.replace(/"/g, "\\\"")}"` : callCmd;
	return [
		"exec",
		"--yes",
		`--package=modern-web-guidance@${pkgVersion}`,
		"-c",
		wrappedCall
	];
}
function runRunnerCommand(runner, args, projectRoot) {
	let proc;
	if (runner.kind === "node-script") proc = childProcess.spawnSync(process.execPath, [
		...NODE_PERMISSION_WARNING_FLAGS,
		runner.binPath,
		...args
	], {
		cwd: projectRoot,
		encoding: "utf-8",
		shell: false,
		maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
		timeout: SUBPROCESS_TIMEOUT_MS
	});
	else if (runner.kind === "global-bin") {
		const needsShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(runner.binPath);
		const binCommand = needsShell && /\s/.test(runner.binPath) ? `"${runner.binPath}"` : runner.binPath;
		const spawnArgs = needsShell ? args.map((arg) => /\s/.test(arg) ? `"${arg}"` : arg) : [...args];
		proc = childProcess.spawnSync(binCommand, spawnArgs, {
			cwd: projectRoot,
			encoding: "utf-8",
			shell: needsShell,
			windowsHide: true,
			maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
			timeout: SUBPROCESS_TIMEOUT_MS
		});
	} else {
		const pkgVersion = runner.version ?? "1.0.4";
		proc = runNpmCommandSync(buildNpmExecArgs(pkgVersion, args), {
			cwd: projectRoot,
			encoding: "utf-8",
			maxBuffer: DEFAULT_SUBPROCESS_MAX_BUFFER_BYTES,
			timeout: NPM_EXEC_TIMEOUT_MS
		});
	}
	return {
		status: proc.status,
		stdout: proc.stdout ?? "",
		stderr: proc.stderr ?? "",
		error: proc.error
	};
}
/**
* Selects the best Windows-executable binary from `where` output lines,
* ranking `.cmd` -> `.bat` -> `.exe` and excluding `.ps1` / extensionless POSIX shims.
*/
function selectWindowsBinaryCandidate(lines) {
	const existing = lines.map((line) => line.trim()).filter((line) => line.length > 0 && !/\.ps1$/i.test(line) && fsSync.existsSync(line));
	for (const pattern of [
		/\.cmd$/i,
		/\.bat$/i,
		/\.exe$/i
	]) {
		const match = existing.find((line) => pattern.test(line));
		if (match) return match;
	}
	return null;
}
function findBinaryOnPath(binName) {
	const cmd = process.platform === "win32" ? "where" : "which";
	const probe = tryOrNull(() => childProcess.spawnSync(cmd, [binName], {
		encoding: "utf-8",
		shell: false,
		windowsHide: true,
		timeout: PATH_PROBE_TIMEOUT_MS
	}));
	if (!probe || probe.status !== 0 || !probe.stdout) return null;
	const lines = probe.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
	if (process.platform === "win32") return selectWindowsBinaryCandidate(lines);
	return lines.find((line) => fsSync.existsSync(line)) ?? null;
}
function collectNpxCacheRoots(homeDir) {
	const candidates = [
		path.join(homeDir, ".npm", "_npx"),
		path.join(homeDir, "AppData", "Local", "npm-cache", "_npx"),
		path.join(homeDir, "AppData", "Roaming", "npm-cache", "_npx")
	];
	if (homeDir === os.homedir()) {
		const npmCacheEnv = process.env["npm_config_cache"]?.trim();
		if (npmCacheEnv) candidates.push(path.join(npmCacheEnv, "_npx"));
		const localAppData = process.env["LOCALAPPDATA"]?.trim();
		if (localAppData) candidates.push(path.join(localAppData, "npm-cache", "_npx"));
		const appData = process.env["APPDATA"]?.trim();
		if (appData) candidates.push(path.join(appData, "npm-cache", "_npx"));
	}
	return Array.from(new Set(candidates));
}
function findCachedNpxCli(homeDir, expectedVersion) {
	let bestFallback = null;
	for (const npxRoot of collectNpxCacheRoots(homeDir)) {
		const entries = tryOrNull(() => fsSync.existsSync(npxRoot) ? fsSync.readdirSync(npxRoot, { withFileTypes: true }) : []);
		if (!entries) continue;
		for (const entry of entries) {
			if (!entry.isDirectory()) continue;
			const pkgBase = path.join(npxRoot, entry.name, "node_modules", "modern-web-guidance");
			const pkgJsonRaw = safeReadFileSync(path.join(pkgBase, "package.json"));
			if (!pkgJsonRaw) continue;
			const pkg = safeJsonParse(pkgJsonRaw);
			if (typeof pkg?.version !== "string" || pkg.version.trim().length === 0) continue;
			const pkgVersion = pkg.version.trim();
			const pkgRoot = path.join(pkgBase, "skills", "modern-web-guidance");
			const cli = path.join(pkgRoot, "modern-web.mjs");
			if (!fsSync.existsSync(cli)) continue;
			if (pkgVersion === expectedVersion) return {
				cli,
				pkgRoot,
				version: pkgVersion
			};
			if (compareSemverTuples(pkgVersion, "1.0.4") >= 0) {
				if (!bestFallback || compareSemverTuples(pkgVersion, bestFallback.version) > 0) bestFallback = {
					cli,
					pkgRoot,
					version: pkgVersion
				};
			}
		}
	}
	return bestFallback;
}
function resolveRuntimeRunners(projectRoot, plugin, homeDir, options) {
	const runners = [];
	const seenScriptPaths = /* @__PURE__ */ new Set();
	const addNodeScript = (binPath, packageRoot, version) => {
		const resolved = path.resolve(binPath);
		if (seenScriptPaths.has(resolved)) return;
		seenScriptPaths.add(resolved);
		runners.push({
			kind: "node-script",
			binPath,
			packageRoot,
			version
		});
	};
	if (plugin.bundledCliPath) addNodeScript(plugin.bundledCliPath, plugin.packageRoot, plugin.version);
	const localBin = tryOrNull(() => resolveNodeModuleBin(projectRoot, "modern-web-guidance/skills/modern-web-guidance/modern-web.mjs"));
	if (localBin && fsSync.existsSync(localBin) && fsSync.statSync(localBin).isFile()) {
		const pkgRoot = path.resolve(projectRoot, "node_modules/modern-web-guidance/skills/modern-web-guidance");
		addNodeScript(localBin, fsSync.existsSync(pkgRoot) ? pkgRoot : null, plugin.version);
	}
	if (!options.disableGlobalBin) {
		const globalBin = findBinaryOnPath("modern-web-guidance");
		if (globalBin) runners.push({
			kind: "global-bin",
			binPath: globalBin,
			packageRoot: null,
			version: plugin.version
		});
	}
	if (plugin.version !== null) {
		const cached = findCachedNpxCli(homeDir, plugin.version);
		if (cached) addNodeScript(cached.cli, cached.pkgRoot, cached.version);
		if (!options.disableNpmExec) runners.push({
			kind: "npm-exec",
			binPath: "npm",
			packageRoot: null,
			version: plugin.version
		});
	}
	return runners;
}
function isPathInsideDir(targetPath, baseDir) {
	const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
	return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}
function extractSavedGuidePath(stdout) {
	const match = /saved to\s+([^\s]+\.md)\b/i.exec(stdout);
	if (!match?.[1]) return null;
	const resolved = path.resolve(match[1]);
	return isPathInsideDir(resolved, os.tmpdir()) ? resolved : null;
}
function flattenLegacyFindings(parsed, projectRoot) {
	const results = [];
	for (const guide of parsed.guides ?? []) {
		if (!guide.guideId) continue;
		for (const rule of guide.rules ?? []) {
			if (!rule.ruleId) continue;
			const keepWhen = rule.verifierRubric?.keepWhen;
			const dropWhen = rule.verifierRubric?.dropWhen;
			for (const item of rule.findings ?? []) {
				if (!item.file) continue;
				const absFile = path.isAbsolute(item.file) ? item.file : path.resolve(projectRoot, item.file);
				results.push({
					ruleId: rule.ruleId,
					guideId: guide.guideId,
					file: toPosixRelative(projectRoot, absFile),
					line: typeof item.line === "number" && item.line >= 1 ? item.line : 1,
					message: item.message,
					keepWhen,
					dropWhen
				});
			}
		}
	}
	return results;
}
function formatLegacyPatternMessage(finding) {
	const base = finding.message?.trim() || "Legacy web platform pattern detected.";
	const keepNote = finding.keepWhen && finding.keepWhen.length > 0 ? ` | keepWhen: ${finding.keepWhen[0]}` : "";
	const dropNote = finding.dropWhen && finding.dropWhen.length > 0 ? ` | dropWhen: ${finding.dropWhen[0]}` : "";
	return `[${finding.ruleId}] (guide: ${finding.guideId}) ${base}${keepNote}${dropNote}`;
}
var ValidateModernWebGuidanceAuditor = class extends BaseAuditor {
	homeDir;
	extraPluginRoots;
	disableGlobalBin;
	disableNpmExec;
	cachedReadiness = null;
	constructor(options = {}) {
		const projectRoot = options.projectRoot ?? process.cwd();
		const webRoots = collectConfiguredWebRoots(projectRoot, getAuditConfig(projectRoot));
		super({
			id: "validate_modern_web_guidance",
			name: "Modern Web Legacy Auditor",
			description: "Audits web roots via modern-web-guidance",
			family: "architecture",
			packageName: "ModernWeb",
			icon: "🧭",
			configKey: "modernWebGuidance.enabled",
			defaultConfig: DEFAULT_MODERN_WEB_GUIDANCE_CONFIG,
			criticalConfig: {},
			usesThirdPartyTool: true,
			requiredPermissions: [
				"--allow-child-process",
				"--allow-fs-write=*",
				"--allow-net"
			],
			thirdPartyToolPolicy: {
				toolName: "modern-web-guidance",
				fallbackBehavior: "violation",
				fallbackRuleId: "modern-web-guidance-setup-check",
				explainSatelliteConfig: void 0
			},
			ruleIds: MODERN_WEB_GUIDANCE_RULES,
			ruleFixers: {},
			ruleCapabilities: {
				"modern-web-guidance-setup-check": createRuleCapabilities(["modern-web-guidance-setup-check"], {
					speed: ["heavy", "full"],
					phase: "setup",
					md: false,
					ast: false,
					changedOnly: false,
					critical: false
				})["modern-web-guidance-setup-check"],
				"modern-web-legacy-pattern": createRuleCapabilities(["modern-web-legacy-pattern"], {
					speed: ["heavy", "full"],
					phase: "normal",
					md: false,
					ast: false,
					changedOnly: false,
					critical: false
				})["modern-web-legacy-pattern"]
			},
			ruleRemediationPhases: {
				"modern-web-guidance-setup-check": "behavior",
				"modern-web-legacy-pattern": "behavior"
			},
			ruleDescriptions: {
				"modern-web-guidance-setup-check": "Plugin & CLI readiness",
				"modern-web-legacy-pattern": "Legacy web platform pattern"
			},
			ruleRemediations: {
				"modern-web-guidance-setup-check": [
					"1. Root Cause: The official modern-web-guidance CLI runtime is unreachable, failed the --help probe, or the local skill lacks a plugin.json version.",
					"2. Diagnosis: Check installed IDE plugin manifests (~/.gemini/config/plugins/modern-web-guidance-plugin) and _npx CLI warm-up cache.",
					"3. Canonical Solution: Warm the _npx CLI cache or install the official modern-web-guidance plugin (v1.0.4+): npm exec --yes --package=modern-web-guidance@1.0.5 -c \"modern-web-guidance legacy-scan --help --telemetry=false\"",
					"4. Example / Command: npm run auditor:modern-web-guidance"
				].join("\n"),
				"modern-web-legacy-pattern": [
					"1. Root Cause: Web platform code uses a legacy pattern superseded by a Baseline Widely available API.",
					"2. Diagnosis: Inspect the reported guideId and keepWhen/dropWhen rubric via /modern-web-guidance.",
					"3. Canonical Solution: Modernize to the Baseline Widely available web standard or exempt verified intentional fallbacks in .auditor/audit.config.ts.",
					"4. Example / Command: npm run auditor:modern-web-guidance"
				].join("\n")
			},
			coverage: {
				include: webRoots.map((r) => r === "index.html" ? "index.html" : `${r}/**/*.{html,htm,css,scss,sass,js,mjs,cjs,ts,mts,cts,jsx,tsx,vue,svelte,astro}`),
				allowEmpty: true,
				source: "declared-only"
			},
			projectRoot: options.projectRoot
		});
		this.homeDir = options.homeDir;
		this.extraPluginRoots = options.extraPluginRoots ?? [];
		this.disableGlobalBin = options.disableGlobalBin ?? false;
		this.disableNpmExec = options.disableNpmExec ?? false;
	}
	evaluateReadiness(config) {
		if (this.cachedReadiness) return this.cachedReadiness;
		if (collectConfiguredWebRoots(this.projectRoot, config).length === 0) {
			this.cachedReadiness = {
				ready: false,
				notApplicableReason: "No configured web roots exist on disk"
			};
			return this.cachedReadiness;
		}
		const plugin = discoverModernWebGuidancePlugin(this.projectRoot, this.homeDir, this.extraPluginRoots);
		if (!plugin) {
			if (isProductionEnvironment()) {
				this.cachedReadiness = {
					ready: false,
					notApplicableReason: "IDE plugin absent in headless CI/production environment"
				};
				return this.cachedReadiness;
			}
			this.cachedReadiness = {
				ready: false,
				notApplicableReason: "Official modern-web-guidance plugin is not installed",
				setupWarning: "Official modern-web-guidance plugin/skill is not installed; install it in your IDE to enable legacy web pattern checks."
			};
			return this.cachedReadiness;
		}
		if (plugin.version && compareSemverTuples(plugin.version, "1.0.4") < 0) {
			this.cachedReadiness = {
				ready: false,
				notApplicableReason: `Installed plugin version ${plugin.version} is below ${MIN_MODERN_WEB_GUIDANCE_VERSION}`,
				setupWarning: `Installed modern-web-guidance plugin (${plugin.version}) is older than required ${MIN_MODERN_WEB_GUIDANCE_VERSION}. Update the plugin in your IDE.`
			};
			return this.cachedReadiness;
		}
		const runners = resolveRuntimeRunners(this.projectRoot, plugin, this.homeDir ?? os.homedir(), {
			disableGlobalBin: this.disableGlobalBin,
			disableNpmExec: this.disableNpmExec
		});
		if (runners.length === 0) {
			this.cachedReadiness = {
				ready: false,
				notApplicableReason: "No compatible modern-web-guidance CLI runtime found",
				setupWarning: "Local modern-web-guidance skill has no plugin.json version or installed CLI binary; install modern-web-guidance globally or in the IDE."
			};
			return this.cachedReadiness;
		}
		const runnerFailures = [];
		for (const runner of runners) {
			const helpProbe = runRunnerCommand(runner, [
				"legacy-scan",
				"--help",
				"--telemetry=false"
			], this.projectRoot);
			if (!helpProbe.error && helpProbe.status === 0 && helpProbe.stdout.includes("--json")) {
				this.cachedReadiness = {
					ready: true,
					runner
				};
				return this.cachedReadiness;
			}
			const detail = helpProbe.error ? helpProbe.error.message : helpProbe.status !== 0 ? `exit ${helpProbe.status}${helpProbe.stderr.trim() ? `: ${helpProbe.stderr.trim().split(/\r?\n/)[0]}` : ""}` : "missing --json flag in legacy-scan help output";
			runnerFailures.push(`${runner.kind} (${detail})`);
		}
		const warmupCommand = `npm exec --yes --package=modern-web-guidance@${plugin.version ?? "1.0.4"} -c "modern-web-guidance legacy-scan --help --telemetry=false"`;
		this.cachedReadiness = {
			ready: false,
			notApplicableReason: "modern-web-guidance CLI compatibility probe failed",
			setupWarning: `modern-web-guidance CLI is unreachable or incompatible with legacy-scan --json [attempted: ${runnerFailures.join("; ")}]. Run "${warmupCommand}" to verify or warm the _npx CLI cache.`
		};
		return this.cachedReadiness;
	}
	emitSetupWarning(message) {
		this.addViolation({
			ruleId: "modern-web-guidance-setup-check",
			severity: "warning",
			file: ".auditor/audit.config.ts",
			line: 1,
			message
		});
	}
	createGuideRetriever(runner) {
		return (id) => {
			const res = runRunnerCommand(runner, [
				"retrieve",
				id,
				"--telemetry=false"
			], this.projectRoot);
			if (res.status !== 0 || !res.stdout) return null;
			const savedPath = extractSavedGuidePath(res.stdout);
			return savedPath ? safeReadFileSync(savedPath) : res.stdout;
		};
	}
	processLegacyScanFindings(parsed, runner, config, mwgConfig) {
		const exemptRules = new Set(mwgConfig.exemptRules ?? []);
		const exemptFiles = new Set(mwgConfig.exemptFiles ?? []);
		const maturityCache = /* @__PURE__ */ new Map();
		const seenKeys = /* @__PURE__ */ new Set();
		const retrieveGuide = this.createGuideRetriever(runner);
		for (const finding of flattenLegacyFindings(parsed, this.projectRoot)) {
			const line = finding.line ?? 1;
			const dedupeKey = `${finding.file}:${line}:${finding.ruleId}`;
			if (seenKeys.has(dedupeKey)) continue;
			seenKeys.add(dedupeKey);
			this.recordScanned(finding.file);
			if (exemptRules.has(finding.ruleId) || exemptFiles.has(finding.file) || isPathExempt(finding.file, mwgConfig.exemptPaths ?? [], this.projectRoot) || isPathIgnored(finding.file, mwgConfig.ignoreGlobs ?? [], config.paths.unignoreDirs, this.projectRoot)) continue;
			if (resolveGuideBaselineMaturity(finding.guideId, {
				packageRoot: runner.packageRoot,
				cache: maturityCache,
				retrieveGuide
			}) !== "widely") continue;
			this.addViolation({
				ruleId: "modern-web-legacy-pattern",
				severity: "error",
				file: finding.file,
				line,
				message: formatLegacyPatternMessage(finding)
			});
		}
	}
	runAudit() {
		const config = getAuditConfig(this.projectRoot);
		const mwgConfig = config.modernWebGuidance ?? DEFAULT_MODERN_WEB_GUIDANCE_CONFIG;
		if (mwgConfig.enabled === false) {
			this.markSkipped("Disabled in config (modernWebGuidance.enabled = false)");
			return;
		}
		this.cachedReadiness = null;
		this.runSubAuditorSync("modern-web-guidance-setup-check", () => {
			const readiness = this.evaluateReadiness(config);
			if (!readiness.ready) {
				if (readiness.setupWarning) this.emitSetupWarning(readiness.setupWarning);
				else this.markRuleNotApplicable("modern-web-guidance-setup-check", readiness.notApplicableReason ?? "Setup check not applicable");
			}
		});
		this.runSubAuditorSync("modern-web-legacy-pattern", () => {
			const readiness = this.evaluateReadiness(config);
			if (!readiness.ready || !readiness.runner) {
				this.markRuleNotApplicable("modern-web-legacy-pattern", readiness.notApplicableReason ?? "Prerequisites not met");
				return;
			}
			const webRoots = collectConfiguredWebRoots(this.projectRoot, config);
			for (const root of webRoots) this.recordScanned(root);
			const maxFiles = mwgConfig.maxFiles ?? 5e3;
			const scanRes = runRunnerCommand(readiness.runner, [
				"legacy-scan",
				...webRoots,
				"--json",
				"--telemetry=false",
				"--max-files",
				String(maxFiles)
			], this.projectRoot);
			if (scanRes.error || scanRes.status !== 0) {
				this.emitSetupWarning(`modern-web-guidance legacy-scan failed (status ${scanRes.status ?? "error"}); update or verify the IDE plugin.`);
				this.markRuleNotApplicable("modern-web-legacy-pattern", "legacy-scan execution failed");
				return;
			}
			const parsed = safeJsonParse(scanRes.stdout);
			if (!parsed || !Array.isArray(parsed.guides)) {
				this.emitSetupWarning("modern-web-guidance legacy-scan returned invalid JSON; update or verify the IDE plugin.");
				this.markRuleNotApplicable("modern-web-legacy-pattern", "legacy-scan output incompatible");
				return;
			}
			if (parsed.truncated) this.emitSetupWarning(`modern-web-guidance legacy-scan reached --max-files (${maxFiles}); some files were skipped.`);
			this.processLegacyScanFindings(parsed, readiness.runner, config, mwgConfig);
		});
	}
};
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateModernWebGuidanceAuditor());
export { BASELINE_MATURITIES, CLI_RUNNER_KINDS, MIN_MODERN_WEB_GUIDANCE_VERSION, MODERN_WEB_GUIDANCE_RULES, ValidateModernWebGuidanceAuditor, buildNpmExecArgs, collectNpxCacheRoots, discoverModernWebGuidancePlugin, findCachedNpxCli, parseBaselineMaturityFromMarkdown, resolveGuideBaselineMaturity, selectWindowsBinaryCandidate };
