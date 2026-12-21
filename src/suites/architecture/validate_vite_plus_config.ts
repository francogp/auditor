import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';

import ts from 'typescript';

// Explicit type dependency to target satellite configuration resolving Fallow coupling analysis
import type _TargetViteConfig from '../../../vite.config.ts';
import { getAuditConfig, type AuditConfig } from '../../core/auditConfig.ts';
import {
  AUXILIARY_VITE_CONFIG_EXTENSIONS,
  CANONICAL_ES_TARGET,
  CANONICAL_GSAP_DOM_RULES,
  CANONICAL_NODE_TARGET_MAJOR,
  DEFAULT_VITE_PLUS_AUDIT_CONFIG
} from '../../core/auditConfigDefaults.ts';
import type { AuditVitePlusTestProjects } from '../../core/auditConfigTypes.ts';
import type { AuditFinding, AuditorConfigFileRequirement } from '../../core/auditContract.ts';
import {
  BaseAuditor,
  createUniformRemediationPhases,
  createRuleCapabilities,
  type AnyRuleFixerFn
} from '../../core/auditorBase.ts';
import { getEffectiveIgnoreGlobs } from '../../core/canonicalIgnoreRegistry.ts';
import { hasPackageDependency } from '../../core/packageJson.ts';
import { toPosixRelative, isPathContained } from '../../core/safePath.ts';
import { stripGlobSuffix, isPatternContainedInGlobs } from '../../core/satelliteGlobMatcher.ts';
import {
  extractParsedConfigSummary,
  isBuildTargetCompliant,
  isPackTargetCompliant,
  isRuleValueCompliant,
  resolveVitestRoots,
  resolveCanonicalLintRules,
  toCanonicalLintRuleName,
  detectDeprecatedCssDevSourcemap,
  detectInlineVitePlugins,
  hasVitePluginsImportDeclaration,
  findConfigRootObject,
  getPropertyKeyName,
  parseTsSourceFile,
  buildAllowedCoverageExcludes,
  buildExpectedCoverageIncludeGlobs,
  areStringArraysEqual,
  resolveEffectiveLintOverrides,
  type ParsedVitePlusConfigSummary
} from '../../core/viteConfigAst.ts';
import {
  buildCanonicalVitePlusConfig,
  discoverAuxiliaryViteConfigFiles,
  repairVitePlusProject,
  LEGACY_CONFIG_FILES,
  cleanLegacyConfigFiles,
  syncViteConfigWithAuditConfig,
  resolveAuditConfigIgnoreGlobs,
  findHomebrewCompressionFiles,
  detectHomebrewCompressionImports,
  cleanHomebrewCompressionFiles,
  migrateHomebrewCompressionInViteConfig,
  isVueProject
} from '../../core/vitePlusConfigSync.ts';

enableCompileCache();

export const VITE_PLUS_CONFIG_RULES = [
  'vite-plus-config-core',
  'vite-plus-config-lint',
  'vite-plus-config-fmt',
  'vite-plus-config-pack',
  'vite-plus-config-ts',
  'vite-plus-undeclared-config-entry',
  'vite-plus-inline-plugins-detected'
] as const;

export type VitePlusConfigRuleId = (typeof VITE_PLUS_CONFIG_RULES)[number];

export interface VitePlusConfigAuditOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
}

interface AntiCastrationRuleSpec {
  readonly oxlintRule: string;
  readonly message: string;
  readonly ruleId?: string;
  readonly description?: string;
}

const ANTI_CASTRATION_SPECS: readonly AntiCastrationRuleSpec[] = [
  {
    oxlintRule: 'typescript/no-explicit-any',
    message: `The 'typescript/no-explicit-any' rule must be configured as 'error' in vite.config.ts to comply with /domain-type-first.`
  },
  {
    oxlintRule: 'typescript/ban-ts-comment',
    ruleId: 'vite-plus-config-ts-ignore-allowed',
    description: 'Rule ban-ts-comment is not error',
    message: `The 'typescript/ban-ts-comment' rule must be configured as 'error' in vite.config.ts to prohibit (@ts-ignore) suppressions in domain types.`
  },
  {
    oxlintRule: '@francogp/domain-type/no-double-cast-unknown',
    ruleId: 'vite-plus-config-double-cast-allowed',
    description: 'Missing double cast prohibition',
    message: `The '@francogp/domain-type/no-double-cast-unknown' rule must be configured as 'error' to prohibit casting to unknown.`
  },
  {
    oxlintRule: '@francogp/domain-type/no-legacy-date',
    ruleId: 'vite-plus-config-legacy-date-allowed',
    description: 'Missing legacy Date prohibition',
    message: `The '@francogp/domain-type/no-legacy-date' rule must be configured as 'error' to prohibit new Date() and Date.now().`
  },
  {
    oxlintRule: 'no-debugger',
    ruleId: 'vite-plus-config-debugger-allowed',
    description: 'Rule no-debugger is not error',
    message: `The 'no-debugger' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-node-protocol',
    ruleId: 'vite-plus-config-node-protocol-missing',
    description: 'Missing unicorn/prefer-node-protocol',
    message: `The 'unicorn/prefer-node-protocol' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-floating-promises',
    ruleId: 'vite-plus-config-floating-promises-allowed',
    description: 'Missing no-floating-promises',
    message: `The 'typescript/no-floating-promises' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'max-depth',
    ruleId: 'vite-plus-config-max-depth-missing',
    description: 'Missing max-depth nesting limit',
    message: `The 'max-depth' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'prefer-const',
    ruleId: 'vite-plus-config-prefer-const-missing',
    description: 'Missing prefer-const rule',
    message: `The 'prefer-const' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-var',
    ruleId: 'vite-plus-config-no-var-missing',
    description: 'Missing strict no-var rule',
    message: `The 'no-var' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-self-compare',
    ruleId: 'vite-plus-config-self-compare-allowed',
    description: 'Missing no-self-compare rule',
    message: `The 'no-self-compare' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-eval',
    ruleId: 'vite-plus-config-no-eval-allowed',
    description: 'Missing dynamic eval prohibition',
    message: `The 'no-eval' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicode-bom',
    ruleId: 'vite-plus-config-unicode-bom-missing',
    description: 'Missing unicode-bom rule',
    message: `The 'unicode-bom' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-async-in-computed-properties',
    ruleId: 'vite-plus-config-vue-async-computed-allowed',
    description: 'Missing vue/no-async-in-computed',
    message: `The 'vue/no-async-in-computed-properties' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-side-effects-in-computed-properties',
    ruleId: 'vite-plus-config-vue-side-effects-computed-allowed',
    description: 'Missing vue/no-side-effects-in-comp',
    message: `The 'vue/no-side-effects-in-computed-properties' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-export-in-script-setup',
    ruleId: 'vite-plus-config-vue-script-setup-exports-allowed',
    description: 'Missing vue/no-export-in-script',
    message: `The 'vue/no-export-in-script-setup' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-lifecycle-after-await',
    ruleId: 'vite-plus-config-vue-lifecycle-after-await-allowed',
    description: 'Missing vue/no-lifecycle-await',
    message: `The 'vue/no-lifecycle-after-await' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-watch-after-await',
    ruleId: 'vite-plus-config-vue-watch-after-await-allowed',
    description: 'Missing vue/no-watch-after-await',
    message: `The 'vue/no-watch-after-await' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/prefer-import-from-vue',
    ruleId: 'vite-plus-config-vue-prefer-import-missing',
    description: 'Missing vue/prefer-import-from-vue',
    message: `The 'vue/prefer-import-from-vue' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-identical-title',
    ruleId: 'vite-plus-config-vitest-identical-title-allowed',
    description: 'Missing vitest/no-identical-title',
    message: `The 'vitest/no-identical-title' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-focused-tests',
    ruleId: 'vite-plus-config-vitest-focused-tests-allowed',
    description: 'Missing vitest/no-focused-tests',
    message: `The 'vitest/no-focused-tests' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-disabled-tests',
    ruleId: 'vite-plus-config-vitest-disabled-tests-allowed',
    description: 'Missing vitest/no-disabled-tests',
    message: `The 'vitest/no-disabled-tests' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-to-have-length',
    ruleId: 'vite-plus-config-vitest-have-length-missing',
    description: 'Missing vitest/prefer-have-length',
    message: `The 'vitest/prefer-to-have-length' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/valid-title',
    ruleId: 'vite-plus-config-vitest-valid-title-missing',
    description: 'Missing vitest/valid-title',
    message: `The 'vitest/valid-title' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-self-import',
    ruleId: 'vite-plus-config-import-self-allowed',
    description: 'Missing import/no-self-import',
    message: `The 'import/no-self-import' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-empty-named-blocks',
    ruleId: 'vite-plus-config-import-empty-named-blocks-allowed',
    description: 'Missing import/no-empty-named',
    message: `The 'import/no-empty-named-blocks' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-useless-catch',
    ruleId: 'vite-plus-config-no-useless-catch-missing',
    description: 'Missing no-useless-catch rule',
    message: `The 'no-useless-catch' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-useless-rename',
    ruleId: 'vite-plus-config-no-useless-rename-missing',
    description: 'Missing no-useless-rename rule',
    message: `The 'no-useless-rename' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-sparse-arrays',
    ruleId: 'vite-plus-config-no-sparse-arrays-missing',
    description: 'Missing no-sparse-arrays rule',
    message: `The 'no-sparse-arrays' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-shadow-restricted-names',
    ruleId: 'vite-plus-config-no-shadow-restricted-names-missing',
    description: 'Missing no-shadow-restricted',
    message: `The 'no-shadow-restricted-names' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-string-starts-ends-with',
    ruleId: 'vite-plus-config-unicorn-string-starts-ends-missing',
    description: 'Missing unicorn/string-starts',
    message: `The 'unicorn/prefer-string-starts-ends-with' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/throw-new-error',
    ruleId: 'vite-plus-config-unicorn-throw-error-missing',
    description: 'Missing unicorn/throw-new-error',
    message: `The 'unicorn/throw-new-error' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-useless-spread',
    ruleId: 'vite-plus-config-unicorn-useless-spread-missing',
    description: 'Missing unicorn/no-useless-spread',
    message: `The 'unicorn/no-useless-spread' rule must be configured as 'error' in vite.config.ts.`
  },
  // 1. TypeScript & Type Safety (Java-Like Strictness)
  {
    oxlintRule: 'typescript/no-unnecessary-type-assertion',
    ruleId: 'vite-plus-config-no-unnecessary-type-assertion-missing',
    description: 'Missing no-unnecessary-type-assertion',
    message: `The 'typescript/no-unnecessary-type-assertion' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/consistent-indexed-object-style',
    ruleId: 'vite-plus-config-consistent-indexed-object-style-missing',
    description: 'Missing consistent-indexed-object-style',
    message: `The 'typescript/consistent-indexed-object-style' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-empty-object-type',
    ruleId: 'vite-plus-config-no-empty-object-type-missing',
    description: 'Missing no-empty-object-type',
    message: `The 'typescript/no-empty-object-type' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-unnecessary-template-expression',
    ruleId: 'vite-plus-config-no-unnecessary-template-missing',
    description: 'Missing no-unnecessary-template',
    message: `The 'typescript/no-unnecessary-template-expression' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-unnecessary-type-arguments',
    ruleId: 'vite-plus-config-no-unnecessary-type-arguments-missing',
    description: 'Missing no-unnecessary-type-arguments',
    message: `The 'typescript/no-unnecessary-type-arguments' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-unnecessary-type-constraint',
    ruleId: 'vite-plus-config-no-unnecessary-type-constraint-missing',
    description: 'Missing no-unnecessary-type-constraint',
    message: `The 'typescript/no-unnecessary-type-constraint' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/prefer-function-type',
    ruleId: 'vite-plus-config-prefer-function-type-missing',
    description: 'Missing prefer-function-type',
    message: `The 'typescript/prefer-function-type' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/prefer-return-this-type',
    ruleId: 'vite-plus-config-prefer-return-this-type-missing',
    description: 'Missing prefer-return-this-type',
    message: `The 'typescript/prefer-return-this-type' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/ban-tslint-comment',
    ruleId: 'vite-plus-config-ban-tslint-comment-missing',
    description: 'Missing ban-tslint-comment',
    message: `The 'typescript/ban-tslint-comment' rule must be configured as 'error' in vite.config.ts.`
  },
  // 2. Immutability & Anti-Dynamic Modification
  {
    oxlintRule: 'import/no-mutable-exports',
    ruleId: 'vite-plus-config-import-no-mutable-exports-missing',
    description: 'Missing import/no-mutable-exports',
    message: `The 'import/no-mutable-exports' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-extend-native',
    ruleId: 'vite-plus-config-no-extend-native-missing',
    description: 'Missing no-extend-native',
    message: `The 'no-extend-native' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-proto',
    ruleId: 'vite-plus-config-no-proto-missing',
    description: 'Missing no-proto rule',
    message: `The 'no-proto' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-iterator',
    ruleId: 'vite-plus-config-no-iterator-missing',
    description: 'Missing no-iterator rule',
    message: `The 'no-iterator' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'prefer-object-has-own',
    ruleId: 'vite-plus-config-prefer-object-has-own-missing',
    description: 'Missing prefer-object-has-own',
    message: `The 'prefer-object-has-own' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-useless-computed-key',
    ruleId: 'vite-plus-config-no-useless-computed-key-missing',
    description: 'Missing no-useless-computed-key',
    message: `The 'no-useless-computed-key' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'node/no-exports-assign',
    ruleId: 'vite-plus-config-node-no-exports-assign-missing',
    description: 'Missing node/no-exports-assign',
    message: `The 'node/no-exports-assign' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-webpack-loader-syntax',
    ruleId: 'vite-plus-config-import-no-webpack-loader-missing',
    description: 'Missing import/no-webpack-loader rule',
    message: `The 'import/no-webpack-loader-syntax' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-dynamic-require',
    ruleId: 'vite-plus-config-import-no-dynamic-require-missing',
    description: 'Missing import/no-dynamic-require',
    message: `The 'import/no-dynamic-require' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-amd',
    ruleId: 'vite-plus-config-import-no-amd-missing',
    description: 'Missing import/no-amd',
    message: `The 'import/no-amd' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-named-default',
    ruleId: 'vite-plus-config-import-no-named-default-missing',
    description: 'Missing import/no-named-default',
    message: `The 'import/no-named-default' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-new-wrappers',
    ruleId: 'vite-plus-config-no-new-wrappers-missing',
    description: 'Missing no-new-wrappers rule',
    message: `The 'no-new-wrappers' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-array-constructor',
    ruleId: 'vite-plus-config-no-array-constructor-missing',
    description: 'Missing no-array-constructor',
    message: `The 'no-array-constructor' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-caller',
    ruleId: 'vite-plus-config-no-caller-missing',
    description: 'Missing no-caller rule',
    message: `The 'no-caller' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-new-buffer',
    ruleId: 'vite-plus-config-unicorn-no-new-buffer-missing',
    description: 'Missing unicorn/no-new-buffer',
    message: `The 'unicorn/no-new-buffer' rule must be configured as 'error' in vite.config.ts.`
  },
  // 3. Execution Safety & Strict Control Flow
  {
    oxlintRule: 'no-implied-eval',
    ruleId: 'vite-plus-config-no-implied-eval-missing',
    description: 'Missing no-implied-eval rule',
    message: `The 'no-implied-eval' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-new-func',
    ruleId: 'vite-plus-config-no-new-func-missing',
    description: 'Missing no-new-func rule',
    message: `The 'no-new-func' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-script-url',
    ruleId: 'vite-plus-config-no-script-url-missing',
    description: 'Missing no-script-url rule',
    message: `The 'no-script-url' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'default-case-last',
    ruleId: 'vite-plus-config-default-case-last-missing',
    description: 'Missing default-case-last',
    message: `The 'default-case-last' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'radix',
    ruleId: 'vite-plus-config-radix-missing',
    description: 'Missing radix rule in parseInt',
    message: `The 'radix' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-return-assign',
    ruleId: 'vite-plus-config-no-return-assign-missing',
    description: 'Missing no-return-assign',
    message: `The 'no-return-assign' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-multi-assign',
    ruleId: 'vite-plus-config-no-multi-assign-missing',
    description: 'Missing no-multi-assign',
    message: `The 'no-multi-assign' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-sequences',
    ruleId: 'vite-plus-config-no-sequences-missing',
    description: 'Missing no-sequences rule',
    message: `The 'no-sequences' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-labels',
    ruleId: 'vite-plus-config-no-labels-missing',
    description: 'Missing no-labels rule',
    message: `The 'no-labels' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-useless-call',
    ruleId: 'vite-plus-config-no-useless-call-missing',
    description: 'Missing no-useless-call',
    message: `The 'no-useless-call' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'yoda',
    ruleId: 'vite-plus-config-yoda-missing',
    description: 'Missing yoda rule',
    message: `The 'yoda' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-unneeded-ternary',
    ruleId: 'vite-plus-config-no-unneeded-ternary-missing',
    description: 'Missing no-unneeded-ternary',
    message: `The 'no-unneeded-ternary' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'promise/no-new-statics',
    ruleId: 'vite-plus-config-promise-no-new-statics-missing',
    description: 'Missing promise/no-new-statics',
    message: `The 'promise/no-new-statics' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'promise/valid-params',
    ruleId: 'vite-plus-config-promise-valid-params-missing',
    description: 'Missing promise/valid-params',
    message: `The 'promise/valid-params' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'promise/no-return-in-finally',
    ruleId: 'vite-plus-config-promise-no-return-finally-missing',
    description: 'Missing no-return-in-finally',
    message: `The 'promise/no-return-in-finally' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'node/no-new-require',
    ruleId: 'vite-plus-config-node-no-new-require-missing',
    description: 'Missing node/no-new-require',
    message: `The 'node/no-new-require' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'node/no-path-concat',
    ruleId: 'vite-plus-config-node-no-path-concat-missing',
    description: 'Missing node/no-path-concat',
    message: `The 'node/no-path-concat' rule must be configured as 'error' in vite.config.ts.`
  },
  // 4. Modern JS & Rendimiento
  {
    oxlintRule: 'unicorn/no-unnecessary-array-flat-depth',
    ruleId: 'vite-plus-config-unicorn-flat-depth-missing',
    description: 'Missing no-array-flat-depth',
    message: `The 'unicorn/no-unnecessary-array-flat-depth' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-unnecessary-array-splice-count',
    ruleId: 'vite-plus-config-unicorn-splice-count-missing',
    description: 'Missing no-array-splice-count',
    message: `The 'unicorn/no-unnecessary-array-splice-count' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-unreadable-iife',
    ruleId: 'vite-plus-config-unicorn-unreadable-iife-missing',
    description: 'Missing unicorn/no-unreadable-iife',
    message: `The 'unicorn/no-unreadable-iife' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-useless-switch-case',
    ruleId: 'vite-plus-config-unicorn-useless-switch-missing',
    description: 'Missing no-useless-switch-case',
    message: `The 'unicorn/no-useless-switch-case' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-useless-promise-resolve-reject',
    ruleId: 'vite-plus-config-unicorn-useless-promise-missing',
    description: 'Missing no-useless-promise',
    message: `The 'unicorn/no-useless-promise-resolve-reject' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-array-some',
    ruleId: 'vite-plus-config-unicorn-prefer-array-some-missing',
    description: 'Missing unicorn/prefer-array-some',
    message: `The 'unicorn/prefer-array-some' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-unnecessary-slice-end',
    ruleId: 'vite-plus-config-unicorn-unnecessary-slice-missing',
    description: 'Missing no-unnecessary-slice-end',
    message: `The 'unicorn/no-unnecessary-slice-end' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/explicit-timer-delay',
    ruleId: 'vite-plus-config-unicorn-explicit-timer-delay-missing',
    description: 'Missing explicit-timer-delay',
    message: `The 'unicorn/explicit-timer-delay' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-date-now',
    ruleId: 'vite-plus-config-unicorn-prefer-date-now-missing',
    description: 'Missing unicorn/prefer-date-now',
    message: `The 'unicorn/prefer-date-now' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-math-min-max',
    ruleId: 'vite-plus-config-unicorn-prefer-math-min-max-missing',
    description: 'Missing prefer-math-min-max',
    message: `The 'unicorn/prefer-math-min-max' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-math-trunc',
    ruleId: 'vite-plus-config-unicorn-prefer-math-trunc-missing',
    description: 'Missing unicorn/prefer-math-trunc',
    message: `The 'unicorn/prefer-math-trunc' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-prototype-methods',
    ruleId: 'vite-plus-config-unicorn-prefer-proto-methods-missing',
    description: 'Missing prefer-prototype-methods',
    message: `The 'unicorn/prefer-prototype-methods' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-regexp-test',
    ruleId: 'vite-plus-config-unicorn-prefer-regexp-test-missing',
    description: 'Missing prefer-regexp-test',
    message: `The 'unicorn/prefer-regexp-test' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-default-parameters',
    ruleId: 'vite-plus-config-unicorn-default-params-missing',
    description: 'Missing prefer-default-parameters',
    message: `The 'unicorn/prefer-default-parameters' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-global-this',
    ruleId: 'vite-plus-config-unicorn-prefer-global-this-missing',
    description: 'Missing prefer-global-this',
    message: `The 'unicorn/prefer-global-this' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-optional-catch-binding',
    ruleId: 'vite-plus-config-unicorn-opt-catch-binding-missing',
    description: 'Missing opt-catch-binding',
    message: `The 'unicorn/prefer-optional-catch-binding' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-string-trim-start-end',
    ruleId: 'vite-plus-config-unicorn-string-trim-missing',
    description: 'Missing string-trim-start-end',
    message: `The 'unicorn/prefer-string-trim-start-end' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'prefer-exponentiation-operator',
    ruleId: 'vite-plus-config-prefer-exponentiation-missing',
    description: 'Missing prefer-exponentiation',
    message: `The 'prefer-exponentiation-operator' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'prefer-numeric-literals',
    ruleId: 'vite-plus-config-prefer-numeric-literals-missing',
    description: 'Missing prefer-numeric-literals',
    message: `The 'prefer-numeric-literals' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'prefer-rest-params',
    ruleId: 'vite-plus-config-prefer-rest-params-missing',
    description: 'Missing prefer-rest-params',
    message: `The 'prefer-rest-params' rule must be configured as 'error' in vite.config.ts.`
  },
  // 5. Vitest Calidad y Determinismo
  {
    oxlintRule: 'vitest/no-duplicate-hooks',
    ruleId: 'vite-plus-config-vitest-duplicate-hooks-allowed',
    description: 'Missing vitest/no-duplicate-hooks',
    message: `The 'vitest/no-duplicate-hooks' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-test-prefixes',
    ruleId: 'vite-plus-config-vitest-test-prefixes-allowed',
    description: 'Missing vitest/no-test-prefixes',
    message: `The 'vitest/no-test-prefixes' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-test-return-statement',
    ruleId: 'vite-plus-config-vitest-test-return-allowed',
    description: 'Missing test-return-statement',
    message: `The 'vitest/no-test-return-statement' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-to-contain',
    ruleId: 'vite-plus-config-vitest-to-contain-missing',
    description: 'Missing vitest/prefer-to-contain',
    message: `The 'vitest/prefer-to-contain' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-to-be',
    ruleId: 'vite-plus-config-vitest-to-be-missing',
    description: 'Missing vitest/prefer-to-be',
    message: `The 'vitest/prefer-to-be' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-comparison-matcher',
    ruleId: 'vite-plus-config-vitest-comparison-matcher-missing',
    description: 'Missing comparison-matcher',
    message: `The 'vitest/prefer-comparison-matcher' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-import-node-test',
    ruleId: 'vite-plus-config-vitest-no-import-node-test-missing',
    description: 'Missing no-import-node-test',
    message: `The 'vitest/no-import-node-test' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/no-interpolation-in-snapshots',
    ruleId: 'vite-plus-config-vitest-interpolation-snap-missing',
    description: 'Missing no-interpolation-snap',
    message: `The 'vitest/no-interpolation-in-snapshots' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-expect-resolves',
    ruleId: 'vite-plus-config-vitest-expect-resolves-missing',
    description: 'Missing prefer-expect-resolves',
    message: `The 'vitest/prefer-expect-resolves' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-mock-promise-shorthand',
    ruleId: 'vite-plus-config-vitest-mock-promise-missing',
    description: 'Missing mock-promise-shorthand',
    message: `The 'vitest/prefer-mock-promise-shorthand' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-mock-return-shorthand',
    ruleId: 'vite-plus-config-vitest-mock-return-missing',
    description: 'Missing mock-return-shorthand',
    message: `The 'vitest/prefer-mock-return-shorthand' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-strict-equal',
    ruleId: 'vite-plus-config-vitest-strict-equal-missing',
    description: 'Missing prefer-strict-equal',
    message: `The 'vitest/prefer-strict-equal' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-to-be-truthy',
    ruleId: 'vite-plus-config-vitest-to-be-truthy-missing',
    description: 'Missing prefer-to-be-truthy',
    message: `The 'vitest/prefer-to-be-truthy' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-to-be-falsy',
    ruleId: 'vite-plus-config-vitest-to-be-falsy-missing',
    description: 'Missing prefer-to-be-falsy',
    message: `The 'vitest/prefer-to-be-falsy' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-to-be-object',
    ruleId: 'vite-plus-config-vitest-to-be-object-missing',
    description: 'Missing prefer-to-be-object',
    message: `The 'vitest/prefer-to-be-object' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vitest/prefer-todo',
    ruleId: 'vite-plus-config-vitest-todo-missing',
    description: 'Missing vitest/prefer-todo rule',
    message: `The 'vitest/prefer-todo' rule must be configured as 'error' in vite.config.ts.`
  },
  // 6. Vue 3 SFC & Reactivity Standards
  {
    oxlintRule: 'vue/no-expose-after-await',
    ruleId: 'vite-plus-config-vue-expose-after-await-allowed',
    description: 'Missing no-expose-after-await',
    message: `The 'vue/no-expose-after-await' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/return-in-computed-property',
    ruleId: 'vite-plus-config-vue-return-in-computed-missing',
    description: 'Missing return-in-computed',
    message: `The 'vue/return-in-computed-property' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-import-compiler-macros',
    ruleId: 'vite-plus-config-vue-no-import-macros-missing',
    description: 'Missing no-import-compiler-macros',
    message: `The 'vue/no-import-compiler-macros' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/valid-next-tick',
    ruleId: 'vite-plus-config-vue-valid-next-tick-missing',
    description: 'Missing vue/valid-next-tick',
    message: `The 'vue/valid-next-tick' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-deprecated-destroyed-lifecycle',
    ruleId: 'vite-plus-config-vue-no-deprecated-lifecycle-missing',
    description: 'Missing no-deprecated-lifecycle',
    message: `The 'vue/no-deprecated-destroyed-lifecycle' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/component-definition-name-casing',
    ruleId: 'vite-plus-config-vue-component-casing-missing',
    description: 'Missing component-definition-casing',
    message: `The 'vue/component-definition-name-casing' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/define-emits-declaration',
    ruleId: 'vite-plus-config-vue-define-emits-missing',
    description: 'Missing define-emits-declaration',
    message: `The 'vue/define-emits-declaration' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/define-props-declaration',
    ruleId: 'vite-plus-config-vue-define-props-missing',
    description: 'Missing define-props-declaration',
    message: `The 'vue/define-props-declaration' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/next-tick-style',
    ruleId: 'vite-plus-config-vue-next-tick-style-missing',
    description: 'Missing vue/next-tick-style',
    message: `The 'vue/next-tick-style' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/prop-name-casing',
    ruleId: 'vite-plus-config-vue-prop-name-casing-missing',
    description: 'Missing vue/prop-name-casing',
    message: `The 'vue/prop-name-casing' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/require-direct-export',
    ruleId: 'vite-plus-config-vue-require-direct-export-missing',
    description: 'Missing require-direct-export',
    message: `The 'vue/require-direct-export' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/require-typed-ref',
    ruleId: 'vite-plus-config-vue-require-typed-ref-missing',
    description: 'Missing vue/require-typed-ref',
    message: `The 'vue/require-typed-ref' rule must be configured as 'error' in vite.config.ts.`
  },
  // Java-Like Strictness & Enhanced Safety (Level B)
  {
    oxlintRule: 'typescript/explicit-member-accessibility',
    ruleId: 'vite-plus-config-explicit-member-accessibility-missing',
    description: 'Missing explicit accessibility',
    message: `The 'typescript/explicit-member-accessibility' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/explicit-function-return-type',
    ruleId: 'vite-plus-config-explicit-function-return-type-missing',
    description: 'Missing explicit return type',
    message: `The 'typescript/explicit-function-return-type' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-unused-vars',
    ruleId: 'vite-plus-config-no-unused-vars-missing',
    description: 'Missing calibrated no-unused-vars',
    message: `The 'no-unused-vars' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-required-prop-with-default',
    ruleId: 'vite-plus-config-vue-no-required-prop-with-default-missing',
    description: 'Missing no-required-prop-with-default',
    message: `The 'vue/no-required-prop-with-default' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'vue/no-deprecated-model-definition',
    ruleId: 'vite-plus-config-vue-no-deprecated-model-def-missing',
    description: 'Missing no-deprecated-model-definition',
    message: `The 'vue/no-deprecated-model-definition' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'no-useless-assignment',
    ruleId: 'vite-plus-config-no-useless-assignment-missing',
    description: 'Missing no-useless-assignment',
    message: `The 'no-useless-assignment' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/prefer-as-const',
    ruleId: 'vite-plus-config-ts-prefer-as-const-missing',
    description: 'Missing typescript/prefer-as-const',
    message: `The 'typescript/prefer-as-const' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-for-in-array',
    ruleId: 'vite-plus-config-ts-no-for-in-array-missing',
    description: 'Missing typescript/no-for-in-array',
    message: `The 'typescript/no-for-in-array' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-duplicate-enum-values',
    ruleId: 'vite-plus-config-ts-no-dup-enum-values-missing',
    description: 'Missing typescript/no-duplicate-enum-values',
    message: `The 'typescript/no-duplicate-enum-values' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-duplicate-type-constituents',
    ruleId: 'vite-plus-config-ts-no-dup-type-constituents-missing',
    description: 'Missing typescript/no-duplicate-type-constituents',
    message: `The 'typescript/no-duplicate-type-constituents' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-extra-non-null-assertion',
    ruleId: 'vite-plus-config-ts-no-extra-non-null-assertion-missing',
    description: 'Missing typescript/no-extra-non-null-assertion',
    message: `The 'typescript/no-extra-non-null-assertion' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-useless-empty-export',
    ruleId: 'vite-plus-config-ts-no-useless-empty-export-missing',
    description: 'Missing typescript/no-useless-empty-export',
    message: `The 'typescript/no-useless-empty-export' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'oxc/const-comparisons',
    ruleId: 'vite-plus-config-oxc-const-comparisons-missing',
    description: 'Missing oxc/const-comparisons',
    message: `The 'oxc/const-comparisons' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'oxc/missing-throw',
    ruleId: 'vite-plus-config-oxc-missing-throw-missing',
    description: 'Missing oxc/missing-throw',
    message: `The 'oxc/missing-throw' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'oxc/uninvoked-array-callback',
    ruleId: 'vite-plus-config-oxc-uninvoked-array-callback-missing',
    description: 'Missing oxc/uninvoked-array-callback',
    message: `The 'oxc/uninvoked-array-callback' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-new-array',
    ruleId: 'vite-plus-config-unicorn-no-new-array-missing',
    description: 'Missing unicorn/no-new-array',
    message: `The 'unicorn/no-new-array' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/prefer-set-size',
    ruleId: 'vite-plus-config-unicorn-prefer-set-size-missing',
    description: 'Missing unicorn/prefer-set-size',
    message: `The 'unicorn/prefer-set-size' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-wrapper-object-types',
    ruleId: 'vite-plus-config-ts-no-wrapper-object-types-missing',
    description: 'Missing typescript/no-wrapper-object-types',
    message: `The 'typescript/no-wrapper-object-types' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'typescript/no-unnecessary-type-assertion',
    ruleId: 'vite-plus-config-ts-no-unnecessary-type-assertion-missing',
    description: 'Missing typescript/no-unnecessary-type-assertion',
    message: `The 'typescript/no-unnecessary-type-assertion' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-instanceof-array',
    ruleId: 'vite-plus-config-unicorn-no-instanceof-array-missing',
    description: 'Missing unicorn/no-instanceof-array',
    message: `The 'unicorn/no-instanceof-array' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'unicorn/no-useless-fallback-in-spread',
    ruleId: 'vite-plus-config-unicorn-no-useless-fallback-in-spread-missing',
    description: 'Missing unicorn/no-useless-fallback-in-spread',
    message: `The 'unicorn/no-useless-fallback-in-spread' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'import/no-duplicates',
    ruleId: 'vite-plus-config-import-no-duplicates-missing',
    description: 'Missing import/no-duplicates',
    message: `The 'import/no-duplicates' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'jsx-a11y/aria-props',
    ruleId: 'vite-plus-config-jsx-a11y-aria-props-missing',
    description: 'Missing jsx-a11y/aria-props',
    message: `The 'jsx-a11y/aria-props' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'jsx-a11y/aria-unsupported-elements',
    ruleId: 'vite-plus-config-jsx-a11y-aria-unsupported-elements-missing',
    description: 'Missing jsx-a11y/aria-unsupported-elements',
    message: `The 'jsx-a11y/aria-unsupported-elements' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'jsx-a11y/no-aria-hidden-on-focusable',
    ruleId: 'vite-plus-config-jsx-a11y-no-aria-hidden-on-focusable-missing',
    description: 'Missing jsx-a11y/no-aria-hidden-on-focusable',
    message: `The 'jsx-a11y/no-aria-hidden-on-focusable' rule must be configured as 'error' in vite.config.ts.`
  },
  {
    oxlintRule: 'jsx-a11y/no-redundant-roles',
    ruleId: 'vite-plus-config-jsx-a11y-no-redundant-roles-missing',
    description: 'Missing jsx-a11y/no-redundant-roles',
    message: `The 'jsx-a11y/no-redundant-roles' rule must be configured as 'error' in vite.config.ts.`
  }
];

function getEffectiveRuleValue(summary: ParsedVitePlusConfigSummary, ruleName: string): unknown {
  const direct = summary.lintRules.get(ruleName);
  if (direct !== undefined) return direct;
  const canonical = toCanonicalLintRuleName(ruleName);
  const fromCanonical = summary.lintRules.get(canonical);
  if (fromCanonical !== undefined) return fromCanonical;
  if (ruleName.startsWith('typescript/')) {
    const legacyAlias = '@typescript-eslint/' + ruleName.slice('typescript/'.length);
    return summary.lintRules.get(legacyAlias);
  }
  return undefined;
}

function validateSpecialAntiCastrationRules(
  summary: ParsedVitePlusConfigSummary,
  fileName: string
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  const typeAssertionsVal = getEffectiveRuleValue(summary, 'typescript/consistent-type-assertions');
  if (
    !isRuleValueCompliant('typescript/consistent-type-assertions', typeAssertionsVal) &&
    !isRuleValueCompliant('@typescript-eslint/consistent-type-assertions', typeAssertionsVal)
  ) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-lint',
      ruleDescription: 'Vite+: Strict linter and Oxlint standards',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'typescript/consistent-type-assertions',
      message: `Configuring 'typescript/consistent-type-assertions' as 'error' with 'as' style and objectLiteralTypeAssertions: 'never' is required.`
    });
  }

  if (!isRuleValueCompliant('no-empty', summary.lintRules.get('no-empty'))) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-lint',
      ruleDescription: 'Vite+: Strict linter and Oxlint standards',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'no-empty',
      message: `The 'no-empty' rule must be configured as 'error' with allowEmptyCatch: false in vite.config.ts.`
    });
  }

  if (!isRuleValueCompliant('eqeqeq', summary.lintRules.get('eqeqeq'))) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-lint',
      ruleDescription: 'Vite+: Strict linter and Oxlint standards',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'eqeqeq',
      message: `The 'eqeqeq' rule must be configured as ['error', 'always'] in vite.config.ts.`
    });
  }

  return findings;
}

function validateAntiCastrationRules(
  summary: ParsedVitePlusConfigSummary,
  fileName: string
): AuditFinding[] {
  const findings = validateSpecialAntiCastrationRules(summary, fileName);

  for (const spec of ANTI_CASTRATION_SPECS) {
    const ruleVal = getEffectiveRuleValue(summary, spec.oxlintRule);
    if (!isRuleValueCompliant(spec.oxlintRule, ruleVal)) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-lint',
        ruleDescription: 'Strict linter and Oxlint standards',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: spec.oxlintRule,
        message: spec.message
      });
    }
  }

  return findings;
}

function validateRequiredSections(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig?: AuditConfig
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (!summary.hasSection('fmt')) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-fmt',
      ruleDescription: 'Vite+: Formatting standards with Oxfmt',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'fmt',
      message: `Missing 'fmt' section in vite.config.ts to govern native formatting with Oxfmt.`
    });
  } else if (summary.fmtConfig.sortImports !== true || summary.fmtConfig.sortPackageJson !== true) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-fmt',
      ruleDescription: 'Vite+: Formatting standards with Oxfmt',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'fmt',
      message: `The 'fmt' section in vite.config.ts must include sortImports: true and sortPackageJson: true for canonical formatting.`
    });
  }

  if (!summary.hasSection('staged')) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-core',
      ruleDescription: 'Vite+: Root structure and base Vite+ sections',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'staged',
      message: `Missing 'staged' section in vite.config.ts to enable native pre-commit git hooks.`
    });
  }

  if (!summary.hasSection('run')) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-core',
      ruleDescription: 'Vite+: Root structure and base Vite+ sections',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'run',
      message: `Missing 'run' section in vite.config.ts to enable native task caching (cache: true).`
    });
  }

  if (!summary.hasSection('test')) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-core',
      ruleDescription: 'Vite+: Root structure and base Vite+ sections',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'test',
      message: `Missing 'test' section in vite.config.ts to run tests with integrated Vitest.`
    });
  }

  const isLibrary = auditConfig?.packageDistribution?.enabled === true;
  if (isLibrary) {
    if (!summary.hasSection('pack')) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-pack',
        ruleDescription: 'Vite+: Packaging and distribution standards',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'pack',
        message: `Missing 'pack' section in vite.config.ts to govern native Vite+ packaging and validations.`
      });
    } else if (summary.packConfig.publint !== true || !summary.hasPackAttw) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-pack',
        ruleDescription: 'Vite+: Packaging and distribution standards',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'pack',
        message: `The 'pack' section in vite.config.ts must include publint: true and attw: { profile: 'esm-only' } for official distribution and type validation.`
      });
    }
  }

  return findings;
}

function validateLintOptionsAndPlugins(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig?: AuditConfig
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (!summary.lintJsPlugins.includes('@francogp/auditor/domain-type-plugin')) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-lint',
      ruleDescription: 'Vite+: Strict linter and Oxlint standards',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'domain-type-plugin',
      message: `Missing jsPlugins: ['@francogp/auditor/domain-type-plugin'] registration in the 'lint' section of vite.config.ts.`
    });
  }

  const expectedPlugins =
    auditConfig?.vitePlusConfig?.lint?.plugins ??
    DEFAULT_VITE_PLUS_AUDIT_CONFIG.lint?.plugins ??
    [];
  for (const plugin of expectedPlugins) {
    if (!summary.lintPlugins.includes(plugin)) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-lint',
        ruleDescription: 'Vite+: Strict linter and Oxlint standards',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: `lint.plugins.${plugin}`,
        message: `Missing plugin '${plugin}' registration in the 'lint.plugins' section of vite.config.ts. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
      });
    }
  }

  if (summary.hasSection('lint') && summary.lintOptions.typeAware === undefined) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-lint',
      ruleDescription: 'Vite+: Strict linter and Oxlint standards',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'lint.options',
      message: `Missing 'options' section configured with 'typeAware' and 'typeCheck' under 'lint' in vite.config.ts.`
    });
  }

  return findings;
}

function validateCustomLintRulesParity(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig: AuditConfig,
  hasGsap: boolean = false
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const canonicalLintRules = resolveCanonicalLintRules(hasGsap);
  const authorizedCustomRules = new Set<string>();
  for (const rawKey of Object.keys(auditConfig.vitePlusConfig?.extraLintRules ?? {})) {
    authorizedCustomRules.add(rawKey);
    authorizedCustomRules.add(toCanonicalLintRuleName(rawKey));
  }
  for (const rawKey of Object.keys(auditConfig.vitePlusConfig?.lint?.rules ?? {})) {
    authorizedCustomRules.add(rawKey);
    authorizedCustomRules.add(toCanonicalLintRuleName(rawKey));
  }

  for (const [ruleName] of summary.lintRules.entries()) {
    if (!(ruleName in canonicalLintRules) && !authorizedCustomRules.has(ruleName)) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-undeclared-config-entry',
        ruleDescription: 'Vite+: Undeclared entry in config',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: ruleName,
        message: `Undeclared linter rule '${ruleName}' in vite.config.ts. To legitimize this rule, declare it in .auditor/audit.config.ts under 'vitePlusConfig.lint.rules', or remove it from vite.config.ts.`
      });
    }
  }

  return findings;
}

function validateGsapDomLintRulesParity(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  hasGsap: boolean
): AuditFinding[] {
  if (!hasGsap) return [];
  const findings: AuditFinding[] = [];
  for (const ruleName of Object.keys(CANONICAL_GSAP_DOM_RULES)) {
    if (summary.lintRules.get(ruleName) !== 'error') {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-lint',
        ruleDescription: 'Strict linter and Oxlint standards',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: ruleName,
        message: `The GSAP DOM migration rule '${ruleName}' must be configured as 'error' in vite.config.ts because 'gsap' is declared in package.json. Run 'npm run auditor:fix' to synchronize.`
      });
    }
  }
  return findings;
}

function validateTestCoverageSyncParity(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig: AuditConfig,
  projectRoot?: string
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (summary.hasTestCoverageInclude) {
    const expectedInclude = buildExpectedCoverageIncludeGlobs(auditConfig);
    if (!areStringArraysEqual(summary.testCoverageInclude, expectedInclude)) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-ts',
        ruleDescription: 'Vite+: TypeScript and test synchronization',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'test.coverage.include',
        message: `test.coverage.include (${summary.testCoverageInclude.join(', ')}) does not match SSoT testCoverage configuration (${expectedInclude.join(', ')}). Run 'npm run auditor:fix' to synchronize vite.config.ts from .auditor/audit.config.ts.`
      });
    }
  }

  if (summary.testCoverageExclude && summary.testCoverageExclude.length > 0) {
    const effectiveGlobs = getEffectiveIgnoreGlobs(projectRoot ?? process.cwd());
    const allowedCoverageExcludes = buildAllowedCoverageExcludes(auditConfig, projectRoot);

    for (const pattern of summary.testCoverageExclude) {
      if (!isPatternContainedInGlobs(pattern, allowedCoverageExcludes, effectiveGlobs)) {
        findings.push({
          suiteId: 'validate_vite_plus_config',
          suiteName: 'Vite+ Unified Configuration Validator',
          ruleId: 'vite-plus-undeclared-config-entry',
          ruleDescription: 'Vite+: Undeclared entry in config',
          severity: 'error',
          file: fileName,
          line: 1,
          col: 1,
          context: 'test.coverage.exclude',
          message: `Unsynchronized exclusion pattern '${pattern}' detected in test.coverage.exclude of vite.config.ts. .auditor/audit.config.ts is the Single Source of Truth (SSoT). To legitimize this exclusion, declare it in .auditor/audit.config.ts under 'testCoverage.exclude' or 'paths.ignoreGlobs', or remove it from vite.config.ts.`
        });
      }
    }
  }

  return findings;
}

function validateSynchronizedLintAndFmt(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig: AuditConfig,
  projectRoot?: string
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  const lintIgnores = resolveAuditConfigIgnoreGlobs(auditConfig, 'lint', projectRoot);
  const missingLint = summary.hasSection('lint')
    ? lintIgnores.filter((g) => !summary.lintIgnorePatterns.includes(g))
    : lintIgnores;
  const extraLint = summary.hasSection('lint')
    ? summary.lintIgnorePatterns.filter((g) => !lintIgnores.includes(g))
    : [];

  const fmtIgnores = resolveAuditConfigIgnoreGlobs(auditConfig, 'fmt', projectRoot);
  const missingFmt = summary.hasSection('fmt')
    ? fmtIgnores.filter((g) => !summary.fmtIgnorePatterns.includes(g))
    : fmtIgnores;
  const extraFmt = summary.hasSection('fmt')
    ? summary.fmtIgnorePatterns.filter((g) => !fmtIgnores.includes(g))
    : [];

  if (missingFmt.length > 0) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-fmt',
      ruleDescription: 'Vite+: Formatting standards with Oxfmt',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'fmt.ignorePatterns',
      message: `Missing exclusion patterns in fmt of vite.config.ts: [${missingFmt.join(', ')}]. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
    });
  }

  if (extraFmt.length > 0) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-undeclared-config-entry',
      ruleDescription: 'Vite+: Undeclared entry in config',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'fmt.ignorePatterns',
      message: `Unsynchronized exclusion patterns detected in fmt of vite.config.ts: [${extraFmt.join(', ')}]. .auditor/audit.config.ts is the Single Source of Truth (SSoT). To legitimize these exclusions, declare them in .auditor/audit.config.ts under 'paths.ignoreGlobs' or 'oxfmt.ignoreGlobs', or remove them from vite.config.ts.`
    });
  }

  if (missingLint.length > 0) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-ts',
      ruleDescription: 'Vite+: TypeScript and test synchronization',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'lint.ignorePatterns',
      message: `Missing exclusion patterns required by audit.config.ts in lint of vite.config.ts: [${missingLint.join(', ')}]. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
    });
  }

  if (extraLint.length > 0) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-undeclared-config-entry',
      ruleDescription: 'Vite+: Undeclared entry in config',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'lint.ignorePatterns',
      message: `Unsynchronized exclusion patterns detected in lint of vite.config.ts: [${extraLint.join(', ')}]. .auditor/audit.config.ts is the Single Source of Truth (SSoT). To legitimize these exclusions, declare them in .auditor/audit.config.ts under 'paths.ignoreGlobs' or 'oxlint.ignoreGlobs', or remove them from vite.config.ts.`
    });
  }

  const hasGsap = projectRoot ? hasPackageDependency(projectRoot, 'gsap') : false;
  findings.push(...validateCustomLintRulesParity(summary, fileName, auditConfig, hasGsap));
  findings.push(...validateGsapDomLintRulesParity(summary, fileName, hasGsap));

  const authorizedPlugins = new Set<string>(
    auditConfig.vitePlusConfig?.lint?.plugins ?? DEFAULT_VITE_PLUS_AUDIT_CONFIG.lint?.plugins ?? []
  );
  for (const plugin of summary.lintPlugins) {
    if (!authorizedPlugins.has(plugin)) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-undeclared-config-entry',
        ruleDescription: 'Vite+: Undeclared entry in config',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: `lint.plugins.${plugin}`,
        message: `Undeclared linter plugin '${plugin}' in vite.config.ts. To legitimize this plugin, declare it in .auditor/audit.config.ts under 'vitePlusConfig.lint.plugins', or remove it from vite.config.ts.`
      });
    }
  }

  findings.push(...validateTestCoverageSyncParity(summary, fileName, auditConfig, projectRoot));
  findings.push(...validateLintOverridesParity(summary, fileName, auditConfig, hasGsap));

  return findings;
}

function validateLintOverridesParity(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig: AuditConfig,
  hasGsap: boolean = false
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const effectiveOverrides = resolveEffectiveLintOverrides(auditConfig, hasGsap);
  if (effectiveOverrides.length > 0) {
    if (!summary.lintOverrides || summary.lintOverrides.length === 0) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-ts',
        ruleDescription: 'Vite+: TypeScript and test synchronization',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'lint.overrides',
        message: `Missing 'lint.overrides' section in vite.config.ts required by audit.config.ts. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
      });
    } else {
      const customOverrides = auditConfig.vitePlusConfig?.lint?.overrides ?? [];
      for (const cov of customOverrides) {
        const canonicalCovFiles = [...cov.files].sort().join(',');
        const found = summary.lintOverrides.some((sov) => {
          const sovFiles = [...sov.files].sort().join(',');
          return sovFiles === canonicalCovFiles;
        });
        if (!found) {
          findings.push({
            suiteId: 'validate_vite_plus_config',
            suiteName: 'Vite+ Unified Configuration Validator',
            ruleId: 'vite-plus-config-ts',
            ruleDescription: 'Vite+: TypeScript and test synchronization',
            severity: 'error',
            file: fileName,
            line: 1,
            col: 1,
            context: 'lint.overrides',
            message: `Missing custom linter override for [${cov.files.join(', ')}] in 'lint.overrides' of vite.config.ts. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
          });
        }
      }
    }
  }

  if (summary.lintOverrides && summary.lintOverrides.length > 0) {
    for (const sov of summary.lintOverrides) {
      const sovFiles = [...sov.files].sort().join(',');
      const isAuthorized = effectiveOverrides.some((eov) => {
        const eovFiles = [...eov.files].sort().join(',');
        return eovFiles === sovFiles;
      });
      if (!isAuthorized) {
        findings.push({
          suiteId: 'validate_vite_plus_config',
          suiteName: 'Vite+ Unified Configuration Validator',
          ruleId: 'vite-plus-undeclared-config-entry',
          ruleDescription: 'Vite+: Undeclared entry in config',
          severity: 'error',
          file: fileName,
          line: 1,
          col: 1,
          context: 'lint.overrides',
          message: `Unsynchronized linter override for [${sov.files.join(', ')}] detected in 'lint.overrides' of vite.config.ts. .auditor/audit.config.ts is the Single Source of Truth (SSoT). To legitimize this override, declare it in .auditor/audit.config.ts under 'vitePlusConfig.lint.overrides', or remove it from vite.config.ts.`
        });
      }
    }
  }

  return findings;
}

function isRootMatch(expectedRoot: string, assignedRoot: string, baseDir: string): boolean {
  const cleanExpected = stripGlobSuffix(expectedRoot);
  const cleanAssigned = stripGlobSuffix(assignedRoot);
  return (
    isPathContained(cleanExpected, cleanAssigned, baseDir) ||
    isPathContained(cleanAssigned, cleanExpected, baseDir)
  );
}

function isRootCoveredByIncludePattern(
  expectedRoot: string,
  includePattern: string,
  baseDir: string
): boolean {
  const cleanExpected = stripGlobSuffix(expectedRoot);
  const cleanIncludeBase = stripGlobSuffix(includePattern);
  return isPathContained(cleanIncludeBase, cleanExpected, baseDir);
}

function validateConfiguredProjects(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  testRoots: readonly string[],
  configuredProjects: AuditVitePlusTestProjects,
  projectRoot?: string
): AuditFinding[] {
  const findings: AuditFinding[] = [];
  const baseDir = projectRoot ? path.resolve(projectRoot) : process.cwd();
  const allAssignedRoots = Object.values(configuredProjects).flat();
  const unassignedRoots = testRoots.filter(
    (r) => !allAssignedRoots.some((ar) => isRootMatch(r, ar, baseDir))
  );

  if (unassignedRoots.length > 0) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-ts',
      ruleDescription: 'Vite+: TypeScript and test synchronization',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'vitePlusConfig.test.projects',
      message: `Test roots declared in audit.config.ts paths.testRoots (${unassignedRoots.join(', ')}) are not assigned to any project in 'vitePlusConfig.test.projects'. Assign them to a project in audit.config.ts.`
    });
  }

  for (const [projName, projRoots] of Object.entries(configuredProjects)) {
    const projectSummary = summary.testProjects.find((p) => p.name === projName);
    if (!projectSummary) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-ts',
        ruleDescription: 'Vite+: TypeScript and test synchronization',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: `test.projects.${projName}`,
        message: `Vitest project '${projName}' declared in audit.config.ts is missing in 'test.projects' of ${fileName}. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
      });
      continue;
    }

    const missingInProject = projRoots.filter(
      (r) => !projectSummary.include.some((inc) => isRootCoveredByIncludePattern(r, inc, baseDir))
    );
    if (missingInProject.length > 0) {
      findings.push({
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-ts',
        ruleDescription: 'Vite+: TypeScript and test synchronization',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: `test.projects.${projName}.include`,
        message: `Test roots [${missingInProject.join(', ')}] assigned to project '${projName}' in audit.config.ts are not synchronized in 'test.projects' of ${fileName}. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
      });
    }
  }

  return findings;
}

function validateSynchronizedTest(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig: AuditConfig,
  projectRoot?: string
): AuditFinding[] {
  const findings: AuditFinding[] = [];

  if (summary.hasSection('test') && summary.hasTestProjects && summary.hasRootTestInclude) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-ts',
      ruleDescription: 'Vite+: TypeScript and test synchronization',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'test.include',
      message: `Root 'test.include' detected alongside 'test.projects' in ${fileName}. Root include causes runner cross-contamination across isolated test projects in Vitest. Run 'npm run auditor:fix' or 'auditor fix' to remove root include and isolate project suites.`
    });
  }

  const rawTestRoots = auditConfig.paths?.testRoots;
  const configuredProjects = auditConfig.vitePlusConfig?.test?.projects;
  const hasConfiguredProjects = Boolean(
    configuredProjects && Object.keys(configuredProjects).length > 0
  );

  if (rawTestRoots && rawTestRoots.length > 0 && summary.hasSection('test')) {
    const testRoots = resolveVitestRoots(auditConfig);

    if (hasConfiguredProjects && configuredProjects) {
      findings.push(
        ...validateConfiguredProjects(summary, fileName, testRoots, configuredProjects, projectRoot)
      );
    } else {
      const missingRoots = testRoots.filter(
        (r) => !summary.testInclude.some((inc) => inc.startsWith(`${r}/`) || inc === r)
      );
      if (missingRoots.length > 0) {
        findings.push({
          suiteId: 'validate_vite_plus_config',
          suiteName: 'Vite+ Unified Configuration Validator',
          ruleId: 'vite-plus-config-ts',
          ruleDescription: 'Vite+: TypeScript and test synchronization',
          severity: 'error',
          file: fileName,
          line: 1,
          col: 1,
          context: summary.hasTestProjects ? 'test.projects' : 'test.include',
          message: `Test roots declared in audit.config.ts (${missingRoots.join(', ')}) are not synchronized in ${
            summary.hasTestProjects ? "'test.projects'" : "'test.include'"
          } of ${fileName}. Run 'npm run auditor:fix' or 'auditor fix' to synchronize automatically.`
        });
      }
    }
  }

  return findings;
}

function validateSynchronizedConfig(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  auditConfig: AuditConfig,
  projectRoot?: string
): AuditFinding[] {
  return [
    ...validateSynchronizedLintAndFmt(summary, fileName, auditConfig, projectRoot),
    ...validateSynchronizedTest(summary, fileName, auditConfig, projectRoot)
  ];
}

function validateModularPluginsDelegation(
  sf: ts.SourceFile,
  fileName: string,
  projectRoot: string
): AuditFinding[] {
  const vitePluginsPath = path.resolve(projectRoot, 'vite.plugins.ts');
  const pluginsFileExists = fs.existsSync(vitePluginsPath);
  const isVue = isVueProject(projectRoot);

  if (!pluginsFileExists && !isVue) {
    return [];
  }

  const rootObj = findConfigRootObject(sf);
  const hasImport = hasVitePluginsImportDeclaration(sf);
  const hasPluginsProp =
    rootObj?.properties.some(
      (p) =>
        (ts.isPropertyAssignment(p) && getPropertyKeyName(p.name, sf) === 'plugins') ||
        (ts.isShorthandPropertyAssignment(p) && p.name.text === 'plugins')
    ) ?? false;

  if (!pluginsFileExists && isVue) {
    return [
      {
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-inline-plugins-detected',
        ruleDescription: 'Vite+: Modular plugins standard',
        severity: 'warning',
        file: fileName,
        line: 1,
        col: 1,
        context: 'plugins',
        message:
          "Vue application detected but modular plugins file 'vite.plugins.ts' is missing. Vite plugins must be declared in 'vite.plugins.ts' (imported by vite.config.ts). Run 'npm run auditor:fix' or 'auditor fix' to scaffold and wire automatically."
      }
    ];
  }

  if (pluginsFileExists && (!hasImport || !hasPluginsProp)) {
    return [
      {
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-inline-plugins-detected',
        ruleDescription: 'Vite+: Modular plugins standard',
        severity: 'warning',
        file: fileName,
        line: 1,
        col: 1,
        context: 'plugins',
        message:
          "Modular Vite plugins file 'vite.plugins.ts' exists but is not delegated in vite.config.ts. vite.config.ts must import { plugins } from './vite.plugins.ts' and include 'plugins' in defineConfig. Run 'npm run auditor:fix' or 'auditor fix' to wire automatically."
      }
    ];
  }

  return [];
}

const NON_FIXABLE_CORE_CONTEXTS = new Set(['build.target-non-literal', 'pack.target']);

function formatTargetValue(target: string | readonly string[] | null): string {
  return Array.isArray(target) ? `[${target.join(', ')}]` : `'${String(target)}'`;
}

function buildDeprecatedCssDevSourcemapFinding(
  sf: ts.SourceFile,
  fileName: string
): AuditFinding | null {
  const deprecatedCssSourcemap = detectDeprecatedCssDevSourcemap(sf);
  if (!deprecatedCssSourcemap) return null;
  return {
    suiteId: 'validate_vite_plus_config',
    suiteName: 'Vite+ Unified Configuration Validator',
    ruleId: 'vite-plus-config-core',
    ruleDescription: 'Vite+: Root structure and core Vite+ sections',
    severity: 'error',
    file: fileName,
    line: deprecatedCssSourcemap.line,
    col: 1,
    context: 'css.devSourcemap',
    message: `Deprecated Vite 8 option 'css.devSourcemap' detected in ${fileName}. Migrate to 'dev.sourcemap.css' via 'npm run auditor:fix'.`
  };
}

function buildBuildTargetFindings(
  summary: ParsedVitePlusConfigSummary,
  fileName: string,
  requireExplicitBuildTarget: boolean
): AuditFinding[] {
  if (!requireExplicitBuildTarget) {
    return [];
  }
  if (summary.buildTargetKind === 'missing') {
    return [
      {
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-core',
        ruleDescription: 'Vite+: Root structure and core Vite+ sections',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'build.target',
        message: `Missing explicit 'build.target' in ${fileName}. Declare build.target >= '${CANONICAL_ES_TARGET}' ('esnext' preview and targets below ${CANONICAL_ES_TARGET} are prohibited).`
      }
    ];
  }
  if (summary.buildTargetKind === 'non-literal') {
    return [
      {
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-core',
        ruleDescription: 'Vite+: Root structure and core Vite+ sections',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'build.target-non-literal',
        message: `Dynamic/non-literal 'build.target' detected in ${fileName}. Use a static literal target >= '${CANONICAL_ES_TARGET}' (cannot be auto-fixed safely).`
      }
    ];
  }
  if (!isBuildTargetCompliant(summary.buildTarget)) {
    return [
      {
        suiteId: 'validate_vite_plus_config',
        suiteName: 'Vite+ Unified Configuration Validator',
        ruleId: 'vite-plus-config-core',
        ruleDescription: 'Vite+: Root structure and core Vite+ sections',
        severity: 'error',
        file: fileName,
        line: 1,
        col: 1,
        context: 'build.target',
        message: `Non-compliant 'build.target' (${formatTargetValue(summary.buildTarget)}) in ${fileName}. Must be stable >= '${CANONICAL_ES_TARGET}' ('esnext' preview and targets below ${CANONICAL_ES_TARGET}/node${CANONICAL_NODE_TARGET_MAJOR} are prohibited).`
      }
    ];
  }
  return [];
}

export function auditAuxiliaryViteConfigContent(content: string, fileName: string): AuditFinding[] {
  const summary = extractParsedConfigSummary(content, fileName);
  const findings: AuditFinding[] = [...buildBuildTargetFindings(summary, fileName, true)];

  const sf = parseTsSourceFile(content, fileName);
  const cssFinding = buildDeprecatedCssDevSourcemapFinding(sf, fileName);
  if (cssFinding) findings.push(cssFinding);

  return findings;
}

/**
 * Validates that a vite.config.ts file enforces strict /domain-type-first rules and sections
 * using the TypeScript Compiler AST.
 */
export function auditVitePlusConfigContent(
  content: string,
  fileName: string,
  auditConfig?: AuditConfig,
  projectRoot?: string
): AuditFinding[] {
  const summary = extractParsedConfigSummary(content, fileName);
  const isPackOnly = summary.hasSection('pack') && !summary.hasBuildSection;
  const findings: AuditFinding[] = [
    ...validateAntiCastrationRules(summary, fileName),
    ...validateRequiredSections(summary, fileName, auditConfig),
    ...validateLintOptionsAndPlugins(summary, fileName, auditConfig),
    ...buildBuildTargetFindings(summary, fileName, !isPackOnly)
  ];

  if (isPackOnly && summary.packTarget !== null && !isPackTargetCompliant(summary.packTarget)) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-config-core',
      ruleDescription: 'Vite+: Root structure and core Vite+ sections',
      severity: 'error',
      file: fileName,
      line: 1,
      col: 1,
      context: 'pack.target',
      message: `Non-compliant 'pack.target' (${formatTargetValue(summary.packTarget)}) in ${fileName}. Must be stable >= 'node${CANONICAL_NODE_TARGET_MAJOR}' or >= '${CANONICAL_ES_TARGET}' ('esnext' preview is prohibited).`
    });
  }

  const sf = parseTsSourceFile(content, fileName);
  const inlinePlugins = detectInlineVitePlugins(sf);
  if (inlinePlugins.hasInlinePlugins) {
    findings.push({
      suiteId: 'validate_vite_plus_config',
      suiteName: 'Vite+ Unified Configuration Validator',
      ruleId: 'vite-plus-inline-plugins-detected',
      ruleDescription: 'Vite+: Modular plugins standard',
      severity: 'warning',
      file: fileName,
      line: 1,
      col: 1,
      context: 'plugins',
      message:
        "Inline Vite plugins detected in vite.config.ts. To prevent TypeScript type recursion (TS2321) and enable granular plugin maintenance, Vite plugins must be declared in 'vite.plugins.ts' (imported by vite.config.ts). Run 'npm run auditor:fix' or 'auditor fix' to migrate automatically."
    });
  } else if (projectRoot) {
    findings.push(...validateModularPluginsDelegation(sf, fileName, projectRoot));
  }

  const cssFinding = buildDeprecatedCssDevSourcemapFinding(sf, fileName);
  if (cssFinding) findings.push(cssFinding);

  if (auditConfig) {
    findings.push(...validateSynchronizedConfig(summary, fileName, auditConfig, projectRoot));
  }

  return findings;
}

export const VITE_PLUS_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<VitePlusConfigRuleId> = {
  id: 'vite-plus-config',
  file: 'vite.config.ts',
  candidateFiles: ['vite.config.ts'],
  description: 'Unified Vite+ configuration (vite.config.ts)',
  ruleId: 'vite-plus-config-core',
  generateDefaultContent: (ctx) =>
    syncViteConfigWithAuditConfig(ctx.projectRoot, getAuditConfig(ctx.projectRoot)).content
};

const RULE_DESCRIPTIONS: Readonly<Record<VitePlusConfigRuleId, string>> = {
  'vite-plus-config-core': 'Root structure and core Vite+ sections',
  'vite-plus-config-lint': 'Strict linter and Oxlint standards',
  'vite-plus-config-fmt': 'Oxfmt code formatting standards',
  'vite-plus-config-pack': 'Packaging and distribution standards',
  'vite-plus-config-ts': 'TypeScript and test sync standards',
  'vite-plus-undeclared-config-entry': 'Undeclared entry in config',
  'vite-plus-inline-plugins-detected': 'Modular plugins standard'
};

const RULE_REMEDIATIONS: Readonly<Record<VitePlusConfigRuleId, string>> = {
  'vite-plus-config-core':
    'Root Cause:\n' +
    'The vite.config.ts file does not exist in project root, misses core Vite+ blocks (such as test or staged), misses or uses non-compliant build.target / pack.target (< es2025 / esnext preview), coexists with obsolete legacy configs (.eslintrc.*, vitest.config.*, .prettierrc.*) breaking unified toolchains, or contains homebrew static precompress plugins or obsolete 3rd party plugins (vite-plugin-compression).\n\n' +
    'Diagnosis:\n' +
    'Check if isolated legacy configs exist, homebrew compression plugins exist under scripts/, or the "test" / "staged" section is absent in vite.config.ts.\n\n' +
    'Canonical Solution:\n' +
    '1. Run "npm run auditor:fix" or "auditor fix". The auditor generates canonical configuration, purges redundant legacy files, and migrates compression to official "vitePrecompressPlugin" from @francogp/auditor.\n' +
    '2. Ensure build and test commands invoke the "vp" binary ("vp test", "vp build", "vp dev").',
  'vite-plus-config-lint':
    'Root Cause:\n' +
    'The "lint" section in vite.config.ts violates the mandatory Anti-Castration Mandate baseline, has disabled rules ("off" or null), or lacks required domain plugins.\n' +
    'Under strict architecture governance, strict TypeScript, immutability, and control-flow rules cannot be degraded to hide code defects.\n\n' +
    'Diagnosis:\n' +
    'The violation message specifies which Oxlint rule (typescript/*, unicorn/*, vue/*, etc.) is missing or downgraded below "error". ESLint is NOT used; all linting is 100% Vite+ / Oxlint.\n\n' +
    'Canonical Solution:\n' +
    '1. Run "npm run auditor:fix" or "auditor fix". The auditor injects and re-synchronizes the full canonical rule catalog in vite.config.ts.\n' +
    '2. Fix genuine code defects flagged by the linter in source code.',
  'vite-plus-config-fmt':
    'Root Cause:\n' +
    'The "fmt" section is missing from vite.config.ts or does not declare mandatory "sortImports: true" and "sortPackageJson: true".\n' +
    'Oxfmt requires deterministic sorting of imports and package.json keys to eliminate git diff merge conflicts.\n\n' +
    'Diagnosis:\n' +
    'Inspect the "fmt" object in vite.config.ts.\n\n' +
    'Canonical Solution:\n' +
    '1. Run "npm run auditor:fix" to repair configuration automatically.\n' +
    '2. Or add to vite.config.ts:\n' +
    '   fmt: { sortImports: true, sortPackageJson: true }',
  'vite-plus-config-pack':
    'Root Cause:\n' +
    'The package is configured as a public library or shareable package but lacks the "pack" section in vite.config.ts with publint and Are The Types Wrong (attw) validators.\n' +
    'Without this verification, packages may publish broken exports or .d.ts types incompatible with ESM/CJS.\n\n' +
    'Diagnosis:\n' +
    'Check if the package defines exports or binaries and lacks the pack block in vite.config.ts.\n\n' +
    'Canonical Solution:\n' +
    '1. Run "npm run auditor:fix" to inject canonical pack section.\n' +
    '2. Configure: pack: { publint: true, attw: { profile: "esm-only" } }.',
  'vite-plus-config-ts':
    'Root Cause:\n' +
    'Discrepancy detected between paths governed in .auditor/audit.config.ts (paths.testRoots, paths.ignoreGlobs, vitePlusConfig.test.projects) and "test.include" / "test.projects" / "ignorePatterns" in vite.config.ts, or root "test.include" detected alongside "test.projects" causing runner cross-contamination.\n' +
    'audit.config.ts acts as the Single Source of Truth (SSoT) and must be faithfully reflected in test runners and linters.\n\n' +
    'Diagnosis:\n' +
    '1. Check if new test directories were added to audit.config.ts without synchronizing vite.config.ts.\n' +
    '2. Check if a project uses Vitest Workspace projects ("projects: [...]") while retaining a root "test.include", which contaminates isolated runners.\n\n' +
    'Canonical Solution:\n' +
    '1. Run "npm run auditor:fix" or "auditor fix". The auditor automatically synchronizes test projects, purges root includes in multi-project configs, and aligns ignore patterns.\n' +
    '2. If using multiple test runners (e.g. unit and node), declare "vitePlusConfig.test.projects" in .auditor/audit.config.ts.',
  'vite-plus-undeclared-config-entry':
    '📖 REMEDIATION GUIDE: vite-plus-undeclared-config-entry\n' +
    '1. Root Cause: vite.config.ts contains ignore patterns, coverage exclusions, or custom linter rules that are not authorized in .auditor/audit.config.ts (SSoT violation).\n' +
    '2. Diagnosis: Inspect the diagnostic message to identify the undeclared pattern, exclusion, or rule in vite.config.ts.\n' +
    '3. Canonical Solution: If the exemption is genuine, declare it in .auditor/audit.config.ts under `paths.ignoreGlobs`, `testCoverage.excludeGlobs`, or `vitePlusConfig.lint.rules`. Otherwise, remove it from vite.config.ts.\n' +
    '4. Example / Auto-fix command:\n' +
    "   Declare in .auditor/audit.config.ts: paths: { ignoreGlobs: ['path/**'] }",
  'vite-plus-inline-plugins-detected':
    '📖 REMEDIATION GUIDE: vite-plus-inline-plugins-detected\n' +
    '1. Root Cause: Inline Vite plugins defined inside defineConfig trigger TypeScript generic recursion (TS2321) and obstruct granular plugin maintenance.\n' +
    '2. Diagnosis: Inspect vite.config.ts for inline plugins: [...] declarations or local plugin definitions inside vite.config.ts.\n' +
    '3. Canonical Solution: Declare plugins in "vite.plugins.ts" and import them into vite.config.ts. vite.plugins.ts is developer-owned and editable without satellite hook denials.\n' +
    '4. Example / Auto-fix command:\n' +
    '   Run "npm run auditor:fix" to automatically migrate inline plugins into vite.plugins.ts.'
};

export class ValidateVitePlusConfigAuditor extends BaseAuditor<VitePlusConfigRuleId> {
  public constructor(options: VitePlusConfigAuditOptions = {}) {
    const effectiveRoot = options.projectRoot ?? process.cwd();
    const configRequirement: AuditorConfigFileRequirement<VitePlusConfigRuleId> = options.configFile
      ? {
          ...VITE_PLUS_CONFIG_REQUIREMENT,
          file: options.configFile,
          candidateFiles: [options.configFile],
          generateDefaultContent: () =>
            buildCanonicalVitePlusConfig(getAuditConfig(effectiveRoot), effectiveRoot)
        }
      : VITE_PLUS_CONFIG_REQUIREMENT;

    const syncFixer: AnyRuleFixerFn = (ctx) => {
      syncViteConfigWithAuditConfig(ctx.projectRoot);
      repairVitePlusProject(ctx.projectRoot);
    };

    const ruleFixers: Partial<Record<VitePlusConfigRuleId, AnyRuleFixerFn>> = {};
    for (const ruleId of VITE_PLUS_CONFIG_RULES) {
      ruleFixers[ruleId] = syncFixer;
    }

    super({
      ruleFixers,
      fixableRuleIds: [...VITE_PLUS_CONFIG_RULES],
      usesThirdPartyTool: false,
      requiredPermissions: ['--allow-child-process'],
      ruleCapabilities: createRuleCapabilities(VITE_PLUS_CONFIG_RULES, {
        speed: 'light',
        phase: 'setup',
        md: false,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      configFiles: [configRequirement],
      cachePaths: ['dist', 'dev-dist'],
      id: 'validate_vite_plus_config',
      name: 'Vite+ Unified Configuration Validator',
      description: 'Validates Vite+ configuration and domain rules',
      family: 'architecture',
      packageName: 'Vite+',
      configKey: 'vitePlusConfig.enabled',
      defaultConfig: DEFAULT_VITE_PLUS_AUDIT_CONFIG,
      criticalConfig: {},
      icon: '⚡',
      ruleIds: VITE_PLUS_CONFIG_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(VITE_PLUS_CONFIG_RULES, 'setup'),
      ruleDescriptions: RULE_DESCRIPTIONS,
      ruleRemediations: RULE_REMEDIATIONS,
      coverage: {
        include: [
          'vite.config.ts',
          ...AUXILIARY_VITE_CONFIG_EXTENSIONS.map((ext) => `vite.*.config.${ext}`)
        ]
      },
      projectRoot: effectiveRoot
    });
  }

  public override async runAudit(): Promise<void> {
    if (this.isSuiteGatingDisabled('Vite+ config validation disabled in config')) {
      return;
    }

    if (this.isFixActive()) {
      repairVitePlusProject(this.projectRoot);
    }

    const resolvedPath = path.resolve(this.projectRoot, 'vite.config.ts');
    const exists = fs.existsSync(resolvedPath);
    const relFileName = toPosixRelative(this.projectRoot, resolvedPath);

    let content = '';
    let findings: AuditFinding[] = [];

    if (this.isFixActive() && exists) {
      syncViteConfigWithAuditConfig(this.projectRoot);
    }

    if (exists) {
      this.recordScanned(relFileName);
      content = fs.readFileSync(resolvedPath, 'utf-8');
      const config = getAuditConfig(this.projectRoot);
      findings = auditVitePlusConfigContent(content, relFileName, config, this.projectRoot);
    }

    // Rule 1: vite-plus-config-core
    this.runSubAuditorSync('vite-plus-config-core', () => {
      // Legacy files check
      for (const legacy of LEGACY_CONFIG_FILES) {
        const fullPath = path.resolve(this.projectRoot, legacy);
        if (fs.existsSync(fullPath)) {
          if (this.isFixActive()) {
            cleanLegacyConfigFiles(this.projectRoot);
            break;
          } else {
            this.addViolation({
              ruleId: 'vite-plus-config-core',
              severity: 'error',
              file: legacy,
              line: 1,
              context: legacy,
              message: `File '${legacy}' is an obsolete configuration file. All configuration must live in vite.config.ts and synchronize from .auditor/audit.config.ts.`,
              fixable: true
            });
          }
        }
      }

      // Check homebrew compression files
      const homebrewFiles = findHomebrewCompressionFiles(this.projectRoot);
      for (const homebrewFile of homebrewFiles) {
        if (this.isFixActive()) {
          cleanHomebrewCompressionFiles(this.projectRoot);
          break;
        } else {
          this.addViolation({
            ruleId: 'vite-plus-config-core',
            severity: 'error',
            file: homebrewFile,
            line: 1,
            context: 'homebrew-compression',
            message: `File '${homebrewFile}' is a non-standard homebrew compression plugin. All compression must be resolved via official 'vitePrecompressPlugin' from '@francogp/auditor'. Run 'npm run auditor:fix' or 'auditor fix' to migrate automatically.`,
            fixable: true
          });
        }
      }

      // Check homebrew compression imports in vite.config.ts
      if (exists) {
        const homebrewImports = detectHomebrewCompressionImports(content);
        for (const imp of homebrewImports) {
          if (this.isFixActive()) {
            const { content: migratedContent, modified } =
              migrateHomebrewCompressionInViteConfig(content);
            if (modified) {
              fs.writeFileSync(resolvedPath, migratedContent, 'utf-8');
              content = migratedContent;
            }
            cleanHomebrewCompressionFiles(this.projectRoot);
            break;
          } else {
            this.addViolation({
              ruleId: 'vite-plus-config-core',
              severity: 'error',
              file: relFileName,
              line: 1,
              context: 'homebrew-compression',
              message: `Non-standard compression plugin import '${imp}' detected in vite.config.ts. Use official 'vitePrecompressPlugin' from '@francogp/auditor'. Run 'npm run auditor:fix' or 'auditor fix' to migrate automatically.`,
              fixable: true
            });
          }
        }
      }

      // Auxiliary vite.*.config.* files (must run even if root vite.config.ts is absent)
      this.auditAuxiliaryViteConfigFiles();

      // Check vite.config.ts exists
      if (!exists) {
        this.addViolation({
          ruleId: 'vite-plus-config-core',
          severity: 'error',
          file: 'vite.config.ts',
          line: 1,
          context: 'vite.config.ts',
          message: `Missing unified configuration file 'vite.config.ts'. Run 'npm run auditor:fix' or 'auditor fix' to generate it automatically.`,
          fixable: true
        });
        return;
      }

      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-config-core')) {
        this.emitCoreFinding(f, relFileName);
      }
    });

    // If config file doesn't exist, remaining rules are not applicable
    if (!exists) {
      const remaining: readonly VitePlusConfigRuleId[] = [
        'vite-plus-config-lint',
        'vite-plus-config-fmt',
        'vite-plus-config-pack',
        'vite-plus-config-ts'
      ];
      for (const ruleId of remaining) {
        this.runSubAuditorSync(ruleId, () => {
          this.markRuleNotApplicable(ruleId, 'Missing vite.config.ts file');
        });
      }
      return;
    }

    // Rule 2: vite-plus-config-lint
    this.runSubAuditorSync('vite-plus-config-lint', () => {
      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-config-lint')) {
        this.addViolation({
          ruleId: 'vite-plus-config-lint',
          severity: 'error',
          file: relFileName,
          line: f.line ?? 1,
          context: f.context ?? 'vite-plus-config-lint',
          message: f.message,
          fixable: true
        });
      }
    });

    // Rule 3: vite-plus-config-fmt
    this.runSubAuditorSync('vite-plus-config-fmt', () => {
      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-config-fmt')) {
        this.addViolation({
          ruleId: 'vite-plus-config-fmt',
          severity: 'error',
          file: relFileName,
          line: f.line ?? 1,
          context: f.context ?? 'vite-plus-config-fmt',
          message: f.message,
          fixable: true
        });
      }
    });

    // Rule 4: vite-plus-config-pack
    this.runSubAuditorSync('vite-plus-config-pack', () => {
      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-config-pack')) {
        this.addViolation({
          ruleId: 'vite-plus-config-pack',
          severity: 'error',
          file: relFileName,
          line: f.line ?? 1,
          context: f.context ?? 'vite-plus-config-pack',
          message: f.message,
          fixable: true
        });
      }
    });

    // Rule 5: vite-plus-config-ts
    this.runSubAuditorSync('vite-plus-config-ts', () => {
      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-config-ts')) {
        this.addViolation({
          ruleId: 'vite-plus-config-ts',
          severity: 'error',
          file: relFileName,
          line: f.line ?? 1,
          context: f.context ?? 'vite-plus-config-ts',
          message: f.message,
          fixable: true
        });
      }
    });

    // Rule 6: vite-plus-undeclared-config-entry
    this.runSubAuditorSync('vite-plus-undeclared-config-entry', () => {
      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-undeclared-config-entry')) {
        this.addViolation({
          ruleId: 'vite-plus-undeclared-config-entry',
          severity: 'error',
          file: relFileName,
          line: f.line ?? 1,
          context: f.context ?? 'vite-plus-undeclared-config-entry',
          message: f.message,
          fixable: true
        });
      }
    });

    // Rule 7: vite-plus-inline-plugins-detected
    this.runSubAuditorSync('vite-plus-inline-plugins-detected', () => {
      for (const f of findings.filter((x) => x.ruleId === 'vite-plus-inline-plugins-detected')) {
        this.addViolation({
          ruleId: 'vite-plus-inline-plugins-detected',
          severity: 'warning',
          file: relFileName,
          line: f.line ?? 1,
          context: f.context ?? 'plugins',
          message: f.message,
          fixable: true
        });
      }
    });

    this.context.setMetric('Vite+ Config Checked', relFileName);
    const totalViolations = Array.from(this.countsByRule.values()).reduce((a, b) => a + b, 0);
    this.context.setMetric('Vite+ Config Violations', totalViolations);
  }
  private emitCoreFinding(f: AuditFinding, fallbackFile: string): void {
    const context = f.context ?? 'vite-plus-config-core';
    this.addViolation({
      ruleId: 'vite-plus-config-core',
      severity: 'error',
      file: f.file ?? fallbackFile,
      line: f.line ?? 1,
      context,
      message: f.message,
      fixable: !NON_FIXABLE_CORE_CONTEXTS.has(context)
    });
  }

  private auditAuxiliaryViteConfigFiles(): void {
    for (const auxFile of discoverAuxiliaryViteConfigFiles(this.projectRoot)) {
      const auxPath = path.resolve(this.projectRoot, auxFile);
      this.recordScanned(auxFile);
      const auxContent = fs.readFileSync(auxPath, 'utf-8');
      for (const f of auditAuxiliaryViteConfigContent(auxContent, auxFile)) {
        this.emitCoreFinding(f, auxFile);
      }
    }
  }
}

await BaseAuditor.runCliIfMain(import.meta.url, new ValidateVitePlusConfigAuditor());
