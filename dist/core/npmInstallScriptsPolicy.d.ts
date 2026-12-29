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
 * Strictly read-only: reports unreviewed packages so the developer explicitly chooses
 * `npm install-scripts deny <pkg>` or `npm install-scripts approve <pkg>`.
 */
export declare function verifyInstallScriptsPolicy(projectRoot: string): AuditFinding[];