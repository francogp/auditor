/**
 * src/analyzers/cliContracts/detectors/bannedParserDetector.ts
 *
 * cli-contracts-banned-parser-library: Detects imports or requires of unauthorized
 * third-party CLI parsers (`minimist`, `yargs`, `commander`, `cac`, `mri`, `clipanion`)
 * or raw `node:util` `parseArgs` usage outside the canonical Citty harness.
 */
import { CliContractDetector } from "../cliContractTypes.js";
export declare const bannedParserDetector: CliContractDetector;