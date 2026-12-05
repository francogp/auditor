/**
 * src/analyzers/cliContracts/detectors/homebrewFlagDetector.ts
 *
 * cli-contracts-homebrew-flag-parsing: Detects hand-rolled flag normalization,
 * `.startsWith('--')`, `.includes('--flag')`, `BOOLEAN_FLAGS` mapping, or manual
 * positional subcommand extraction (`args[0]`) instead of Citty's declarative schema.
 */
import { CliContractDetector } from "../cliContractTypes.js";
export declare const homebrewFlagDetector: CliContractDetector;