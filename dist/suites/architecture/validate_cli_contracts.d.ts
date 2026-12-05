/**
 * src/suites/architecture/validate_cli_contracts.ts
 *
 * CLI CONTRACTS & CITTY GOVERNANCE AUDITOR (Node.js 26+ Native, TypeScript AST)
 *
 * Enforces declarative CLI contracts powered by `citty` across all repository CLI tools
 * and prohibits homebrew command-line argument parsing:
 *   1. `cli-contracts-direct-argv-access`: raw `process.argv`, `process['argv']`, destructuring, aliases, `Deno.args`, `Bun.argv`.
 *   2. `cli-contracts-banned-parser-library`: unauthorized CLI parsers (`minimist`, `yargs`, `commander`, `cac`, `node:util.parseArgs`).
 *   3. `cli-contracts-homebrew-flag-parsing`: manual flag heuristics (`startsWith('--')`, `includes('--flag')`, `BOOLEAN_FLAGS`, `args[0]`).
 *   4. `cli-contracts-dynamic-eval-bypass`: dynamic bypasses (`eval`, `new Function`, `fs.readFileSync(0)`).
 *   5. `cli-contracts-missing-citty-contract`: CLI entrypoints under `src/cli/` missing `defineCommand` / `createRefactorCli` / `createAuditorCli`.
 *   6. `cli-contracts-unregistered-script`: missing `:human` script registrations in `CORE_PACKAGE_SCRIPT_REQUIREMENTS`.
 *
 * Usage:
 *   npm run auditor -- task=validate_cli_contracts
 */
import { CLI_CONTRACT_RULES, CliContractRuleId, CliContractViolation } from "../../analyzers/cliContracts/cliContractTypes.js";
import { SharedAstContext } from "../../core/astContext.js";
import { RuleFixContext } from "../../core/auditContract.js";
import { FileScanAuditor, FileScanRootsOptions } from "../../core/auditorBase.js";
export interface CliContractsAuditResult {
  readonly filesScanned: number;
  readonly violations: readonly CliContractViolation[];
  readonly passed: boolean;
  readonly countsByRule: Record<CliContractRuleId, number>;
}
/** Script extensions scanned by this suite. */
export declare const CLI_CONTRACT_EXTENSIONS: ReadonlySet<string>;
/**
 * Scans in-memory source code for CLI contract violations using the TypeScript AST.
 */
export declare function scanFileForCliContractViolations(filePath: string, content: string): CliContractViolation[];
/**
 * Full repository audit runner for CLI contracts and Citty governance.
 */
export declare function auditCliContracts(targetDir?: string): CliContractsAuditResult;
export declare function fixCliContracts(context: RuleFixContext<CliContractRuleId>): boolean;
export declare class CliContractsAuditor extends FileScanAuditor<CliContractRuleId> {
  private readonly cliViolationsByDoc;
  constructor(options?: FileScanRootsOptions);
  runAudit(astContext?: SharedAstContext): Promise<void>;
  private checkCittyDependency;
  private getGroupedCliViolations;
}
export { CLI_CONTRACT_RULES, type CliContractRuleId, type CliContractViolation };