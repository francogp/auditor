/**
 * src/suites/documentation/validate_agents_size_budget.ts
 *
 * ROOT AGENTS.MD SIZE, CONTEXT BUDGET & MODULARIZATION AUDITOR (Node.js 26+ Native)
 *
 * Enforces Antigravity and Context Engineering size limits on root `AGENTS.md`:
 *   1. Safe byte ceiling (18,000 B warning) and hard Antigravity cap (24,000 B error).
 *   2. Recommended line count (150 lines warning) and read_file limits (800 lines / 46,080 B error).
 *   3. Estimated token budget share (5,000 tokens warning out of 20,000 defaultRulesBudget).
 *   4. Inline @[label](path) expansion detection.
 *   5. Actionable modularization hints for dense sections and long single-line bullets.
 */

import { enableCompileCache } from 'node:module';

import {
  DEFAULT_AGENTS_SIZE_BUDGET,
  analyzeRootAgentsBudget,
  type AgentsLongLineMetric,
  type AgentsSectionMetric,
  type AgentsSizeBudgetMetrics
} from '../../analyzers/agentsSizeBudgetAnalyzer.ts';
import { getAuditConfig } from '../../core/auditConfig.ts';
import type { AuditAgentsSizeBudgetConfig } from '../../core/auditConfigTypes.ts';
import {
  BaseAuditor,
  createRuleCapabilities,
  createUniformRemediationPhases
} from '../../core/auditorBase.ts';

enableCompileCache();

type AgentsSizeBudgetRuleId =
  | 'agents-root-exceeds-safe-bytes'
  | 'agents-root-exceeds-max-bytes'
  | 'agents-root-exceeds-recommended-lines'
  | 'agents-root-exceeds-readfile-limit'
  | 'agents-root-exceeds-token-budget'
  | 'agents-root-inline-include-expansion'
  | 'agents-root-modularization-opportunity';

export const AGENTS_SIZE_BUDGET_RULES: readonly AgentsSizeBudgetRuleId[] = [
  'agents-root-exceeds-safe-bytes',
  'agents-root-exceeds-max-bytes',
  'agents-root-exceeds-recommended-lines',
  'agents-root-exceeds-readfile-limit',
  'agents-root-exceeds-token-budget',
  'agents-root-inline-include-expansion',
  'agents-root-modularization-opportunity'
] as const;

interface AgentsSizeBudgetAuditorOptions {
  projectRoot?: string;
}

/**
 * Validates root `AGENTS.md` byte size, line limits, token budget, and modularization.
 */
export class AgentsSizeBudgetAuditor extends BaseAuditor<AgentsSizeBudgetRuleId> {
  public constructor(options: AgentsSizeBudgetAuditorOptions = {}) {
    const projectRoot = options.projectRoot || process.cwd();
    super({
      ruleFixers: {},
      projectRoot,
      coverage: { include: ['AGENTS.md'] },
      usesThirdPartyTool: false,
      requiredPermissions: [],
      ruleCapabilities: createRuleCapabilities(AGENTS_SIZE_BUDGET_RULES, {
        speed: 'light',
        phase: 'normal',
        md: true,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      id: 'validate_agents_size_budget',
      name: 'Root AGENTS.md Size & Budget Validator',
      description: 'Validates root AGENTS.md size and budget',
      family: 'documentation',
      packageName: 'DOX',
      configKey: 'documentation.enabled',
      defaultConfig: { enabled: true },
      criticalConfig: {},
      icon: '📏',
      ruleIds: AGENTS_SIZE_BUDGET_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(AGENTS_SIZE_BUDGET_RULES, 'polish'),
      ruleDescriptions: {
        'agents-root-exceeds-safe-bytes': 'Root AGENTS.md exceeds safe byte cap',
        'agents-root-exceeds-max-bytes': 'Root AGENTS.md exceeds max byte cap',
        'agents-root-exceeds-recommended-lines': 'Root AGENTS.md exceeds line limit',
        'agents-root-exceeds-readfile-limit': 'Root AGENTS.md exceeds read_file limit',
        'agents-root-exceeds-token-budget': 'Root AGENTS.md exceeds token budget',
        'agents-root-inline-include-expansion': 'Inline @include expands byte budget',
        'agents-root-modularization-opportunity': 'Section or line can be modularized'
      },
      ruleRemediations: {
        'agents-root-exceeds-safe-bytes':
          '📖 REMEDIATION GUIDE: agents-root-exceeds-safe-bytes\n' +
          '1. Root Cause: Root `AGENTS.md` exceeds the configured `documentation.agentsSizeBudget.safeBytes` margin (default 18,000 B, 75% of Antigravity 24 KB cap).\n' +
          '2. Diagnosis: Inspect heavy sections and inline `@[label](path)` includes.\n' +
          '3. Canonical Solution: Apply 3-tier progressive disclosure by moving detailed contracts to `docs/` or `.agents/skills/<skill>/references/`, or adjust `documentation.agentsSizeBudget.safeBytes` for other AI agents.\n' +
          '4. Example:\n' +
          '   - Move subsystem tables to `.agents/skills/auditor/references/architecture-contracts-catalog.md` and link with standard Markdown.',
        'agents-root-exceeds-max-bytes':
          '📖 REMEDIATION GUIDE: agents-root-exceeds-max-bytes\n' +
          '1. Root Cause: Root `AGENTS.md` exceeds the configured `documentation.agentsSizeBudget.maxBytes` cap (default 24,000 B) and will be silently truncated at line boundaries.\n' +
          '2. Diagnosis: Check `Expanded Bytes` metric (raw file + expanded `@[label](path)` includes).\n' +
          '3. Canonical Solution: Trim root `AGENTS.md` below `safeBytes` by extracting reference catalogs to `docs/` and procedural steps to `SKILL.md`, or configure `maxBytes` for another agent.\n' +
          '4. Example:\n' +
          '   - Keep only universal invariants and top-level child links in root `AGENTS.md`.',
        'agents-root-exceeds-recommended-lines':
          '📖 REMEDIATION GUIDE: agents-root-exceeds-recommended-lines\n' +
          '1. Root Cause: Root `AGENTS.md` exceeds `documentation.agentsSizeBudget.recommendedMaxLines` (default 150 lines), increasing context noise and lost-in-the-middle risk.\n' +
          '2. Diagnosis: Review line counts per section.\n' +
          '3. Canonical Solution: Condense verbose lists and delegate directory-specific instructions to child `AGENTS.md` files, or adjust `recommendedMaxLines`.\n' +
          '4. Example:\n' +
          '   - Move subsystem rules from root `AGENTS.md` to `src/<module>/AGENTS.md`.',
        'agents-root-exceeds-readfile-limit':
          '📖 REMEDIATION GUIDE: agents-root-exceeds-readfile-limit\n' +
          '1. Root Cause: Root `AGENTS.md` exceeds `documentation.agentsSizeBudget.readFileMaxLines` / `readFileMaxBytes` single-call limits (default 800 lines / 46,080 B).\n' +
          '2. Diagnosis: Agents cannot read the file in one tool call without pagination.\n' +
          '3. Canonical Solution: Split large specifications into `docs/` or `references/` files.\n' +
          '4. Example:\n' +
          '   - Extract long rule catalogs into `docs/<topic>.md`.',
        'agents-root-exceeds-token-budget':
          '📖 REMEDIATION GUIDE: agents-root-exceeds-token-budget\n' +
          '1. Root Cause: Root `AGENTS.md` exceeds `documentation.agentsSizeBudget.maxEstimatedTokens` (default 5,000 tokens, 25% of Antigravity 20,000-token `defaultRulesBudget`).\n' +
          '2. Diagnosis: Combined with child `AGENTS.md` and global rules, this risks pointer demotion.\n' +
          '3. Canonical Solution: Keep root `AGENTS.md` as a lean routing table and move deep specs to on-demand skills/references, or adjust `maxEstimatedTokens`.\n' +
          '4. Example:\n' +
          '   - Replace multi-paragraph rules with concise bullet invariants + reference links.',
        'agents-root-inline-include-expansion':
          '📖 REMEDIATION GUIDE: agents-root-inline-include-expansion\n' +
          '1. Root Cause: Root `AGENTS.md` uses `@[label](path)` syntax, which Antigravity expands inline before applying the `maxBytes` cut.\n' +
          '2. Diagnosis: Locate `@[label](path)` directives in root `AGENTS.md`.\n' +
          '3. Canonical Solution: Replace `@[label](path)` with standard Markdown links `[label](./path.md)` for on-demand reading.\n' +
          '4. Example:\n' +
          '   - Change `@[catalog](./docs/catalog.md)` to `[catalog](./docs/catalog.md)`.',
        'agents-root-modularization-opportunity':
          '📖 REMEDIATION GUIDE: agents-root-modularization-opportunity\n' +
          '1. Root Cause: A section (`> modularizationSectionBytes`, default 6,000 B) or single line (`> modularizationLongLineBytes`, default 1,000 B) in root `AGENTS.md` concentrates excessive context weight.\n' +
          '2. Diagnosis: Inspect the reported section/line metrics.\n' +
          '3. Canonical Solution: Extract detailed contracts to `docs/` or `.agents/skills/*/references/`, workflows to `SKILL.md`, and local rules to child `AGENTS.md`.\n' +
          '4. Example:\n' +
          '   - Summarize a long bullet into 2 lines and link to `references/architecture-contracts-catalog.md`.'
      }
    });
  }

  public override async runAudit(): Promise<void> {
    if (this.isSuiteGatingDisabled('Documentation disabled in config')) {
      return;
    }
    const config = getAuditConfig(this.projectRoot);
    const budget = config.documentation?.agentsSizeBudget ?? DEFAULT_AGENTS_SIZE_BUDGET;
    const report = analyzeRootAgentsBudget(this.projectRoot, budget.modularizationLongLineBytes);
    if (!report.exists) {
      this.context.setMetric('Root AGENTS.md Status', 'Not Found (skipped)');
      return;
    }
    this.recordScanned('AGENTS.md');

    this.context.setMetric('Root AGENTS.md Bytes', `${report.rawBytes}`);
    this.context.setMetric('Expanded Bytes', `${report.expandedBytes}`);
    this.context.setMetric('Root AGENTS.md Lines', `${report.lineCount}`);
    this.context.setMetric('Estimated Tokens', `${report.estimatedTokens}`);

    this.checkByteAndReadFileLimits(report, budget);
    this.checkLineAndTokenBudgets(report, budget);
    this.checkInlineIncludes(report.inlineIncludes, budget);
    const hintCount = this.emitModularizationSuggestions(report.sections, report.longLines, budget);
    this.context.setMetric('Modularization Hints', `${hintCount}`);
  }

  private checkByteAndReadFileLimits(
    report: AgentsSizeBudgetMetrics,
    budget: AuditAgentsSizeBudgetConfig
  ): void {
    const { rawBytes, expandedBytes, lineCount } = report;
    this.runSubAuditorSync('agents-root-exceeds-readfile-limit', () => {
      if (rawBytes > budget.readFileMaxBytes || lineCount > budget.readFileMaxLines) {
        this.addViolation({
          ruleId: 'agents-root-exceeds-readfile-limit',
          severity: 'error',
          file: 'AGENTS.md',
          line: 1,
          message: `Root AGENTS.md (${rawBytes} B, ${lineCount} lines) exceeds read_file single-read limits (${budget.readFileMaxBytes} B / ${budget.readFileMaxLines} lines).`
        });
      }
    });

    this.runSubAuditorSync('agents-root-exceeds-max-bytes', () => {
      if (expandedBytes > budget.maxBytes) {
        this.addViolation({
          ruleId: 'agents-root-exceeds-max-bytes',
          severity: 'error',
          file: 'AGENTS.md',
          line: 1,
          message: `Root AGENTS.md expanded size (${expandedBytes} B) exceeds configured ${budget.maxBytes} B cap and will be silently truncated.`
        });
      }
    });

    this.runSubAuditorSync('agents-root-exceeds-safe-bytes', () => {
      if (expandedBytes <= budget.maxBytes && expandedBytes > budget.safeBytes) {
        this.addViolation({
          ruleId: 'agents-root-exceeds-safe-bytes',
          severity: 'warning',
          file: 'AGENTS.md',
          line: 1,
          message: `Root AGENTS.md expanded size (${expandedBytes} B) exceeds configured ${budget.safeBytes} B safety margin.`
        });
      }
    });
  }

  private checkLineAndTokenBudgets(
    report: AgentsSizeBudgetMetrics,
    budget: AuditAgentsSizeBudgetConfig
  ): void {
    const { lineCount, estimatedTokens } = report;
    this.runSubAuditorSync('agents-root-exceeds-recommended-lines', () => {
      if (lineCount > budget.recommendedMaxLines) {
        this.addViolation({
          ruleId: 'agents-root-exceeds-recommended-lines',
          severity: 'warning',
          file: 'AGENTS.md',
          line: 1,
          message: `Root AGENTS.md has ${lineCount} lines (recommended <= ${budget.recommendedMaxLines} lines for focused context).`
        });
      }
    });

    this.runSubAuditorSync('agents-root-exceeds-token-budget', () => {
      if (estimatedTokens > budget.maxEstimatedTokens) {
        this.addViolation({
          ruleId: 'agents-root-exceeds-token-budget',
          severity: 'warning',
          file: 'AGENTS.md',
          line: 1,
          message: `Root AGENTS.md (~${estimatedTokens} tokens) exceeds configured ${budget.maxEstimatedTokens} token budget.`
        });
      }
    });
  }

  private checkInlineIncludes(
    inlineIncludes: readonly { label: string; target: string; line: number; bytes: number }[],
    budget: AuditAgentsSizeBudgetConfig
  ): void {
    this.runSubAuditorSync('agents-root-inline-include-expansion', () => {
      for (const inc of inlineIncludes) {
        this.addViolation({
          ruleId: 'agents-root-inline-include-expansion',
          severity: 'warning',
          file: 'AGENTS.md',
          line: inc.line,
          message: `Inline include @[${inc.label}](${inc.target}) adds ${inc.bytes} B before the ${budget.maxBytes} B cut. Replace with standard Markdown link [${inc.label}](${inc.target}).`
        });
      }
    });
  }

  private emitModularizationSuggestions(
    sections: readonly AgentsSectionMetric[],
    longLines: readonly AgentsLongLineMetric[],
    budget: AuditAgentsSizeBudgetConfig
  ): number {
    let hints = 0;

    this.runSubAuditorSync('agents-root-modularization-opportunity', () => {
      for (const section of sections) {
        if (section.modularizableBytes > budget.modularizationSectionBytes) {
          hints++;
          this.addViolation({
            ruleId: 'agents-root-modularization-opportunity',
            severity: 'warning',
            file: 'AGENTS.md',
            line: section.startLine,
            message: `Section "${section.heading}" has ${section.modularizableBytes} B of project-specific content (> ${budget.modularizationSectionBytes} B). ${section.recommendation}`
          });
        }
      }

      for (const denseLine of longLines) {
        hints++;
        this.addViolation({
          ruleId: 'agents-root-modularization-opportunity',
          severity: 'warning',
          file: 'AGENTS.md',
          line: denseLine.line,
          message: `Line ${denseLine.line} in "${denseLine.section}" is ${denseLine.bytes} B (> ${budget.modularizationLongLineBytes} B). Split into concise bullets or move details to docs/ or references/.`
        });
      }
    });

    return hints;
  }
}

await BaseAuditor.runCliIfMain(import.meta.url, new AgentsSizeBudgetAuditor());
