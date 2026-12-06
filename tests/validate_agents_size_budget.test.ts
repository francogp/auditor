/**
 * tests/validate_agents_size_budget.test.ts
 *
 * Dedicated unit & integration test suite for AgentsSizeBudgetAuditor:
 * - Clean path: compact root AGENTS.md passes with 0 violations.
 * - Safe byte cap (> 18,000 bytes): emits warning `agents-root-exceeds-safe-bytes`.
 * - Hard Antigravity cap (> 24,000 bytes): emits error `agents-root-exceeds-max-bytes`.
 * - Recommended lines (> 150 lines): emits warning `agents-root-exceeds-recommended-lines`.
 * - read_file tool limits (> 800 lines or > 46,080 bytes): emits error `agents-root-exceeds-readfile-limit`.
 * - Token budget (> 5,000 estimated tokens): emits warning `agents-root-exceeds-token-budget`.
 * - Inline @[label](path) expansion: sums included file bytes and emits `agents-root-inline-include-expansion`.
 * - Modularization suggestions: detects dense sections (> 6,000 B) and long lines (> 1,000 B).
 * - Real repository case: runs against current root AGENTS.md without modifying it.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  AGENTS_MAX_BYTES,
  AGENTS_RECOMMENDED_MAX_LINES,
  AGENTS_SAFE_BYTES,
  MODULARIZATION_LONG_LINE_BYTES_THRESHOLD,
  MODULARIZATION_SECTION_BYTES_THRESHOLD,
  READ_FILE_MAX_BYTES,
  READ_FILE_MAX_LINES
} from '../src/analyzers/agentsSizeBudgetAnalyzer.ts';
import { defineAuditConfig, resetAuditConfig, setAuditConfig } from '../src/core/auditConfig.ts';
import {
  AgentsSizeBudgetAuditor,
  AGENTS_SIZE_BUDGET_RULES
} from '../src/suites/documentation/validate_agents_size_budget.ts';

function buildMinimalAgentsMd(body = '- Keep rules concise.'): string {
  return [
    '# Purpose',
    '',
    'Core repository rules.',
    '',
    '## Ownership',
    '',
    'Core Maintainers.',
    '',
    '## Local Contracts',
    '',
    body,
    '',
    '## Work Guidance',
    '',
    '- Run `npm test` before merge.',
    '',
    '## Verification',
    '',
    '- `npm run auditor:lint`',
    '',
    '## Child DOX Index',
    '',
    '- [`src/AGENTS.md`](./src/AGENTS.md)'
  ].join('\n');
}

describe('AgentsSizeBudgetAuditor', () => {
  let tempDir: string;

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auditor-agents-budget-'));
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    resetAuditConfig();
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('exposes declared rule IDs and manifest metadata correctly', () => {
    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    expect(auditor.ruleIds).toEqual(AGENTS_SIZE_BUDGET_RULES);
    const manifest = auditor.toManifest();
    expect(manifest.id).toBe('validate_agents_size_budget');
    expect(manifest.family).toBe('documentation');
    for (const ruleId of AGENTS_SIZE_BUDGET_RULES) {
      expect(manifest.rules[ruleId]).toBeDefined();
    }
  });

  it('exports all expected rule IDs and passes on a compact root AGENTS.md', async () => {
    expect(AGENTS_SIZE_BUDGET_RULES).toHaveLength(7);
    fs.writeFileSync(path.join(tempDir, 'AGENTS.md'), buildMinimalAgentsMd(), 'utf8');

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('passed');
    expect(result.findings).toHaveLength(0);
  });

  it('passes cleanly with 0 findings when root AGENTS.md does not exist', async () => {
    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('passed');
    expect(result.findings).toHaveLength(0);
  });

  it('emits warning when root AGENTS.md exceeds 18,000 bytes safety cap', async () => {
    const chunk = `- Short rule line with padding ${'x'.repeat(160)}.\n`;
    const body = chunk.repeat(Math.ceil((AGENTS_SAFE_BYTES + 500) / chunk.length));
    fs.writeFileSync(path.join(tempDir, 'AGENTS.md'), buildMinimalAgentsMd(body), 'utf8');

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();
    const ruleIds = result.findings.map((v) => v.ruleId);

    expect(ruleIds).toContain('agents-root-exceeds-safe-bytes');
    expect(ruleIds).not.toContain('agents-root-exceeds-max-bytes');
    const safeViolation = result.findings.find(
      (v) => v.ruleId === 'agents-root-exceeds-safe-bytes'
    );
    expect(safeViolation?.severity).toBe('warning');
  });

  it('emits error when root AGENTS.md exceeds 24,000 bytes Antigravity cap', async () => {
    const chunk = `- Rule entry ${'a'.repeat(180)}.\n`;
    const body = chunk.repeat(Math.ceil((AGENTS_MAX_BYTES + 1000) / chunk.length));
    fs.writeFileSync(path.join(tempDir, 'AGENTS.md'), buildMinimalAgentsMd(body), 'utf8');

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    expect(result.status).toBe('failed');
    const maxViolation = result.findings.find((v) => v.ruleId === 'agents-root-exceeds-max-bytes');
    expect(maxViolation?.severity).toBe('error');
    expect(result.findings.map((v) => v.ruleId)).toContain('agents-root-exceeds-token-budget');
  });

  it('emits warning when root AGENTS.md exceeds 150 recommended lines', async () => {
    const lines = Array.from({ length: AGENTS_RECOMMENDED_MAX_LINES + 10 }, (_, i) => `- R${i}`);
    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      buildMinimalAgentsMd(lines.join('\n')),
      'utf8'
    );

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();

    const lineViolation = result.findings.find(
      (v) => v.ruleId === 'agents-root-exceeds-recommended-lines'
    );
    expect(lineViolation).toBeDefined();
    expect(lineViolation?.severity).toBe('warning');
  });

  it('emits error when root AGENTS.md exceeds read_file limits (800 lines or 46,080 bytes)', async () => {
    const lines = Array.from({ length: READ_FILE_MAX_LINES + 5 }, (_, i) => `- R${i}`);
    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      buildMinimalAgentsMd(lines.join('\n')),
      'utf8'
    );

    const auditorLines = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const resLines = await auditorLines.audit();
    expect(
      resLines.findings.find((v) => v.ruleId === 'agents-root-exceeds-readfile-limit')?.severity
    ).toBe('error');

    // Now test byte threshold (> 46,080 bytes) with fewer than 800 lines
    const bigLine = `- ${'b'.repeat(READ_FILE_MAX_BYTES + 500)}`;
    fs.writeFileSync(path.join(tempDir, 'AGENTS.md'), buildMinimalAgentsMd(bigLine), 'utf8');
    const auditorBytes = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const resBytes = await auditorBytes.audit();
    expect(
      resBytes.findings.find((v) => v.ruleId === 'agents-root-exceeds-readfile-limit')?.severity
    ).toBe('error');
  });

  it('expands @[label](path) includes when computing total byte budget', async () => {
    fs.writeFileSync(
      path.join(tempDir, 'spec.md'),
      `# Spec\n${'z'.repeat(AGENTS_MAX_BYTES)}\n`,
      'utf8'
    );
    const rootContent = buildMinimalAgentsMd('- Included spec: @[spec](./spec.md)');
    fs.writeFileSync(path.join(tempDir, 'AGENTS.md'), rootContent, 'utf8');

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();
    const ruleIds = result.findings.map((v) => v.ruleId);

    expect(ruleIds).toContain('agents-root-inline-include-expansion');
    expect(ruleIds).toContain('agents-root-exceeds-max-bytes');
  });

  it('emits actionable modularization suggestions for oversized sections and dense lines', async () => {
    const longBullet = `- **Dense Contract**: ${'w'.repeat(MODULARIZATION_LONG_LINE_BYTES_THRESHOLD + 50)}`;
    const extraBullets = Array.from(
      { length: 12 },
      (_, i) =>
        `- **Rule ${i}**: ${'k'.repeat(Math.ceil(MODULARIZATION_SECTION_BYTES_THRESHOLD / 10))}`
    ).join('\n');

    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      buildMinimalAgentsMd(`${longBullet}\n${extraBullets}`),
      'utf8'
    );

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();
    const hints = result.findings.filter(
      (v) => v.ruleId === 'agents-root-modularization-opportunity'
    );

    expect(hints.length).toBeGreaterThan(0);
    expect(hints[0]?.severity).toBe('warning');
    expect(hints.some((h) => h.message.includes('Local Contracts'))).toBe(true);
  });

  it('does not emit modularization false positives for canonical framework mandates', async () => {
    const canonicalMandate1 = `- **Config-Consultation-First & Prohibition on Unilateral Config Changes**: ${'a'.repeat(1150)}`;
    const canonicalMandate2 = `- **Absolute Prohibition on Backward-Compatible Code & Loud Failure Mandate**: ${'b'.repeat(1150)}`;
    const canonicalMandate3 = `- **Absolute Prohibition on Suppressing, Silencing, Nullifying, or Bypassing Audit Rules & Zero-Tolerance Fake Pass Mandate**: ${'c'.repeat(1150)}`;
    const canonicalMandate4 = `- **Dependency Immutability Mandate & Categorical Prohibition on Mutating \`node_modules/\`**: ${'d'.repeat(1150)}`;
    const canonicalMandate5 = `- **PreToolUse Hook Invariance Mandate & Absolute Prohibition on PreToolUse Bypass Workarounds**: ${'e'.repeat(1150)}`;
    const canonicalMandate6 = `- **Universal English Documentation Default Mandate & Language Governance (\`validate_documentation_language\`)**: ${'f'.repeat(1150)}`;

    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      buildMinimalAgentsMd(
        [
          canonicalMandate1,
          canonicalMandate2,
          canonicalMandate3,
          canonicalMandate4,
          canonicalMandate5,
          canonicalMandate6
        ].join('\n')
      ),
      'utf8'
    );

    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const result = await auditor.audit();
    const hints = result.findings.filter(
      (v) => v.ruleId === 'agents-root-modularization-opportunity'
    );

    expect(hints).toHaveLength(0);
  });

  it('respects custom documentation.agentsSizeBudget overrides for other AI agents', async () => {
    const lines = Array.from({ length: 180 }, (_, i) => `- Custom rule ${i}: ${'x'.repeat(120)}`);
    fs.writeFileSync(
      path.join(tempDir, 'AGENTS.md'),
      buildMinimalAgentsMd(lines.join('\n')),
      'utf8'
    );

    // Fails under Antigravity defaults (> 24,000 B, > 150 lines, > 5,000 tokens)
    const defaultAuditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const defaultResult = await defaultAuditor.audit();
    expect(defaultResult.status).toBe('failed');

    // Passes when configured with custom thresholds (e.g., 32 KiB agent budget)
    setAuditConfig(
      defineAuditConfig({
        name: 'custom-agent-budget',
        documentation: {
          enabled: true,
          language: 'en',
          chatLanguage: 'es',
          agentsSizeBudget: {
            safeBytes: 28_000,
            maxBytes: 32_768,
            recommendedMaxLines: 250,
            maxEstimatedTokens: 8_500,
            modularizationSectionBytes: 30_000,
            modularizationLongLineBytes: 2_000
          }
        }
      }),
      tempDir
    );

    const customAuditor = new AgentsSizeBudgetAuditor({ projectRoot: tempDir });
    const customResult = await customAuditor.audit();
    expect(customResult.status).toBe('passed');
    expect(customResult.findings).toHaveLength(0);
  });

  it('validates the real repository root AGENTS.md as a live test case', async () => {
    const repoRoot = process.cwd();
    const auditor = new AgentsSizeBudgetAuditor({ projectRoot: repoRoot });
    const result = await auditor.audit();

    const errors = result.findings.filter((v) => v.severity === 'error');
    expect(errors).toHaveLength(0);

    // Current root AGENTS.md (~13.6 KB, 57 lines) has dense Local Contracts lines
    // that are canonical framework mandates and must not trigger false positives.
    const modularizationHints = result.findings.filter(
      (v) => v.ruleId === 'agents-root-modularization-opportunity'
    );
    expect(modularizationHints).toHaveLength(0);
  });
});
