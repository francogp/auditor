/**
 * src/core/auditConfigDegradations.ts
 *
 * UNACKNOWLEDGED DEGRADATIONS DETECTOR & AUTO-FIX (Node.js 26+ Native)
 * Scans configured exemption roots (scripts, data, cli, demo, exemptFiles) and ensures
 * that any path containing code files is registered under coverage.acknowledgedDegradations.
 */
import { AcknowledgeableExemptionPolicy, AuditEngineConfig } from "./auditConfigTypes.js";
import "./auditConfig.js";
export interface UnacknowledgedDegradation {
  readonly policy: AcknowledgeableExemptionPolicy;
  readonly rootOrFile: string;
  readonly suggestedGlob: string;
  readonly reason: string;
  readonly filesCount: number;
}
export declare function collectRelativeCodeFiles(projectRoot: string, rootRelPath: string, maxFiles?: number): string[];
export declare function detectUnacknowledgedDegradations(config: AuditEngineConfig, projectRoot: string): UnacknowledgedDegradation[];
export declare function applyAcknowledgedDegradationsFix(projectRoot: string, missing: readonly UnacknowledgedDegradation[]): void;