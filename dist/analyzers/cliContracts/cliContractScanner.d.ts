/**
 * src/analyzers/cliContracts/cliContractScanner.ts
 *
 * Single-pass TypeScript AST scanner for validate_cli_contracts.
 * Collects per-file symbol facts (process aliases, shadowing, dynamic imports,
 * Citty contract presence) and dispatches every AST node to the 5 detectors.
 */
import { AuditedDocument } from "../../core/auditedDocument.js";
import { CliContractViolation } from "./cliContractTypes.js";
/**
 * Scans an AuditedDocument AST and returns all CLI contract violations.
 */
export declare function scanCliContractAst(doc: AuditedDocument): CliContractViolation[];