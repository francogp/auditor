/**
 * Polyfills fs.fsync / fs.fsyncSync / FileHandle.prototype.sync as safe no-ops under Node.js --permission model.
 * Under Node.js permission model, fsync is unconditionally disabled with ERR_ACCESS_DENIED,
 * causing tools like Stylelint --fix or atomic file writers to fail even when --allow-fs-write=* is granted.
 */
export declare function polyfillPermissionModelFsync(): void;
export declare const DEFAULT_PERMISSIONS: readonly ["--permission", "--allow-fs-read=*", "--allow-fs-write=*", "--allow-child-process", "--allow-addons"];
declare const PERMISSION_DROP_SCOPES: readonly ["fs.read", "fs.write", "child", "worker", "addons", "inspector", "wasi"];
export type PermissionDropScope = (typeof PERMISSION_DROP_SCOPES)[number];
/**
 * Drops unneeded Node.js 26.3+ permission scopes at runtime after initialization.
 * Safely no-ops when executed without the --permission model.
 */
export declare function dropUnusedPermissions(scopes: readonly PermissionDropScope[]): void;
export interface PermissionRequirements {
  fsRead?: string[];
  fsWrite?: string[];
  child?: boolean;
  worker?: boolean;
}
/**
 * assertRequiredPermissions
 *
 * Verifies required Node.js 26 native permissions via process.permission.has().
 * Gracefully no-ops when Node is executed without the experimental permission model.
 */
export declare function checkRequiredPermissions(requirements: PermissionRequirements): string[];
export declare function assertRequiredPermissions(requirements: PermissionRequirements): void;
export {};