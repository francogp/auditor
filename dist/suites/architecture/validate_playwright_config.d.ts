/**
 * src/suites/architecture/validate_playwright_config.ts
 *
 * PLAYWRIGHT E2E CONFIGURATION & HYGIENE AUDITOR (Node.js 26+ Native)
 *
 * Enforces standardized end-to-end testing configurations across Playwright suites:
 *   1. Conditionally active only when @playwright/test is declared in package.json or an e2e directory exists.
 *   2. Guarantees playwright.config.ts exists on disk; auto-scaffolds in --fix mode.
 *   3. Enforces standard baseline directives:
 *      - timeout (bounded execution time)
 *      - reporter (structured output)
 *      - trace / screenshot on failure
 */
import { AuditorConfigFileRequirement } from "../../core/auditContract.js";
import { BaseAuditor } from "../../core/auditorBase.js";
export declare const PLAYWRIGHT_CONFIG_RULES: readonly ["playwright-config-missing", "playwright-config-missing-setting", "playwright-browser-missing"];
export type PlaywrightConfigRuleId = (typeof PLAYWRIGHT_CONFIG_RULES)[number];
export declare const CANONICAL_PLAYWRIGHT_CONFIG_LINES: readonly ["import { defineConfig, devices } from '@playwright/test';", "", "export default defineConfig({", "  testDir: './e2e',", "  timeout: 30000,", "  expect: {", "    timeout: 5000", "  },", "  fullyParallel: true,", "  forbidOnly: !!process.env.CI,", "  retries: process.env.CI ? 2 : 0,", "  workers: process.env.CI ? 1 : undefined,", "  reporter: [['html', { open: 'never' }], ['list']],", "  use: {", "    trace: 'on-first-retry',", "    screenshot: 'only-on-failure'", "  }", "});", ""];
export declare const CANONICAL_PLAYWRIGHT_CONFIG_CONTENT: string;
export declare function isPlaywrightProjectContext(projectRoot: string): boolean;
export declare const PLAYWRIGHT_CONFIG_REQUIREMENT: AuditorConfigFileRequirement<PlaywrightConfigRuleId>;
export interface PlaywrightConfigAuditorOptions {
  readonly projectRoot?: string;
  readonly configFile?: string;
  readonly browserExecutableResolver?: (projectRoot: string) => string | null;
  readonly browserInstaller?: (projectRoot: string) => void;
}
export declare class ValidatePlaywrightConfigAuditor extends BaseAuditor<PlaywrightConfigRuleId> {
  private readonly browserExecutableResolver;
  private readonly browserInstaller;
  constructor(options?: PlaywrightConfigAuditorOptions);
  runAudit(): Promise<void>;
}