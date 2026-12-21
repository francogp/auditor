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

import fs from 'node:fs';
import { createRequire, enableCompileCache } from 'node:module';
import path from 'node:path';

import ts from 'typescript';

import { executeNodeCli, resolvePackageBin } from '../../cli/cliUtils.ts';
import type { AuditorConfigFileRequirement } from '../../core/auditContract.ts';
import {
  BaseAuditor,
  createUniformRuleCapabilities,
  createUniformRemediationPhases
} from '../../core/auditorBase.ts';
import { isProductionEnvironment } from '../../core/auditorEnvironment.ts';
import { getPackageJson } from '../../core/packageJson.ts';
import {
  findConfigRootObject,
  findPropertyAssignment,
  getPropertyKeyName,
  parseTsSourceFile,
  printTransformedSourceFile,
  valueToAstExpression
} from '../../core/viteConfigAst.ts';

enableCompileCache();

export const PLAYWRIGHT_CONFIG_RULES = [
  'playwright-config-missing',
  'playwright-config-missing-setting',
  'playwright-browser-missing'
] as const;

export type PlaywrightConfigRuleId = (typeof PLAYWRIGHT_CONFIG_RULES)[number];

export const CANONICAL_PLAYWRIGHT_CONFIG_LINES = [
  "import { defineConfig } from '@playwright/test';",
  '',
  'export default defineConfig({',
  "  testDir: './e2e',",
  '  timeout: 30000,',
  '  expect: {',
  '    timeout: 5000',
  '  },',
  '  fullyParallel: true,',
  '  forbidOnly: !!process.env.CI,',
  '  retries: process.env.CI ? 2 : 0,',
  '  workers: process.env.CI ? 1 : undefined,',
  "  reporter: [['html', { open: 'never' }], ['list']],",
  '  use: {',
  "    trace: 'on-first-retry',",
  "    screenshot: 'only-on-failure'",
  '  }',
  '});',
  ''
] as const;

export const CANONICAL_PLAYWRIGHT_CONFIG_CONTENT = CANONICAL_PLAYWRIGHT_CONFIG_LINES.join('\n');

export function isPlaywrightProjectContext(projectRoot: string): boolean {
  const pkg = getPackageJson(projectRoot);
  if (
    pkg &&
    (pkg.dependencies?.['@playwright/test'] ||
      pkg.devDependencies?.['@playwright/test'] ||
      pkg.dependencies?.['playwright'] ||
      pkg.devDependencies?.['playwright'])
  ) {
    return true;
  }

  return (
    fs.existsSync(path.join(projectRoot, 'e2e')) ||
    fs.existsSync(path.join(projectRoot, 'tests/e2e'))
  );
}

export const PLAYWRIGHT_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<PlaywrightConfigRuleId> = {
  id: 'playwright-config',
  file: 'playwright.config.ts',
  candidateFiles: ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs'],
  description: 'Standard E2E test configuration (playwright.config.ts)',
  ruleId: 'playwright-config-missing',
  isApplicable: (_config, projectRoot) => isPlaywrightProjectContext(projectRoot),
  generateDefaultContent: () => CANONICAL_PLAYWRIGHT_CONFIG_CONTENT
};

export interface PlaywrightConfigAuditorOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
  readonly browserExecutableResolver?: (projectRoot: string) => string | null;
  readonly browserInstaller?: (projectRoot: string) => void;
}

function defaultBrowserExecutableResolver(projectRoot: string): string | null {
  try {
    const req = createRequire(path.join(projectRoot, 'package.json'));
    let resolvedModulePath: string | null = null;
    for (const candidate of ['playwright-core', 'playwright']) {
      try {
        resolvedModulePath = req.resolve(candidate);
        break;
      } catch {
        // try next candidate
      }
    }
    if (!resolvedModulePath) return null;
    const mod = req(resolvedModulePath) as {
      chromium?: { executablePath?: () => string };
    };
    const execPath = mod?.chromium?.executablePath?.();
    return typeof execPath === 'string' && execPath.length > 0 ? execPath : null;
  } catch {
    return null;
  }
}

const PLAYWRIGHT_INSTALL_TIMEOUT_MS = 120_000;

function resolvePlaywrightCliBin(projectRoot: string): string | null {
  return (
    resolvePackageBin('playwright', { projectRoot }) ??
    resolvePackageBin('playwright-core', { projectRoot })
  );
}

function ensureTraceProperty(
  rootProps: ts.ObjectLiteralElementLike[],
  useProp: ts.PropertyAssignment | null,
  sf: ts.SourceFile
): ts.ObjectLiteralElementLike[] {
  if (useProp && ts.isObjectLiteralExpression(useProp.initializer)) {
    const nextUseProps = [
      ...useProp.initializer.properties,
      ts.factory.createPropertyAssignment('trace', valueToAstExpression('on-first-retry'))
    ];
    return rootProps.map((p) =>
      ts.isPropertyAssignment(p) && getPropertyKeyName(p.name, sf) === 'use'
        ? ts.factory.createPropertyAssignment(
            'use',
            ts.factory.createObjectLiteralExpression(nextUseProps, true)
          )
        : p
    );
  }
  return [
    ...rootProps,
    ts.factory.createPropertyAssignment('use', valueToAstExpression({ trace: 'on-first-retry' }))
  ];
}

function hasLegacyNpxViteLiteral(sf: ts.SourceFile): boolean {
  let found = false;
  const scan = (node: ts.Node): void => {
    if (found) return;
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      /\bnpx\s+vite\b/.test(node.text)
    ) {
      found = true;
      return;
    }
    ts.forEachChild(node, scan);
  };
  scan(sf);
  return found;
}

function getPlaywrightNamedImports(node: ts.Node): ts.NamedImports | null {
  if (
    !ts.isImportDeclaration(node) ||
    !ts.isStringLiteral(node.moduleSpecifier) ||
    node.moduleSpecifier.text !== '@playwright/test'
  ) {
    return null;
  }
  const bindings = node.importClause?.namedBindings;
  return bindings && ts.isNamedImports(bindings) ? bindings : null;
}

function isValueReference(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (!parent) return true;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return false;
  if (ts.isImportSpecifier(parent)) return false;
  return true;
}

function findUnusedDevicesImport(sf: ts.SourceFile): ts.ImportSpecifier | null {
  let specifier: ts.ImportSpecifier | null = null;
  for (const stmt of sf.statements) {
    const namedImports = getPlaywrightNamedImports(stmt);
    if (!namedImports) continue;
    const match = namedImports.elements.find(
      (el) => (el.propertyName ?? el.name).text === 'devices'
    );
    if (match) {
      specifier = match;
      break;
    }
  }
  if (!specifier) return null;

  const localName = specifier.name.text;
  let referenced = false;
  const scan = (node: ts.Node): void => {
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

function removeDevicesFromImportDecl(node: ts.ImportDeclaration): ts.ImportDeclaration | undefined {
  const namedImports = getPlaywrightNamedImports(node);
  if (!namedImports || !node.importClause) return node;
  const remaining = namedImports.elements.filter(
    (el) => (el.propertyName ?? el.name).text !== 'devices'
  );
  if (remaining.length === namedImports.elements.length) return node;
  if (remaining.length === 0) {
    if (!node.importClause.name) return undefined;
    const updatedClause = ts.factory.updateImportClause(
      node.importClause,
      node.importClause.phaseModifier,
      node.importClause.name,
      undefined
    );
    return ts.factory.updateImportDeclaration(
      node,
      node.modifiers,
      updatedClause,
      node.moduleSpecifier,
      node.attributes
    );
  }
  const updatedBindings = ts.factory.updateNamedImports(namedImports, remaining);
  const updatedClause = ts.factory.updateImportClause(
    node.importClause,
    node.importClause.phaseModifier,
    node.importClause.name,
    updatedBindings
  );
  return ts.factory.updateImportDeclaration(
    node,
    node.modifiers,
    updatedClause,
    node.moduleSpecifier,
    node.attributes
  );
}

function defaultBrowserInstaller(projectRoot: string): void {
  const playwrightBin = resolvePlaywrightCliBin(projectRoot);
  if (!playwrightBin) return;

  executeNodeCli(playwrightBin, ['install', 'chromium'], {
    cwd: projectRoot,
    timeout: PLAYWRIGHT_INSTALL_TIMEOUT_MS
  });
}

export class ValidatePlaywrightConfigAuditor extends BaseAuditor<PlaywrightConfigRuleId> {
  private readonly browserExecutableResolver: (projectRoot: string) => string | null;
  private readonly browserInstaller: (projectRoot: string) => void;

  public constructor(options: PlaywrightConfigAuditorOptions = {}) {
    const projectRoot = options.projectRoot ?? process.cwd();

    const configRequirement: AuditorConfigFileRequirement<PlaywrightConfigRuleId> = {
      ...PLAYWRIGHT_CONFIG_REQUIREMENT,
      ...(options.configFile
        ? {
            file: options.configFile,
            candidateFiles: [options.configFile]
          }
        : {})
    };

    super({
      ruleFixers: {},
      fixableRuleIds: PLAYWRIGHT_CONFIG_RULES,
      usesThirdPartyTool: false,
      requiredPermissions: ['--allow-child-process'],
      ruleCapabilities: createUniformRuleCapabilities(PLAYWRIGHT_CONFIG_RULES, {
        speed: 'light',
        phase: 'setup',
        md: false,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      configFiles: [configRequirement],
      id: 'validate_playwright_config',
      name: 'Playwright Configuration Validator',
      description: 'Validates Playwright configuration for E2E suites',
      icon: '🎭',
      family: 'architecture',
      ruleIds: PLAYWRIGHT_CONFIG_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(PLAYWRIGHT_CONFIG_RULES, 'setup'),
      packageName: 'Playwright',
      configKey: 'paths',
      defaultConfig: {},
      criticalConfig: {},
      ruleDescriptions: {
        'playwright-config-missing': 'Missing playwright.config.ts file',
        'playwright-config-missing-setting': 'Missing directive in playwright config',
        'playwright-browser-missing': 'Missing Chromium binary for Playwright'
      },
      ruleRemediations: {
        'playwright-config-missing':
          '📖 REMEDIATION GUIDE: playwright-config-missing\n' +
          '1. Root Cause: The project uses Playwright or contains E2E suites but lacks a `playwright.config.ts` configuration file.\n' +
          '2. Diagnosis: Check project root for `playwright.config.ts`.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` or `auditor fix` to auto-scaffold the canonical Playwright configuration.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'playwright-config-missing-setting':
          '📖 REMEDIATION GUIDE: playwright-config-missing-setting\n' +
          '1. Root Cause: Mandatory timeout or reporter directives are missing from `playwright.config.ts`.\n' +
          '2. Diagnosis: Inspect `playwright.config.ts` settings against required baseline.\n' +
          '3. Canonical Solution: Configure `timeout`, `reporter`, and `use.trace` in `playwright.config.ts` or run `npm run auditor:fix`.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'playwright-browser-missing':
          '📖 REMEDIATION GUIDE: playwright-browser-missing\n' +
          '1. Root Cause: `@playwright/test` is installed or upgraded, but the expected Chromium browser binary is missing from `~/.cache/ms-playwright`.\n' +
          '2. Diagnosis: Check the executable path reported in the violation message.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` or `npm exec -- playwright install chromium` (NEVER invoke `npx playwright install`).\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm exec -- playwright install chromium`'
      },
      coverage: {
        include: ['playwright.config.*']
      },
      projectRoot
    });

    this.browserExecutableResolver =
      options.browserExecutableResolver ?? defaultBrowserExecutableResolver;
    this.browserInstaller = options.browserInstaller ?? defaultBrowserInstaller;
  }

  public override async runAudit(): Promise<void> {
    if (!isPlaywrightProjectContext(this.projectRoot)) {
      this.markSkipped('No Playwright or e2e directory detected in project');
      return;
    }

    const isFix = this.isFixActive();
    let configFile: string | null = null;
    this.runSubAuditorSync('playwright-config-missing', () => {
      configFile = this.resolveConfigFile(PLAYWRIGHT_CONFIG_REQUIREMENT);
    });

    if (!configFile) {
      const ensured = await this.runSubAuditor('playwright-config-missing', () =>
        this.ensureConfigFile(PLAYWRIGHT_CONFIG_REQUIREMENT)
      );
      if (!ensured) {
        this.markRuleNotApplicable(
          'playwright-config-missing-setting',
          'Missing playwright.config.ts file'
        );
        this.markRuleNotApplicable(
          'playwright-browser-missing',
          'Missing playwright.config.ts file'
        );
        return;
      }
      configFile = ensured.resolvedPath;
    }

    const resolvedPath = configFile;

    const relPath =
      path.relative(this.projectRoot, resolvedPath) || PLAYWRIGHT_CONFIG_REQUIREMENT.file;
    this.recordScanned(relPath);
    let rawContent: string;
    try {
      rawContent = fs.readFileSync(resolvedPath, 'utf8');
    } catch {
      this.runSubAuditorSync('playwright-config-missing', () => {
        this.addViolation({
          ruleId: 'playwright-config-missing',
          severity: 'error',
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
    let rootProps: ts.ObjectLiteralElementLike[] = rootObj ? [...rootObj.properties] : [];
    let replaceNpxVite = false;
    let removeUnusedDevicesImport = false;

    const DEFAULT_PLAYWRIGHT_TIMEOUT_MS = 30000;
    const currentRoot = (): ts.ObjectLiteralExpression =>
      ts.factory.createObjectLiteralExpression(rootProps, true);

    this.runSubAuditorSync('playwright-config-missing-setting', () => {
      // 1. Check timeout
      const hasTimeout = rootObj
        ? Boolean(findPropertyAssignment(currentRoot(), 'timeout', sf))
        : false;
      if (!hasTimeout) {
        if (isFix && rootObj) {
          rootProps.push(
            ts.factory.createPropertyAssignment(
              'timeout',
              valueToAstExpression(DEFAULT_PLAYWRIGHT_TIMEOUT_MS)
            )
          );
          modified = true;
        } else {
          this.addViolation({
            ruleId: 'playwright-config-missing-setting',
            severity: 'error',
            file: relPath,
            line: 1,
            message: 'Configuring "timeout" is required to prevent indefinite hangs in E2E tests.'
          });
        }
      }

      // 2. Check reporter
      const hasReporter = rootObj
        ? Boolean(findPropertyAssignment(currentRoot(), 'reporter', sf))
        : false;
      if (!hasReporter) {
        if (isFix && rootObj) {
          rootProps.push(
            ts.factory.createPropertyAssignment(
              'reporter',
              valueToAstExpression([['html', { open: 'never' }], ['list']])
            )
          );
          modified = true;
        } else {
          this.addViolation({
            ruleId: 'playwright-config-missing-setting',
            severity: 'error',
            file: relPath,
            line: 1,
            message: 'Configuring "reporter" in playwright.config.ts is required.'
          });
        }
      }

      // 3. Check trace in use
      const useProp = rootObj ? findPropertyAssignment(currentRoot(), 'use', sf) : null;
      const hasTrace =
        useProp && ts.isObjectLiteralExpression(useProp.initializer)
          ? Boolean(findPropertyAssignment(useProp.initializer, 'trace', sf))
          : false;
      if (!hasTrace) {
        if (isFix && rootObj) {
          rootProps = ensureTraceProperty(rootProps, useProp, sf);
          modified = true;
        } else {
          this.addViolation({
            ruleId: 'playwright-config-missing-setting',
            severity: 'error',
            file: relPath,
            line: 1,
            message: 'Configuring "use.trace" is required for failure diagnostics in E2E.'
          });
        }
      }

      // 4. Check legacy npx vite in string literals (e.g. webServer.command)
      if (hasLegacyNpxViteLiteral(sf)) {
        if (isFix) {
          replaceNpxVite = true;
          modified = true;
        } else {
          this.addViolation({
            ruleId: 'playwright-config-missing-setting',
            severity: 'error',
            file: relPath,
            line: 1,
            message: 'Using "npx vite" in webServer.command is prohibited; use "vp dev".'
          });
        }
      }

      // 5. Check unused "devices" named import from '@playwright/test'
      const unusedDevicesImport = findUnusedDevicesImport(sf);
      if (unusedDevicesImport) {
        if (isFix) {
          removeUnusedDevicesImport = true;
          modified = true;
        } else {
          const importLine =
            sf.getLineAndCharacterOfPosition(unusedDevicesImport.getStart(sf)).line + 1;
          this.addViolation({
            ruleId: 'playwright-config-missing-setting',
            severity: 'error',
            file: relPath,
            line: importLine,
            message:
              'Unused "devices" import in playwright.config.ts causes no-unused-vars failure. Run "npm run auditor:fix" to remove it.'
          });
        }
      }
    });

    if (isFix && modified) {
      if (!rootObj) {
        fs.writeFileSync(resolvedPath, CANONICAL_PLAYWRIGHT_CONFIG_CONTENT, 'utf8');
        return;
      }
      const updatedRootObj = ts.factory.createObjectLiteralExpression(rootProps, true);
      const transformer: ts.TransformerFactory<ts.SourceFile> = (context) => {
        const visit: ts.Visitor = (node): ts.Node | undefined => {
          if (removeUnusedDevicesImport && ts.isImportDeclaration(node)) {
            return removeDevicesFromImportDecl(node);
          }
          if (node === rootObj) {
            return ts.visitEachChild(updatedRootObj, visit, context);
          }
          if (
            replaceNpxVite &&
            (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
            /\bnpx\s+vite\b/.test(node.text)
          ) {
            return ts.factory.createStringLiteral(
              node.text.replace(/\bnpx\s+vite\b/g, 'vp dev'),
              true
            );
          }
          return ts.visitEachChild(node, visit, context);
        };
        return (source) => ts.visitNode(source, visit) as ts.SourceFile;
      };
      const printed = printTransformedSourceFile(sf, transformer);
      fs.writeFileSync(resolvedPath, printed, 'utf8');
    }

    this.runSubAuditorSync('playwright-browser-missing', () => {
      if (isProductionEnvironment()) {
        this.markRuleNotApplicable(
          'playwright-browser-missing',
          'Playwright browser binary check skipped in production/CI environment (AUDITOR_ENV=production)'
        );
        return;
      }

      const execPath = this.browserExecutableResolver(this.projectRoot);
      if (!execPath || fs.existsSync(execPath)) return;

      if (isFix) {
        this.browserInstaller(this.projectRoot);
        if (fs.existsSync(execPath)) return;
      }

      this.addViolation({
        ruleId: 'playwright-browser-missing',
        severity: 'error',
        file: relPath,
        line: 1,
        fixable: true,
        message: `Playwright Chromium executable is missing at '${execPath}'. Run "npm run auditor:fix" or "npm exec -- playwright install chromium".`
      });
    });
  }
}

await BaseAuditor.runCliIfMain(import.meta.url, new ValidatePlaywrightConfigAuditor());
