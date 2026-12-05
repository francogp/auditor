/**
 * src/analyzers/cliContracts/detectors/unregisteredScriptDetector.ts
 *
 * cli-contracts-unregistered-script: Ensures `CORE_PACKAGE_SCRIPT_REQUIREMENTS` in
 * `packageScriptRegistry.ts` registers all mandatory `:human` mode scripts promised
 * by the framework documentation (`auditor:human`, `auditor:lint:human`,
 * `auditor:full:human`, `auditor:fix:human`, `auditor:findings:human`).
 */
import { CliContractDetector } from "../cliContractTypes.js";
export declare const unregisteredScriptDetector: CliContractDetector;