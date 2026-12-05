/**
 * src/analyzers/cliContracts/detectors/argvAccessDetector.ts
 *
 * cli-contracts-direct-argv-access: Detects direct or indirect access to `process.argv`,
 * `process['argv']`, destructuring `const { argv } = process`, `globalThis.process.argv`,
 * `import { argv } from 'node:process'`, `Deno.args`, and `Bun.argv` outside the canonical Citty harness.
 */
import { CliContractDetector } from "../cliContractTypes.js";
export declare const argvAccessDetector: CliContractDetector;