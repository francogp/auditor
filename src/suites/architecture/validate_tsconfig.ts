/**
 * src/suites/architecture/validate_tsconfig.ts
 *
 * TSCONFIG CONFIGURATION & MANDATORY STRICT BASELINE AUDITOR (Node.js 26+ Native)
 *
 * Enforces strict, uncompromised TypeScript compiler configuration:
 *   1. Guarantees tsconfig.json exists on disk; auto-scaffolds in --fix mode.
 *   2. Guarantees valid JSON syntax without corruption.
 *   3. Enforces the Anti-Castration Mandate: strict: true, noImplicitAny: true,
 *      noUncheckedIndexedAccess: true, and moduleResolution: "bundler" | "node16" | "nodenext".
 *   4. Barred permissive or deprecated options (suppressImplicitAnyIndexErrors, noImplicitThis: false).
 *   5. Guarantees that include covers the primary source directory (src).
 */

import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';

import ts from 'typescript';

import { getAuditConfig } from '../../core/auditConfig.ts';
import {
  CANONICAL_ES_TARGET,
  CANONICAL_TS_TARGET,
  DEFAULT_AUDIT_CONFIG,
  isEsTargetYearCompliant
} from '../../core/auditConfigDefaults.ts';
import type { AuditorConfigFileRequirement } from '../../core/auditContract.ts';
import {
  BaseAuditor,
  createRuleCapabilities,
  createUniformRemediationPhases
} from '../../core/auditorBase.ts';
import { getEffectiveIgnoreGlobs } from '../../core/canonicalIgnoreRegistry.ts';
import { safeReadFileSync, tryOrNull } from '../../core/safeUtils.ts';
import {
  validateSatelliteUndeclaredEntries,
  getAllowedSatellitePathExcludes
} from '../../core/satelliteGlobMatcher.ts';

enableCompileCache();

export const TSCONFIG_RULES = [
  'tsconfig-missing',
  'tsconfig-syntax',
  'tsconfig-missing-strict-compiler-option',
  'tsconfig-banned-option',
  'tsconfig-missing-source-include',
  'tsconfig-dead-include-entry',
  'tsconfig-undeclared-config-entry'
] as const;

export type TsConfigRuleId = (typeof TSCONFIG_RULES)[number];

export interface TsCompilerOptionsShape {
  target?: string;
  module?: string;
  moduleResolution?: string;
  strict?: boolean;
  noImplicitAny?: boolean;
  noUncheckedIndexedAccess?: boolean;
  verbatimModuleSyntax?: boolean;
  useUnknownInCatchVariables?: boolean;
  noPropertyAccessFromIndexSignature?: boolean;
  exactOptionalPropertyTypes?: boolean;
  isolatedModules?: boolean;
  incremental?: boolean;
  tsBuildInfoFile?: string;
  skipLibCheck?: boolean;
  esModuleInterop?: boolean;
  resolveJsonModule?: boolean;
  suppressImplicitAnyIndexErrors?: boolean;
  noImplicitThis?: boolean;
  [key: string]: unknown;
}

export interface TsConfigShape {
  extends?: string | string[];
  compilerOptions?: TsCompilerOptionsShape;
  include?: string[];
  files?: string[];
  exclude?: string[];
  references?: Array<{ path: string }>;
  [key: string]: unknown;
}

export const CANONICAL_TSCONFIG: TsConfigShape = {
  compilerOptions: {
    target: CANONICAL_TS_TARGET,
    module: 'ESNext',
    moduleResolution: 'bundler',
    allowImportingTsExtensions: true,
    noEmit: true,
    strict: true,
    noImplicitAny: true,
    noUncheckedIndexedAccess: true,
    verbatimModuleSyntax: true,
    useUnknownInCatchVariables: true,
    isolatedModules: true,
    incremental: true,
    tsBuildInfoFile: 'node_modules/.cache/tsbuildinfo',
    skipLibCheck: true,
    esModuleInterop: true,
    resolveJsonModule: true
  },
  include: [
    ...DEFAULT_AUDIT_CONFIG.paths.srcRoots.map((r) => `${r}/**/*`),
    ...DEFAULT_AUDIT_CONFIG.paths.testRoots.map((r) => `${r}/**/*`)
  ],
  exclude: ['node_modules', 'dist', 'scratch']
};

export const MANDATORY_STRICT_OPTIONS: readonly (keyof TsCompilerOptionsShape)[] = [
  'strict',
  'noImplicitAny',
  'noUncheckedIndexedAccess',
  'verbatimModuleSyntax',
  'useUnknownInCatchVariables'
] as const;

export const VALID_MODULE_RESOLUTIONS = ['bundler', 'node16', 'nodenext'] as const;

export const VALID_TARGETS = [CANONICAL_ES_TARGET] as const;

export function isTsTargetCompliant(target: unknown): boolean {
  return typeof target === 'string' && isEsTargetYearCompliant(target);
}

export function isSolutionStyleTsconfig(cfg: TsConfigShape): boolean {
  return (
    Array.isArray(cfg.files) &&
    cfg.files.length === 0 &&
    Array.isArray(cfg.references) &&
    cfg.references.length > 0
  );
}

export const BANNED_COMPILER_OPTIONS = ['suppressImplicitAnyIndexErrors'] as const;

export const TSCONFIG_REQUIREMENT: AuditorConfigFileRequirement<TsConfigRuleId> = {
  id: 'tsconfig-config',
  file: 'tsconfig.json',
  candidateFiles: ['tsconfig.json'],
  description: 'Strict TypeScript compiler configuration',
  ruleId: 'tsconfig-missing',
  generateDefaultContent: () => JSON.stringify(CANONICAL_TSCONFIG, null, 2) + '\n'
};

export interface ValidateTsconfigOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}

export class ValidateTsconfigAuditor extends BaseAuditor<TsConfigRuleId> {
  public constructor(options: ValidateTsconfigOptions = {}) {
    const projectRoot = options.projectRoot ?? process.cwd();

    const configRequirement: AuditorConfigFileRequirement<TsConfigRuleId> = {
      ...TSCONFIG_REQUIREMENT,
      ...(options.configFile
        ? {
            file: options.configFile,
            candidateFiles: [options.configFile]
          }
        : {})
    };

    super({
      ruleFixers: {},
      fixableRuleIds: [
        'tsconfig-missing-strict-compiler-option',
        'tsconfig-banned-option',
        'tsconfig-missing-source-include',
        'tsconfig-dead-include-entry'
      ],
      usesThirdPartyTool: false,
      requiredPermissions: [],
      ruleCapabilities: createRuleCapabilities(TSCONFIG_RULES, {
        speed: 'light',
        phase: 'setup',
        md: false,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      configFiles: [configRequirement],
      id: 'validate_tsconfig',
      name: 'TypeScript Configuration Validator',
      description: 'Validates tsconfig.json strict baseline',
      icon: '📘',
      family: 'architecture',
      ruleIds: TSCONFIG_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(TSCONFIG_RULES, 'setup'),
      packageName: 'TSConfig',
      configKey: 'paths',
      defaultConfig: {},
      criticalConfig: {},
      ruleDescriptions: {
        'tsconfig-missing': 'Missing tsconfig.json file',
        'tsconfig-syntax': 'Syntax error in tsconfig.json',
        'tsconfig-missing-strict-compiler-option': 'Missing strict compiler option',
        'tsconfig-banned-option': 'Banned option in tsconfig',
        'tsconfig-missing-source-include': 'Include does not cover src sources',
        'tsconfig-dead-include-entry': 'Dead literal path in include or files',
        'tsconfig-undeclared-config-entry': 'Undeclared entry in config'
      },
      ruleRemediations: {
        'tsconfig-missing':
          '📖 REMEDIATION GUIDE: tsconfig-missing\n' +
          '1. Root Cause: The `tsconfig.json` file is missing from the root of the project.\n' +
          '2. Diagnosis: Check project root for `tsconfig.json`.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` or `auditor fix` to auto-scaffold the strict canonical TypeScript configuration.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'tsconfig-syntax':
          '📖 REMEDIATION GUIDE: tsconfig-syntax\n' +
          '1. Root Cause: `tsconfig.json` contains JSON syntax errors or invalid characters.\n' +
          '2. Diagnosis: Inspect `tsconfig.json`, checking for trailing commas or mismatched quotes.\n' +
          '3. Canonical Solution: Fix JSON syntax errors in `tsconfig.json` or run `npm run fmt`.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Validate syntax with JSON parser or `npm run fmt`.',
        'tsconfig-missing-strict-compiler-option':
          '📖 REMEDIATION GUIDE: tsconfig-missing-strict-compiler-option\n' +
          '1. Root Cause: Mandatory strict options are omitted or downgraded (`strict`, `noImplicitAny`, `noUncheckedIndexedAccess`, `target >= ES2025`, and `ESNext` preview target is prohibited).\n' +
          '2. Diagnosis: Check `compilerOptions` in `tsconfig.json` against required strict settings.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` to re-inject strict compiler defaults, or configure them manually.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'tsconfig-banned-option':
          '📖 REMEDIATION GUIDE: tsconfig-banned-option\n' +
          '1. Root Cause: A banned permissive option was detected (e.g., `suppressImplicitAnyIndexErrors`, `noImplicitThis: false`).\n' +
          '2. Diagnosis: Look for permissive overrides in `compilerOptions`.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` to remove banned options and resolve underlying type errors properly.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'tsconfig-missing-source-include':
          '📖 REMEDIATION GUIDE: tsconfig-missing-source-include\n' +
          '1. Root Cause: The `include` array in `tsconfig.json` does not cover primary source directories (`src/**/*`).\n' +
          '2. Diagnosis: Check the `include` glob patterns in `tsconfig.json`.\n' +
          '3. Canonical Solution: Add `"src/**/*"` to `include` in `tsconfig.json` or run `npm run auditor:fix`.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'tsconfig-dead-include-entry':
          '📖 REMEDIATION GUIDE: tsconfig-dead-include-entry\n' +
          '1. Root Cause: `tsconfig.json` (or `tsconfig.*.json`) references a literal file/path in `include` or `files` that no longer exists on disk.\n' +
          '2. Diagnosis: Inspect the reported path in `include` or `files`.\n' +
          '3. Canonical Solution: Run `npm run auditor:fix` to prune dead literal paths automatically.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'tsconfig-undeclared-config-entry':
          '📖 REMEDIATION GUIDE: tsconfig-undeclared-config-entry\n' +
          '1. Root Cause: tsconfig.json declares exclusions in `exclude` that are not authorized in .auditor/audit.config.ts (SSoT violation).\n' +
          '2. Diagnosis: Inspect the diagnostic message to identify the undeclared exclusion pattern in tsconfig.json.\n' +
          '3. Canonical Solution: If the exclusion is genuine, declare it in .auditor/audit.config.ts under `paths.ignoreGlobs`. Otherwise, remove it from tsconfig.json.\n' +
          '4. Example / Auto-fix command:\n' +
          "   Declare in .auditor/audit.config.ts: paths: { ignoreGlobs: ['path/**'] }"
      },
      coverage: {
        include: ['tsconfig*.json']
      },
      cachePaths: ['.tsbuildinfo'],
      projectRoot,
      ...options
    });
  }

  public override async runAudit(): Promise<void> {
    const isFix = this.isFixActive();
    let configFile: string | null = null;
    this.runSubAuditorSync('tsconfig-missing', () => {
      configFile = this.resolveConfigFile(TSCONFIG_REQUIREMENT);
    });

    if (!configFile) {
      const ensured = await this.runSubAuditor('tsconfig-missing', () =>
        this.ensureConfigFile(TSCONFIG_REQUIREMENT)
      );
      if (!ensured) {
        this.markRuleNotApplicable('tsconfig-syntax', 'Missing tsconfig.json file');
        this.markRuleNotApplicable(
          'tsconfig-missing-strict-compiler-option',
          'Missing tsconfig.json file'
        );
        this.markRuleNotApplicable('tsconfig-banned-option', 'Missing tsconfig.json file');
        this.markRuleNotApplicable('tsconfig-missing-source-include', 'Missing tsconfig.json file');
        this.markRuleNotApplicable('tsconfig-dead-include-entry', 'Missing tsconfig.json file');
        this.markRuleNotApplicable(
          'tsconfig-undeclared-config-entry',
          'Missing tsconfig.json file'
        );
        return;
      }
      configFile = ensured.resolvedPath;
    }

    const resolvedPath = configFile;

    const relPath = path.relative(this.projectRoot, resolvedPath) || TSCONFIG_REQUIREMENT.file;
    this.recordScanned(relPath);

    const extraTsconfigs: string[] = []; // no-domain: Discovered secondary tsconfig.*.json filenames
    const entries = tryOrNull(() => fs.readdirSync(this.projectRoot)) ?? [];
    for (const entry of entries) {
      if (/^tsconfig\..+\.json$/.test(entry)) {
        this.recordScanned(entry);
        extraTsconfigs.push(entry);
      }
    }

    const rawContent = safeReadFileSync(resolvedPath);
    if (!rawContent) {
      this.markRuleNotApplicable('tsconfig-syntax', 'Could not read file');
      this.markRuleNotApplicable('tsconfig-missing-strict-compiler-option', 'Could not read file');
      this.markRuleNotApplicable('tsconfig-banned-option', 'Could not read file');
      this.markRuleNotApplicable('tsconfig-missing-source-include', 'Could not read file');
      this.markRuleNotApplicable('tsconfig-dead-include-entry', 'Could not read file');
      this.markRuleNotApplicable('tsconfig-undeclared-config-entry', 'Could not read file');
      return;
    }

    let parsed: TsConfigShape | undefined;
    const extraParsed = new Map<string, TsConfigShape>();
    this.runSubAuditorSync('tsconfig-syntax', () => {
      const parseRes = ts.parseConfigFileTextToJson(relPath, rawContent);
      if (parseRes.error || !parseRes.config || typeof parseRes.config !== 'object') {
        this.addViolation({
          ruleId: 'tsconfig-syntax',
          severity: 'error',
          file: relPath,
          line: 1,
          message: `JSON syntax error in ${relPath}.`
        });
      } else {
        parsed = parseRes.config as TsConfigShape;
      }

      for (const extraFile of extraTsconfigs) {
        const extraFullPath = path.resolve(this.projectRoot, extraFile);
        try {
          const extraRaw = fs.readFileSync(extraFullPath, 'utf8');
          const extraRes = ts.parseConfigFileTextToJson(extraFile, extraRaw);
          if (extraRes.error || !extraRes.config || typeof extraRes.config !== 'object') {
            this.addViolation({
              ruleId: 'tsconfig-syntax',
              severity: 'error',
              file: extraFile,
              line: 1,
              message: `JSON syntax error in ${extraFile}.`
            });
          } else {
            extraParsed.set(extraFile, extraRes.config as TsConfigShape);
          }
        } catch {
          this.addViolation({
            ruleId: 'tsconfig-syntax',
            severity: 'error',
            file: extraFile,
            line: 1,
            message: `JSON syntax error in ${extraFile}.`
          });
        }
      }
    });

    if (!parsed) {
      this.markRuleNotApplicable('tsconfig-missing-strict-compiler-option', 'Invalid JSON syntax');
      this.markRuleNotApplicable('tsconfig-banned-option', 'Invalid JSON syntax');
      this.markRuleNotApplicable('tsconfig-missing-source-include', 'Invalid JSON syntax');
      this.markRuleNotApplicable('tsconfig-dead-include-entry', 'Invalid JSON syntax');
      this.markRuleNotApplicable('tsconfig-undeclared-config-entry', 'Invalid JSON syntax');
      return;
    }

    let modified = false;
    const modifiedExtras = new Set<string>();
    const parsedConfig = parsed;
    const compilerOptions = parsedConfig.compilerOptions ?? {};
    const rootIsSolutionStyle = isSolutionStyleTsconfig(parsedConfig);

    // 1. Check mandatory strict options
    this.runSubAuditorSync('tsconfig-missing-strict-compiler-option', () => {
      if (!rootIsSolutionStyle && this.auditRootStrictOptions(compilerOptions, relPath, isFix)) {
        modified = true;
      }
      this.auditExtraTsconfigStrictOptions(extraParsed, modifiedExtras, isFix);
    });

    // 2. Check banned options
    this.runSubAuditorSync('tsconfig-banned-option', () => {
      for (const banned of BANNED_COMPILER_OPTIONS) {
        if (compilerOptions[banned] !== undefined) {
          if (isFix) {
            delete compilerOptions[banned];
            modified = true;
          } else {
            this.addViolation({
              ruleId: 'tsconfig-banned-option',
              severity: 'error',
              file: relPath,
              line: 1,
              message: `compilerOptions.${banned} is prohibited by repository quality standards.`
            });
          }
        }
      }

      if (this.auditNoImplicitThisBannedOption(compilerOptions, relPath, isFix)) {
        modified = true;
      }

      for (const [extraFile, extraCfg] of extraParsed.entries()) {
        const extraOpts = extraCfg.compilerOptions ?? {};
        let extraModified = false;
        for (const banned of BANNED_COMPILER_OPTIONS) {
          if (extraOpts[banned] !== undefined) {
            if (isFix) {
              delete extraOpts[banned];
              extraModified = true;
            } else {
              this.addViolation({
                ruleId: 'tsconfig-banned-option',
                severity: 'error',
                file: extraFile,
                line: 1,
                message: `compilerOptions.${banned} is prohibited by repository quality standards.`
              });
            }
          }
        }
        if (this.auditNoImplicitThisBannedOption(extraOpts, extraFile, isFix)) {
          extraModified = true;
        }
        if (extraModified) {
          extraCfg.compilerOptions = extraOpts;
          modifiedExtras.add(extraFile);
        }
      }
    });

    // 3. Check include covers src
    this.runSubAuditorSync('tsconfig-missing-source-include', () => {
      if (parsedConfig.include && Array.isArray(parsedConfig.include)) {
        const hasSrc = parsedConfig.include.some(
          (p) => p === 'src' || p.startsWith('src/') || p === './src' || p.startsWith('./src/')
        );
        if (!hasSrc) {
          if (isFix) {
            parsedConfig.include.unshift('src/**/*');
            modified = true;
          } else {
            this.addViolation({
              ruleId: 'tsconfig-missing-source-include',
              severity: 'error',
              file: relPath,
              line: 1,
              message: 'The include array in tsconfig.json must cover the src/ directory.'
            });
          }
        }
      } else if (parsedConfig.include !== undefined) {
        if (isFix) {
          parsedConfig.include = ['src/**/*', 'tests/**/*'];
          modified = true;
        } else {
          this.addViolation({
            ruleId: 'tsconfig-missing-source-include',
            severity: 'error',
            file: relPath,
            line: 1,
            message: 'The include property must be an array of glob patterns.'
          });
        }
      }
    });

    // 4. Check dead literal entries in include / files across tsconfig*.json
    this.runSubAuditorSync('tsconfig-dead-include-entry', () => {
      if (
        auditDeadTsconfigPathEntries(
          parsedConfig,
          { fullPath: resolvedPath, relFile: relPath, isFix },
          this
        )
      ) {
        modified = true;
      }
      for (const [extraFile, extraCfg] of extraParsed.entries()) {
        const extraFullPath = path.resolve(this.projectRoot, extraFile);
        const extraModified = auditDeadTsconfigPathEntries(
          extraCfg,
          { fullPath: extraFullPath, relFile: extraFile, isFix },
          this
        );
        if (isFix && extraModified) {
          modifiedExtras.add(extraFile);
        }
      }
    });

    // 5. Check undeclared exclusions
    this.runSubAuditorSync('tsconfig-undeclared-config-entry', () => {
      validateUndeclaredTsconfigEntries(parsedConfig, relPath, this);
      for (const [extraFile, extraCfg] of extraParsed.entries()) {
        validateUndeclaredTsconfigEntries(extraCfg, extraFile, this);
      }
    });

    if (isFix && modified) {
      if (!rootIsSolutionStyle) {
        parsedConfig.compilerOptions = compilerOptions;
      }
      fs.writeFileSync(resolvedPath, JSON.stringify(parsedConfig, null, 2) + '\n', 'utf8');
    }

    if (isFix) {
      for (const extraFile of modifiedExtras) {
        const extraCfg = extraParsed.get(extraFile);
        if (!extraCfg) continue;
        fs.writeFileSync(
          path.resolve(this.projectRoot, extraFile),
          JSON.stringify(extraCfg, null, 2) + '\n',
          'utf8'
        );
      }
    }
  }

  private auditRootStrictOptions(
    compilerOptions: TsCompilerOptionsShape,
    relPath: string,
    isFix: boolean
  ): boolean {
    let modified = false;
    for (const opt of MANDATORY_STRICT_OPTIONS) {
      if (compilerOptions[opt] === true) continue;
      if (isFix) {
        compilerOptions[opt] = true;
        modified = true;
      } else {
        this.addViolation({
          ruleId: 'tsconfig-missing-strict-compiler-option',
          severity: 'error',
          file: relPath,
          line: 1,
          message: `compilerOptions.${opt} must be true according to the strict baseline.`
        });
      }
    }

    const modRes = compilerOptions.moduleResolution
      ? String(compilerOptions.moduleResolution).toLowerCase()
      : '';
    const isVitePlusProject =
      fs.existsSync(path.resolve(this.projectRoot, 'vite.config.ts')) ||
      fs.existsSync(path.resolve(this.projectRoot, '.auditor/audit.config.ts'));

    if (isVitePlusProject) {
      if (this.verifyVitePlusCompilerOptions(compilerOptions, modRes, relPath, isFix)) {
        modified = true;
      }
    } else if (!VALID_MODULE_RESOLUTIONS.some((v) => v === modRes)) {
      if (isFix) {
        compilerOptions.moduleResolution = 'bundler';
        modified = true;
      } else {
        this.addViolation({
          ruleId: 'tsconfig-missing-strict-compiler-option',
          severity: 'error',
          file: relPath,
          line: 1,
          message: `compilerOptions.moduleResolution must be "bundler", "node16", or "nodenext".`
        });
      }
    }

    if (
      this.auditTsconfigTarget(compilerOptions, relPath, {
        hasExtends: false,
        isFix
      })
    ) {
      modified = true;
    }

    return modified;
  }

  private auditExtraTsconfigStrictOptions(
    extraParsed: Map<string, TsConfigShape>,
    modifiedExtras: Set<string>,
    isFix: boolean
  ): void {
    for (const [extraFile, extraCfg] of extraParsed.entries()) {
      if (isSolutionStyleTsconfig(extraCfg)) continue;
      const extraOpts = extraCfg.compilerOptions ?? {};
      const hasExtends = Boolean(extraCfg.extends);
      let extraModified = false;

      for (const opt of MANDATORY_STRICT_OPTIONS) {
        const invalid = hasExtends ? extraOpts[opt] === false : extraOpts[opt] !== true;
        if (!invalid) continue;
        if (isFix) {
          extraOpts[opt] = true;
          extraModified = true;
        } else {
          this.addViolation({
            ruleId: 'tsconfig-missing-strict-compiler-option',
            severity: 'error',
            file: extraFile,
            line: 1,
            message: `compilerOptions.${opt} must be true according to the strict baseline.`
          });
        }
      }

      if (this.auditTsconfigTarget(extraOpts, extraFile, { hasExtends, isFix })) {
        extraModified = true;
      }

      if (extraModified) {
        extraCfg.compilerOptions = extraOpts;
        modifiedExtras.add(extraFile);
      }
    }
  }

  private auditTsconfigTarget(
    compilerOptions: TsCompilerOptionsShape,
    relFile: string,
    options: { readonly hasExtends: boolean; readonly isFix: boolean }
  ): boolean {
    if (compilerOptions.target === undefined && options.hasExtends) {
      return false;
    }
    if (isTsTargetCompliant(compilerOptions.target)) {
      return false;
    }
    if (options.isFix) {
      compilerOptions.target = CANONICAL_TS_TARGET;
      return true;
    }
    const found =
      compilerOptions.target === undefined ? '<missing>' : `"${String(compilerOptions.target)}"`;
    this.addViolation({
      ruleId: 'tsconfig-missing-strict-compiler-option',
      severity: 'error',
      file: relFile,
      line: 1,
      message: `compilerOptions.target must be explicit stable >= "${CANONICAL_TS_TARGET}" (found ${found}; "ESNext" preview and targets below ${CANONICAL_TS_TARGET} are prohibited).`
    });
    return false;
  }

  private auditNoImplicitThisBannedOption(
    compilerOptions: TsCompilerOptionsShape,
    relFile: string,
    isFix: boolean
  ): boolean {
    if (compilerOptions.noImplicitThis !== false) {
      return false;
    }
    if (isFix) {
      delete compilerOptions.noImplicitThis;
      return true;
    }
    this.addViolation({
      ruleId: 'tsconfig-banned-option',
      severity: 'error',
      file: relFile,
      line: 1,
      message: 'compilerOptions.noImplicitThis: false is prohibited. Must be true or removed.'
    });
    return false;
  }

  private verifyVitePlusCompilerOptions(
    compilerOptions: TsCompilerOptionsShape,
    modRes: string,
    relPath: string,
    isFix: boolean
  ): boolean {
    if (modRes !== 'bundler') {
      if (isFix) {
        compilerOptions.moduleResolution = 'bundler';
        compilerOptions.allowImportingTsExtensions = true;
        compilerOptions.noEmit = true;
        return true;
      }
      this.addViolation({
        ruleId: 'tsconfig-missing-strict-compiler-option',
        severity: 'error',
        file: relPath,
        line: 1,
        message: `compilerOptions.moduleResolution must be "bundler" in Vite+ projects to allow direct TypeScript imports (.ts).`
      });
      return false;
    }

    if (compilerOptions.allowImportingTsExtensions !== true || compilerOptions.noEmit !== true) {
      if (isFix) {
        compilerOptions.allowImportingTsExtensions = true;
        compilerOptions.noEmit = true;
        return true;
      }
      this.addViolation({
        ruleId: 'tsconfig-missing-strict-compiler-option',
        severity: 'error',
        file: relPath,
        line: 1,
        message: `compilerOptions.allowImportingTsExtensions and compilerOptions.noEmit must be true in Vite+ projects.`
      });
      return false;
    }

    return false;
  }
}

function validateUndeclaredTsconfigEntries(
  config: TsConfigShape,
  relFile: string,
  auditor: ValidateTsconfigAuditor
): void {
  if (!Array.isArray(config.exclude)) return;

  const auditConfig = getAuditConfig(auditor.projectRoot);
  const effectiveGlobs = getEffectiveIgnoreGlobs(auditor.projectRoot);
  const allowedExcludes = getAllowedSatellitePathExcludes(auditConfig, auditor.projectRoot);

  validateSatelliteUndeclaredEntries(config.exclude, allowedExcludes, effectiveGlobs, (entry) => {
    auditor.addViolation({
      ruleId: 'tsconfig-undeclared-config-entry',
      severity: 'error',
      file: relFile,
      line: 1,
      message: `Undeclared exclusion '${entry}' in ${path.basename(relFile)}. To legitimize this exclusion, declare it in .auditor/audit.config.ts under 'paths.ignoreGlobs', or remove it from ${path.basename(relFile)}.`,
      context: entry
    });
  });
}

interface DeadTsconfigTarget {
  readonly fullPath: string;
  readonly relFile: string;
  readonly isFix: boolean;
}

function isDeadLiteralTsconfigEntry(entry: unknown, baseDir: string): entry is string {
  return (
    typeof entry === 'string' &&
    entry.trim().length > 0 &&
    !/[*?[{]/u.test(entry) &&
    !fs.existsSync(path.resolve(baseDir, entry))
  );
}

function auditDeadTsconfigField(
  entries: unknown[],
  target: DeadTsconfigTarget & { readonly field: 'include' | 'files' },
  auditor: ValidateTsconfigAuditor
): { readonly changed: boolean; readonly kept: string[] } {
  const baseDir = path.dirname(target.fullPath);
  const kept: string[] = [];
  let changed = false;

  for (const entry of entries) {
    if (typeof entry !== 'string') continue;
    if (!isDeadLiteralTsconfigEntry(entry, baseDir)) {
      kept.push(entry);
      continue;
    }
    if (target.isFix) {
      changed = true;
      continue;
    }
    auditor.addViolation({
      ruleId: 'tsconfig-dead-include-entry',
      severity: 'error',
      file: target.relFile,
      line: 1,
      message: `Dead literal path '${entry}' in '${target.field}' of ${path.basename(target.relFile)} does not exist on disk. Remove it or run 'npm run auditor:fix'.`,
      context: entry
    });
    kept.push(entry);
  }

  return { changed, kept };
}

function auditDeadTsconfigPathEntries(
  config: TsConfigShape,
  target: DeadTsconfigTarget,
  auditor: ValidateTsconfigAuditor
): boolean {
  let changed = false;

  for (const field of ['include', 'files'] as const) {
    const entries = config[field];
    if (!Array.isArray(entries)) continue;
    const result = auditDeadTsconfigField(entries, { ...target, field }, auditor);
    if (!target.isFix || !result.changed) continue;
    config[field] = result.kept;
    changed = true;
  }

  return changed;
}

await BaseAuditor.runCliIfMain(import.meta.url, new ValidateTsconfigAuditor());
