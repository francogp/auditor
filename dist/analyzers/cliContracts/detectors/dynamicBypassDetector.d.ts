/**
 * src/analyzers/cliContracts/detectors/dynamicBypassDetector.ts
 *
 * cli-contracts-dynamic-eval-bypass: Detects dynamic code execution (`eval`, `new Function`)
 * or raw file descriptor `0` stdin reads (`fs.readFileSync(0)`) that bypass static CLI contracts.
 */
import { CliContractDetector } from "../cliContractTypes.js";
export declare const dynamicBypassDetector: CliContractDetector;