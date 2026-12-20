import fsSync from "node:fs";
import { enableCompileCache } from "node:module";
import path from "node:path";
import semver from "semver";
import "../../core/auditConfig.js";
import { loadAuditConfig } from "../../core/auditConfigLoader.js";
import { BaseAuditor, createRuleCapabilities } from "../../core/auditorBase.js";
import { defaultLockfileInstaller, ensureRequiredPeerOverrides, evaluateConflictingOverrides, evaluateLockfileSync, evaluateSupersededDependencies, extractExactPinnedVersion, findDeclaredDependency, getAuditorMaximumVersions, getAuditorMinimumVersions, repairPackageJsonMinimumRanges } from "../../core/auditorMinimums.js";
import { getPackageJson } from "../../core/packageJson.js";
// src/suites/architecture/validate_dependency_minimums.ts
/**
* src/suites/architecture/validate_dependency_minimums.ts
*
* CONDITIONAL MINIMUM LIBRARY VERSION AUDITOR (Node.js 26+ Native)
*
* For every library listed in the `peerDependencies` of @francogp/auditor, if the host
* project declares it (dependencies / devDependencies / optionalDependencies), both the
* declared range floor and the version locked in package-lock.json must be >= the
* auditor floor. Libraries the host does not declare are ignored. Lint-only: never mutates.
*/
enableCompileCache();
const DEPENDENCY_MINIMUMS_RULES = [
	"dependency-below-minimum-range",
	"dependency-below-minimum-installed",
	"dependency-exact-version-pinned",
	"dependency-exceeds-maximum-range",
	"dependency-exceeds-maximum-installed",
	"dependency-conflicting-override",
	"dependency-lockfile-out-of-sync",
	"dependency-superseded-by-node-builtin"
];
var ValidateDependencyMinimumsAuditor = class extends BaseAuditor {
	lockfileSyncChecker;
	lockfileInstaller;
	constructor(options = {}) {
		const { lockfileSyncChecker = evaluateLockfileSync, lockfileInstaller = defaultLockfileInstaller, ...baseOptions } = options;
		super({
			ruleFixers: {},
			fixableRuleIds: [
				"dependency-exact-version-pinned",
				"dependency-below-minimum-range",
				"dependency-exceeds-maximum-range",
				"dependency-below-minimum-installed",
				"dependency-exceeds-maximum-installed",
				"dependency-lockfile-out-of-sync"
			],
			usesThirdPartyTool: false,
			requiredPermissions: ["--allow-child-process"],
			ruleCapabilities: {
				...createRuleCapabilities(DEPENDENCY_MINIMUMS_RULES, {
					speed: "light",
					phase: "setup",
					md: false,
					ast: false,
					changedOnly: false,
					critical: false
				}),
				"dependency-superseded-by-node-builtin": {
					speed: "light",
					phase: "normal",
					md: false,
					ast: false,
					changedOnly: false,
					critical: false
				}
			},
			id: "validate_dependency_minimums",
			name: "Dependency Minimum Versions Validator",
			description: "Minimum and maximum versions of installed packages",
			family: "architecture",
			ruleIds: DEPENDENCY_MINIMUMS_RULES,
			ruleRemediationPhases: {
				"dependency-below-minimum-range": "setup",
				"dependency-below-minimum-installed": "setup",
				"dependency-exact-version-pinned": "setup",
				"dependency-exceeds-maximum-range": "setup",
				"dependency-exceeds-maximum-installed": "setup",
				"dependency-conflicting-override": "setup",
				"dependency-lockfile-out-of-sync": "setup",
				"dependency-superseded-by-node-builtin": "hygiene"
			},
			packageName: "Dependencies",
			configKey: "environment.enabled",
			defaultConfig: { enabled: true },
			criticalConfig: {},
			icon: "📌",
			ruleDescriptions: {
				"dependency-below-minimum-range": "Declared range below minimum",
				"dependency-below-minimum-installed": "Installed version below minimum",
				"dependency-exact-version-pinned": "Exact version pinned (no range)",
				"dependency-exceeds-maximum-range": "Declared range exceeds maximum",
				"dependency-exceeds-maximum-installed": "Installed version exceeds maximum",
				"dependency-conflicting-override": "Conflicting package.json override",
				"dependency-lockfile-out-of-sync": "Lockfile out of sync",
				"dependency-superseded-by-node-builtin": "Superseded by Node built-in"
			},
			ruleRemediations: {
				"dependency-below-minimum-range": "1. Root Cause:\nThe version range declared in package.json (dependencies or devDependencies) has a floor lower than the minimum approved by the auditor.\nKeeping dependencies below the minimum floor introduces compiler incompatibilities, typing bugs, or security vulnerabilities already resolved in higher versions.\n\n2. Diagnosis:\nThe violation message specifies the package, the currently declared range, and the required minimum floor mandated by the framework.\n\n3. Canonical Solution:\n1. Run \"npm run auditor:fix\" or \"auditor fix\". The auditor will automatically update the ranges in package.json to the approved minimum floor.\n2. Then run \"npm install\" to synchronize package-lock.json.\n\n4. Example / Auto-fix command:\nnpm run auditor:fix",
				"dependency-below-minimum-installed": "1. Root Cause:\nThe version currently installed and resolved in package-lock.json (in node_modules/) is below the minimum floor required by the auditor.\nThis typically occurs when package.json was updated without running \"npm install\", or when npm reused an older lockfile resolution.\n\n2. Diagnosis:\nInspect package-lock.json to verify the exact resolved version under \"node_modules/<package>\".\n\n3. Canonical Solution:\nRun the installation command suggested in the error message (e.g., \"npm install -D <package>@<floor>\") or execute \"npm update <package>\".\n\n4. Example / Auto-fix command:\nnpm install",
				"dependency-exact-version-pinned": "1. Root Cause:\nThe version declared in package.json is pinned to an exact version (e.g. \"1.4.0\") without a semver range operator (\"^\" or \">=\").\nPinning exact versions prevents patch and minor updates, breaks peer dependency resolution, and causes fatal npm EOVERRIDE conflicts.\n\n2. Diagnosis:\nInspect package.json to identify dependencies declaring raw version numbers without \"^\".\n\n3. Canonical Solution:\nRun \"npm run auditor:fix\" or \"auditor fix\" to automatically convert exact versions to caret ranges (e.g. \"^1.4.0\").\n\n4. Example / Auto-fix command:\nnpm run auditor:fix",
				"dependency-exceeds-maximum-range": "1. Root Cause:\nThe version range declared in package.json allows resolving versions that exceed the safe maximum ceiling validated by the auditor.\nCritical dependencies (such as TypeScript, Vite, or UI rendering engines) can introduce breaking changes in major or minor versions that have not yet been approved.\n\n2. Diagnosis:\nCheck the range in package.json to see if it uses \"^\" across an unsupported major version or an unbounded \">=\" operator.\n\n3. Canonical Solution:\n1. Run \"npm run auditor:fix\" to automatically constrain the range to the safe ceiling.\n2. Or manually adjust the range in package.json so it does not exceed the ceiling specified in the violation message.\n\n4. Example / Auto-fix command:\nnpm run auditor:fix",
				"dependency-exceeds-maximum-installed": "1. Root Cause:\nThe version installed in package-lock.json exceeds the maximum ceiling permitted by the auditor ecosystem.\n\n2. Diagnosis:\nVerify the installed version in node_modules/<package> via package-lock.json.\n\n3. Canonical Solution:\nReinstall the dependency constrained to a version within the compatibility window: \"npm install -D <package>@<safe-version>\".\n\n4. Example / Auto-fix command:\nnpm install -D <package>@<safe-version>",
				"dependency-conflicting-override": "1. Root Cause:\npackage.json declares an entry in \"overrides\" that conflicts with @francogp/auditor dependencies or peerDependencies (for example pinning an older major version like stylelint-config-recommended@^18.0.0 when stylelint@^18.0.0 is required).\nThe auditor never deletes or mutates user-defined overrides automatically.\n\n2. Diagnosis:\nInspect the \"overrides\" field in package.json for the package named in the error message.\n\n3. Canonical Solution:\nRemove the conflicting override from package.json \"overrides\" (or update it to a compatible range) and run \"npm install\".\n\n4. Example / Auto-fix command:\nManual review required in package.json > overrides, then run: npm install",
				"dependency-lockfile-out-of-sync": "1. Root Cause:\npackage-lock.json is out of sync with package.json (modified dependencies, devDependencies, or removed/changed overrides).\nWhen package-lock.json diverges from package.json, npm ci fails in setup scripts and CI pipelines.\n\n2. Diagnosis:\nThe violation message reports the differing section/package or the exact npm ci --dry-run failure.\n\n3. Canonical Solution:\nRun \"npm run auditor:fix\" or \"npm install\" to resynchronize package-lock.json and node_modules with package.json.\n\n4. Example / Auto-fix command:\nnpm run auditor:fix",
				"dependency-superseded-by-node-builtin": "1. Root Cause:\npackage.json declares an external npm package whose functionality is natively built into Node.js 26.14+ LTS.\n\n2. Diagnosis:\nThe violation message identifies the external package and its native Node.js built-in module and API replacement.\n\n3. Canonical Solution:\n1. Migrate application imports to the native Node.js built-in API and uninstall the external dependency.\n2. If a third-party library requires the external package for an edge case, add it to environment.exemptSupersededPackages in .auditor/audit.config.ts.\n\n4. Example / Auto-fix command:\nnpm uninstall <package>"
			},
			coverage: { include: ["package.json", "package-lock.json"] },
			...baseOptions
		});
		this.lockfileSyncChecker = lockfileSyncChecker;
		this.lockfileInstaller = lockfileInstaller;
	}
	readInstalledVersions() {
		const lockPath = path.resolve(this.projectRoot, "package-lock.json");
		if (!fsSync.existsSync(lockPath)) return null;
		try {
			return JSON.parse(fsSync.readFileSync(lockPath, "utf8"));
		} catch {
			return null;
		}
	}
	installCommand(name, floor, declared) {
		return `npm install ${declared.isProduction ? "" : "-D "}${name}@${floor}`;
	}
	auditDeclaredExactVersion(name, declared) {
		const exactVersion = extractExactPinnedVersion(declared.range);
		if (!exactVersion) return;
		this.addViolation({
			ruleId: "dependency-exact-version-pinned",
			file: "package.json",
			message: `"${name}" declares exact pinned version "${declared.range}". Declare a minimum semver range (e.g. "^${exactVersion}") to allow updates and prevent EOVERRIDE conflicts. Run "auditor fix" to repair automatically.`,
			severity: "error",
			fixable: true
		});
	}
	auditDeclaredRange(name, floor, declared) {
		const declaredMin = semver.validRange(declared.range) ? semver.minVersion(declared.range) : null;
		const requiredMin = semver.minVersion(floor);
		if (!declaredMin || !requiredMin) return;
		if (semver.lt(declaredMin, requiredMin)) this.addViolation({
			ruleId: "dependency-below-minimum-range",
			file: "package.json",
			message: `"${name}" declares "${declared.range}" (floor ${declaredMin.version}) below the auditor minimum "${floor}". Run "auditor fix" or: ${this.installCommand(name, floor, declared)}`,
			severity: "error",
			fixable: true
		});
	}
	auditDeclaredRangeMaximum(name, floor, declared, maxSpec) {
		if (semver.intersects(declared.range, maxSpec.prohibitedRange)) this.addViolation({
			ruleId: "dependency-exceeds-maximum-range",
			file: "package.json",
			message: `"${name}" declares "${declared.range}" which allows versions exceeding maximum "${maxSpec.ceiling}". ${maxSpec.reason} Run "auditor fix" or: ${this.installCommand(name, floor, declared)}`,
			severity: "error",
			fixable: true
		});
	}
	auditInstalledVersion(name, floor, declared, lock) {
		const installed = lock.packages?.[`node_modules/${name}`]?.version;
		const requiredMin = semver.minVersion(floor);
		if (!installed || !semver.valid(installed) || !requiredMin) return;
		if (semver.lt(installed, requiredMin)) this.addViolation({
			ruleId: "dependency-below-minimum-installed",
			file: "package-lock.json",
			message: `"${name}" installed at ${installed} (package-lock.json) below the auditor minimum "${floor}". Run: ${this.installCommand(name, floor, declared)}`,
			severity: "error",
			fixable: true
		});
	}
	auditInstalledVersionMaximum(name, floor, declared, lock, maxSpec) {
		const installed = lock.packages?.[`node_modules/${name}`]?.version;
		if (!installed || !semver.valid(installed)) return;
		if (semver.satisfies(installed, maxSpec.prohibitedRange)) this.addViolation({
			ruleId: "dependency-exceeds-maximum-installed",
			file: "package-lock.json",
			message: `"${name}" installed at ${installed} (package-lock.json) exceeds allowed maximum "${maxSpec.ceiling}". ${maxSpec.reason} Run: ${this.installCommand(name, floor, declared)}`,
			severity: "error",
			fixable: true
		});
	}
	needsLockfileResync(pkg, minimums, maximums, lock, pkgModified) {
		if (pkgModified) return true;
		if (!this.lockfileSyncChecker(this.projectRoot, pkg, lock).inSync) return true;
		for (const [name, floor] of Object.entries(minimums)) {
			if (!findDeclaredDependency(pkg, name)) continue;
			const installed = lock.packages?.[`node_modules/${name}`]?.version;
			if (!installed || !semver.valid(installed)) continue;
			const requiredMin = semver.minVersion(floor);
			if (requiredMin && semver.lt(installed, requiredMin)) return true;
			const maxSpec = maximums[name];
			if (maxSpec && semver.satisfies(installed, maxSpec.prohibitedRange)) return true;
		}
		return false;
	}
	repairDeclaredRangesInPackageJson(pkg, minimums, maximums) {
		return repairPackageJsonMinimumRanges(this.projectRoot, pkg, minimums, maximums).pkg;
	}
	async runAudit() {
		if (this.isSuiteGatingDisabled("Dependency minimums disabled in config")) return;
		this.recordScanned("package.json");
		const minimums = getAuditorMinimumVersions();
		const maximums = getAuditorMaximumVersions();
		let pkg = getPackageJson(this.projectRoot, true);
		if (!pkg) {
			for (const ruleId of DEPENDENCY_MINIMUMS_RULES) this.runSubAuditorSync(ruleId, () => {
				this.markRuleNotApplicable(ruleId, "Missing or invalid package.json");
			});
			return;
		}
		if (this.isFixActive()) {
			const repaired = repairPackageJsonMinimumRanges(this.projectRoot, pkg, minimums, maximums);
			pkg = repaired.pkg;
			const overrideRes = ensureRequiredPeerOverrides(this.projectRoot, minimums);
			if (overrideRes.pkg) pkg = overrideRes.pkg;
			const preLock = this.readInstalledVersions();
			if (preLock && this.needsLockfileResync(pkg, minimums, maximums, preLock, repaired.modified || overrideRes.modified)) this.lockfileInstaller(this.projectRoot);
		}
		const currentPkg = pkg;
		const declaredEntries = Object.entries(minimums).flatMap(([name, floor]) => {
			const declared = findDeclaredDependency(currentPkg, name);
			return declared ? [{
				name,
				floor,
				declared
			}] : [];
		});
		this.runSubAuditorSync("dependency-below-minimum-range", () => {
			for (const { name, floor, declared } of declaredEntries) this.auditDeclaredRange(name, floor, declared);
		});
		this.runSubAuditorSync("dependency-exact-version-pinned", () => {
			for (const { name, declared } of declaredEntries) this.auditDeclaredExactVersion(name, declared);
		});
		this.runSubAuditorSync("dependency-exceeds-maximum-range", () => {
			for (const { name, floor, declared } of declaredEntries) {
				const maxSpec = maximums[name];
				if (maxSpec) this.auditDeclaredRangeMaximum(name, floor, declared, maxSpec);
			}
		});
		const lock = this.readInstalledVersions();
		this.runSubAuditorSync("dependency-below-minimum-installed", () => {
			if (!lock) {
				this.markRuleNotApplicable("dependency-below-minimum-installed", "package-lock.json ausente o ilegible");
				return;
			}
			this.recordScanned("package-lock.json");
			for (const { name, floor, declared } of declaredEntries) this.auditInstalledVersion(name, floor, declared, lock);
		});
		this.runSubAuditorSync("dependency-exceeds-maximum-installed", () => {
			if (!lock) {
				this.markRuleNotApplicable("dependency-exceeds-maximum-installed", "package-lock.json ausente o ilegible");
				return;
			}
			for (const { name, floor, declared } of declaredEntries) {
				const maxSpec = maximums[name];
				if (maxSpec) this.auditInstalledVersionMaximum(name, floor, declared, lock, maxSpec);
			}
		});
		this.runSubAuditorSync("dependency-conflicting-override", () => {
			const conflicts = evaluateConflictingOverrides(this.projectRoot, currentPkg.overrides);
			for (const conflict of conflicts) this.addViolation({
				ruleId: "dependency-conflicting-override",
				severity: "error",
				file: "package.json",
				line: 1,
				context: `${conflict.name}@${conflict.declaredOverride}`,
				message: conflict.reason
			});
		});
		this.runSubAuditorSync("dependency-lockfile-out-of-sync", () => {
			if (!lock) {
				this.markRuleNotApplicable("dependency-lockfile-out-of-sync", "package-lock.json ausente o ilegible");
				return;
			}
			const syncResult = this.lockfileSyncChecker(this.projectRoot, currentPkg, lock);
			if (!syncResult.inSync && syncResult.reason) this.addViolation({
				ruleId: "dependency-lockfile-out-of-sync",
				severity: "error",
				file: "package-lock.json",
				line: 1,
				fixable: true,
				message: `${syncResult.reason}. Run "npm run auditor:fix" or "npm install" to synchronize package-lock.json.`
			});
		});
		const exemptSuperseded = (await loadAuditConfig(this.projectRoot)).environment?.exemptSupersededPackages ?? [];
		this.runSubAuditorSync("dependency-superseded-by-node-builtin", () => {
			const superseded = evaluateSupersededDependencies(currentPkg, exemptSuperseded);
			for (const item of superseded) this.addViolation({
				ruleId: "dependency-superseded-by-node-builtin",
				severity: "error",
				file: "package.json",
				line: 1,
				context: `${item.section}:${item.name}@${item.declaredRange}`,
				message: `External package "${item.name}" is superseded by ${item.builtinModule} (${item.builtinApi}, Node.js ${item.sinceNode}+). ${item.reason}`
			});
		});
	}
};
await BaseAuditor.runCliIfMain(import.meta.url, new ValidateDependencyMinimumsAuditor());
export { DEPENDENCY_MINIMUMS_RULES, ValidateDependencyMinimumsAuditor };
