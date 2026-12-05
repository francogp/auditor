/**
 * @file report_test_coverage.ts
 * @description AUDITOR TEST COVERAGE CLI (Node.js 26+)
 * Canonical test execution coverage reporting, analysis, and verification tool.
 * Evaluates Istanbul/V8 coverage JSON, aggregates directory metrics, detects untracked files,
 * displays uncovered line ranges, and gates pull requests / commits.
 */
export declare function runTestCoverageReport(projectRoot?: string): Promise<void>;