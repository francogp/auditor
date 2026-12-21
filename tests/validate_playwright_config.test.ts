import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import { validateAuditorConstruction } from '../src/core/auditorContractConformance.ts';
import {
  ValidatePlaywrightConfigAuditor,
  PLAYWRIGHT_CONFIG_RULES,
  CANONICAL_PLAYWRIGHT_CONFIG_CONTENT
} from '../src/suites/architecture/validate_playwright_config.ts';

describe('ValidatePlaywrightConfigAuditor', () => {
  let tmpDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-playwright-test-'));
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
      const auditor = new ValidatePlaywrightConfigAuditor({ projectRoot: tmpDir });
      validateAuditorConstruction(auditor);
      expect(auditor.id).toBe('validate_playwright_config');
      expect(auditor.family).toBe('architecture');
      expect(auditor.ruleIds).toEqual(PLAYWRIGHT_CONFIG_RULES);
      expect(auditor.description.length).toBeLessThanOrEqual(60);
    });
  });

  describe('Conditional Applicability', () => {
    it('skips cleanly without errors or findings if no Playwright dependency or e2e folder exists', async () => {
      const auditor = new ValidatePlaywrightConfigAuditor({ projectRoot: tmpDir });
      const result = await auditor.audit();

      expect(result.status).toBe('skipped');
      expect(result.summary.errors).toBe(0);
      expect(result.findings).toHaveLength(0);
    });
  });

  describe('Clean Path Execution', () => {
    it('passes with zero errors on canonical baseline configuration when Playwright is declared', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' } }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'playwright.config.ts'),
        CANONICAL_PLAYWRIGHT_CONFIG_CONTENT,
        'utf8'
      );

      const auditor = new ValidatePlaywrightConfigAuditor({ projectRoot: tmpDir });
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
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' } }),
        'utf8'
      );
      const configPath = path.join(tmpDir, 'playwright.config.ts');
      expect(fs.existsSync(configPath)).toBe(false);

      // Check mode
      const checkAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(checkResult.summary.errors).toBe(1);
      expect(checkResult.findings[0]?.ruleId).toBe('playwright-config-missing');

      // Fix mode
      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);
      expect(fs.existsSync(configPath)).toBe(true);

      const content = fs.readFileSync(configPath, 'utf8');
      expect(content).toContain('defineConfig');
      expect(content).not.toContain('devices');
      expect(content).toContain('timeout: 30000');

      const oxlintBin = path.resolve(process.cwd(), 'node_modules', 'oxlint', 'bin', 'oxlint');
      expect(fs.existsSync(oxlintBin)).toBe(true);
      const lintOutput = execFileSync(
        process.execPath,
        [oxlintBin, '-D', 'no-unused-vars', 'playwright.config.ts'],
        { cwd: tmpDir, encoding: 'utf8' }
      );
      expect(lintOutput).not.toContain('no-unused-vars');
    });

    it('detects and auto-removes unused "devices" import while preserving used "devices"', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' } }),
        'utf8'
      );
      const configPath = path.join(tmpDir, 'playwright.config.ts');
      const withUnusedDevices = [
        "import { defineConfig, devices } from '@playwright/test';",
        'export default defineConfig({',
        "  testDir: './e2e',",
        '  timeout: 30000,',
        "  reporter: [['list']],",
        "  use: { trace: 'on-first-retry' }",
        '});',
        ''
      ].join('\n');
      fs.writeFileSync(configPath, withUnusedDevices, 'utf8');

      const checkAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(
        checkResult.findings.some(
          (f) => f.ruleId === 'playwright-config-missing-setting' && f.message.includes('devices')
        )
      ).toBe(true);

      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      const repaired = fs.readFileSync(configPath, 'utf8');
      expect(repaired).not.toContain('devices');
      expect(repaired).toContain("import { defineConfig } from '@playwright/test';");

      // Preserve devices when actually referenced
      const withUsedDevices = [
        "import { defineConfig, devices } from '@playwright/test';",
        'export default defineConfig({',
        "  testDir: './e2e',",
        '  timeout: 30000,',
        "  reporter: [['list']],",
        "  use: { trace: 'on-first-retry' },",
        "  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }]",
        '});',
        ''
      ].join('\n');
      fs.writeFileSync(configPath, withUsedDevices, 'utf8');
      const usedAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const usedResult = await usedAuditor.audit();
      expect(usedResult.status).toBe('passed');
      expect(usedResult.summary.errors).toBe(0);

      // Remove entire import declaration when devices is the sole named import
      const soleDevicesImport = [
        "import { devices } from '@playwright/test';",
        'export default {',
        "  testDir: './e2e',",
        '  timeout: 30000,',
        "  reporter: [['list']],",
        "  use: { trace: 'on-first-retry' }",
        '};',
        ''
      ].join('\n');
      fs.writeFileSync(configPath, soleDevicesImport, 'utf8');
      const soleFixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      await soleFixAuditor.fix();
      const soleRepaired = fs.readFileSync(configPath, 'utf8');
      expect(soleRepaired).not.toContain('devices');
      expect(soleRepaired).not.toContain("from '@playwright/test'");
    });

    it('Canary 2 (Anti-Castration Mandate): detects missing timeout or reporter and repairs in fix mode', async () => {
      fs.mkdirSync(path.join(tmpDir, 'e2e'), { recursive: true });
      const configPath = path.join(tmpDir, 'playwright.config.ts');
      const degraded = [
        "import { defineConfig } from '@playwright/test';",
        'export default defineConfig({',
        "  testDir: './e2e'",
        '});'
      ].join('\n');
      fs.writeFileSync(configPath, degraded, 'utf8');

      // Check mode
      const checkAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const violations = checkResult.findings.filter(
        (f) => f.ruleId === 'playwright-config-missing-setting'
      );
      // missing timeout (1), reporter (1), use.trace (1) => 3
      expect(violations).toHaveLength(3);

      // Fix mode
      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.summary.errors).toBe(0);

      const repaired = fs.readFileSync(configPath, 'utf8');
      expect(repaired).toContain('timeout: 30000');
      expect(repaired).toContain('reporter:');
      expect(repaired).toContain('trace:');
    });

    it('Canary 3 (Legacy Runner Migration): detects npx vite in webServer.command and migrates to vp dev in fix mode', async () => {
      fs.mkdirSync(path.join(tmpDir, 'tests/e2e'), { recursive: true });
      const configPath = path.join(tmpDir, 'playwright.config.ts');
      const legacyCmd = 'npx ' + 'vite --port 5173';
      const legacyConfig = CANONICAL_PLAYWRIGHT_CONFIG_CONTENT.replace(
        '});',
        `  ,webServer: { command: '${legacyCmd}' }\n});`
      );
      fs.writeFileSync(configPath, legacyConfig, 'utf8');

      const checkAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      expect(
        checkResult.findings.some((f) => f.ruleId === 'playwright-config-missing-setting')
      ).toBe(true);

      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath
      });
      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);

      const repaired = fs.readFileSync(configPath, 'utf8');
      expect(repaired).toContain('vp dev --port 5173');
    });

    it('detects playwright-browser-missing when Chromium executable is absent and auto-installs in fix mode', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' } }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'playwright.config.ts'),
        CANONICAL_PLAYWRIGHT_CONFIG_CONTENT,
        'utf8'
      );

      const fakeBinary = path.join(tmpDir, 'ms-playwright/chromium/chrome');
      let installerCalls = 0;

      const checkAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => fakeBinary,
        browserInstaller: () => {
          installerCalls++;
        }
      });
      const checkResult = await checkAuditor.audit();
      expect(checkResult.status).toBe('failed');
      const missingFinding = checkResult.findings.find(
        (f) => f.ruleId === 'playwright-browser-missing'
      );
      expect(missingFinding).toBeDefined();
      expect(missingFinding?.fixable).toBe(true);
      expect(missingFinding?.remediationPhase).toBe('setup');
      expect(missingFinding?.message).toContain('npm exec -- playwright install chromium');
      expect(installerCalls).toBe(0);

      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => fakeBinary,
        browserInstaller: () => {
          installerCalls++;
          fs.mkdirSync(path.dirname(fakeBinary), { recursive: true });
          fs.writeFileSync(fakeBinary, 'binary', 'utf8');
        }
      });
      const fixResult = await fixAuditor.fix();
      expect(installerCalls).toBe(1);
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);
    });

    it('never invokes browserInstaller in fix mode when project has no Playwright context', async () => {
      let installerCalls = 0;
      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => null,
        browserInstaller: () => {
          installerCalls++;
        }
      });

      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('skipped');
      expect(installerCalls).toBe(0);
    });

    it('never invokes browserInstaller in fix mode when Chromium executable already exists', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' } }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'playwright.config.ts'),
        CANONICAL_PLAYWRIGHT_CONFIG_CONTENT,
        'utf8'
      );

      let installerCalls = 0;
      const fixAuditor = new ValidatePlaywrightConfigAuditor({
        projectRoot: tmpDir,
        browserExecutableResolver: () => process.execPath,
        browserInstaller: () => {
          installerCalls++;
        }
      });

      const fixResult = await fixAuditor.fix();
      expect(fixResult.status).toBe('passed');
      expect(fixResult.summary.errors).toBe(0);
      expect(installerCalls).toBe(0);
    });

    it('skips playwright-browser-missing cleanly in production/deploy environments (AUDITOR_ENV=production) without requiring Chromium binary', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ devDependencies: { '@playwright/test': '^1.50.0' } }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(tmpDir, 'playwright.config.ts'),
        CANONICAL_PLAYWRIGHT_CONFIG_CONTENT,
        'utf8'
      );

      const prevEnv = process.env.AUDITOR_ENV;
      process.env.AUDITOR_ENV = 'production';
      let installerCalls = 0;
      try {
        const missingBinaryPath = path.join(tmpDir, 'missing-chromium-binary');
        const prodAuditor = new ValidatePlaywrightConfigAuditor({
          projectRoot: tmpDir,
          browserExecutableResolver: () => missingBinaryPath,
          browserInstaller: () => {
            installerCalls++;
          }
        });

        const checkResult = await prodAuditor.audit();
        expect(checkResult.status).toBe('passed');
        expect(checkResult.summary.errors).toBe(0);

        const fixResult = await prodAuditor.fix();
        expect(fixResult.status).toBe('passed');
        expect(installerCalls).toBe(0);
      } finally {
        if (prevEnv === undefined) {
          delete process.env.AUDITOR_ENV;
        } else {
          process.env.AUDITOR_ENV = prevEnv;
        }
      }
    });
  });
});
