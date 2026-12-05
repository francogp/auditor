/**
 * src/core/lintOverridesResolver.ts
 *
 * Lightweight SSoT lint override resolution and per-file rule evaluation.
 * Decouples refactoring engines from the heavy vite.config.ts AST transformer.
 */
import { AuditConfig } from "./auditConfigTypes.js";
import "./auditConfig.js";
export interface EffectiveLintOverride {
  readonly files: readonly string[];
  readonly rules?: Readonly<Record<string, unknown>>;
}
export declare function toCanonicalLintRuleName(ruleName: string): string;
export declare function resolveDynamicTestExemptGlobs(auditConfig: AuditConfig): readonly string[];
export declare function resolveEffectiveLintOverrides(auditConfig: AuditConfig, hasGsap?: boolean): readonly EffectiveLintOverride[];
/**
 * Evaluates resolved lint overrides in order (last-wins) to check whether `ruleId` is off for `relPath`.
 */
export declare function isLintRuleDisabledForFile(relPath: string, ruleId: string, overrides: readonly EffectiveLintOverride[]): boolean;