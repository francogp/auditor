/**
 * tests/skills_conformance.test.ts
 *
 * Automated conformance testing for all skills in `.agents/skills/`
 * according to the canonical `skill-creator` standard:
 * 1. Every skill must have a valid `SKILL.md`
 * 2. YAML frontmatter must parse cleanly without syntax errors
 * 3. Required metadata (`name`, `description`) must be present and non-empty
 * 4. Skill `name` must match the parent directory name
 * 5. Primary `SKILL.md` must not exceed 500 lines (3-tier progressive disclosure)
 */

import fs from 'node:fs';
import path from 'node:path';

import { describe, it, expect } from 'vite-plus/test';
import yaml from 'yaml';

import { isLockedSkillPath } from '../src/core/auditorBase.ts';
import { FALLOW_RULE_REMEDIATIONS } from '../src/suites/architecture/validate_fallow.ts';
import {
  CANONICAL_MANDATE_SNIPPET_EN,
  CANONICAL_MANDATE_SNIPPET_ES
} from '../src/suites/documentation/validate_agents_config_mandate.ts';

const SKILLS_ROOT = path.resolve(import.meta.dirname, '../.agents/skills');

function getDiscoveredSkills(): string[] {
  if (!fs.existsSync(SKILLS_ROOT)) return [];
  return fs
    .readdirSync(SKILLS_ROOT, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

function readSkillFile(relativePath: string): string {
  return fs.readFileSync(path.join(SKILLS_ROOT, relativePath), 'utf8');
}

describe('Skill Creator Conformance & Frontmatter Verification', () => {
  const skills = getDiscoveredSkills();

  it('discovers skills in .agents/skills directory', () => {
    expect(skills.length).toBeGreaterThan(0);
  });

  for (const skillName of skills) {
    describe(`Skill: ${skillName}`, () => {
      const skillDir = path.join(SKILLS_ROOT, skillName);
      const skillMdPath = path.join(skillDir, 'SKILL.md');

      it('has SKILL.md file present', () => {
        expect(fs.existsSync(skillMdPath)).toBe(true);
      });

      it('does not exceed 500 lines in SKILL.md (3-tier progressive disclosure)', () => {
        if (isLockedSkillPath(skillMdPath)) {
          // Vendor locked skills from upstream ecosystem are immutable external assets
          return;
        }
        const content = fs.readFileSync(skillMdPath, 'utf8');
        const lineCount = content.split(/\r?\n/).length;
        expect(lineCount).toBeLessThanOrEqual(500);
      });

      it('contains valid, parseable YAML frontmatter with name and description', () => {
        const content = fs.readFileSync(skillMdPath, 'utf8');
        expect(content.startsWith('---')).toBe(true);

        const parts = content.split('---');
        expect(parts.length).toBeGreaterThanOrEqual(3);

        const frontmatterRaw = parts[1]!;
        let parsed: Record<string, unknown> | null = null;
        expect(() => {
          parsed = yaml.parse(frontmatterRaw);
        }).not.toThrow();

        expect(parsed).toBeDefined();
        expect(typeof parsed).toBe('object');
        expect(parsed).not.toBeNull();

        const data = parsed as unknown as Record<string, unknown>;

        // Verify name
        expect(typeof data.name).toBe('string');
        expect((data.name as string).trim().length).toBeGreaterThan(0);
        expect(data.name).toBe(skillName);

        // Verify description
        expect(typeof data.description).toBe('string');
        expect((data.description as string).trim().length).toBeGreaterThan(10);
      });
    });
  }
});

describe('Loop & Evidence Checklist Contracts', () => {
  it('defines a thin, non-duplicative run-checklist-template.md with backticked placeholders', () => {
    const templatePath = path.join(
      SKILLS_ROOT,
      'execute-plan-loop',
      'references',
      'run-checklist-template.md'
    );
    expect(fs.existsSync(templatePath)).toBe(true);

    const content = fs.readFileSync(templatePath, 'utf8');
    const lines = content.split(/\r?\n/);
    expect(lines.length).toBeLessThanOrEqual(80);

    expect(content).toContain('## Canonical `update_steps` Titles');
    expect(content).toContain('## Stage Gates');
    expect(content).toContain('## Hard Closure Gate');
    expect(content).toContain('Evidence:');

    // MD033 safety: no bare <...> placeholders outside backticks
    const withoutBackticks = content.replace(/`[^`]*`/g, '');
    expect(withoutBackticks).not.toMatch(/<[a-zA-Z][^>]*>/);

    // Anti-duplication: template must not hardcode child skill internals
    for (const forbidden of [
      'LCPBreakdown',
      'frame-sampler-snippet',
      'Standards',
      'Spec',
      'auto accept'
    ]) {
      expect(content).not.toContain(forbidden);
    }
  });

  it('wires run-checklist-template.md, run_checklist.md, and Hard Closure Gate in parent orchestrators', () => {
    const executePlan = readSkillFile('execute-plan-loop/SKILL.md');
    expect(executePlan).toContain('references/run-checklist-template.md');
    expect(executePlan).toContain('run_checklist.md');
    expect(executePlan).toContain('Hard Closure Gate');
    expect(executePlan).toContain('HALT');

    const implLoop = readSkillFile('implementation-loop/SKILL.md');
    expect(implLoop).toContain('run-checklist-template.md');
    expect(implLoop).toContain('run_checklist.md');
    expect(implLoop).toContain('Hard Closure Gate');
    expect(implLoop).toContain('N/A — no UI modified');
    expect(implLoop).toContain('HALT');
  });

  it('defines Exit Evidence Contract and run_checklist.md updates in all delegated skills', () => {
    const fixImpl = readSkillFile('fix-implementation-loop/SKILL.md');
    expect(fixImpl).toContain('## Exit Evidence Contract');
    expect(fixImpl).toContain('run_checklist.md');
    expect(fixImpl).toContain('last_edit_round');
    expect(fixImpl).toContain('Hard Closure Gate');
    expect(fixImpl).not.toContain('../egm-review-loop/SKILL.md');

    const codeReviewLoop = readSkillFile('code-review-loop/SKILL.md');
    expect(codeReviewLoop).toContain('## Exit Evidence Contract');
    expect(codeReviewLoop).toContain('run_checklist.md');
    expect(codeReviewLoop).toMatch(/after.*last.*edit/i);
    expect(codeReviewLoop).toMatch(/subagent.*ID/i);
    expect(codeReviewLoop).toContain('ask_question');

    const safeCommitLoop = readSkillFile('safe-commit-loop/SKILL.md');
    expect(safeCommitLoop).toContain('## Exit Evidence Contract');
    expect(safeCommitLoop).toContain('run_checklist.md');
    expect(safeCommitLoop).toContain('tag=none');
    expect(safeCommitLoop).toContain('HALT');
  });

  it('enforces isolatedContext auto-auth, visual verification, Exit Evidence, and close_page in debug-optimize-loop', () => {
    const debugOpt = readSkillFile('debug-optimize-loop/SKILL.md');
    expect(debugOpt.split(/\r?\n/).length).toBeLessThanOrEqual(500);

    for (const mcpTool of ['new_page', 'close_page', 'fill', 'fill_form', 'wait_for']) {
      expect(debugOpt).toContain(mcpTool);
    }

    expect(debugOpt).toContain('### Fresh Build & Runtime Sync Gate');
    expect(debugOpt).toContain('docker compose up -d --build');
    expect(debugOpt).toContain('Build/Runtime');
    expect(debugOpt).toContain('### Isolated Context & Authentication Gate');
    expect(debugOpt).toContain('ask_question');
    expect(debugOpt).toContain('isolatedContext');
    expect(debugOpt).toContain('take_snapshot');
    expect(debugOpt).toContain('take_screenshot');
    expect(debugOpt).toContain('.env');
    expect(debugOpt).toContain('list_console_messages');
    expect(debugOpt).toContain('## Exit Evidence Contract');
    expect(debugOpt).toContain('skill=read');
    expect(debugOpt).toContain('isolatedContext=');
    expect(debugOpt).toContain('traces=');
    expect(debugOpt).toContain('**Exit Evidence**:');
    expect(debugOpt).toContain('run_checklist.md');
    expect(debugOpt).toContain('HALT');

    const gateIdx = debugOpt.indexOf('### Gate Decision');
    expect(gateIdx).toBeGreaterThan(-1);
    const gateSection = debugOpt.slice(gateIdx, gateIdx + 200);
    expect(gateSection).toContain('HALT');

    const execLoop = readSkillFile('execute-plan-loop/SKILL.md');
    expect(execLoop).toContain('Pre-Stage 3 Gate');
  });

  it('enforces autonomous exhaustive repair and modularization without premature halts on solvable defects', () => {
    const sliceSection = (content: string, startMarker: string, endMarker: string): string => {
      const start = content.indexOf(startMarker);
      expect(start).toBeGreaterThan(-1);
      const end = content.indexOf(endMarker, start);
      expect(end).toBeGreaterThan(start);
      return content.slice(start, end);
    };

    const safeCommit = readSkillFile('safe-commit/SKILL.md');
    const sequentialIdx = safeCommit.indexOf('## ⚡ Sequential');
    expect(sequentialIdx).toBeGreaterThan(-1);
    const safeCommitCaution = safeCommit.slice(0, sequentialIdx);
    const safeCommitLines = safeCommit.split(/\r?\n/);
    const safeCommitMandateRow = safeCommitLines.find((line) =>
      line.includes('Autonomous Exhaustive Repair & Modularization Mandate')
    );
    const safeCommitCategoricalRow = safeCommitLines.find((line) =>
      line.includes('Categorical Prohibition on Modifying or Turning Off Audit Configurations')
    );
    const safeCommitRepair = sliceSection(
      safeCommit,
      '### Repair Protocol',
      '**✓ Completion gate**:'
    );
    expect(safeCommitCaution).toMatch(/MUST be fixed and modularized directly in source code/i);
    expect(safeCommitCaution).toMatch(/objectively impossible to resolve in source code/i);
    expect(safeCommitMandateRow).toBeDefined();
    expect(safeCommitMandateRow).toContain('fallow-refactoring-targets');
    expect(safeCommitMandateRow).toContain('Split high-impact file');
    expect(safeCommitMandateRow).toMatch(/risk of regressions/i);
    expect(safeCommitMandateRow).toMatch(/objectively impossible to resolve in source code/i);
    expect(safeCommitMandateRow).not.toContain('genuinely unavoidable exemption');
    expect(safeCommitCategoricalRow).toBeDefined();
    expect(safeCommitCategoricalRow).toMatch(/objectively impossible to resolve in source code/i);
    expect(safeCommitRepair).toContain('Split high-impact file');
    expect(safeCommitRepair).toMatch(/never halting to ask permission/i);

    const safeCommitLoop = readSkillFile('safe-commit-loop/SKILL.md');
    expect(safeCommitLoop).toContain('Autonomous Exhaustive Repair & Modularization');
    expect(safeCommitLoop).toContain('fallow-refactoring-targets');
    expect(safeCommitLoop).toContain('Split high-impact file');
    expect(safeCommitLoop).toMatch(/objectively impossible to resolve in source code/i);

    const auditorSkill = readSkillFile('auditor/SKILL.md');
    expect(auditorSkill.split(/\r?\n/).length).toBeLessThanOrEqual(500);
    const configConsultationLine = auditorSkill
      .split(/\r?\n/)
      .find((line) => line.includes('Config-Consultation-First & Zero Config Tampering Mandate'));
    const fallowSection = sliceSection(auditorSkill, '### 20. Fallow', '### 21.');
    expect(configConsultationLine).toBeDefined();
    expect(configConsultationLine).toMatch(/objectively impossible to resolve in source code/i);
    expect(configConsultationLine).toMatch(/NEVER.*halt.*config relaxations/i);
    expect(configConsultationLine).toContain('Split high-impact file');
    expect(fallowSection).toContain('fallow-refactoring-targets');
    expect(fallowSection).toContain('Split high-impact file');
    expect(fallowSection).toMatch(/never halting repair loops/i);

    const errorTriage = readSkillFile('auditor/references/error-triage-guide.md');
    const fallowTriageSection = sliceSection(
      errorTriage,
      '### 9. `fallow-refactoring-targets`',
      '### 10.'
    );
    expect(fallowTriageSection).toMatch(/modulariz/i);
    expect(fallowTriageSection).toMatch(/without halting|never halt/i);
    expect(fallowTriageSection).toMatch(/objectively impossible/i);

    const remediation = FALLOW_RULE_REMEDIATIONS['fallow-refactoring-targets'];
    expect(remediation).not.toContain(
      'In monolithic systems or authorized coordinators, gating can be tuned'
    );
    expect(remediation).toMatch(/Resolve in Source Code First/i);
    expect(remediation).toMatch(/without halting a repair loop/i);
    expect(remediation).toMatch(/objectively impossible/i);

    expect(CANONICAL_MANDATE_SNIPPET_EN).toContain('fallow-refactoring-targets');
    expect(CANONICAL_MANDATE_SNIPPET_EN).toMatch(/without halting to ask permission/i);
    expect(CANONICAL_MANDATE_SNIPPET_EN).toMatch(
      /objectively impossible to resolve in source code/i
    );
    expect(CANONICAL_MANDATE_SNIPPET_ES).toContain('fallow-refactoring-targets');
    expect(CANONICAL_MANDATE_SNIPPET_ES).toMatch(/sin detenerse a pedir permiso/i);
    expect(CANONICAL_MANDATE_SNIPPET_ES).toMatch(
      /objetivamente imposible de resolver en el código fuente/i
    );

    const ruleFile = fs.readFileSync(
      path.resolve(SKILLS_ROOT, '../rules/auditor-execution-hygiene.md'),
      'utf8'
    );
    expect(ruleFile).toMatch(/Resolve solvable defects directly in source code without halting/i);
    expect(ruleFile).toContain('Split high-impact file');
    expect(ruleFile).toMatch(/objectively impossible to resolve in source code/i);
    expect(ruleFile).not.toContain('genuinely unavoidable exemption');
  });
});

describe('Recommended Workflow Guide Templates', () => {
  const templates = [
    'auditor/references/recommended-workflow-guide.md',
    'auditor/references/recommended-workflow-guide.es.md'
  ] as const;

  it('links recommended-workflow-guide.md from auditor/SKILL.md', () => {
    const skillContent = readSkillFile('auditor/SKILL.md');
    expect(skillContent).toContain('./references/recommended-workflow-guide.md');
  });

  for (const relPath of templates) {
    it(`validates structure, Mermaid diagrams, and MD033 safety in ${relPath}`, () => {
      const fullPath = path.join(SKILLS_ROOT, relPath);
      expect(fs.existsSync(fullPath)).toBe(true);

      const content = readSkillFile(relPath);
      const mermaidBlocks = content.match(/```mermaid/g) ?? [];
      expect(mermaidBlocks).toHaveLength(6);
      expect(content).toContain('subgraph PLAN_BOX');
      expect(content).toContain('subgraph EXEC_BOX');

      expect(content).toContain('npm run auditor:mutation');
      expect(content).toContain('./fallow-mutation-guide.md');

      const withoutCode = content.replace(/`{3,}[\s\S]*?`{3,}/g, '').replace(/`[^`]*`/g, '');
      expect(withoutCode).not.toMatch(/<[a-zA-Z][^>]*>/);
    });
  }
});
