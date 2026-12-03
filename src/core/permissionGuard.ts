import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import { styleText } from 'node:util';

import { tryOrNull, tryOrNullAsync } from './safeUtils.ts';

/**
 * Polyfills fs.fsync / fs.fsyncSync / FileHandle.prototype.sync as safe no-ops under Node.js --permission model.
 * Under Node.js permission model, fsync is unconditionally disabled with ERR_ACCESS_DENIED,
 * causing tools like Stylelint --fix or atomic file writers to fail even when --allow-fs-write=* is granted.
 */
export function polyfillPermissionModelFsync(): void {
  const permission = process.permission;
  if (!permission || typeof permission.has !== 'function') {
    return;
  }

  tryOrNull(() => {
    Reflect.set(fs, 'fsyncSync', () => {});
    const noopCallback = (_fd: number, callback?: (err: Error | null) => void): void => {
      if (typeof callback === 'function') callback(null);
    };
    Reflect.set(fs, 'fsync', noopCallback);
    Reflect.set(fsPromises, 'fsync', async (): Promise<void> => {});
  });

  tryOrNullAsync(async () => {
    const handle = await fsPromises.open(process.execPath, 'r');
    const proto = Object.getPrototypeOf(handle);
    if (proto && typeof proto.sync === 'function') {
      proto.sync = async (): Promise<void> => {};
    }
    await handle.close();
  }).catch((err: unknown) => {
    process.stderr.write(`[PermissionGuard] Failed to stub fsync: ${String(err)}\n`);
  });
}

// Automatically initialize polyfill on module load
polyfillPermissionModelFsync();

export const DEFAULT_PERMISSIONS = [
  '--permission',
  '--allow-fs-read=*',
  '--allow-fs-write=*',
  '--allow-child-process',
  '--allow-addons'
] as const;

const PERMISSION_DROP_SCOPES = [
  'fs.read',
  'fs.write',
  'child',
  'worker',
  'addons',
  'inspector',
  'wasi'
] as const;

export type PermissionDropScope = (typeof PERMISSION_DROP_SCOPES)[number];

/**
 * Drops unneeded Node.js 26.3+ permission scopes at runtime after initialization.
 * Safely no-ops when executed without the --permission model.
 */
export function dropUnusedPermissions(scopes: readonly PermissionDropScope[]): void {
  const permission = process.permission as
    | { has?: (scope: string) => boolean; drop?: (scope: string) => void }
    | undefined;
  if (!permission || typeof permission.drop !== 'function') {
    return;
  }

  for (const scope of scopes) {
    permission.drop(scope);
  }
}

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
export function checkRequiredPermissions(requirements: PermissionRequirements): string[] {
  const permission = process.permission;
  if (!permission || typeof permission.has !== 'function') {
    return [];
  }

  const missingFlags: string[] = [];

  if (requirements.child && !permission.has('child')) {
    missingFlags.push('--allow-child-process');
  }

  if (requirements.worker && !permission.has('worker')) {
    missingFlags.push('--allow-worker');
  }

  for (const readPath of requirements.fsRead ?? []) {
    if (!permission.has('fs.read', readPath)) {
      missingFlags.push(`--allow-fs-read=${readPath}`);
    }
  }

  for (const writePath of requirements.fsWrite ?? []) {
    if (!permission.has('fs.write', writePath)) {
      missingFlags.push(`--allow-fs-write=${writePath}`);
    }
  }

  return missingFlags;
}

export function assertRequiredPermissions(requirements: PermissionRequirements): void {
  const missingFlags = checkRequiredPermissions(requirements);

  if (missingFlags.length > 0) {
    console.error(
      styleText('red', '\n❌ [PermissionGuard] Required Node.js 26 permissions missing:')
    );
    console.error(
      styleText('yellow', `   Please run the command adding: ${missingFlags.join(' ')}\n`)
    );
    process.exit(1);
  }
}
