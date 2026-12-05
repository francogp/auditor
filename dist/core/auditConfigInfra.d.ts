/**
 * packages/auditor/src/core/auditConfigInfra.ts
 *
 * Infrastructure subsystem declaration validators for audit configurations.
 * Enforces active-by-default configuration invariants for persistence, bundle, and package governance.
 */
import { AuditEngineConfig } from "./auditConfigTypes.js";
export declare function checkInfrastructureSubsystems(config: AuditEngineConfig): readonly string[];