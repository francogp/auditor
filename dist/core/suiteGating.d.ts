/**
 * packages/auditor/src/core/suiteGating.ts
 *
 * Single Source of Truth for suite activation and configuration gating.
 * Evaluates whether an audit suite is enabled or disabled in the project's
 * audit configuration, providing transparent skip reasons and CLI introspection.
 */
import { AUDIT_LIST_FILTERS, AuditConfig, AuditListFilter } from "./auditConfigTypes.js";
export interface SuiteGatingStatus {
  readonly enabled: boolean;
  readonly reason?: string;
  readonly configKey?: string;
}
export declare function evaluateSuiteStatus(suiteId: string, config: AuditConfig, declaredConfigKey?: string): SuiteGatingStatus;
export { AUDIT_LIST_FILTERS, type AuditListFilter };