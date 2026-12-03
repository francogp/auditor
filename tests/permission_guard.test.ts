/**
 * tests/permission_guard.test.ts
 *
 * Unit tests for permissionGuard Node.js 26+ native permission helpers.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';

import {
  polyfillPermissionModelFsync,
  checkRequiredPermissions,
  assertRequiredPermissions,
  dropUnusedPermissions,
  type PermissionRequirements
} from '../src/core/permissionGuard.ts';

describe('permissionGuard Core Utility', () => {
  let originalExit: typeof process.exit;
  let originalConsoleError: typeof console.error;

  beforeEach(() => {
    originalExit = process.exit;
    originalConsoleError = console.error;
    console.error = vi.fn();
  });

  afterEach(() => {
    process.exit = originalExit;
    console.error = originalConsoleError;
    vi.restoreAllMocks();
  });

  describe('polyfillPermissionModelFsync', () => {
    it('executes safely and polyfills fsyncSync and fsync when permission model is present', () => {
      // Mock process.permission
      const mockPermission = { has: vi.fn().mockReturnValue(true) };
      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: mockPermission,
        configurable: true
      });

      try {
        polyfillPermissionModelFsync();
        expect(typeof fs.fsyncSync).toBe('function');
        expect(() => fs.fsyncSync(1)).not.toThrow();

        expect(typeof Reflect.get(fsPromises, 'fsync')).toBe('function');
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });

    it('no-ops safely when permission model is absent', () => {
      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: undefined,
        configurable: true
      });

      try {
        expect(() => polyfillPermissionModelFsync()).not.toThrow();
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });
  });

  describe('checkRequiredPermissions', () => {
    it('returns empty array when process.permission is absent (standard unconstrained node)', () => {
      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: undefined,
        configurable: true
      });

      try {
        const missing = checkRequiredPermissions({
          child: true,
          worker: true,
          fsRead: ['src'],
          fsWrite: ['dist']
        });
        expect(missing).toEqual([]);
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });

    it('identifies missing permissions when process.permission reports false', () => {
      const mockPermission = {
        has: vi.fn((scope: string, path?: string) => {
          if (scope === 'child') return false;
          if (scope === 'worker') return false;
          if (scope === 'fs.read' && path === 'secret') return false;
          if (scope === 'fs.write' && path === 'output') return false;
          return true;
        })
      };

      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: mockPermission,
        configurable: true
      });

      try {
        const reqs: PermissionRequirements = {
          child: true,
          worker: true,
          fsRead: ['allowed', 'secret'],
          fsWrite: ['output']
        };
        const missing = checkRequiredPermissions(reqs);

        expect(missing).toContain('--allow-child-process');
        expect(missing).toContain('--allow-worker');
        expect(missing).toContain('--allow-fs-read=secret');
        expect(missing).toContain('--allow-fs-write=output');
        expect(missing).not.toContain('--allow-fs-read=allowed');
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });
  });

  describe('assertRequiredPermissions', () => {
    it('does not exit when all permissions are satisfied', () => {
      const mockExit = vi.fn() as unknown as typeof process.exit;
      process.exit = mockExit;

      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: { has: vi.fn().mockReturnValue(true) },
        configurable: true
      });

      try {
        assertRequiredPermissions({ child: true, worker: true });
        expect(mockExit).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });

    it('exits with status 1 and logs error message when permissions are missing', () => {
      const mockExit = vi.fn() as unknown as typeof process.exit;
      process.exit = mockExit;

      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: { has: vi.fn().mockReturnValue(false) },
        configurable: true
      });

      try {
        assertRequiredPermissions({ child: true });
        expect(mockExit).toHaveBeenCalledWith(1);
        expect(console.error).toHaveBeenCalled();
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });
  });

  describe('dropUnusedPermissions', () => {
    it('calls process.permission.drop for each scope when available', () => {
      const dropSpy = vi.fn();
      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: { has: vi.fn().mockReturnValue(true), drop: dropSpy },
        configurable: true
      });

      try {
        dropUnusedPermissions(['fs.write', 'child']);
        expect(dropSpy).toHaveBeenCalledWith('fs.write');
        expect(dropSpy).toHaveBeenCalledWith('child');
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });

    it('no-ops safely when process.permission.drop is absent', () => {
      const originalPermission = (process as unknown as { permission?: unknown }).permission;
      Object.defineProperty(process, 'permission', {
        value: undefined,
        configurable: true
      });

      try {
        expect(() => dropUnusedPermissions(['fs.write'])).not.toThrow();
      } finally {
        Object.defineProperty(process, 'permission', {
          value: originalPermission,
          configurable: true
        });
      }
    });

    it('CANARY: real node --permission subprocess rejects fs.writeSync after dropUnusedPermissions(["fs.write"])', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-perm-drop-canary-'));
      const targetFile = path.join(tmpDir, 'blocked.txt');
      const guardUrl = pathToFileURL(
        path.resolve(process.cwd(), 'src/core/permissionGuard.ts')
      ).href;

      try {
        const script = [
          "import fs from 'node:fs';",
          `import { dropUnusedPermissions } from ${JSON.stringify(guardUrl)};`,
          "dropUnusedPermissions(['fs.write']);",
          `try { fs.writeFileSync(${JSON.stringify(targetFile)}, 'nope'); console.log('UNEXPECTED_WRITE'); } catch (err) { console.log(err.code ?? 'ERR'); }`
        ].join(' ');

        const res = spawnSync(
          process.execPath,
          [
            '--disable-warning=PERM0002',
            '--permission',
            '--allow-fs-read=*',
            '--allow-fs-write=*',
            '--input-type=module',
            '-e',
            script
          ],
          { encoding: 'utf-8' }
        );
        expect(res.status).toBe(0);
        expect(res.stdout.trim()).toBe('ERR_ACCESS_DENIED');
        expect(fs.existsSync(targetFile)).toBe(false);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });
  });
});
