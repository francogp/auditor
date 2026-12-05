import { execFileSync } from "node:child_process";
import fsSync from "node:fs";
import path from "node:path";
import { safeResolve } from "../core/safePath.js";
import { tryCatchSync } from "../core/safeUtils.js";
import "./supabaseCryptoUtils.js";
// src/supabase/runtimeOrchestrator.ts
/**
* src/supabase/runtimeOrchestrator.ts
*
* Docker lifecycle operations (`build`, `publish`, `up`, `down`, `restart`, `status`)
* and idempotent SQL migration synchronization via `supabase_migrations.schema_migrations`.
*/
const MIGRATION_FILE_REGEX = /^(\d{14})_.*\.sql$/u;
const NON_TRANSACTIONAL_SQL_REGEX = /\b(?:CREATE\s+INDEX\s+CONCURRENTLY|DROP\s+INDEX\s+CONCURRENTLY|VACUUM|CLUSTER)\b/iu;
const DEFAULT_MIGRATION_EXCLUDE_PATTERNS = ["*.sqlite.sql"];
/**
* Lists SQL migration files matching `^(\d{14})_.*\.sql$` in lexicographical order,
* skipping any filename matching `excludePatterns` (defaults to `['*.sqlite.sql']`).
*/
function listOrderedMigrationFiles(migrationsDir, options = {}) {
	if (!fsSync.existsSync(migrationsDir)) return [];
	const excludePatterns = options.excludePatterns ?? DEFAULT_MIGRATION_EXCLUDE_PATTERNS;
	const entries = fsSync.readdirSync(migrationsDir, { withFileTypes: true });
	const files = [];
	for (const entry of entries) {
		if (!entry.isFile()) continue;
		if (excludePatterns.some((pattern) => path.matchesGlob(entry.name, pattern))) continue;
		const match = MIGRATION_FILE_REGEX.exec(entry.name);
		if (!match?.[1]) continue;
		files.push({
			version: match[1],
			fileName: entry.name,
			filePath: path.join(migrationsDir, entry.name)
		});
	}
	return files.sort((a, b) => a.version.localeCompare(b.version));
}
function execDockerPsql(containerName, sql, user = "postgres") {
	return execFileSync("docker", [
		"exec",
		"-i",
		containerName,
		"psql",
		"-v",
		"ON_ERROR_STOP=1",
		"-U",
		user,
		"-d",
		"postgres",
		"-t",
		"-A"
	], {
		input: sql,
		encoding: "utf8",
		stdio: [
			"pipe",
			"pipe",
			"pipe"
		]
	});
}
const MISSING_SUPABASE_ADMIN_ROLE_REGEX = /role\s+"supabase_admin"\s+does\s+not\s+exist/iu;
function extractProcessErrorText(err) {
	if (typeof err !== "object" || err === null) return String(err);
	const parts = [];
	if ("message" in err && typeof err.message === "string") parts.push(err.message);
	if ("stderr" in err) {
		const rawStderr = err.stderr;
		if (typeof rawStderr === "string") parts.push(rawStderr);
		else if (Buffer.isBuffer(rawStderr)) parts.push(rawStderr.toString("utf8"));
	}
	return parts.join("\n");
}
function resolveAndExecDockerPsql(containerName, sql, configuredAdminRole) {
	const explicitRole = configuredAdminRole?.trim();
	if (explicitRole) return {
		output: execDockerPsql(containerName, sql, explicitRole),
		role: explicitRole
	};
	try {
		return {
			output: execDockerPsql(containerName, sql, "supabase_admin"),
			role: "supabase_admin"
		};
	} catch (err) {
		if (MISSING_SUPABASE_ADMIN_ROLE_REGEX.test(extractProcessErrorText(err))) return {
			output: execDockerPsql(containerName, sql, "postgres"),
			role: "postgres"
		};
		throw err;
	}
}
/**
* Executes bootstrap SQL (roles, `authenticator` password, JWT GUC) via `adminRole`
* (or `supabase_admin` with automatic fallback to `postgres` when `supabase_admin` is absent).
*/
function applyBootstrapSql(containerName, sql, adminRole) {
	resolveAndExecDockerPsql(containerName, sql, adminRole);
}
function preflightSingleEntry(containerName, entry, role) {
	if (entry.isNonTransactional) {
		process.stderr.write(`[Warning] Skipping transactional pre-flight dry-run for ${entry.file.fileName} (contains non-transactional DDL).\n`);
		return;
	}
	execDockerPsql(containerName, `BEGIN;\n${entry.sql}\nROLLBACK;\n`, role);
}
/**
* Applies pending migrations from `migrationsDir` using `supabase_migrations.schema_migrations`
* with `-v ON_ERROR_STOP=1`, transactional pre-flight dry-run by default, optional `postMigrateSql`,
* and reloads PostgREST schema cache.
*/
function syncDatabaseMigrations(containerName, migrationsDir, options = {}) {
	const preflightDryRun = options.preflightDryRun ?? true;
	const { role: activeRole } = resolveAndExecDockerPsql(containerName, options.bootstrapSql ?? "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations (version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); GRANT USAGE, CREATE ON SCHEMA supabase_migrations TO postgres; GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA supabase_migrations TO postgres;", options.adminRole);
	const appliedRaw = execDockerPsql(containerName, "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version ASC;", activeRole);
	const appliedSet = new Set(appliedRaw.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean));
	const files = listOrderedMigrationFiles(migrationsDir, { excludePatterns: options.excludePatterns });
	const pendingFiles = files.filter((file) => !appliedSet.has(file.version));
	const skipped = files.length - pendingFiles.length;
	const pendingEntries = pendingFiles.map((file) => {
		const sql = fsSync.readFileSync(file.filePath, "utf8");
		return {
			file,
			sql,
			isNonTransactional: NON_TRANSACTIONAL_SQL_REGEX.test(sql)
		};
	});
	const hasNonTransactional = pendingEntries.some((entry) => entry.isNonTransactional);
	if (preflightDryRun && pendingEntries.length > 0 && !hasNonTransactional) execDockerPsql(containerName, `BEGIN;\n${pendingEntries.map((entry) => entry.sql).join("\n")}\nROLLBACK;\n`, activeRole);
	const newlyApplied = [];
	for (const entry of pendingEntries) {
		if (preflightDryRun && hasNonTransactional) preflightSingleEntry(containerName, entry, activeRole);
		execDockerPsql(containerName, entry.sql, activeRole);
		execDockerPsql(containerName, `INSERT INTO supabase_migrations.schema_migrations (version) VALUES ('${entry.file.version.replaceAll("'", "''")}') ON CONFLICT (version) DO NOTHING;`, activeRole);
		newlyApplied.push(entry.file.version);
	}
	if (options.postMigrateSql?.trim() && newlyApplied.length > 0) execDockerPsql(containerName, options.postMigrateSql, activeRole);
	execDockerPsql(containerName, "NOTIFY pgrst, 'reload schema';", activeRole);
	return {
		applied: newlyApplied,
		skipped
	};
}
/**
* Resolves the full Docker image tag from `profiles.remote.image`.
*/
function resolveRemoteImageRef(config, tagOverride) {
	const image = config.profiles.remote?.image;
	if (!image) throw new Error("profiles.remote.image is not configured in supabaseDocker.");
	const tag = tagOverride?.trim() || image.tag;
	return `${image.registry ? `${image.registry}/` : ""}${image.user}/${image.repo}:${tag}`;
}
/**
* Builds the custom PostgreSQL Docker image from `<supabaseDir>/docker`.
*/
function buildCustomDbImage(projectRoot, config, tagOverride) {
	const dockerDir = safeResolve(projectRoot, config.supabaseDir, "docker");
	const imageRef = resolveRemoteImageRef(config, tagOverride);
	execFileSync("docker", [
		"build",
		"-t",
		imageRef,
		"."
	], {
		cwd: dockerDir,
		stdio: "inherit"
	});
	return imageRef;
}
/**
* Pushes the custom PostgreSQL Docker image to the configured registry.
* Performs `docker login --password-stdin` automatically if `DOCKER_REGISTRY_PASSWORD` or `DOCKER_PASSWORD` is set.
*/
function publishCustomDbImage(config, tagOverride) {
	const image = config.profiles.remote?.image;
	const imageRef = resolveRemoteImageRef(config, tagOverride);
	const registryPassword = process.env.DOCKER_REGISTRY_PASSWORD ?? process.env.DOCKER_PASSWORD;
	if (image && registryPassword) {
		const loginArgs = ["login"];
		if (image.registry) loginArgs.push(image.registry);
		loginArgs.push("-u", image.user, "--password-stdin");
		execFileSync("docker", loginArgs, {
			input: `${registryPassword}\n`,
			stdio: [
				"pipe",
				"inherit",
				"inherit"
			]
		});
	}
	execFileSync("docker", ["push", imageRef], { stdio: "inherit" });
	return imageRef;
}
const PG_MIN_SERVER_VERSION_NUM = 1e5;
const PG_MAJOR_VERSION_DIVISOR = 1e4;
/**
* Detects the running PostgreSQL major version inside a container (`null` if stopped/unavailable).
*/
function detectContainerPostgresMajor(containerName) {
	const res = tryCatchSync(() => execDockerPsql(containerName, "SHOW server_version_num;"));
	if (res.status !== "success") return null;
	const versionNum = Number.parseInt(res.value.trim(), 10);
	if (!Number.isFinite(versionNum) || versionNum < PG_MIN_SERVER_VERSION_NUM) return null;
	return Math.floor(versionNum / PG_MAJOR_VERSION_DIVISOR);
}
function execDockerCompose(composePath, subcommandArgs, envFilePath) {
	const args = [
		"compose",
		"-f",
		composePath
	];
	if (envFilePath) args.push("--env-file", envFilePath);
	args.push(...subcommandArgs);
	execFileSync("docker", args, {
		cwd: path.dirname(composePath),
		stdio: "inherit"
	});
}
/**
* Starts a Compose stack (`up -d --wait [services...]`).
*/
function composeUp(composePath, envFilePath, services = []) {
	execDockerCompose(composePath, [
		"up",
		"-d",
		"--wait",
		...services
	], envFilePath);
}
/**
* Stops a Compose stack (`down` or `down -v`).
*/
function composeDown(composePath, options = {}) {
	execDockerCompose(composePath, options.removeVolumes ? ["down", "-v"] : ["down"], options.envFilePath);
}
/**
* Restarts a Compose stack.
*/
function composeRestart(composePath, envFilePath) {
	execDockerCompose(composePath, ["restart"], envFilePath);
}
/**
* Returns formatted `docker ps` status filtered by `projectSlug`.
*/
function getStackStatus(projectSlug) {
	return execFileSync("docker", [
		"ps",
		"--filter",
		`name=${projectSlug}`,
		"--format",
		"table {{.Names}}	{{.Status}}	{{.Ports}}"
	], {
		encoding: "utf8",
		stdio: [
			"ignore",
			"pipe",
			"pipe"
		]
	});
}
/**
* Resolves the canonical PostgreSQL container name for a given profile (`remote`, `localFull`, or `lite` key).
*/
function resolveProfileDbContainerName(projectSlug, profile) {
	if (profile === "remote" || profile === "localFull") return `${projectSlug}-supabase-db`;
	return `${projectSlug}-${profile}-db`;
}
/**
* Returns `docker ps` output plus live Postgres version and migration count for a profile or project.
*/
function getDetailedStackStatus(config, profile) {
	const psOutput = getStackStatus(!profile || profile === "remote" || profile === "localFull" ? config.projectSlug : `${config.projectSlug}-${profile}`).trimEnd();
	if (!profile) return psOutput;
	const dbContainer = resolveProfileDbContainerName(config.projectSlug, profile);
	const pgMajor = detectContainerPostgresMajor(dbContainer);
	if (pgMajor === null) return `${psOutput}\nPostgres (${dbContainer}): offline`;
	const migRes = tryCatchSync(() => execDockerPsql(dbContainer, "SELECT COUNT(*), COALESCE(MAX(version), 'none') FROM supabase_migrations.schema_migrations;"));
	return `${psOutput}\nPostgres (${dbContainer}): v${pgMajor} | Migrations: ${migRes.status === "success" ? migRes.value.trim().replace("|", " applied, latest=") : "uninitialized"}`;
}
export { DEFAULT_MIGRATION_EXCLUDE_PATTERNS, applyBootstrapSql, buildCustomDbImage, composeDown, composeRestart, composeUp, detectContainerPostgresMajor, getDetailedStackStatus, getStackStatus, listOrderedMigrationFiles, publishCustomDbImage, resolveProfileDbContainerName, resolveRemoteImageRef, syncDatabaseMigrations };
