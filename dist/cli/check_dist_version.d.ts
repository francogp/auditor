/**
 * src/cli/check_dist_version.ts
 *
 * Fast (<10 ms), read-only CLI verifying that compiled dist/ artifacts in
 * @francogp/auditor match package.json#version before committing or tagging.
 */
export declare function runDistVersionCheck(projectRoot?: string): number;