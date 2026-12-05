/**
 * src/core/refactor/domainRecordKeyRemediator.ts
 *
 * CANONICAL DOMAIN RECORD KEY REMEDIATOR (Node.js 26+ Native)
 * Provides standalone AST discovery and deterministic remediation for prohibited open Record<string, T>
 * contracts, transforming them to nominal domain keys or DisplayText primitives.
 */
import ts from "typescript";
export interface RecordKeyFinding {
  readonly filePath: string;
  readonly line: number;
  readonly originalSnippet: string;
  readonly suggestedReplacement: string;
}
/**
 * Resolves the import specifier for DisplayText: relative path inside @francogp/auditor,
 * null for auditContract.ts itself, and '@francogp/auditor' for consumer projects.
 */
export declare function resolveDisplayTextImportSpecifier(filePath: string, projectRoot?: string): string | null;
/**
 * Builds the canonical import statement for DisplayText, or null when no import is needed.
 */
export declare function buildDisplayTextImportStatement(filePath: string, projectRoot?: string): string | null;
/**
 * Discovers Record<string, T> and Record<PropertyKey, T> declarations via TypeScript AST.
 */
export declare function discoverRecordKeyFindings(filePath: string, sourceText: string, preParsedSourceFile?: ts.SourceFile): readonly RecordKeyFinding[];
/**
 * Safely injects an import statement into source code, handling Vue SFC, shebangs, and TS files.
 */
export declare function injectImportStatement(content: string, importToAdd: string, isVue: boolean): string;
/**
 * Remediates Record<string, T> occurrences in a target contract file.
 */
export declare function remediateRecordKeysInFile(fullPath: string, projectRoot: string): {
  readonly changed: boolean;
  readonly replacementCount: number;
};