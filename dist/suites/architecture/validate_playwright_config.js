import fsSync from "node:fs";
import { createRequire, enableCompileCache } from "node:module";
import path from "node:path";
import ts from "typescript";
import { executeNodeCli, resolvePackageBin } from "../../cli/cliUtils.js";
import { BaseAuditor, createUniformRemediationPhases, createUniformRuleCapabilities } from "../../core/auditorBase.js";
import { isProductionEnvironment } from "../../core/auditorEnvironment.js";
import { getPackageJson } from "../../core/packageJson.js";
import { findConfigRootObject, findPropertyAssignment, getPropertyKeyName, parseTsSourceFile, printTransformedSourceFile, valueToAstExpression } from "../../core/viteConfigAst.js";
// src/suites/architecture/validate_playwright_config.ts
/**
* src/suites/architecture/validate_playwright_config.ts
*
* PLAYWRIGHT E2E CONFIGURATION & HYGIENE AUDITOR (Node.js 26+ Native)
*
* Enforces standardized end-to-end testing configurations across Playwright suites:
*   1. Conditionally active only when @playwright/test is declared in package.json or an e2e directory exists.
*   2. Guarantees playwright.config.ts exists on disk; auto-scaffolds in --fix mode.
*   3. Enforces standard baseline directives:
*      - timeout (bounded execution time)
*      - reporter (structured output)
*      - trace / screenshot on failure
*/
enableCompileCache();
const PLAYWRIGHT_CONFIG_RULES = [
	"playwright-config-missing",
	"playwright-config-missing-setting",
	"playwright-browser-missing"
];
const CANONICAL_PLAYWRIGHT_CONFIG_LINES = [
	"import { defineConfig } from '@playwright/test';",
	"",
	"export default defineConfig({",
	"  testDir: './e2e',",
	"  timeout: 30000,",
	"  expect: {",
	"    timeout: 5000",
	"  },",
	"  fullyParallel: true,",
	"  forbidOnly: !!process.env.CI,",
	"  retries: process.env.CI ? 2 : 0,",
	"  workers: process.env.CI ? 1 : undefined,",
	"  reporter: [['html', { open: 'never' }], ['list']],",
	"  use: {",
	"    trace: 'on-first-retry',",
	"    screenshot: 'only-on-failure'",
	"  }",
	"});",
	""
];
const CANONICAL_PLAYWRIGHT_CONFIG_CONTENT = CANONICAL_PLAYWRIGHT_CONFIG_LINES.join("\n");
function isPlaywrightProjectContext(projectRoot) {
	const pkg = getPackageJson(projectRoot);
	if (pkg && (pkg.dependencies?.["@playwright/test"] || pkg.devDependencies?.["@playwright/test"] || pkg.dependencies?.["playwright"] || pkg.devDependencies?.["playwright"])) return true;
	return fsSync.existsSync(path.join(projectRoot, "e2e")) || fsSync.existsSync(path.join(projectRoot, "tests/e2e"));
}
const PLAYWRIGHT_CONFIG_REQUIREMENT = {
	id: "playwright-config",
	file: "playwright.config.ts",
	candidateFiles: [
		"playwright.config.ts",
		"playwright.config.js",
		"playwright.config.mjs"
	],
	description: "Standard E2E test configuration (playwright.config.ts)",
	ruleId: "playwright-config-missing",
	isApplicable: (_config, projectRoot) => isPlaywrightProjectContext(projectRoot),
	generateDefaultContent: () => CANONICAL_PLAYWRIGHT_CONFIG_CONTENT
};
function defaultBrowserExecutableResolver(projectRoot) {
	try {
		const req = createRequire(path.join(projectRoot, "package.json"));
		let resolvedModulePath = null;
		for (const candidate of ["playwright-core", "playwright"]) try {
			resolvedModulePath = req.resolve(candidate);
			break;
		} catch {}
		if (!resolvedModulePath) return null;
		const execPath = req(resolvedModulePath)?.chromium?.executablePath?.();
		return typeof execPath === "string" && execPath.length > 0 ? execPath : null;
	} catch {
		return null;
	}
}
const PLAYWRIGHT_INSTALL_TIMEOUT_MS = 12e4;
function resolvePlaywrightCliBin(projectRoot) {
	return resolvePackageBin("playwright", { projectRoot }) ?? resolvePackageBin("playwright-core", { projectRoot });
}
function ensureTraceProperty(rootProps, useProp, sf) {
	if (useProp && ts.isObjectLiteralExpression(useProp.initializer)) {
		const nextUseProps = [...useProp.initializer.properties, ts.factory.createPropertyAssignment("trace", valueToAstExpression("on-first-retry"))];
		return rootProps.map((p) => ts.isPropertyAssignment(p) && getPropertyKeyName(p.name, sf) === "use" ? ts.factory.createPropertyAssignment("use", ts.factory.createObjectLiteralExpression(nextUseProps, true)) : p);
	}
	return [...rootProps, ts.factory.createPropertyAssignment("use", valueToAstExpression({ trace: "on-first-retry" }))];
}
function hasLegacyNpxViteLiteral(sf) {
	let found = false;
	const scan = (node) => {
		if (found) return;
		if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && /\bnpx\s+vite\b/.test(node.text)) {
			found = true;
			return;
		}
		ts.forEachChild(node, scan);
	};
	scan(sf);
	return found;
}
function getPlaywrightNamedImports(node) {
	if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier) || node.moduleSpecifier.text !== "@playwright/test") return null;
	const bindings = node.importClause?.namedBindings;
	return bindings && ts.isNamedImports(bindings) ? bindings : null;
}
function isValueReference(node) {
	const parent = node.parent;
	if (!parent) return true;
	if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
	if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
	if (ts.isImportSpecifier(parent)) return false;
	return true;
}
function findUnusedDevicesImport(sf) {
	let specifier = null;
	for (const stmt of sf.statements) {
		const namedImports = getPlaywrightNamedImports(stmt);
		if (!namedImports) continue;
		const match = namedImports.elements.find((el) => (el.propertyName ?? el.name).text === "devices");
		if (match) {
			specifier = match;
			break;
		}
	}
	if (!specifier) return null;
	const localName = specifier.name.text;
	let referenced = false;
	const scan = (node) => {
		if (referenced) return;
		if (ts.isIdentifier(node) && node.text === localName && isValueReference(node)) {
			referenced = true;
			return;
		}
		ts.forEachChild(node, scan);
	};
	scan(sf);
	return referenced ? null : specifier;
}
function removeDevicesFromImportDecl(node) {
	const namedImports = getPlaywrightNamedImports(node);
	if (!namedImports || !node.importClause) return node;
	const remaining = namedImports.elements.filter((el) => (el.propertyName ?? el.name).text !== "devices");
	if (remaining.length === namedImports.elements.length) return node;
	if (remaining.length === 0) {
		if (!node.importClause.name) return void 0;
		const updatedClause = ts.factory.updateImportClause(node.importClause, node.importClause.phaseModifier, node.importClause.name, void 0);
		return ts.factory.updateImportDeclaration(node, node.modifiers, updatedClause, node.moduleSpecifier, node.attributes);
	}
	const updatedBindings = ts.factory.updateNamedImports(namedImports, remaining);
	const updatedClause = ts.factory.updateImportClause(node.importClause, node.importClause.phaseModifier, node.importClause.name, updatedBindings);
	return ts.factory.updateImportDeclaration(node, node.modifiers, updatedClause, node.moduleSpecifier, node.attributes);
}
function defaultBrowserInstaller(projectRoot) {
	const playwrightBin = resolvePlaywrightCliBin(projectRoot);
	if (!playwrightBin) return;
	executeNodeCli(playwrightBin, ["install", "chromium"], {
		cwd: projectRoot,
		timeout: PLAYWRIGHT_INSTALL_TIMEOUT_MS
	});
}
var ValidatePlaywrightConfigAuditor = class extends BaseAuditor {
	browserExecutableResolver;
	browserInstaller;
	constructor(options = {}) {
		const projectRoot = options.projectRoot ?? process.cwd();
		const configRequirement = {
			...PLAYWRIGHT_CONFIG_REQUIREMENT,
			...options.configFile ? {
				file: options.configFile,
				candidateFiles: [options.configFile]
			} : {}
		};
		super({
			ruleFixers: {},
			fixableRuleIds: PLAYWRIGHT_CONFIG_RULES,
			usesThirdPartyTool: false,
			requiredPermissions: ["--allow-child-process"],
			ruleCapabilities: createUniformRuleCapabilities(PLAYWRIGHT_CONFIG_RULES, {
				speed: "light",
				phase: "setup",
				md: false,
				ast: false,
				changedOnly: false,
				critical: false
			}),
			configFiles: [configRequirement],
			id: "validate_playwright_config",
			name: "Playwright Configuration Validator",
			description: "Validates Playwright configuration for E2E suites",
			icon: "🎭",
			family: "architecture",
			ruleIds: PLAYWRIGHT_CONFIG_RULES,
			ruleRemediationPhases: createUniformRemediationPhases(PLAYWRIGHT_CONFIG_RULES, "setup"),
			packageName: "Playwright",
			configKey: "paths",
			defaultConfig: {},
			criticalConfig: {},
			ruleDescriptions: {
				"playwright-config-missing": "Missing playwright.config.ts file",
				"playwright-config-missing-setting": "Missing directive in playwright config",
				"playwright-browser-missing": "Missing Chromium binary for Playwright"
			},
			ruleRemediations: {
				"playwright-config-missing": "📖 REMEDIATION GUIDE: playwright-config-missing\n1. Root Cause: The project uses Playwright or contains E2E suites but lacks a `playwright.config.ts` configuration file.\n2. Diagnosis: Check project root for `playwright.config.ts`.\n3. Canonical Solution: Run `npm run auditor:fix` or `auditor fix` to auto-scaffold the canonical Playwright configuration.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"playwright-config-missing-setting": "📖 REMEDIATION GUIDE: playwright-config-missing-setting\n1. Root Cause: Mandatory timeout or reporter directives are missing from `playwright.config.ts`.\n2. Diagnosis: Inspect `playwright.config.ts` settings against required baseline.\n3. Canonical Solution: Configure `timeout`, `reporter`, and `use.trace` in `playwright.config.ts` or run `npm run auditor:fix`.\n4. Example / Auto-fix command:\n   `npm run auditor:fix`",
				"playwright-browser-missing": "📖 REMEDIATION GUIDE: playwright-browser-missing\n1. Root Cause: `@playwright/test` is installed or upgraded, but the expected Chromium browser binary is missing from `~/.cache/ms-playwright`.\n2. Diagnosis: Check the executable path reported in the violation message.\n3. Canonical Solution: Run `npm run auditor:fix` or `npm exec -- playwright install chromium` (NEVER invoke `npx playwright install`).\n4. Example / Auto-fix command:\n   `npm exec -- playwright install chromium`"
			},
			coverage: { include: ["playwright.config.*"] },
			projectRoot
		});
		this.browserExecutableResolver = options.browserExecutableResolver ?? defaultBrowserExecutableResolver;
		this.browserInstaller = options.browserInstaller ?? defaultBrowserInstaller;
	}
	async runAudit() {
		if (!isPlaywrightProjectContext(this.projectRoot)) {
			this.markSkipped("No Playwright or e2e directory detected in project");
			return;
		}
		const isFix = this.isFixActive();
		let configFile = null;
		this.runSubAuditorSync("playwright-config-missing", () => {
			configFile = this.resolveConfigFile(PLAYWRIGHT_CONFIG_REQUIREMENT);
		});
		if (!configFile) {
			const ensured = await this.runSubAuditor("playwright-config-missing", () => this.ensureConfigFile(PLAYWRIGHT_CONFIG_REQUIREMENT));
			if (!ensured) {
				this.markRuleNotApplicable("playwright-config-missing-setting", "Missing playwright.config.ts file");
				this.markRuleNotApplicable("playwright-browser-missing", "Missing playwright.config.ts file");
				return;
			}
			configFile = ensured.resolvedPath;
		}
		const resolvedPath = configFile;
		const relPath = path.relative(this.projectRoot, resolvedPath) || PLAYWRIGHT_CONFIG_REQUIREMENT.file;
		this.recordScanned(relPath);
		let rawContent;
		try {
			rawContent = fsSync.readFileSync(resolvedPath, "utf8");
		} catch {
			this.runSubAuditorSync("playwright-config-missing", () => {
				this.addViolation({
					ruleId: "playwright-config-missing",
					severity: "error",
					file: relPath,
					line: 1,
					message: `Could not read ${relPath}.`
				});
			});
			return;
		}
		const sf = parseTsSourceFile(rawContent, relPath);
		const rootObj = findConfigRootObject(sf);
		let modified = false;
		let rootProps = rootObj ? [...rootObj.properties] : [];
		let replaceNpxVite = false;
		let removeUnusedDevicesImport = false;
		const DEFAULT_PLAYWRIGHT_TIMEOUT_MS = 3e4;
		const currentRoot = () => ts.factory.createObjectLiteralExpression(rootProps, true);
		this.runSubAuditorSync("playwright-config-missing-setting", () => {
			if (!(rootObj ? Boolean(findPropertyAssignment(currentRoot(), "timeout", sf)) : false)) {
				if (isFix && rootObj) {
					rootProps.push(ts.factory.createPropertyAssignment("timeout", valueToAstExpression(DEFAULT_PLAYWRIGHT_TIMEOUT_MS)));
					modified = true;
				} else this.addViolation({
					ruleId: "playwright-config-missing-setting",
					severity: "error",
					file: relPath,
					line: 1,
					message: "Configuring \"timeout\" is required to prevent indefinite hangs in E2E tests."
				});
			}
			if (!(rootObj ? Boolean(findPropertyAssignment(currentRoot(), "reporter", sf)) : false)) {
				if (isFix && rootObj) {
					rootProps.push(ts.factory.createPropertyAssignment("reporter", valueToAstExpression([["html", { open: "never" }], ["list"]])));
					modified = true;
				} else this.addViolation({
					ruleId: "playwright-config-missing-setting",
					severity: "error",
					file: relPath,
					line: 1,
					message: "Configuring \"reporter\" in playwright.config.ts is required."
				});
			}
			const useProp = rootObj ? findPropertyAssignment(currentRoot(), "use", sf) : null;
			if (!(useProp && ts.isObjectLiteralExpression(useProp.initializer) ? Boolean(findPropertyAssignment(useProp.initializer, "trace", sf)) : false)) {
				if (isFix && rootObj) {
					rootProps = ensureTraceProperty(rootProps, useProp, sf);
					modified = true;
				} else this.addViolation({
					ruleId: "playwright-config-missing-setting",
					severity: "error",
					file: relPath,
					line: 1,
					message: "Configuring \"use.trace\" is required for failure diagnostics in E2E."
				});
			}
			if (hasLegacyNpxViteLiteral(sf)) {
				if (isFix) {
					replaceNpxVite = true;
					modified = true;
				} else this.addViolation({
					ruleId: "playwright-config-missing-setting",
					severity: "error",
					file: relPath,
					line: 1,
					message: "Using \"npx vite\" in webServer.command is prohibited; use \"vp dev\"."
				});
			}
			const unusedDevicesImport = findUnusedDevicesImport(sf);
			if (unusedDevicesImport) {
				if (isFix) {
					removeUnusedDevicesImport = true;
					modified = true;
				} else {
					const importLine = sf.getLineAndCharacterOfPosition(unusedDevicesImport.getStart(sf)).line + 1;
					this.addViolation({
						ruleId: "playwright-config-missing-setting",
						severity: "error",
						file: relPath,
						line: importLine,
						message: "Unused \"devices\" import in playwright.config.ts causes no-unused-vars failure. Run \"npm run auditor:fix\" to remove it."
					});
				}
			}
		});
		if (isFix && modified) {
			if (!rootObj) {
				fsSync.writeFileSync(resolvedPath, CANONICAL_PLAYWRIGHT_CONFIG_CONTENT, "utf8");
				return;
			}
			const updatedRootObj = ts.factory.createObjectLiteralExpression(rootProps, true);
			const transformer = (context) => {
				const visit = (node) => {
					if (removeUnusedDevicesImport && ts.isImportDeclaration(node)) return removeDevicesFromImportDecl(node);
					if (node === rootObj) return ts.visitEachChild(updatedRootObj, visit, context);
					if (replaceNpxVite && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && /\bnpx\s+vite\b/.test(node.text)) return ts.factory.createStringLiteral(node.text.replace(/\bnpx\s+vite\b/g, "vp dev"), true);
					return ts.visitEachChild(node, visit, context);
				};
				return (source) => ts.visitNode(source, visit);
			};
			const printed = printTransformedSourceFile(sf, transformer);
			fsSync.writeFileSync(resolvedPath, printed, "utf8");
		}
		this.runSubAuditorSync("playwright-browser-missing", () => {
			if (isProductionEnvironment()) {
				this.markRuleNotApplicable("playwright-browser-missing", "Playwright browser binary check skipped in production/CI environment (AUDITOR_ENV=production)");
				return;
			}
			const execPath = this.browserExecutableResolver(this.projectRoot);
			if (!execPath || fsSync.existsSync(execPath)) return;
			if (isFix) {
				this.browserInstaller(this.projectRoot);
				if (fsSync.existsSync(execPath)) return;
			}
			this.addViolation({
				ruleId: "playwright-browser-missing",
				severity: "error",
				file: relPath,
				line: 1,
				fixable: true,
				message: `Playwright Chromium executable is missing at '${execPath}'. Run "npm run auditor:fix" or "npm exec -- playwright install chromium".`
			});
		});
	}
};
await BaseAuditor.runCliIfMain(import.meta.url, new ValidatePlaywrightConfigAuditor());
export { CANONICAL_PLAYWRIGHT_CONFIG_CONTENT, CANONICAL_PLAYWRIGHT_CONFIG_LINES, PLAYWRIGHT_CONFIG_REQUIREMENT, PLAYWRIGHT_CONFIG_RULES, ValidatePlaywrightConfigAuditor, isPlaywrightProjectContext };
