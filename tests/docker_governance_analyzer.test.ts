import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  analyzeDockerGovernance,
  prependBuildkitSyntaxHeader
} from '../src/analyzers/dockerGovernanceAnalyzer.ts';

describe('dockerGovernanceAnalyzer', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-docker-gov-'));
  });

  afterEach(() => {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* non-fatal test cleanup */
    }
  });

  it('handles line continuations, heredocs, :debug-nonroot rejection, and @sha256 without :nonroot', () => {
    const digest = 'b'.repeat(64);
    fs.writeFileSync(
      path.join(tmpDir, 'Dockerfile.debug'),
      [
        '# syntax=docker/dockerfile:1',
        'FROM node:26-slim AS build',
        'RUN <<EOF',
        'echo "FROM fake:latest"',
        'EOF',
        'FROM gcr.io/distroless/nodejs26-debian13:debug-nonroot',
        'CMD ["dist/index.js"]'
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(
      path.join(tmpDir, 'Dockerfile.digestOnly'),
      [
        '# syntax=docker/dockerfile:1',
        `FROM gcr.io/distroless/nodejs26-debian13@sha256:${digest}`,
        'CMD ["dist/index.js"]'
      ].join('\n'),
      'utf8'
    );

    const findings = analyzeDockerGovernance({
      projectRoot: tmpDir,
      dockerfilePaths: ['Dockerfile.debug', 'Dockerfile.digestOnly'],
      composePaths: [],
      requireComposeHealthchecks: true
    });

    expect(
      findings.some(
        (f) => f.file === 'Dockerfile.debug' && f.ruleId === 'docker-unpinned-base-image'
      )
    ).toBe(true);
    expect(
      findings.some(
        (f) => f.file === 'Dockerfile.digestOnly' && f.ruleId === 'docker-root-runtime-user'
      )
    ).toBe(true);
  });

  it('supports FROM scratch, FROM ${ARG}, apk add --no-cache, and valueless ARG', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'Dockerfile'),
      [
        '# syntax=docker/dockerfile:1',
        'ARG BASE_IMAGE=alpine:3.20',
        'FROM ${BASE_IMAGE} AS builder',
        'ARG NPM_TOKEN',
        'ENV PRIMARY_KEY=id',
        'ENV TOKEN_TTL=3600',
        'RUN apk add --no-cache curl',
        'FROM scratch',
        'COPY --from=builder /usr/bin/curl /curl',
        'ENTRYPOINT ["/curl"]'
      ].join('\n'),
      'utf8'
    );

    const findings = analyzeDockerGovernance({
      projectRoot: tmpDir,
      dockerfilePaths: ['Dockerfile'],
      composePaths: [],
      requireComposeHealthchecks: true
    });

    expect(findings).toHaveLength(0);
  });

  it('handles Compose list-form environment, ${VAR:-default}, build-only services, sidecars, and malformed YAML', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'compose.clean.yml'),
      [
        'services:',
        '  migrator:',
        '    build: .',
        '    environment:',
        '      - DB_PASSWORD=${DB_PASSWORD:-devpass}',
        '      - CACHE_KEY_PREFIX=app',
        '  api:',
        '    build:',
        '      context: .',
        '      args:',
        '        NODE_ENV: production',
        '    depends_on:',
        '      migrator:',
        '        condition: service_completed_successfully',
        '      api-health:',
        '        condition: service_healthy',
        '  api-health:',
        '    image: curlimages/curl:8.10.1',
        '    network_mode: "service:api"',
        '    healthcheck:',
        '      test: ["CMD", "curl", "-f", "http://localhost:8080/health"]'
      ].join('\n'),
      'utf8'
    );

    fs.writeFileSync(path.join(tmpDir, 'compose.bad.yml'), 'services:\n  api: [\n', 'utf8');

    const cleanFindings = analyzeDockerGovernance({
      projectRoot: tmpDir,
      dockerfilePaths: [],
      composePaths: ['compose.clean.yml'],
      requireComposeHealthchecks: true
    });
    expect(cleanFindings).toHaveLength(0);

    const badFindings = analyzeDockerGovernance({
      projectRoot: tmpDir,
      dockerfilePaths: [],
      composePaths: ['compose.bad.yml'],
      requireComposeHealthchecks: true
    });
    expect(badFindings).toHaveLength(1);
    expect(badFindings[0]?.ruleId).toBe('docker-compose-unpinned-image');
    expect(badFindings[0]?.message).toContain('Malformed Compose YAML');
  });

  it('prependBuildkitSyntaxHeader is idempotent and preserves BOM and # escape=', () => {
    const input = '\uFEFF# escape=`\r\nFROM node:26-alpine\r\n';
    const first = prependBuildkitSyntaxHeader(input);
    expect(first).toBe(
      '\uFEFF# syntax=docker/dockerfile:1\r\n# escape=`\r\nFROM node:26-alpine\r\n'
    );
    expect(prependBuildkitSyntaxHeader(first)).toBe(first);
  });

  it('recognizes Dockerfile exec HEALTHCHECK via scalar build: ./api and build: { context }', () => {
    fs.mkdirSync(path.join(tmpDir, 'api'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'api', 'Dockerfile'),
      [
        '# syntax=docker/dockerfile:1',
        'FROM gcr.io/distroless/nodejs26-debian13:nonroot',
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
        '    build: ./api',
        '  worker:',
        '    image: node:26-alpine',
        '    depends_on:',
        '      api:',
        '        condition: service_healthy'
      ].join('\n'),
      'utf8'
    );

    const findings = analyzeDockerGovernance({
      projectRoot: tmpDir,
      dockerfilePaths: ['api/Dockerfile'],
      composePaths: ['compose.yaml'],
      requireComposeHealthchecks: true
    });
    expect(findings).toHaveLength(0);
  });
});
