import { normalizePosixPath } from "../../core/reportUtils.js";
import fsSync from "node:fs";
import { enableCompileCache } from "node:module";
import path from "node:path";
import { DOCKERFILE_GOVERNANCE_RULES, DOCKER_GOVERNANCE_RULES, analyzeDockerGovernance, prependBuildkitSyntaxHeader } from "../../analyzers/dockerGovernanceAnalyzer.js";
import { getAuditConfig } from "../../core/auditConfigLoader.js";
import { BaseAuditor } from "../../core/auditorBase.js";
import "../../core/safePath.js";
import { parseSupabaseSchemaHeader } from "../../supabase/supabaseConfigTypes.js";
// src/suites/architecture/validate_docker_config.ts
/**
* src/suites/architecture/validate_docker_config.ts
*
* DOCKER CONFIGURATION & CONTAINER ISOLATION AUDITOR (Node.js 26+ Native)
*
* Enforces standardized Docker ignore patterns, Dockerfile build/runtime hygiene,
* distroless compatibility, and Compose healthcheck/secret isolation:
*   1. Conditionally active only when Dockerfile, compose files, .dockerignore, or supabaseDocker exist.
*   2. Guarantees .dockerignore exists on disk with mandatory exclusions (including .npmrc).
*   3. Validates Dockerfile stages, BuildKit syntax/cache mounts, non-root runtime, and exec entrypoints.
*   4. Validates Compose YAML images, environment/build secrets, and healthcheck dependencies.
*/
enableCompileCache();
const DOCKER_SETUP_RULES = [
	"dockerignore-missing",
	"dockerignore-missing-pattern",
	"dockerignore-missing-supabase-pattern",
	"docker-supabase-schema-outdated"
];
const DOCKER_CONFIG_RULES = [...DOCKER_SETUP_RULES, ...DOCKER_GOVERNANCE_RULES];
const MANDATORY_DOCKER_IGNORE_PATTERNS = [
	"node_modules",
	".git",
	"scratch",
	".env*",
	"**/.npmrc"
];
const CANONICAL_DOCKERIGNORE_LINES = [
	"# Ignored files and dependencies for Docker image builds",
	"node_modules",
	".git",
	"dist",
	"scratch",
	".env*",
	"**/.npmrc",
	"*.log",
	""
];
const CANONICAL_DOCKERIGNORE_CONTENT = CANONICAL_DOCKERIGNORE_LINES.join("\n");
const DOCKER_TRIGGER_PATTERNS = [
	"Dockerfile",
	"Dockerfile.*",
	"**/Dockerfile",
	"**/Dockerfile.*",
	"docker-compose.yml",
	"docker-compose.yaml",
	"docker-compose*.yml",
	"docker-compose*.yaml",
	"compose.yml",
	"compose.yaml",
	"**/compose*.y*ml",
	"**/docker-compose*.y*ml"
];
const DOCKER_SCAN_EXCLUDE_PATTERNS = [
	"node_modules/**",
	".git/**",
	"dist/**",
	"scratch/**"
];
function toRecursiveDirGlob(dirPath) {
	const clean = normalizePosixPath(dirPath).replace(/^\/+|\/+$/g, "");
	return clean ? `${clean}/**` : null;
}
function addDirGlobs(excludes, dirs) {
	for (const dir of dirs ?? []) {
		const glob = toRecursiveDirGlob(dir);
		if (glob) excludes.add(glob);
	}
}
function buildExcludeGlobs(options) {
	const excludes = new Set(DOCKER_SCAN_EXCLUDE_PATTERNS);
	addDirGlobs(excludes, options?.ignoredDirs);
	addDirGlobs(excludes, options?.testRoots);
	if (options?.supabaseDir?.trim()) addDirGlobs(excludes, [options.supabaseDir.trim()]);
	for (const glob of options?.ignoreGlobs ?? []) if (glob.trim()) excludes.add(normalizePosixPath(glob.trim()));
	addDirGlobs(excludes, options?.exemptPaths);
	return Array.from(excludes);
}
function discoverDockerTriggerFiles(projectRoot, options) {
	if (!fsSync.existsSync(projectRoot)) return [];
	const excludes = buildExcludeGlobs(options);
	const matches = fsSync.globSync([...DOCKER_TRIGGER_PATTERNS], {
		cwd: projectRoot,
		exclude: excludes
	});
	const exemptFiles = new Set((options?.exemptFiles ?? []).map((f) => normalizePosixPath(f.trim())).filter(Boolean));
	return [...new Set(matches.map((entry) => normalizePosixPath(entry)))].filter((entry) => {
		if (exemptFiles.size === 0) return true;
		const base = path.posix.basename(entry);
		return !exemptFiles.has(entry) && !exemptFiles.has(base);
	}).sort();
}
function resolveDockerTriggerContext(projectRoot, supabaseDocker, dockerConfig, pathsConfig) {
	const triggerFiles = discoverDockerTriggerFiles(projectRoot, {
		ignoredDirs: pathsConfig?.ignoredDirs,
		testRoots: pathsConfig?.testRoots,
		supabaseDir: supabaseDocker?.supabaseDir,
		exemptFiles: dockerConfig?.exemptFiles,
		ignoreGlobs: dockerConfig?.ignoreGlobs,
		exemptPaths: dockerConfig?.exemptPaths
	});
	return {
		triggerFiles,
		isActive: triggerFiles.length > 0 || fsSync.existsSync(path.join(projectRoot, ".dockerignore")) || Boolean(supabaseDocker?.enabled)
	};
}
function isDockerProjectContext(projectRoot, supabaseDocker, dockerConfig, pathsConfig) {
	return resolveDockerTriggerContext(projectRoot, supabaseDocker, dockerConfig, pathsConfig).isActive;
}
const DOCKER_CONFIG_REQUIREMENT = {
	id: "docker-config",
	file: ".dockerignore",
	candidateFiles: [".dockerignore"],
	description: "Docker exclusions configuration (.dockerignore)",
	ruleId: "dockerignore-missing",
	isApplicable: (config, projectRoot) => isDockerProjectContext(projectRoot, config.supabaseDocker, config.docker, config.paths),
	generateDefaultContent: () => CANONICAL_DOCKERIGNORE_CONTENT
};
function collectMissingDockerignorePatterns(patterns, existingPatterns) {
	const missing = [];
	for (const pattern of patterns) if (!(existingPatterns.has(pattern) || pattern.endsWith("*") && [...existingPatterns].some((ep) => ep.startsWith(pattern.slice(0, -1))))) missing.push(pattern);
	return missing;
}
function buildDockerRuleCapabilities() {
	const entries = {};
	for (const ruleId of DOCKER_SETUP_RULES) entries[ruleId] = {
		speed: "light",
		phase: "setup",
		md: false,
		ast: false,
		changedOnly: false,
		critical: false
	};
	for (const ruleId of DOCKER_GOVERNANCE_RULES) entries[ruleId] = {
		speed: "light",
		phase: "normal",
		md: false,
		ast: false,
		changedOnly: false,
		critical: false
	};
	return entries;
}
function buildDockerRemediationPhases() {
	const entries = {};
	for (const ruleId of DOCKER_SETUP_RULES) entries[ruleId] = "setup";
	for (const ruleId of DOCKER_GOVERNANCE_RULES) entries[ruleId] = "hygiene";
	return entries;
}
var ValidateDockerConfigAuditor = class extends BaseAuditor {
	constructor(options = {}) {
		const projectRoot = options.projectRoot ?? process.cwd();
		const configRequirement = {
			...DOCKER_CONFIG_REQUIREMENT,
			...options.configFile ? {
				file: options.configFile,
				candidateFiles: [options.configFile]
			} : {}
		};
		super({
			ruleFixers: {},
			usesThirdPartyTool: false,
			requiredPermissions: [],
			ruleCapabilities: buildDockerRuleCapabilities(),
			configFiles: [configRequirement],
			id: "validate_docker_config",
			name: "Docker Configuration Validator",
			description: "Validates .dockerignore, Dockerfile, and Compose hygiene",
			icon: "🐳",
			family: "architecture",
			ruleIds: DOCKER_CONFIG_RULES,
			ruleRemediationPhases: buildDockerRemediationPhases(),
			packageName: "Docker",
			configKey: "docker",
			defaultConfig: { enabled: true },
			criticalConfig: {},
			ruleDescriptions: {
				"dockerignore-missing": "Missing .dockerignore file",
				"dockerignore-missing-pattern": "Missing critical pattern in .dockerignore",
				"dockerignore-missing-supabase-pattern": "Missing Supabase .dockerignore pattern",
				"docker-supabase-schema-outdated": "Outdated Supabase Docker artifact",
				"docker-missing-buildkit-syntax": "Missing BuildKit syntax header",
				"docker-unpinned-base-image": "Unpinned or debug base image",
				"docker-missing-multistage": "Single-stage Dockerfile with build",
				"docker-root-runtime-user": "Final runtime stage runs as root",
				"docker-secret-in-image": "Secret exposed in image layer",
				"docker-missing-cache-mount": "Missing BuildKit cache mount",
				"docker-shell-form-entrypoint": "Shell-form CMD/ENTRYPOINT used",
				"docker-compose-unpinned-image": "Unpinned Compose service image",
				"docker-compose-hardcoded-secret": "Hardcoded secret in Compose env",
				"docker-compose-unhealthy-depends": "Missing healthcheck in depends_on"
			},
			ruleRemediations: {
				"dockerignore-missing": "📖 REMEDIATION GUIDE: dockerignore-missing\n1. Root Cause: The project contains Dockerfile or compose files but lacks a `.dockerignore` file.\n2. Canonical Solution: Run `npm run auditor:fix` to scaffold `.dockerignore`.",
				"dockerignore-missing-pattern": "📖 REMEDIATION GUIDE: dockerignore-missing-pattern\n1. Root Cause: Critical ignore patterns (`node_modules`, `.git`, `scratch`, `.env*`, `**/.npmrc`) are missing from `.dockerignore`.\n2. Canonical Solution: Run `npm run auditor:fix` to append missing patterns without modifying existing rules.",
				"dockerignore-missing-supabase-pattern": "📖 REMEDIATION GUIDE: dockerignore-missing-supabase-pattern\n1. Root Cause: `supabaseDocker.profiles.remote` is enabled, but `.dockerignore` is missing Supabase managed artifact exclusions.\n2. Canonical Solution: Run `npm run auditor:fix` to append missing Supabase exclusions.",
				"docker-supabase-schema-outdated": "📖 REMEDIATION GUIDE: docker-supabase-schema-outdated\n1. Root Cause: A generated Supabase Compose or Dockerfile artifact uses an older schema version.\n2. Canonical Solution: Re-run `npm run auditor:supabase -- clone && npm run auditor:supabase -- generate`.",
				"docker-missing-buildkit-syntax": "📖 REMEDIATION GUIDE: docker-missing-buildkit-syntax\n1. Root Cause: `Dockerfile` lacks `# syntax=docker/dockerfile:1` at the top parser-directive block.\n2. Canonical Solution: Run `npm run auditor:fix` to prepend `# syntax=docker/dockerfile:1`.",
				"docker-unpinned-base-image": "📖 REMEDIATION GUIDE: docker-unpinned-base-image\n1. Root Cause: Base image uses `:latest`, omits a version tag/digest, or uses `:debug`/`:debug-nonroot` in the final runtime stage.\n2. Canonical Solution: Pin a specific version tag or `image:tag@sha256:...` digest and remove `:debug` variants from production.",
				"docker-missing-multistage": "📖 REMEDIATION GUIDE: docker-missing-multistage\n1. Root Cause: Single-stage `Dockerfile` executes build/compile commands or installs compiler toolchains.\n2. Canonical Solution: Split into multi-stage (`deps` -> `build` -> `runtime`) copying only production artifacts into the final stage.",
				"docker-root-runtime-user": "📖 REMEDIATION GUIDE: docker-root-runtime-user\n1. Root Cause: Final runtime stage runs as `root`.\n2. Canonical Solution: Set a non-root `USER` (or use `gcr.io/distroless/*:nonroot`, UID 65532).",
				"docker-secret-in-image": "📖 REMEDIATION GUIDE: docker-secret-in-image\n1. Root Cause: Literal secret in `ARG`/`ENV` or credential file copied into image layers.\n2. Canonical Solution: Use `RUN --mount=type=secret` during build and exclude credential files in `.dockerignore`.",
				"docker-missing-cache-mount": "📖 REMEDIATION GUIDE: docker-missing-cache-mount\n1. Root Cause: Package install lacks `--mount=type=cache` (or `sharing=locked` / `--no-install-recommends` for `apt-get`).\n2. Canonical Solution: Add `RUN --mount=type=cache,...` (or `apk add --no-cache` for Alpine).",
				"docker-shell-form-entrypoint": "📖 REMEDIATION GUIDE: docker-shell-form-entrypoint\n1. Root Cause: `CMD` or `ENTRYPOINT` uses shell form, which fails on `distroless`/`scratch` and breaks `SIGTERM` forwarding.\n2. Canonical Solution: Use JSON exec form (`CMD [\"dist/index.js\"]`).",
				"docker-compose-unpinned-image": "📖 REMEDIATION GUIDE: docker-compose-unpinned-image\n1. Root Cause: Compose service uses `:latest`, untagged `image:`, or `:debug`.\n2. Canonical Solution: Pin a specific version tag or `@sha256:` digest.",
				"docker-compose-hardcoded-secret": "📖 REMEDIATION GUIDE: docker-compose-hardcoded-secret\n1. Root Cause: Literal secret in `environment:` or `build.args`.\n2. Canonical Solution: Reference `${VAR}`, `env_file:`, or `secrets:`.",
				"docker-compose-unhealthy-depends": "📖 REMEDIATION GUIDE: docker-compose-unhealthy-depends\n1. Root Cause: `depends_on` targets a datastore or healthchecked service without `condition: service_healthy` (or target lacks a healthcheck).\n2. Canonical Solution: Add `healthcheck:` (or `Dockerfile` exec `HEALTHCHECK` / sidecar) and `condition: service_healthy`."
			},
			coverage: { include: [".dockerignore", ...DOCKER_TRIGGER_PATTERNS] },
			projectRoot
		});
	}
	async runAudit() {
		const auditConfig = getAuditConfig();
		if (auditConfig.docker?.enabled === false) {
			this.markSkipped("Docker governance is disabled in audit.config.ts");
			return;
		}
		const supabaseDocker = auditConfig.supabaseDocker;
		const { triggerFiles, isActive } = resolveDockerTriggerContext(this.projectRoot, supabaseDocker, auditConfig.docker, auditConfig.paths);
		if (!isActive) {
			this.markSkipped("No Dockerfile, .dockerignore, or Supabase Docker configuration detected in project");
			return;
		}
		if (triggerFiles.length > 0) this.recordScannedMany(triggerFiles);
		const isFix = this.isFixActive();
		await this.auditDockerignoreAndSupabase(isFix, supabaseDocker);
		this.auditDockerGovernanceFiles({
			triggerFiles,
			isFix,
			requireComposeHealthchecks: auditConfig.docker?.requireComposeHealthchecks ?? true
		});
	}
	async auditDockerignoreAndSupabase(isFix, supabaseDocker) {
		let configFile = null;
		this.runSubAuditorSync("dockerignore-missing", () => {
			configFile = this.resolveConfigFile(DOCKER_CONFIG_REQUIREMENT);
		});
		if (!configFile) {
			const ensured = await this.runSubAuditor("dockerignore-missing", () => this.ensureConfigFile(DOCKER_CONFIG_REQUIREMENT));
			if (!ensured) {
				this.markRuleNotApplicable("dockerignore-missing-pattern", "Missing .dockerignore file");
				this.markRuleNotApplicable("dockerignore-missing-supabase-pattern", "Missing .dockerignore file");
			} else configFile = ensured.resolvedPath;
		}
		if (configFile) {
			const relPath = path.relative(this.projectRoot, configFile) || DOCKER_CONFIG_REQUIREMENT.file;
			this.recordScanned(relPath);
			this.inspectDockerignoreContents(configFile, relPath, isFix, supabaseDocker);
		}
		this.runSubAuditorSync("docker-supabase-schema-outdated", () => {
			auditSupabaseSchemaVersion(this, supabaseDocker);
		});
	}
	inspectDockerignoreContents(resolvedPath, relPath, isFix, supabaseDocker) {
		let rawContent;
		try {
			rawContent = fsSync.readFileSync(resolvedPath, "utf8");
		} catch {
			this.runSubAuditorSync("dockerignore-missing", () => {
				this.addViolation({
					ruleId: "dockerignore-missing",
					severity: "error",
					file: relPath,
					line: 1,
					message: `Could not read ${relPath}.`
				});
			});
			this.markRuleNotApplicable("dockerignore-missing-pattern", "Could not read .dockerignore file");
			this.markRuleNotApplicable("dockerignore-missing-supabase-pattern", "Could not read .dockerignore file");
			return;
		}
		const lines = rawContent.split(/\r?\n/).map((l) => l.trim());
		const existingPatterns = new Set(lines.filter((l) => l && !l.startsWith("#")));
		let modified = false;
		const toAppend = [];
		this.runSubAuditorSync("dockerignore-missing-pattern", () => {
			const missingCore = collectMissingDockerignorePatterns(MANDATORY_DOCKER_IGNORE_PATTERNS, existingPatterns);
			for (const pattern of missingCore) if (isFix) {
				toAppend.push(pattern);
				modified = true;
			} else this.addViolation({
				ruleId: "dockerignore-missing-pattern",
				severity: "error",
				file: relPath,
				line: 1,
				message: `Pattern "${pattern}" is mandatory in .dockerignore for security and isolation.`
			});
		});
		const supabaseToAppend = [];
		const trimmedSupabaseDir = supabaseDocker?.supabaseDir?.trim() ?? "";
		if (supabaseDocker?.enabled && supabaseDocker.profiles.remote?.enabled && trimmedSupabaseDir) {
			const baseDir = normalizePosixPath(trimmedSupabaseDir).replace(/\/+$/u, "");
			const requiredSupabasePatterns = [
				`${baseDir}/docker`,
				`${baseDir}/generated`,
				`${baseDir}/.env*`
			];
			this.runSubAuditorSync("dockerignore-missing-supabase-pattern", () => {
				const missingSupa = collectMissingDockerignorePatterns(requiredSupabasePatterns, existingPatterns);
				for (const pattern of missingSupa) if (isFix) {
					supabaseToAppend.push(pattern);
					modified = true;
				} else this.addViolation({
					ruleId: "dockerignore-missing-supabase-pattern",
					severity: "error",
					file: relPath,
					line: 1,
					message: `Pattern "${pattern}" is mandatory in .dockerignore when supabaseDocker.profiles.remote is enabled.`
				});
			});
		} else this.runSubAuditorSync("dockerignore-missing-supabase-pattern", () => this.markRuleNotApplicable("dockerignore-missing-supabase-pattern", "supabaseDocker remote profile is not enabled"));
		if (isFix && modified && (toAppend.length > 0 || supabaseToAppend.length > 0)) {
			let addition = "";
			if (toAppend.length > 0) addition += "\n" + toAppend.join("\n") + "\n";
			if (supabaseToAppend.length > 0) addition += "\n# Supabase Docker managed artifacts\n" + supabaseToAppend.join("\n") + "\n";
			fsSync.appendFileSync(resolvedPath, addition, "utf8");
		}
	}
	auditDockerGovernanceFiles(options) {
		const { triggerFiles, isFix, requireComposeHealthchecks } = options;
		const dockerfilePaths = triggerFiles.filter((f) => path.posix.basename(f).startsWith("Dockerfile"));
		const composePaths = triggerFiles.filter((f) => !path.posix.basename(f).startsWith("Dockerfile"));
		const findings = analyzeDockerGovernance({
			projectRoot: this.projectRoot,
			dockerfilePaths,
			composePaths,
			requireComposeHealthchecks
		});
		const findingsByRule = /* @__PURE__ */ new Map();
		for (const finding of findings) {
			const list = findingsByRule.get(finding.ruleId) ?? [];
			list.push(finding);
			findingsByRule.set(finding.ruleId, list);
		}
		const dockerfileRules = new Set(DOCKERFILE_GOVERNANCE_RULES);
		for (const ruleId of DOCKER_GOVERNANCE_RULES) {
			const isDfRule = dockerfileRules.has(ruleId);
			if (isDfRule && dockerfilePaths.length === 0) {
				this.markRuleNotApplicable(ruleId, "No Dockerfile found in project");
				continue;
			}
			if (!isDfRule && composePaths.length === 0) {
				this.markRuleNotApplicable(ruleId, "No Compose YAML file found in project");
				continue;
			}
			if (ruleId === "docker-compose-unhealthy-depends" && !requireComposeHealthchecks) {
				this.markRuleNotApplicable(ruleId, "docker.requireComposeHealthchecks is disabled in configuration");
				continue;
			}
			const ruleFindings = findingsByRule.get(ruleId) ?? [];
			this.runSubAuditorSync(ruleId, () => {
				for (const f of ruleFindings) {
					if (isFix && ruleId === "docker-missing-buildkit-syntax") {
						const absPath = path.join(this.projectRoot, f.file);
						try {
							const raw = fsSync.readFileSync(absPath, "utf8");
							const updated = prependBuildkitSyntaxHeader(raw);
							if (updated !== raw) fsSync.writeFileSync(absPath, updated, "utf8");
						} catch {
							this.addViolation({
								ruleId: f.ruleId,
								severity: "error",
								file: f.file,
								line: f.line,
								message: f.message
							});
						}
						continue;
					}
					this.addViolation({
						ruleId: f.ruleId,
						severity: "error",
						file: f.file,
						line: f.line,
						message: f.message
					});
				}
			});
		}
	}
};
function resolveWithinProjectRoot(projectRoot, ...segments) {
	const root = path.resolve(projectRoot);
	const resolved = path.resolve(root, ...segments);
	const rel = path.relative(root, resolved);
	if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
	return resolved;
}
function pushCandidateArtifact(candidates, absPath, isDockerfile) {
	if (absPath) candidates.push({
		absPath,
		isDockerfile
	});
}
function collectExistingSupabaseArtifacts(projectRoot, config) {
	const candidates = [];
	if (config.profiles.remote?.enabled) {
		pushCandidateArtifact(candidates, resolveWithinProjectRoot(projectRoot, config.supabaseDir, "generated", "docker-compose.yml"), false);
		pushCandidateArtifact(candidates, resolveWithinProjectRoot(projectRoot, config.supabaseDir, "docker", "Dockerfile"), true);
	}
	if (config.profiles.localFull?.enabled) pushCandidateArtifact(candidates, resolveWithinProjectRoot(projectRoot, config.supabaseDir, "generated", "local-full", "docker-compose.yml"), false);
	if (config.profiles.lite) for (const [name, profile] of config.profiles.lite.entries()) {
		if (!profile.enabled) continue;
		pushCandidateArtifact(candidates, resolveWithinProjectRoot(projectRoot, config.supabaseDir, "generated", "lite", name, "docker-compose.yml"), false);
	}
	return candidates.filter((entry) => fsSync.existsSync(entry.absPath));
}
function auditSupabaseSchemaVersion(auditor, supabaseDocker) {
	if (!supabaseDocker?.enabled || !supabaseDocker.supabaseDir.trim()) {
		auditor.markRuleNotApplicable("docker-supabase-schema-outdated", "supabaseDocker is not enabled");
		return;
	}
	const artifacts = collectExistingSupabaseArtifacts(auditor.projectRoot, supabaseDocker);
	if (artifacts.length === 0) {
		auditor.markRuleNotApplicable("docker-supabase-schema-outdated", "No generated Supabase Docker artifacts found on disk");
		return;
	}
	for (const artifact of artifacts) {
		const relArtifact = normalizePosixPath(path.relative(auditor.projectRoot, artifact.absPath));
		const content = fsSync.readFileSync(artifact.absPath, "utf8");
		const foundVersion = parseSupabaseSchemaHeader(content);
		if (foundVersion !== null && foundVersion >= 4) continue;
		const foundLabel = foundVersion === null ? "unversioned" : `v${foundVersion}`;
		const fixCmd = artifact.isDockerfile ? "npm run auditor:supabase -- clone && npm run auditor:supabase -- generate" : "npm run auditor:supabase -- generate";
		auditor.addViolation({
			ruleId: "docker-supabase-schema-outdated",
			severity: "error",
			file: relArtifact,
			line: 1,
			message: `Supabase Docker artifact '${relArtifact}' uses schema ${foundLabel}, below required v4. Regenerate with '${fixCmd}'.`,
			context: foundLabel
		});
	}
}
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateDockerConfigAuditor());
export { CANONICAL_DOCKERIGNORE_CONTENT, CANONICAL_DOCKERIGNORE_LINES, DOCKER_CONFIG_REQUIREMENT, DOCKER_CONFIG_RULES, DOCKER_SETUP_RULES, DOCKER_TRIGGER_PATTERNS, MANDATORY_DOCKER_IGNORE_PATTERNS, ValidateDockerConfigAuditor, discoverDockerTriggerFiles, isDockerProjectContext, resolveDockerTriggerContext };
