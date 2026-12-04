import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { defineAuditConfig, setAuditConfig, resetAuditConfig } from '../src/core/auditConfig.ts';
import { validateAuditorConstruction } from '../src/core/auditorContractConformance.ts';
import {
  ValidateDockerConfigAuditor,
  DOCKER_CONFIG_RULES,
  CANONICAL_DOCKERIGNORE_CONTENT
} from '../src/suites/architecture/validate_docker_config.ts';

describe('ValidateDockerConfigAuditor', () => {
  let tmpDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-docker-test-'));
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* non-fatal test cleanup */
    }
  });

  describe('Contract Conformance & Metadata', () => {
    it('fulfills BaseAuditor metadata and construction contract', () => {
      const auditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      validateAuditorConstruction(auditor);
      expect(auditor.id).toBe('validate_docker_config');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds).toEqual(DOCKER_CONFIG_RULES);
      expect(auditor.description.length).toBeLessThanOrEqual(60);
    });
  });

  describe('Conditional Applicability', () => {
    it('skips cleanly without errors or findings if no Dockerfile/compose exists', async () => {
      const auditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      const result = await auditor.audit();

      expect(result.status).toBe('skipped');
      expect(result.summary.errors).toBe(0);
      expect(result.findings).toHaveLength(0);
    });
  });

  describe('Clean Path Execution', () => {
    it('passes with zero errors on canonical baseline configuration when Dockerfile is present', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      fs.writeFileSync(path.join(tmpDir, '.dockerignore'), CANONICAL_DOCKERIGNORE_CONTENT, 'utf8');

      const auditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      const result = await auditor.audit();

      expect(result.status).toBe('passed');
      expect(result.summary.errors).toBe(0);
      expect(result.summary.warnings).toBe(0);
      expect(result.findings).toHaveLength(0);
    });
  });

  describe('Canary Tests & Auto-Repair', () => {
    it('Canary 1 (Missing Config): reports error in check mode and scaffolds in fix mode', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      const ignorePath = path.join(tmpDir, '.dockerignore');
      expect(fs.existsSync(ignorePath)).toBe(false);

      // Check mode
      const checkAuditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(checkResult.summary.errors).toBe(1);
      expect(checkResult.findings[0]?.ruleId).toBe('dockerignore-missing');

      // Fix mode
      const fixAuditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);
      expect(fs.existsSync(ignorePath)).toBe(true);

      const content = fs.readFileSync(ignorePath, 'utf8');
      expect(content).toContain('node_modules');
      expect(content).toContain('.git');
      expect(content).toContain('scratch');
      expect(content).toContain('.env*');
    });

    it('Canary 2 (Anti-Castration Mandate): detects missing critical patterns and appends in fix mode', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'docker-compose.yml'),
        'services:\n  app:\n    image: test:1.0.0\n',
        'utf8'
      );
      const ignorePath = path.join(tmpDir, '.dockerignore');
      fs.writeFileSync(ignorePath, 'dist\n*.log\n', 'utf8');

      // Check mode
      const checkAuditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const violations = checkResult.findings.filter(
        (f) => f.ruleId === 'dockerignore-missing-pattern'
      );
      // missing node_modules (1), .git (1), scratch (1), .env* (1), **/.npmrc (1) => 5
      expect(violations).toHaveLength(5);

      // Fix mode
      const fixAuditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.summary.errors).toBe(0);

      const repaired = fs.readFileSync(ignorePath, 'utf8');
      expect(repaired).toContain('dist'); // preserved
      expect(repaired).toContain('node_modules');
      expect(repaired).toContain('.git');
      expect(repaired).toContain('scratch');
      expect(repaired).toContain('.env*');
    });

    it('records scannedFiles for docker-compose.yml, nested Dockerfile, and .dockerignore alongside coverage.include', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      fs.writeFileSync(path.join(tmpDir, 'docker-compose.yml'), 'services:\n  app:\n', 'utf8');
      fs.mkdirSync(path.join(tmpDir, 'deploy'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'deploy', 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, '.dockerignore'),
        'node_modules\n.git\nscratch\n.env*\n',
        'utf8'
      );
      const prevRunId = process.env['AUDIT_COVERAGE_RUN_ID'];
      const prevRunMode = process.env['AUDIT_COVERAGE_RUN_MODE'];
      const runId = `test-docker-${Date.now()}`;
      try {
        process.env['AUDIT_COVERAGE_RUN_ID'] = runId;
        process.env['AUDIT_COVERAGE_RUN_MODE'] = 'full';
        const auditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
        await auditor.audit();
        const ledgerPath = path.join(
          tmpDir,
          'scratch',
          'audits',
          'coverage',
          'validate_docker_config.json'
        );
        const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) as {
          declared: { include: string[] };
          scanned: string[];
        };
        expect(ledger.declared.include).toContain('.dockerignore');
        expect(ledger.declared.include).toContain('Dockerfile');
        expect(ledger.declared.include).toContain('docker-compose.yml');
        expect(ledger.declared.include).toContain('compose.yaml');
        expect(ledger.scanned).toContain('.dockerignore');
        expect(ledger.scanned).toContain('Dockerfile');
        expect(ledger.scanned).toContain('docker-compose.yml');
        expect(ledger.scanned).toContain('deploy/Dockerfile');
      } finally {
        if (prevRunId === undefined) {
          delete process.env['AUDIT_COVERAGE_RUN_ID'];
        } else {
          process.env['AUDIT_COVERAGE_RUN_ID'] = prevRunId;
        }
        if (prevRunMode === undefined) {
          delete process.env['AUDIT_COVERAGE_RUN_MODE'];
        } else {
          process.env['AUDIT_COVERAGE_RUN_MODE'] = prevRunMode;
        }
      }
    });

    it('enforces dockerignore-missing-supabase-pattern when supabaseDocker.profiles.remote is enabled and auto-fixes', async () => {
      const { defineAuditConfig, setAuditConfig, resetAuditConfig } =
        await import('../src/core/auditConfig.ts');
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      fs.writeFileSync(path.join(tmpDir, '.dockerignore'), CANONICAL_DOCKERIGNORE_CONTENT, 'utf8');

      setAuditConfig(
        defineAuditConfig({
          name: 'Supabase Remote Test',
          supabaseDocker: {
            enabled: true,
            projectSlug: 'demo',
            upstreamRef: 'self-hosted/v0.8.5',
            supabaseDir: 'supabase',
            masterEnvFile: '.env',
            postgres: { expectedMajor: 17 },
            profiles: {
              remote: {
                enabled: true,
                includeLogs: false,
                image: { user: 'u', repo: 'r', tag: 'latest' },
                volumes: { shared: 's', dbData: 'd', dbConfig: 'c', storage: 'st' },
                security: { bindLoopback: true }
              }
            }
          }
        })
      );

      try {
        const checkAuditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
        const checkResult = await checkAuditor.audit();
        expect(checkResult.status).toBe('failed');
        const supaFindings = checkResult.findings.filter(
          (f) => f.ruleId === 'dockerignore-missing-supabase-pattern'
        );
        expect(supaFindings).toHaveLength(3);

        const fixAuditor = new ValidateDockerConfigAuditor({ projectRoot: tmpDir });
        const fixResult = await fixAuditor.fix();
        expect(fixResult.summary.errors).toBe(0);
        const updated = fs.readFileSync(path.join(tmpDir, '.dockerignore'), 'utf8');
        expect(updated).toContain('supabase/docker');
        expect(updated).toContain('supabase/generated');
        expect(updated).toContain('supabase/.env*');
      } finally {
        resetAuditConfig();
      }
    });

    it('detects outdated or unversioned Supabase Docker artifacts in setup phase and passes once regenerated', async () => {
      const { defineAuditConfig, setAuditConfig, resetAuditConfig } =
        await import('../src/core/auditConfig.ts');
      const { SUPABASE_DOCKER_SCHEMA_VERSION, stampSupabaseSchemaHeader } =
        await import('../src/supabase/index.ts');

      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, '.dockerignore'),
        `${CANONICAL_DOCKERIGNORE_CONTENT}\nsupabase/docker\nsupabase/generated\nsupabase/.env*\n`,
        'utf8'
      );

      setAuditConfig(
        defineAuditConfig({
          name: 'Supabase Schema Check',
          supabaseDocker: {
            enabled: true,
            projectSlug: 'demo',
            upstreamRef: 'master',
            supabaseDir: 'supabase',
            masterEnvFile: '.env',
            postgres: { expectedMajor: 17 },
            profiles: {
              remote: {
                enabled: true,
                includeLogs: false,
                image: { user: 'u', repo: 'r', tag: 'latest' },
                volumes: { shared: 's', dbData: 'd', dbConfig: 'c', storage: 'st' },
                security: { bindLoopback: true }
              },
              lite: new Map([
                [
                  'test',
                  {
                    enabled: true,
                    storage: 'tmpfs',
                    images: {
                      postgres: 'supabase/postgres:17.6.1.136',
                      postgrest: 'postgrest/postgrest:v14.18',
                      nginx: 'nginx:1.29-alpine'
                    },
                    ports: { postgres: 5433, gateway: 8001 },
                    schemas: ['public'],
                    autoSyncMigrations: false
                  }
                ]
              ])
            }
          }
        })
      );

      try {
        // 1. No generated artifacts on disk yet (fresh CI checkout) -> not_applicable, passes cleanly
        const freshResult = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
        expect(freshResult.status).toBe('passed');
        expect(freshResult.summary.errors).toBe(0);

        // 2. Legacy unversioned compose + v1 Dockerfile on disk -> fails loud
        const remoteComposePath = path.join(tmpDir, 'supabase', 'generated', 'docker-compose.yml');
        const dockerfilePath = path.join(tmpDir, 'supabase', 'docker', 'Dockerfile');
        const liteComposePath = path.join(
          tmpDir,
          'supabase',
          'generated',
          'lite',
          'test',
          'docker-compose.yml'
        );
        fs.mkdirSync(path.dirname(remoteComposePath), { recursive: true });
        fs.mkdirSync(path.dirname(dockerfilePath), { recursive: true });
        fs.mkdirSync(path.dirname(liteComposePath), { recursive: true });
        fs.writeFileSync(remoteComposePath, 'services:\n  db:\n    image: postgres:17\n', 'utf8');
        fs.writeFileSync(
          dockerfilePath,
          '# @auditor-supabase-schema: 1\nFROM supabase/postgres:17.6.1.136\n',
          'utf8'
        );
        fs.writeFileSync(
          liteComposePath,
          stampSupabaseSchemaHeader('services:\n  db:\n    image: postgres:17\n'),
          'utf8'
        );

        const outdatedResult = await new ValidateDockerConfigAuditor({
          projectRoot: tmpDir
        }).audit();
        expect(outdatedResult.status).toBe('failed');
        const schemaViolations = outdatedResult.findings.filter(
          (f) => f.ruleId === 'docker-supabase-schema-outdated'
        );
        expect(schemaViolations).toHaveLength(2);
        expect(schemaViolations[0]?.message).toContain(`v${SUPABASE_DOCKER_SCHEMA_VERSION}`);
        expect(schemaViolations[1]?.message).toContain('auditor:supabase -- clone');

        // 3. Re-stamped with current SUPABASE_DOCKER_SCHEMA_VERSION -> passes
        fs.writeFileSync(
          remoteComposePath,
          stampSupabaseSchemaHeader('services:\n  db:\n    image: postgres:17\n'),
          'utf8'
        );
        fs.writeFileSync(
          dockerfilePath,
          stampSupabaseSchemaHeader('FROM supabase/postgres:17.6.1.136\n'),
          'utf8'
        );
        const cleanResult = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
        expect(cleanResult.status).toBe('passed');
        expect(cleanResult.summary.errors).toBe(0);
      } finally {
        resetAuditConfig();
      }
    });

    it('activates and scans .dockerignore in clean CI checkout when only .dockerignore exists (no Dockerfile/compose)', async () => {
      fs.writeFileSync(path.join(tmpDir, '.dockerignore'), CANONICAL_DOCKERIGNORE_CONTENT, 'utf8');
      const prevRunId = process.env['AUDIT_COVERAGE_RUN_ID'];
      const prevRunMode = process.env['AUDIT_COVERAGE_RUN_MODE'];
      process.env['AUDIT_COVERAGE_RUN_ID'] = `test-docker-ci-${Date.now()}`;
      process.env['AUDIT_COVERAGE_RUN_MODE'] = 'full';
      try {
        const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
        expect(result.status).toBe('passed');
        expect(result.summary.errors).toBe(0);
        const ledgerPath = path.join(
          tmpDir,
          'scratch',
          'audits',
          'coverage',
          'validate_docker_config.json'
        );
        const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')) as {
          scanned: string[];
        };
        expect(ledger.scanned).toContain('.dockerignore');
      } finally {
        if (prevRunId === undefined) delete process.env['AUDIT_COVERAGE_RUN_ID'];
        else process.env['AUDIT_COVERAGE_RUN_ID'] = prevRunId;
        if (prevRunMode === undefined) delete process.env['AUDIT_COVERAGE_RUN_MODE'];
        else process.env['AUDIT_COVERAGE_RUN_MODE'] = prevRunMode;
      }
    });

    it('activates when supabaseDocker.enabled is true in clean CI checkout without generated artifacts on disk', async () => {
      fs.writeFileSync(
        path.join(tmpDir, '.dockerignore'),
        `${CANONICAL_DOCKERIGNORE_CONTENT}\nsupabase/docker\nsupabase/generated\nsupabase/.env*\n`,
        'utf8'
      );

      setAuditConfig(
        defineAuditConfig({
          name: 'Supabase CI Clean Checkout',
          supabaseDocker: {
            enabled: true,
            projectSlug: 'demo',
            upstreamRef: 'master',
            supabaseDir: 'supabase',
            masterEnvFile: '.env',
            postgres: { expectedMajor: 17 },
            profiles: {
              remote: {
                enabled: true,
                includeLogs: false,
                image: { user: 'u', repo: 'r', tag: 'latest' },
                volumes: { shared: 's', dbData: 'd', dbConfig: 'c', storage: 'st' },
                security: { bindLoopback: true }
              }
            }
          }
        })
      );

      try {
        const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
        expect(result.status).toBe('passed');
        expect(result.summary.errors).toBe(0);
      } finally {
        resetAuditConfig();
      }
    });
  });

  describe('Docker & Compose Governance Canaries (Phase 4)', () => {
    it('Scenario 1: detects all 10 new governance rules and missing **/.npmrc', async () => {
      fs.writeFileSync(
        path.join(tmpDir, '.dockerignore'),
        'node_modules\n.git\nscratch\n.env*\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        [
          'FROM node:latest',
          'ARG NPM_TOKEN=literal-secret',
          'COPY .npmrc ./',
          'RUN npm ci && npm run build',
          'CMD npm start'
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'compose.yaml'),
        [
          'services:',
          '  api:',
          '    image: node:latest',
          '    depends_on:',
          '      - db',
          '  db:',
          '    image: postgres:latest',
          '    environment:',
          '      POSTGRES_PASSWORD: devpassword'
        ].join('\n'),
        'utf8'
      );

      const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
      expect(result.status).toBe('failed');
      const ruleIds = new Set(result.findings.map((f) => f.ruleId));

      expect(ruleIds.has('dockerignore-missing-pattern')).toBe(true);
      expect(ruleIds.has('docker-missing-buildkit-syntax')).toBe(true);
      expect(ruleIds.has('docker-unpinned-base-image')).toBe(true);
      expect(ruleIds.has('docker-missing-multistage')).toBe(true);
      expect(ruleIds.has('docker-root-runtime-user')).toBe(true);
      expect(ruleIds.has('docker-secret-in-image')).toBe(true);
      expect(ruleIds.has('docker-missing-cache-mount')).toBe(true);
      expect(ruleIds.has('docker-shell-form-entrypoint')).toBe(true);
      expect(ruleIds.has('docker-compose-unpinned-image')).toBe(true);
      expect(ruleIds.has('docker-compose-hardcoded-secret')).toBe(true);
      expect(ruleIds.has('docker-compose-unhealthy-depends')).toBe(true);
    });

    it('Scenario 2: passes cleanly on multi-stage distroless:nonroot@sha256 + Compose stack', async () => {
      const digest = 'a'.repeat(64);
      fs.writeFileSync(path.join(tmpDir, '.dockerignore'), CANONICAL_DOCKERIGNORE_CONTENT, 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        [
          '# syntax=docker/dockerfile:1',
          'FROM node:26-slim AS deps',
          'RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev',
          'FROM node:26-slim AS build',
          'RUN --mount=type=cache,target=/root/.npm npm ci && npm run build',
          `FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:${digest}`,
          'COPY --from=deps /app/node_modules ./node_modules',
          'COPY --from=build /app/dist ./dist',
          'HEALTHCHECK CMD ["node", "-e", "process.exit(0)"]',
          'CMD ["dist/index.js"]'
        ].join('\n'),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'compose.yaml'),
        [
          'services:',
          '  api:',
          '    build:',
          '      context: .',
          '      dockerfile: Dockerfile',
          '    environment:',
          '      DB_PASSWORD: ${DB_PASSWORD}',
          '    depends_on:',
          '      db:',
          '        condition: service_healthy',
          '  db:',
          '    image: postgres:17.2-alpine',
          '    environment:',
          '      POSTGRES_PASSWORD: ${DB_PASSWORD}',
          '    healthcheck:',
          '      test: ["CMD-SHELL", "pg_isready -U postgres"]'
        ].join('\n'),
        'utf8'
      );

      const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
      expect(result.status).toBe('passed');
      expect(result.summary.errors).toBe(0);
    });

    it('Scenario 3: idempotently auto-fixes .dockerignore and # syntax= preserving BOM and # escape=', async () => {
      fs.writeFileSync(path.join(tmpDir, '.dockerignore'), 'node_modules\n.git\n', 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '\uFEFF# escape=`\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );

      const fixResult = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).fix();
      expect(fixResult.status).toBe('passed');

      const dfAfterFirst = fs.readFileSync(path.join(tmpDir, 'Dockerfile'), 'utf8');
      expect(dfAfterFirst.startsWith('\uFEFF# syntax=docker/dockerfile:1\n# escape=`\n')).toBe(
        true
      );

      const ignoreAfterFirst = fs.readFileSync(path.join(tmpDir, '.dockerignore'), 'utf8');
      expect(ignoreAfterFirst).toContain('**/.npmrc');

      // Second fix is idempotent
      await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).fix();
      expect(fs.readFileSync(path.join(tmpDir, 'Dockerfile'), 'utf8')).toBe(dfAfterFirst);
      expect(fs.readFileSync(path.join(tmpDir, '.dockerignore'), 'utf8')).toBe(ignoreAfterFirst);
    });

    it('Scenario 4: skips when no active Docker context exists', async () => {
      fs.writeFileSync(path.join(tmpDir, 'package.json'), '{"name":"plain"}\n', 'utf8');
      const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
      expect(result.status).toBe('skipped');
    });

    it('Scenario 5: excludes supabaseDir and config.docker.exemptFiles / ignoreGlobs', async () => {
      fs.mkdirSync(path.join(tmpDir, 'supabase', 'docker'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'supabase', 'docker', 'Dockerfile'),
        'FROM supabase/postgres:latest\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile.dev'),
        'FROM node:latest\nCMD npm run dev\n',
        'utf8'
      );
      fs.mkdirSync(path.join(tmpDir, 'ops', 'ignored'), { recursive: true });
      fs.writeFileSync(
        path.join(tmpDir, 'ops', 'ignored', 'Dockerfile'),
        'FROM node:latest\n',
        'utf8'
      );

      setAuditConfig(
        defineAuditConfig({
          name: 'Docker Exclusions Test',
          docker: {
            enabled: true,
            exemptFiles: ['Dockerfile.dev'],
            ignoreGlobs: ['ops/ignored/**']
          },
          supabaseDocker: {
            enabled: false,
            supabaseDir: 'supabase'
          }
        })
      );

      try {
        const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
        expect(result.status).toBe('skipped');
      } finally {
        resetAuditConfig();
      }
    });

    it('Scenario 6: respects config.docker.enabled=false and requireComposeHealthchecks=false', async () => {
      fs.writeFileSync(path.join(tmpDir, '.dockerignore'), CANONICAL_DOCKERIGNORE_CONTENT, 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'Dockerfile'),
        '# syntax=docker/dockerfile:1\nFROM node:26-alpine\nUSER node\n',
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'compose.yaml'),
        [
          'services:',
          '  api:',
          '    image: node:26-alpine',
          '    depends_on:',
          '      - db',
          '  db:',
          '    image: postgres:17.2-alpine'
        ].join('\n'),
        'utf8'
      );

      setAuditConfig(
        defineAuditConfig({
          name: 'Docker Toggles Off',
          docker: {
            enabled: false,
            requireComposeHealthchecks: false
          }
        })
      );

      try {
        const disabledResult = await new ValidateDockerConfigAuditor({
          projectRoot: tmpDir
        }).audit();
        expect(disabledResult.status).toBe('skipped');
      } finally {
        resetAuditConfig();
      }

      setAuditConfig(
        defineAuditConfig({
          name: 'Docker Healthchecks Off',
          docker: {
            enabled: true,
            requireComposeHealthchecks: false
          }
        })
      );

      try {
        const noHealthResult = await new ValidateDockerConfigAuditor({
          projectRoot: tmpDir
        }).audit();
        expect(noHealthResult.status).toBe('passed');
      } finally {
        resetAuditConfig();
      }
    });

    it('Scenario 7: reports Dockerfile and compose.yaml violations even when .dockerignore is missing', async () => {
      fs.writeFileSync(path.join(tmpDir, 'Dockerfile'), 'FROM node:latest\n', 'utf8');
      fs.writeFileSync(
        path.join(tmpDir, 'compose.yaml'),
        'services:\n  app:\n    image: node:latest\n',
        'utf8'
      );

      const result = await new ValidateDockerConfigAuditor({ projectRoot: tmpDir }).audit();
      expect(result.status).toBe('failed');
      const ruleIds = new Set(result.findings.map((f) => f.ruleId));
      expect(ruleIds.has('dockerignore-missing')).toBe(true);
      expect(ruleIds.has('docker-unpinned-base-image')).toBe(true);
      expect(ruleIds.has('docker-compose-unpinned-image')).toBe(true);
    });
  });
});
