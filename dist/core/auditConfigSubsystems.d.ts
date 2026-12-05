/**
 * packages/auditor/src/core/auditConfigSubsystems.ts
 *
 * Subsystem declaration validators for audit configurations.
 * Composes infrastructure and UI/tooling subsystem validators.
 */
import { checkInfrastructureSubsystems } from "./auditConfigInfra.js";
import { checkUiSubsystems } from "./auditConfigUi.js";
export { checkInfrastructureSubsystems, checkUiSubsystems };