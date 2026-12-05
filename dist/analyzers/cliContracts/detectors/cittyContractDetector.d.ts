/**
 * src/analyzers/cliContracts/detectors/cittyContractDetector.ts
 *
 * cli-contracts-missing-citty-contract: Ensures every standalone CLI executable in `src/cli/`
 * declares its command interface via Citty (`defineCommand` / `createRefactorCli` / `createAuditorCli`).
 */
import { CliContractDetector } from "../cliContractTypes.js";
export declare const cittyContractDetector: CliContractDetector;