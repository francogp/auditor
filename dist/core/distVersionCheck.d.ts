/**
 * src/core/distVersionCheck.ts
 *
 * Pure, AST-free verification helper ensuring compiled dist/ artifacts in the
 * @francogp/auditor provider repository match package.json#version.
 */
export interface DistVersionIssue {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}
export interface DistVersionCheckResult {
  readonly applicable: boolean;
  readonly pkgVersion?: string;
  readonly distVersion?: string;
  readonly scannedFiles: readonly string[];
  readonly issues: readonly DistVersionIssue[];
}
export declare function readCompiledDistVersion(projectRoot: string): string | undefined;
export declare function checkSelfProviderDistVersion(projectRoot: string): DistVersionCheckResult;