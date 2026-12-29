import { AuditFinding } from "./auditContract.js";
export interface UnreviewedInstallScript {
  readonly name: string;
  readonly keys: readonly string[];
}
/**
 * Parses JSON output from `npm install-scripts ls --json`, returning packages with `pending`
 * install-script approvals that have not yet been recorded in `package.json#allowScripts`.
 */
export declare function parseNpmInstallScriptsOutput(rawStdout: string): readonly UnreviewedInstallScript[];
/**
 * Audits npm 12+ `allowScripts` coverage via `npm install-scripts ls --json`.
 * When `isFix` is true, applies default-deny (`npm install-scripts deny <pkgs>`) so npm's default
 * block is codified in `package.json#allowScripts` without executing untrusted lifecycle scripts.
 */
export declare function verifyInstallScriptsPolicy(projectRoot: string, isFix?: boolean): AuditFinding[];