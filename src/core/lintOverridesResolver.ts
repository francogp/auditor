/**
 * src/core/lintOverridesResolver.ts
 *
 * Lightweight SSoT lint override resolution and per-file rule evaluation.
 * Decouples refactoring engines from the heavy vite.config.ts AST transformer.
 */

import type { AuditConfig } from './auditConfig.ts';
import {
  CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES,
  CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES,
  CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES,
  CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES,
  CANONICAL_DYNAMIC_TOOLING_OVERRIDE_RULES
} from './auditConfigDefaults.ts';
import { isPathExempt } from './reportUtils.ts';
import { normalizePosixPath, stripGlobSuffix } from './safePath.ts';

export interface EffectiveLintOverride {
  readonly files: readonly string[];
  readonly rules?: Readonly<Record<string, unknown>>;
}

export function toCanonicalLintRuleName(ruleName: string): string {
  if (ruleName === '@typescript-eslint/no-unused-vars') {
    return 'no-unused-vars';
  }
  if (ruleName.startsWith('@typescript-eslint/')) {
    return `typescript/${ruleName.slice('@typescript-eslint/'.length)}`;
  }
  return ruleName;
}

function candidateRootsToExemptGlobs(roots: readonly string[]): readonly string[] {
  const globs: string[] = [];
  for (const root of roots) {
    const cleanRoot = stripGlobSuffix(normalizePosixPath(root));
    if (cleanRoot && cleanRoot !== '.') {
      globs.push(`**/${cleanRoot}/**`);
    }
  }
  return Array.from(new Set(globs));
}

export function resolveDynamicTestExemptGlobs(auditConfig: AuditConfig): readonly string[] {
  const paths = auditConfig.paths;
  if (!paths) return [];

  return candidateRootsToExemptGlobs([
    ...(paths.testRoots ?? []),
    ...(paths.e2eRoots ?? []),
    ...(paths.integrationRoots ?? [])
  ]);
}

function resolveDynamicScriptExemptGlobs(auditConfig: AuditConfig): readonly string[] {
  const paths = auditConfig.paths;
  if (!paths) return [];

  return candidateRootsToExemptGlobs([...(paths.scriptsRoots ?? []), ...(paths.cliRoots ?? [])]);
}

function resolveDynamicDemoExemptGlobs(auditConfig: AuditConfig): readonly string[] {
  const paths = auditConfig.paths;
  if (!paths) return [];

  return candidateRootsToExemptGlobs([...(paths.demoRoots ?? [])]);
}

function mergeDynamicOverride(
  effective: { files: readonly string[]; rules?: Readonly<Record<string, unknown>> }[],
  globs: readonly string[],
  canonicalRules: Readonly<Record<string, unknown>>,
  discriminatorRule: string
): void {
  if (globs.length === 0) return;

  const existingIndex = effective.findIndex((ov) =>
    Boolean(
      ov.rules &&
      discriminatorRule in ov.rules &&
      (discriminatorRule === 'vitest/prefer-to-be-truthy' ||
        ov.files.some((f) => globs.includes(f)))
    )
  );

  const existing = existingIndex >= 0 ? effective[existingIndex] : undefined;
  if (existing) {
    effective[existingIndex] = {
      ...existing,
      files: Array.from(new Set([...existing.files, ...globs])),
      rules: {
        ...canonicalRules,
        ...existing.rules
      }
    };
  } else {
    effective.push({
      files: globs,
      rules: { ...canonicalRules }
    });
  }
}

export function resolveEffectiveLintOverrides(
  auditConfig: AuditConfig,
  hasGsap: boolean = false
): readonly EffectiveLintOverride[] {
  const rawOverrides = auditConfig.vitePlusConfig?.lint?.overrides ?? [];
  const effective: { files: readonly string[]; rules?: Readonly<Record<string, unknown>> }[] =
    rawOverrides.map((ov) => {
      if (!ov.rules) return { files: ov.files };
      const canonicalRules: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(ov.rules)) {
        canonicalRules[toCanonicalLintRuleName(k)] = v;
      }
      return { files: ov.files, rules: canonicalRules };
    });

  const testOverrideRules = hasGsap
    ? { ...CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES, ...CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES }
    : CANONICAL_DYNAMIC_TEST_OVERRIDE_RULES;

  mergeDynamicOverride(
    effective,
    resolveDynamicTestExemptGlobs(auditConfig),
    testOverrideRules,
    'vitest/prefer-to-be-truthy'
  );

  mergeDynamicOverride(
    effective,
    resolveDynamicScriptExemptGlobs(auditConfig),
    CANONICAL_DYNAMIC_SCRIPT_OVERRIDE_RULES,
    'no-console'
  );

  const demoOverrideRules = hasGsap
    ? { ...CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES, ...CANONICAL_DYNAMIC_GSAP_DOM_OFF_RULES }
    : CANONICAL_DYNAMIC_DEMO_OVERRIDE_RULES;

  mergeDynamicOverride(
    effective,
    resolveDynamicDemoExemptGlobs(auditConfig),
    demoOverrideRules,
    'no-console'
  );

  const toolingFiles = auditConfig.paths?.toolingFiles ?? [];
  if (toolingFiles.length > 0) {
    mergeDynamicOverride(
      effective,
      toolingFiles,
      CANONICAL_DYNAMIC_TOOLING_OVERRIDE_RULES,
      'typescript/no-floating-promises'
    );
  }

  const loggerFiles = auditConfig.paths?.loggerFiles ?? [];
  if (loggerFiles.length > 0) {
    mergeDynamicOverride(effective, loggerFiles, { 'no-console': 'off' }, 'no-console');
  }

  const integrationGlobs = candidateRootsToExemptGlobs(auditConfig.paths?.integrationRoots ?? []);
  if (integrationGlobs.length > 0) {
    const existingIntegrationIdx = effective.findIndex(
      (ov) =>
        ov.rules &&
        ov.rules['@francogp/domain-type/no-tautological-integration-mocks'] === 'error' &&
        ov.files.some((f) => integrationGlobs.includes(f))
    );
    const existingIntegration =
      existingIntegrationIdx >= 0 ? effective[existingIntegrationIdx] : undefined;
    if (existingIntegration) {
      effective[existingIntegrationIdx] = {
        ...existingIntegration,
        files: Array.from(new Set([...existingIntegration.files, ...integrationGlobs])),
        rules: {
          ...existingIntegration.rules,
          '@francogp/domain-type/no-tautological-integration-mocks': 'error'
        }
      };
    } else {
      effective.push({
        files: integrationGlobs,
        rules: { '@francogp/domain-type/no-tautological-integration-mocks': 'error' }
      });
    }
  }

  return effective;
}

/**
 * Evaluates resolved lint overrides in order (last-wins) to check whether `ruleId` is off for `relPath`.
 */
export function isLintRuleDisabledForFile(
  relPath: string,
  ruleId: string,
  overrides: readonly EffectiveLintOverride[]
): boolean {
  const canonicalRuleId = toCanonicalLintRuleName(ruleId);
  let resolvedValue: unknown;

  for (const ov of overrides) {
    if (!ov.rules || !(canonicalRuleId in ov.rules)) continue;
    if (isPathExempt(relPath, ov.files)) {
      resolvedValue = ov.rules[canonicalRuleId];
    }
  }

  if (resolvedValue === 'off') return true;
  if (Array.isArray(resolvedValue) && resolvedValue[0] === 'off') return true;
  return false;
}
