/**
 * packages/auditor/src/suites/architecture/validate_similar_code.ts
 *
 * FALLOW SIMILAR-CODE SEMANTIC DUPLICATION AUDITOR (Node.js 26+)
 *
 * Detects semantically similar functions across the repository using Fallow's
 * local vector embeddings model (jina-embeddings-v2-base-code).
 *
 * Key Architectural Guards:
 *   1. Zero Fast-Preset Impact: Completely excluded from fast presets (speed=light, preset=md).
 *   2. Strict High Threshold: Defaults to 0.95 threshold to eliminate cognitive noise and false positives.
 *   3. Intra-File Filtering: Skips pairs within the same file (e.g. sync/async pairs like safeWriteFileSync/safeWriteFile).
 *   4. Auto-Initialization: If the companion model is not ready, automatically downloads and sets up the local model with clear console notification.
 */
import { AuditorRuleCapabilities } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const SIMILAR_CODE_RULES: readonly ["fallow-similar-code", "fallow-similar-code-failed"];
export type SimilarCodeRuleId = (typeof SIMILAR_CODE_RULES)[number];
export declare const SIMILAR_CODE_RULE_CAPABILITIES: Record<SimilarCodeRuleId, AuditorRuleCapabilities>;
export declare const DEFAULT_SIMILAR_CODE_THRESHOLD = 0.95;
export declare const WINDOWS_UNBLOCK_TIMEOUT_MS = 5000;
export interface SimilarCodeCandidateLocation {
  path: string;
  name: string;
  start_line: number;
  start_column?: number;
  end_line?: number;
  end_column?: number;
}
export interface SimilarCodeCandidate {
  candidate_id?: string;
  left: SimilarCodeCandidateLocation;
  right: SimilarCodeCandidateLocation;
  similarity: number;
  similarity_band?: string;
}
export interface SimilarCodeOutput {
  kind?: string;
  candidates?: SimilarCodeCandidate[];
}
export interface SimilarCodeStatusOutput {
  kind?: string;
  model_ready?: boolean;
  companion_version?: string;
  companion_protocol_version?: number;
  embedding_semantics_version?: number;
}
export declare function readInstalledFallowVersion(projectRoot?: string): string | null;
/**
 * Validates that the companion `fallow-similar-code` major version matches the installed
 * `fallow` major version (required by Fallow 4+). Returns an error message on mismatch or null.
 */
export declare function validateSimilarCodeCompanionLockstep(status: SimilarCodeStatusOutput | null | undefined, installedFallowVersion: string | null): string | null;
export declare function resolveFallowBinary(projectRoot?: string): string | null;
export declare function isFastPresetActive(): boolean;
export declare function isSimilarCodeSkipped(): boolean;
export declare function resolveFallowUserCacheDir(): string;
export declare function ensureSimilarCodeCacheDir(_projectRoot?: string): string;
export declare function checkOrInitializeModel(fallowBin: string, projectRoot: string, isFix?: boolean): boolean;
export declare function evaluateSimilarCodeCandidates(candidates: readonly SimilarCodeCandidate[] | undefined, options: {
  ignoreSameFile?: boolean;
}, auditor: ValidateSimilarCodeAuditor): number;
export declare class ValidateSimilarCodeAuditor extends BaseAuditor<SimilarCodeRuleId> {
  constructor(options?: {
    projectRoot?: string;
  });
  private ensureFallowBinaryAndModel;
  private executeAnalysis;
  private processRawOutputFile;
  runAudit(): Promise<void>;
}