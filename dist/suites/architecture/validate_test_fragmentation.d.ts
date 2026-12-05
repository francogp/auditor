/**
 * scripts/auditors/architecture/validate_test_fragmentation.ts
 *
 * TEST ANTI-FRAGMENTATION & JSDOM GOVERNANCE AUDITOR (Node.js 26+ Native)
 *
 * Enforces test suite architecture standards across the test suite:
 *   - Prevents proliferation of micro-files (< 60 lines or configurable minimum).
 *   - Encourages domain-cohesive test suites (300-800 lines) to eliminate
 *     Vitest worker thread setup/teardown and module boot overhead.
 *   - Detects unnecessary @vitest-environment jsdom annotations on tests that do not
 *     mount Vue components or use browser DOM globals, saving ~250ms per suite.
 *   - Generates test suite size distribution analytics (summary=true).
 *
 * Usage:
 *   npm run validate:test-fragmentation
 *   npm run validate:test-fragmentation:summary
 */
import { FileScanAuditor, FileScanRootsOptions } from "../../core/auditorBase.js";
export declare const TEST_FRAGMENTATION_RULES: readonly ["no-fragmented-tests", "unnecessary-jsdom"];
export type TestFragmentationRuleId = (typeof TEST_FRAGMENTATION_RULES)[number];
export declare const MIN_TEST_FILE_LINES = 60;
export declare const DISTRIBUTION_SMALL_MAX_LINES = 300;
export declare const DISTRIBUTION_TARGET_MAX_LINES = 800;
export declare const DISTRIBUTION_OVERSIZED_MIN_LINES = 1200;
/**
 * Whitelist of legitimately standalone runners, process wrappers, container benchmarks,
 * and isolated Vue SFC view mounting specs that are exempt from the 60-line floor.
 */
export declare const TEST_FRAGMENTATION_WHITELIST: ReadonlySet<string>;
export interface TestSuiteDistribution {
  micro: number;
  small: number;
  target: number;
  oversized: number;
  other: number;
  totalTestFiles: number;
  totalTestLines: number;
}
export declare class TestFragmentationAuditor extends FileScanAuditor<TestFragmentationRuleId> {
  private readonly minTestLines;
  private readonly fragmentationWhitelist;
  private distribution;
  constructor(options?: FileScanRootsOptions);
  getDistribution(): Readonly<TestSuiteDistribution>;
  protected scanFile(relPath: string, content: string): void;
  private checkMicroTestFragmentation;
  private checkUnnecessaryJsdom;
  runAudit(): Promise<void>;
  printDistributionSummary(): void;
}