/**
 * packages/auditor/src/core/markdownReport.ts
 *
 * Markdown audit report generator for CI/CD and disk dumps.
 */
import { StandardAuditResult } from "./auditContract.js";
export declare function renderMarkdownReport(results: StandardAuditResult[], suitesPassed: number, totalDurationMs: number): string;