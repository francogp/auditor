/**
 * src/suites/architecture/validate_file_encoding.ts
 *
 * FILE ENCODING & CHARSET AUDITOR (Node.js 26+ Native)
 *
 * Enforces standardized file encoding across the entire repository:
 *   1. Guarantees all text files are strictly encoded in valid UTF-8.
 *   2. Prohibits Byte Order Mark (BOM) markers (UTF-8 BOM 0xEF, 0xBB, 0xBF or UTF-16 BOM).
 *   3. Detects corrupted double-encoded mojibake artifacts (e.g. broken UTF-8 in Latin-1).
 *   4. Provides auto-fix (--fix / auditor fix) to strip BOM and auto-transcode legacy
 *      UTF-16LE or Windows-1252 files into clean UTF-8.
 */
import { RemediationPhaseId } from "../../core/remediationPhases.js";
import "../../core/auditContract.js";
import { FileScanAuditor, FileScanRootsOptions } from "../../core/auditorBase.js";
export declare const FILE_ENCODING_RULES: readonly ["file-encoding-invalid-charset", "file-encoding-unwanted-bom", "file-encoding-mojibake-detected"];
export type FileEncodingRuleId = (typeof FILE_ENCODING_RULES)[number];
export declare const FILE_ENCODING_RULE_DESCRIPTIONS: Record<FileEncodingRuleId, string>;
export declare const FILE_ENCODING_RULE_REMEDIATIONS: Record<FileEncodingRuleId, string>;
export declare const FILE_ENCODING_RULE_REMEDIATION_PHASES: Record<FileEncodingRuleId, RemediationPhaseId>;
export declare const DEFAULT_TEXT_EXTENSIONS: Set<string>;
export declare const KNOWN_BINARY_EXTENSIONS: Set<string>;
export type FileEncodingRepairAction = 'strip-utf8-bom' | 'transcode-utf16le' | 'transcode-utf16be' | 'transcode-win1252';
export interface EncodingInspectionIssue {
  readonly ruleId: FileEncodingRuleId;
  readonly severity: 'error' | 'warning';
  readonly message: string;
  readonly context: string;
  readonly line?: number;
  readonly col?: number;
  readonly repairAction?: FileEncodingRepairAction;
}
export declare function isLikelyUtf16LeWithoutBom(buffer: Buffer): boolean;
export declare function isBinaryBuffer(buffer: Buffer): boolean;
export declare function inspectBufferEncoding(buffer: Buffer, options?: {
  prohibitBom?: boolean;
  detectMojibake?: boolean;
}): EncodingInspectionIssue | null;
export declare class ValidateFileEncodingAuditor extends FileScanAuditor<FileEncodingRuleId> {
  constructor(options?: FileScanRootsOptions);
  runAudit(): Promise<void>;
  private applyRepair;
}