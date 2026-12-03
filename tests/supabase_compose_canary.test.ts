/**
 * tests/supabase_compose_canary.test.ts
 *
 * Real on-disk canaries for `@francogp/auditor/supabase`:
 * - writeLiteProfileArtifacts (docker-compose.yml, nginx.conf, .env, bootstrapSql)
 * - signSupabaseJwtPair / isValidHs256Jwt / parseEnvContent
 * - validateSupabaseDockerConfig
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';

import {
  extractComposeEnvPlaceholders,
  isValidHs256Jwt,
  parseEnvContent,
  parseSupabaseSchemaHeader,
  resolveLiteRuntimeEnv,
  type SupabaseDockerConfig,
  validateComposeWithDocker,
  validateSupabaseDockerConfig,
  writeLiteProfileArtifacts
} from '../src/supabase/index.ts';

function buildValidLiteConfig(): SupabaseDockerConfig {
  return {
    enabled: true,
    projectSlug: 'canaryapp',
    upstreamRef: 'v1.24.0',
    supabaseDir: 'supabase',
    masterEnvFile: '.env',
    postgres: {
      expectedMajor: 15,
      allowMajorUpgrade: false
    },
    profiles: {
      lite: new Map([
        [
          'dev',
          {
            enabled: true,
            storage: 'tmpfs',
            images: {
              postgres: 'postgres:15-alpine',
              postgrest: 'postgrest/postgrest:v12.2.0',
              nginx: 'nginx:1.27-alpine'
            },
            ports: {
              postgres: 54322,
              gateway: 54321
            },
            schemas: ['public'],
            autoSyncMigrations: false
          }
        ]
      ])
    }
  };
}

describe('Supabase Compose & Lite Stack On-Disk Canaries', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = path.resolve(process.cwd(), `scratch/supabase-canary-${crypto.randomUUID()}`);
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('CANARY: writeLiteProfileArtifacts materializes docker-compose.yml, nginx.conf, valid JWT .env, and bootstrapSql on disk', async () => {
    const config = buildValidLiteConfig();
    const errors = validateSupabaseDockerConfig(config);
    expect(errors).toEqual([]);

    const artifacts = await writeLiteProfileArtifacts(tempDir, config, 'dev');
    const composeContent = await fs.readFile(artifacts.composePath, 'utf-8');
    const nginxContent = await fs.readFile(artifacts.nginxPath, 'utf-8');
    const envContent = await fs.readFile(artifacts.envFilePath, 'utf-8');

    expect(parseSupabaseSchemaHeader(composeContent)).not.toBeNull();
    expect(composeContent).toContain('canaryapp-dev-rest');
    expect(nginxContent).toContain('canaryapp-dev-rest');
    expect(artifacts.bootstrapSql.length).toBeGreaterThan(0);

    const parsedEnv = parseEnvContent(envContent);
    expect((parsedEnv.get('POSTGRES_PASSWORD') ?? '').length).toBeGreaterThanOrEqual(16);
    expect((parsedEnv.get('JWT_SECRET') ?? '').length).toBeGreaterThanOrEqual(32);

    const runtimeEnv = await resolveLiteRuntimeEnv(tempDir, config, 'dev');
    expect(isValidHs256Jwt(runtimeEnv.anonKey, runtimeEnv.jwtSecret)).toBe(true);
    expect(isValidHs256Jwt(runtimeEnv.serviceRoleKey, runtimeEnv.jwtSecret)).toBe(true);

    const placeholders = extractComposeEnvPlaceholders(
      'environment:\n  POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}\n'
    );
    expect(placeholders).toContain('POSTGRES_PASSWORD');
  });

  it('CANARY: validateSupabaseDockerConfig fails loudly on invalid port and missing slug', () => {
    const base = buildValidLiteConfig();
    const devProfile = base.profiles.lite?.get('dev');
    const badConfig: SupabaseDockerConfig = {
      ...base,
      projectSlug: '',
      profiles: {
        lite: new Map([
          [
            'dev',
            {
              ...devProfile!,
              ports: { postgres: 70000, gateway: 54321 }
            }
          ]
        ])
      }
    };

    const report = validateSupabaseDockerConfig(badConfig);
    expect(report.length).toBeGreaterThanOrEqual(2);
  });

  it('CANARY: supabase_manage.ts executes --help under node --permission and validates compose when Docker is available', async () => {
    const cliPath = path.resolve(process.cwd(), 'src/cli/supabase_manage.ts');
    const helpRun = spawnSync(
      process.execPath,
      ['--disable-warning=PERM0002', '--permission', '--allow-fs-read=*', cliPath, '--help'],
      { cwd: process.cwd(), encoding: 'utf-8', timeout: 15000 }
    );
    expect(helpRun.error).toBeUndefined();
    const helpOutput = `${helpRun.stdout ?? ''}\n${helpRun.stderr ?? ''}`;
    expect(helpOutput).not.toContain('ERR_ACCESS_DENIED');
    expect(helpOutput).toContain('auditor-supabase');
    expect(helpOutput).toContain('generate');
    expect(helpOutput).toContain('upgrade-pg');

    const dockerCheck = spawnSync('docker', ['compose', 'version'], {
      encoding: 'utf-8',
      timeout: 5000
    });
    if (dockerCheck.status === 0) {
      const config = buildValidLiteConfig();
      const artifacts = await writeLiteProfileArtifacts(tempDir, config, 'dev');
      const composeCheck = validateComposeWithDocker(artifacts.composePath, artifacts.envFilePath);
      expect(composeCheck).toEqual({ ok: true, stderr: '' });
    }
  });
});
