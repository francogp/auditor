/**
 * packages/auditor/src/core/auditConfigUi.ts
 *
 * UI and tooling subsystem declaration validators for audit configurations.
 * Enforces active-by-default configuration invariants for styles, templates, fallow, and runner subsystems.
 */
import { AuditEngineConfig } from "./auditConfigTypes.js";
export declare function checkUiSubsystems(config: AuditEngineConfig): readonly string[];