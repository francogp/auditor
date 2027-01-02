/**
 * packages/auditor/tests/validate_agents_config_mandate.test.ts
 *
 * Dedicated unit test suite for AgentsConfigMandateAuditor:
 * - Clean path: AGENTS.md with all mandatory architecture contracts passes with 0 errors and 'passed' status.
 * - Negative paths: Missing config mandate, missing backward-compat mandate, or missing fake-pass mandate reports corresponding rule.
 * - Missing file: Project missing AGENTS.md reports errors for all declared mandate rules.
 * - Auto-fix: Fix mode injects canonical mandate snippets under ## Local Contracts and modernizes outdated ones.
 * - Bilingual: Validates Spanish vs English modes and repairs cross-language mandates in-place.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { describe, it, expect, beforeEach, afterEach } from 'vite-plus/test';

import {
  AgentsConfigMandateAuditor,
  AGENTS_CONFIG_MANDATE_RULES,
  CANONICAL_MANDATE_SNIPPET_EN,
  CANONICAL_BACKWARD_COMPAT_SNIPPET_EN,
  CANONICAL_FAKE_PASS_SNIPPET_EN,
  CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES,
  CANONICAL_CHAT_LANGUAGE_SNIPPET_ES_CHAT_ES,
  CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN,
  CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN,
  CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN,
  CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_ES,
  CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN,
  CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_ES,
  CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN,
  CANONICAL_PRETOOLUSE_GUARD_SNIPPET_ES,
  containsConfigAntiTamperingMandate,
  containsBackwardCompatMandate,
  containsFakePassMandate,
  containsChatLanguageMandate,
  containsOfficialToolsMandate,
  containsArchitectureMandate,
  containsDependencyImmutabilityMandate,
  containsPreToolUseGuardMandate
} from '../src/suites/documentation/validate_agents_config_mandate.ts';
import { DocumentationLanguageAuditor } from '../src/suites/documentation/validate_documentation_language.ts';

function countOccurrences(content: string, substring: string): number {
  if (!substring) return 0;
  return (content.match(new RegExp(substring.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || [])
    .length;
}

function createValidAgentsMd(extraContract = ''): string {
  return `# Purpose

Core engine documentation and architectural boundary index.

## Ownership

Architecture & Tooling Engineers.

## Local Contracts

- **Domain Agnostic**: Zero coupling to utility billing or specific host business domains.
${CANONICAL_MANDATE_SNIPPET_EN}
${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}
${CANONICAL_FAKE_PASS_SNIPPET_EN}
${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}
${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}
${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}
${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}
${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}
${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}
${extraContract}

## Work Guidance

- Follow clean code practices.

## Verification

- Run test: npm test

## Child DOX Index

- _This directory contains isolated modules with no subdirectories._
`;
}

function createMissingMandatesAgentsMd(): string {
  return `# Purpose

Core engine documentation and architectural boundary index.

## Ownership

Architecture & Tooling Engineers.

## Local Contracts

- **Domain Agnostic**: Zero coupling to utility billing or specific host business domains.
- **Strict Node 26 Execution**: Native execution only.

## Work Guidance

- Follow clean code practices.

## Verification

- Run test: npm test

## Child DOX Index

- _This directory contains isolated modules with no subdirectories._
`;
}

function createOutdatedMandatesAgentsMd(): string {
  return `# Purpose

Core engine documentation and architectural boundary index.

## Ownership

Architecture & Tooling Engineers.

## Local Contracts

- **Domain Agnostic**: Zero coupling to utility billing or specific host business domains.
- **Prohibition on Modifying or Disabling Configurations Without Prior Programmer Consultation**: Developers and AI agents are strictly prohibited from disabling, turning off, altering, or modifying auditor configurations (\`.auditor/audit.config.ts\`, \`eslint.config.js\`, \`.stylelintrc.json\`, \`.fallowrc.json\`) when encountering errors or warnings without consulting and obtaining explicit prior authorization from the human programmer.
- **Backward-Compatible Code**: Shims should generally be avoided.
- **Suppressing Rules**: Rules should not be silenced.

## Work Guidance

- Follow clean code practices.
`;
}

describe('AgentsConfigMandateAuditor', () => {
  const scratchDir = path.resolve(process.cwd(), 'scratch/test_mandate_' + crypto.randomUUID());

  beforeEach(() => {
    process.env.AUDIT_SUBPROCESS = 'true';
    fs.mkdirSync(scratchDir, { recursive: true });
  });

  afterEach(() => {
    delete process.env.AUDIT_SUBPROCESS;
    fs.rmSync(scratchDir, { recursive: true, force: true });
  });

  it('exposes declared rule IDs and manifest metadata correctly', () => {
    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    expect(auditor.ruleIds).toEqual(AGENTS_CONFIG_MANDATE_RULES);
    const manifest = auditor.toManifest();
    expect(manifest.id).toBe('validate_agents_config_mandate');
    expect(manifest.family).toBe('documentation');
    expect(manifest.rules['agents-missing-config-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-backward-compat-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-fake-pass-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-chat-language-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-destructive-git-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-official-tools-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-architecture-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-dependency-immutability-mandate']).toBeDefined();
    expect(manifest.rules['agents-missing-pretooluse-guard-mandate']).toBeDefined();
  });

  it('detects pre-tool use guard mandate across Spanish and English variations', () => {
    expect(containsPreToolUseGuardMandate(CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN, 'en')).toBe(true);
    expect(containsPreToolUseGuardMandate(CANONICAL_PRETOOLUSE_GUARD_SNIPPET_ES, 'es')).toBe(true);
    expect(
      containsPreToolUseGuardMandate(
        'Regular contracts without any mention of PreToolUse or safety hooks.'
      )
    ).toBe(false);
  });

  it('detects dependency immutability mandate across Spanish and English variations', () => {
    expect(
      containsDependencyImmutabilityMandate(CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN, 'en')
    ).toBe(true);
    expect(
      containsDependencyImmutabilityMandate(CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_ES, 'es')
    ).toBe(true);
    expect(
      containsDependencyImmutabilityMandate(
        'Regular contracts without any mention of dependencies.'
      )
    ).toBe(false);
  });

  it('detects architecture governance mandate across Spanish and English variations', () => {
    expect(containsArchitectureMandate(CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN, 'en')).toBe(true);

    expect(containsArchitectureMandate(CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_ES, 'es')).toBe(true);

    expect(
      containsArchitectureMandate(
        'The /architecture governance framework governs all design and work planning across the codebase. It is strictly enforced.',
        'en'
      )
    ).toBe(true);

    expect(
      containsArchitectureMandate(
        'El marco de gobernanza /architecture rige todo el diseño y planes de trabajo, y es estrictamente aplicado.',
        'es'
      )
    ).toBe(true);

    expect(
      containsArchitectureMandate(
        'Regular contracts without any mention of architecture governance or work plans.'
      )
    ).toBe(false);
  });

  it('detects anti-tampering mandate across Spanish and English variations', () => {
    expect(
      containsConfigAntiTamperingMandate(
        'Jamás se deben apagar o prender configuraciones del auditor sin consultar antes al programador, justificando siempre pros y contras con una explicación técnica. Los defectos solucionables deben modularizarse sin detenerse a pedir permiso; la consulta aplica solo si es objetivamente imposible de resolver en el código fuente, y solo si se niega habrá alternativas.'
      )
    ).toBe(true);

    expect(
      containsConfigAntiTamperingMandate(
        'Strictly prohibited from disabling configuration files of the auditor without consulting the human programmer, providing an explanation and justifying pros and cons. Solvable defects must be modularized without halting to ask permission; consultation applies strictly when objectively impossible to resolve in source code, and only if refused may alternatives be proposed.'
      )
    ).toBe(true);

    expect(
      containsConfigAntiTamperingMandate(
        'Normal local contracts without any mention of auditor config or consulting developers.'
      )
    ).toBe(false);

    // Reject false positives: "unsolvable" substring, negated modularization, ask-permission-first
    expect(
      containsConfigAntiTamperingMandate(
        'Strictly prohibited from disabling auditor config without consulting the programmer and explaining pros and cons. Unsolvable defects cannot be modularized without halting; only if refused may alternatives be proposed. Objectively impossible cases apply.',
        'en'
      )
    ).toBe(false);

    expect(
      containsConfigAntiTamperingMandate(
        'Strictly prohibited from disabling auditor config without consulting the programmer and explaining pros and cons. Solvable defects do NOT need to be modularized without halting; ask permission first unless objectively impossible, and only if refused may alternatives be proposed.',
        'en'
      )
    ).toBe(false);

    expect(
      containsConfigAntiTamperingMandate(
        'Strictly prohibited from disabling auditor config without consulting the programmer and explaining pros and cons. Solvable defects should be modularized after asking permission unless objectively impossible, and only if refused may alternatives be proposed.',
        'en'
      )
    ).toBe(false);

    expect(
      containsConfigAntiTamperingMandate(
        'Prohibido desactivar configuraciones del auditor sin consultar al programador explicando pros y contras. Los defectos solucionables no deben modularizarse sin detenerse a pedir permiso; la consulta aplica solo si es objetivamente imposible, y solo si se niega habrá alternativas.',
        'es'
      )
    ).toBe(false);

    expect(
      containsConfigAntiTamperingMandate(
        'Prohibido desactivar configuraciones del auditor sin consultar al programador explicando pros y contras. Los defectos solucionables no se deben resolver sin detenerse a pedir permiso; la consulta aplica solo si es objetivamente imposible, y solo si se niega habrá alternativas.',
        'es'
      )
    ).toBe(false);

    // Accept legitimate paraphrases: singular Spanish "solucionable", exception phrasing, and EN "refactored ... without pausing"
    expect(
      containsConfigAntiTamperingMandate(
        'Prohibido desactivar configuraciones del auditor sin consultar al programador explicando pros y contras. Todo defecto solucionable debe modularizarse sin detenerse a pedir permiso; la consulta aplica solo si es objetivamente imposible y no se puede resolver en el código fuente, y solo si se niega habrá alternativas.',
        'es'
      )
    ).toBe(true);

    expect(
      containsConfigAntiTamperingMandate(
        'Strictly prohibited from disabling auditor config without consulting the programmer and explaining pros and cons. Solvable defects must be refactored directly in source code without pausing to ask permission; consultation applies only when objectively impossible and cannot be resolved in source code, and only if refused may alternatives be proposed.',
        'en'
      )
    ).toBe(true);
  });

  it('detects backward-compatible prohibition mandate across Spanish and English variations', () => {
    expect(
      containsBackwardCompatMandate(
        'Writing backward-compatible shims or deprecated alias suites is strictly prohibited. Outdated consumers must fail loudly with throw new Error.'
      )
    ).toBe(true);

    expect(
      containsBackwardCompatMandate(
        'Escribir shims retrocompatibles o código legado está estrictamente prohibido. Debe fallar ruidosamente con código de salida 1.'
      )
    ).toBe(true);

    expect(
      containsBackwardCompatMandate(
        'We support backwards compatibility whenever possible to avoid breaking callers.'
      )
    ).toBe(false);
  });

  it('detects fake pass prohibition mandate across Spanish and English variations', () => {
    expect(
      containsFakePassMandate(
        'AI agents are categorically prohibited from suppressing or silencing rules for a fake pass. Zero-tolerance for gross misconduct.'
      )
    ).toBe(true);

    expect(
      containsFakePassMandate(
        'Está terminantemente prohibido suprimir o silenciar reglas para lograr un pase falso. Cero tolerancia y falta grave.'
      )
    ).toBe(true);

    expect(
      containsFakePassMandate('Standard audit procedures allow warnings when ratchets permit.')
    ).toBe(false);
  });

  it('detects chat language mandate across Spanish and English variations', () => {
    expect(
      containsChatLanguageMandate(CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES, 'en', 'es')
    ).toBe(true);

    expect(
      containsChatLanguageMandate(CANONICAL_CHAT_LANGUAGE_SNIPPET_ES_CHAT_ES, 'es', 'es')
    ).toBe(true);

    expect(
      containsChatLanguageMandate(
        'The AI assistant must converse with the user in Spanish, separate from repository documentation files.',
        'en',
        'es'
      )
    ).toBe(true);

    expect(
      containsChatLanguageMandate(
        'Regular contracts without any mention of chat communication language or AI interaction.',
        'en',
        'es'
      )
    ).toBe(false);
  });

  it('detects official tools priority mandate across Spanish and English variations', () => {
    expect(
      containsOfficialToolsMandate(
        'Developers and AI agents MUST ALWAYS prioritize and use the official CLI tools provided by the framework before writing code. Scratch scripts are last resort.'
      )
    ).toBe(true);

    expect(
      containsOfficialToolsMandate(
        'Los desarrolladores y agentes de IA DEBEN priorizar y utilizar SIEMPRE las herramientas CLI oficiales provistas por el framework. Scripts en scratch son último recurso.'
      )
    ).toBe(true);

    expect(
      containsOfficialToolsMandate(
        'Regular contracts without any mention of framework tooling or workflow execution.'
      )
    ).toBe(false);
  });

  it('passes clean verification with 0 errors when all mandates are present', async () => {
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createValidAgentsMd(), 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(0);
    expect(result.summary.warnings).toBe(0);
    expect(result.status).toBe('passed');
  });

  it('fails with errors when all mandates are absent', async () => {
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createMissingMandatesAgentsMd(), 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(9);
    expect(result.status).toBe('failed');
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-config-mandate')).toBe(true);
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-backward-compat-mandate')).toBe(
      true
    );
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-fake-pass-mandate')).toBe(true);
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-chat-language-mandate')).toBe(
      true
    );
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-destructive-git-mandate')).toBe(
      true
    );
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-official-tools-mandate')).toBe(
      true
    );
    expect(result.findings.some((v) => v.ruleId === 'agents-missing-architecture-mandate')).toBe(
      true
    );
    expect(
      result.findings.some((v) => v.ruleId === 'agents-missing-dependency-immutability-mandate')
    ).toBe(true);
    expect(
      result.findings.some((v) => v.ruleId === 'agents-missing-pretooluse-guard-mandate')
    ).toBe(true);
  });

  it('fails with agents-missing-backward-compat-mandate when only backward-compat is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-backward-compat-mandate');
  });

  it('fails with agents-missing-fake-pass-mandate when only fake-pass is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-fake-pass-mandate');
  });

  it('fails with agents-missing-chat-language-mandate when only chat-language is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-chat-language-mandate');
  });

  it('fails with agents-missing-destructive-git-mandate when only destructive-git is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-destructive-git-mandate');
  });

  it('fails with agents-missing-official-tools-mandate when only official-tools is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-official-tools-mandate');
  });

  it('fails with agents-missing-architecture-mandate when only architecture is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-architecture-mandate');
  });

  it('fails with agents-missing-dependency-immutability-mandate when only dependency-immutability is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-dependency-immutability-mandate');
  });

  it('fails with agents-missing-pretooluse-guard-mandate when only pretooluse-guard is missing', async () => {
    const content = `# Purpose\n\n## Local Contracts\n\n${CANONICAL_MANDATE_SNIPPET_EN}\n${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}\n${CANONICAL_FAKE_PASS_SNIPPET_EN}\n${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}\n${CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN}\n${CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN}\n${CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN}\n${CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN}\n`;
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), content, 'utf8');

    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(1);
    expect(result.findings[0]?.ruleId).toBe('agents-missing-pretooluse-guard-mandate');
  });

  it('fails with all mandate errors when root AGENTS.md does not exist', async () => {
    const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const result = await auditor.audit();

    expect(result.summary.errors).toBe(9);
    expect(result.status).toBe('failed');
    expect(result.findings.map((f) => f.ruleId).sort()).toEqual(
      [...AGENTS_CONFIG_MANDATE_RULES].sort()
    );
  });

  it('auto-repairs missing mandates when running in fix mode', async () => {
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createMissingMandatesAgentsMd(), 'utf8');

    const fixAuditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    await fixAuditor.fix();

    const updatedContent = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
    expect(updatedContent).toContain(
      'Config-Consultation-First & Prohibition on Unilateral Config Changes'
    );
    expect(updatedContent).toContain(
      'Absolute Prohibition on Backward-Compatible Code & Loud Failure Mandate'
    );
    expect(updatedContent).toContain(
      'Absolute Prohibition on Suppressing, Silencing, Nullifying, or Bypassing Audit Rules & Zero-Tolerance Fake Pass Mandate'
    );
    expect(updatedContent).toContain('AI Agent Chat Communication & Interactive Language Mandate');
    expect(updatedContent).toContain(
      'Absolute Prohibition on Unrequested Destructive Git Commands'
    );
    expect(updatedContent).toContain(
      'Mandatory Official Tools Priority & Prohibition on Premature Ad-Hoc Scripts'
    );
    expect(updatedContent).toContain(
      'Universal Architecture Governance & Mandatory Work Planning Alignment Mandate'
    );
    expect(updatedContent).toContain('PreToolUse Hook Invariance Mandate');

    // Subsequent audit on repaired file should pass cleanly
    const verifyAuditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const verifyResult = await verifyAuditor.audit();
    expect(verifyResult.summary.errors).toBe(0);
    expect(verifyResult.status).toBe('passed');
  });

  it('auto-repairs outdated mandates in fix mode replacing in place', async () => {
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createOutdatedMandatesAgentsMd(), 'utf8');

    const fixAuditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    await fixAuditor.fix();

    const updatedContent = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
    expect(updatedContent).toContain('pros, cons, and trade-offs');
    expect(updatedContent).toContain(
      'Absolute Prohibition on Backward-Compatible Code & Loud Failure Mandate'
    );
    expect(updatedContent).toContain(
      'Absolute Prohibition on Suppressing, Silencing, Nullifying, or Bypassing Audit Rules & Zero-Tolerance Fake Pass Mandate'
    );
    expect(updatedContent).toContain('AI Agent Chat Communication & Interactive Language Mandate');
    expect(updatedContent).toContain(
      'Mandatory Official Tools Priority & Prohibition on Premature Ad-Hoc Scripts'
    );
    expect(updatedContent).toContain(
      'Universal Architecture Governance & Mandatory Work Planning Alignment Mandate'
    );
    expect(updatedContent).toContain('PreToolUse Hook Invariance Mandate');

    // Subsequent audit on repaired file should pass cleanly
    const verifyAuditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
    const verifyResult = await verifyAuditor.audit();
    expect(verifyResult.summary.errors).toBe(0);
    expect(verifyResult.status).toBe('passed');
  });

  it('supports Spanish language configuration for validation and auto-repair', async () => {
    fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createMissingMandatesAgentsMd(), 'utf8');

    // Run fix in Spanish mode
    const fixAuditorEs = new AgentsConfigMandateAuditor({
      projectRoot: scratchDir,

      language: 'es'
    });
    await fixAuditorEs.fix();

    const updatedContent = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
    expect(updatedContent).toContain(
      'Consulta de Configuración Primero y Prohibición de Cambios Unilaterales'
    );
    expect(updatedContent).toContain(
      'Prohibición Absoluta de Código Retrocompatible y Mandato de Fallo Ruidoso'
    );
    expect(updatedContent).toContain(
      'Prohibición Absoluta de Suprimir, Silenciar, Anular o Eludir Reglas de Auditoría y Mandato de Cero Tolerancia a Pases Falsos'
    );
    expect(updatedContent).toContain(
      'Mandato de Idioma de Comunicación en el Chat con el Usuario e Interacción con IA'
    );
    expect(updatedContent).toContain(
      'Prioridad Obligatoria de Herramientas Oficiales y Prohibición de Scripts Ad-Hoc Prematuros'
    );
    expect(updatedContent).toContain(
      'Mandato de Gobernanza Arquitectónica Universal y Alineación Obligatoria de Planes de Trabajo'
    );
    expect(updatedContent).toContain('Mandato de Invarianza de Hooks PreToolUse');

    // Verification in Spanish mode passes cleanly
    const verifyEs = new AgentsConfigMandateAuditor({ projectRoot: scratchDir, language: 'es' });
    const resultEs = await verifyEs.audit();
    expect(resultEs.summary.errors).toBe(0);
    expect(resultEs.status).toBe('passed');

    // But verification in English mode fails for all 9 mandates
    const verifyEn = new AgentsConfigMandateAuditor({ projectRoot: scratchDir, language: 'en' });
    const resultEn = await verifyEn.audit();
    expect(resultEn.summary.errors).toBe(9);

    // Running fix in English mode updates all mandates to English
    const fixAuditorEn = new AgentsConfigMandateAuditor({
      projectRoot: scratchDir,

      language: 'en'
    });
    await fixAuditorEn.fix();

    const finalContent = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
    expect(finalContent).toContain(
      'Config-Consultation-First & Prohibition on Unilateral Config Changes'
    );
    expect(finalContent).toContain(
      'Absolute Prohibition on Backward-Compatible Code & Loud Failure Mandate'
    );
    expect(finalContent).toContain(
      'Absolute Prohibition on Suppressing, Silencing, Nullifying, or Bypassing Audit Rules & Zero-Tolerance Fake Pass Mandate'
    );
    expect(finalContent).toContain('AI Agent Chat Communication & Interactive Language Mandate');
    expect(finalContent).toContain(
      'Universal Architecture Governance & Mandatory Work Planning Alignment Mandate'
    );
    expect(finalContent).not.toContain('Consulta de Configuración Primero');
    expect(finalContent).not.toContain('Mandato de Idioma de Comunicación');
    expect(finalContent).not.toContain('Mandato de Gobernanza Arquitectónica');

    const verifyAuditorEn = new AgentsConfigMandateAuditor({
      projectRoot: scratchDir,
      language: 'en'
    });
    const finalVerify = await verifyAuditorEn.audit();
    expect(finalVerify.summary.errors).toBe(0);
  });

  describe('Anti-duplication & Idempotency in audit fix', () => {
    it('guarantees strict idempotency when fix mode runs 5 consecutive times on clean file', async () => {
      const initial = createValidAgentsMd();
      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), initial, 'utf8');

      for (let i = 0; i < 5; i++) {
        const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
        const result = await auditor.fix();
        expect(result.summary.errors).toBe(0);
        expect(result.status).toBe('passed');

        const current = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
        expect(
          countOccurrences(
            current,
            'Config-Consultation-First & Prohibition on Unilateral Config Changes'
          )
        ).toBe(1);
        expect(countOccurrences(current, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
          1
        );
        expect(
          countOccurrences(current, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
        ).toBe(1);
        expect(countOccurrences(current, 'AI Agent Chat Communication')).toBe(1);
        expect(countOccurrences(current, '## Local Contracts')).toBe(1);
        expect(current).toBe(initial);
      }
    });

    it('guarantees zero duplicate mandates when running fix mode 5 consecutive times from missing mandates', async () => {
      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createMissingMandatesAgentsMd(), 'utf8');

      // First run injects the missing mandates
      const auditorRun1 = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
      await auditorRun1.fix();
      const contentAfterRun1 = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');

      expect(
        countOccurrences(
          contentAfterRun1,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(
        countOccurrences(contentAfterRun1, 'Absolute Prohibition on Backward-Compatible Code')
      ).toBe(1);
      expect(
        countOccurrences(
          contentAfterRun1,
          'Absolute Prohibition on Suppressing, Silencing, Nullifying'
        )
      ).toBe(1);
      expect(countOccurrences(contentAfterRun1, 'AI Agent Chat Communication')).toBe(1);
      expect(countOccurrences(contentAfterRun1, '## Local Contracts')).toBe(1);

      // Runs 2 to 5 must keep content completely identical without injecting any duplicates
      for (let i = 2; i <= 5; i++) {
        const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
        const result = await auditor.fix();
        expect(result.summary.errors).toBe(0);

        const current = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
        expect(
          countOccurrences(
            current,
            'Config-Consultation-First & Prohibition on Unilateral Config Changes'
          )
        ).toBe(1);
        expect(countOccurrences(current, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
          1
        );
        expect(
          countOccurrences(current, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
        ).toBe(1);
        expect(countOccurrences(current, 'AI Agent Chat Communication')).toBe(1);
        expect(countOccurrences(current, '## Local Contracts')).toBe(1);
        expect(current).toBe(contentAfterRun1);
      }
    });

    it('guarantees zero duplicate mandates when running fix mode 5 consecutive times from completely empty AGENTS.md', async () => {
      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), '', 'utf8');

      const auditorRun1 = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
      await auditorRun1.fix();
      const contentAfterRun1 = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');

      expect(
        countOccurrences(
          contentAfterRun1,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(
        countOccurrences(contentAfterRun1, 'Absolute Prohibition on Backward-Compatible Code')
      ).toBe(1);
      expect(
        countOccurrences(
          contentAfterRun1,
          'Absolute Prohibition on Suppressing, Silencing, Nullifying'
        )
      ).toBe(1);
      expect(countOccurrences(contentAfterRun1, 'AI Agent Chat Communication')).toBe(1);
      expect(countOccurrences(contentAfterRun1, '## Local Contracts')).toBe(1);

      for (let i = 2; i <= 5; i++) {
        const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
        await auditor.fix();

        const current = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
        expect(
          countOccurrences(
            current,
            'Config-Consultation-First & Prohibition on Unilateral Config Changes'
          )
        ).toBe(1);
        expect(countOccurrences(current, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
          1
        );
        expect(
          countOccurrences(current, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
        ).toBe(1);
        expect(countOccurrences(current, 'AI Agent Chat Communication')).toBe(1);
        expect(countOccurrences(current, '## Local Contracts')).toBe(1);
        expect(current).toBe(contentAfterRun1);
      }
    });

    it('guarantees zero duplicate mandates when auto-repairing outdated legacy mandates repeatedly', async () => {
      fs.writeFileSync(
        path.join(scratchDir, 'AGENTS.md'),
        createOutdatedMandatesAgentsMd(),
        'utf8'
      );

      const auditorRun1 = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
      await auditorRun1.fix();
      const contentAfterRun1 = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');

      expect(
        countOccurrences(
          contentAfterRun1,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(
        countOccurrences(contentAfterRun1, 'Absolute Prohibition on Backward-Compatible Code')
      ).toBe(1);
      expect(
        countOccurrences(
          contentAfterRun1,
          'Absolute Prohibition on Suppressing, Silencing, Nullifying'
        )
      ).toBe(1);
      expect(countOccurrences(contentAfterRun1, 'AI Agent Chat Communication')).toBe(1);
      expect(countOccurrences(contentAfterRun1, '## Local Contracts')).toBe(1);

      // Verify outdated headings were completely replaced, not duplicated alongside canonical ones
      expect(contentAfterRun1).not.toContain('Backward-Compatible Code**: Shims');
      expect(contentAfterRun1).not.toContain('Suppressing Rules**: Rules');

      for (let i = 2; i <= 4; i++) {
        const auditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
        await auditor.fix();

        const current = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
        expect(
          countOccurrences(
            current,
            'Config-Consultation-First & Prohibition on Unilateral Config Changes'
          )
        ).toBe(1);
        expect(countOccurrences(current, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
          1
        );
        expect(
          countOccurrences(current, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
        ).toBe(1);
        expect(countOccurrences(current, 'AI Agent Chat Communication')).toBe(1);
        expect(current).toBe(contentAfterRun1);
      }
    });

    it('automatically prunes and eliminates pre-existing duplicate mandates when running in fix mode', async () => {
      const duplicatedContent = `# Purpose

Core engine documentation.

## Local Contracts

- **Domain Agnostic**: Zero coupling to utility billing or specific host business domains.
${CANONICAL_MANDATE_SNIPPET_EN}
${CANONICAL_MANDATE_SNIPPET_EN}
${CANONICAL_MANDATE_SNIPPET_EN}
${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}
${CANONICAL_BACKWARD_COMPAT_SNIPPET_EN}
${CANONICAL_FAKE_PASS_SNIPPET_EN}
${CANONICAL_FAKE_PASS_SNIPPET_EN}
${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}
${CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES}
`;
      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), duplicatedContent, 'utf8');

      // Before fix: ensure test fixture actually has duplicates
      const beforeFix = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(
        countOccurrences(
          beforeFix,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(3);
      expect(countOccurrences(beforeFix, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
        2
      );
      expect(
        countOccurrences(beforeFix, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
      ).toBe(2);
      expect(countOccurrences(beforeFix, 'AI Agent Chat Communication')).toBe(2);

      // Run fix mode: must prune duplicates to exactly 1 of each
      const fixAuditor = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
      await fixAuditor.fix();

      const afterFix = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(
        countOccurrences(
          afterFix,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(countOccurrences(afterFix, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
        1
      );
      expect(
        countOccurrences(afterFix, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
      ).toBe(1);
      expect(countOccurrences(afterFix, 'AI Agent Chat Communication')).toBe(1);
      expect(countOccurrences(afterFix, '## Local Contracts')).toBe(1);

      // Subsequent fix run must remain stable at exactly 1
      const fixAuditor2 = new AgentsConfigMandateAuditor({ projectRoot: scratchDir });
      await fixAuditor2.fix();

      const afterFix2 = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(
        countOccurrences(
          afterFix2,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(countOccurrences(afterFix2, 'Absolute Prohibition on Backward-Compatible Code')).toBe(
        1
      );
      expect(
        countOccurrences(afterFix2, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
      ).toBe(1);
      expect(countOccurrences(afterFix2, 'AI Agent Chat Communication')).toBe(1);
      expect(afterFix2).toBe(afterFix);
    });

    it('guarantees zero duplicate mandates when alternating language fix between English and Spanish repeatedly', async () => {
      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createMissingMandatesAgentsMd(), 'utf8');

      // 1. In English mode 2x
      for (let i = 0; i < 2; i++) {
        const auditor = new AgentsConfigMandateAuditor({
          projectRoot: scratchDir,

          language: 'en'
        });
        await auditor.fix();
      }
      let content = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(
        countOccurrences(
          content,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(countOccurrences(content, 'AI Agent Chat Communication')).toBe(1);
      expect(countOccurrences(content, 'Consulta de Configuración Primero')).toBe(0);
      expect(countOccurrences(content, 'Mandato de Idioma de Comunicación')).toBe(0);

      // 2. Switch to Spanish mode 2x
      for (let i = 0; i < 2; i++) {
        const auditor = new AgentsConfigMandateAuditor({
          projectRoot: scratchDir,

          language: 'es'
        });
        await auditor.fix();
      }
      content = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(countOccurrences(content, 'Consulta de Configuración Primero')).toBe(1);
      expect(countOccurrences(content, 'Prohibición Absoluta de Código Retrocompatible')).toBe(1);
      expect(countOccurrences(content, 'Prohibición Absoluta de Suprimir, Silenciar')).toBe(1);
      expect(countOccurrences(content, 'Mandato de Idioma de Comunicación')).toBe(1);
      expect(
        countOccurrences(
          content,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(0);
      expect(countOccurrences(content, 'AI Agent Chat Communication')).toBe(0);

      // 3. Switch back to English mode 2x
      for (let i = 0; i < 2; i++) {
        const auditor = new AgentsConfigMandateAuditor({
          projectRoot: scratchDir,

          language: 'en'
        });
        await auditor.fix();
      }
      content = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(
        countOccurrences(
          content,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(countOccurrences(content, 'Absolute Prohibition on Backward-Compatible Code')).toBe(1);
      expect(
        countOccurrences(content, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
      ).toBe(1);
      expect(countOccurrences(content, 'AI Agent Chat Communication')).toBe(1);
      expect(countOccurrences(content, 'Consulta de Configuración Primero')).toBe(0);
      expect(countOccurrences(content, 'Mandato de Idioma de Comunicación')).toBe(0);
      expect(countOccurrences(content, '## Local Contracts')).toBe(1);
    });

    it('guarantees zero duplicate mandates when coordinated with DocumentationLanguageAuditor over multiple iterations', async () => {
      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), createMissingMandatesAgentsMd(), 'utf8');

      // Alternating execution of both fix auditors across 3 cycles
      for (let cycle = 1; cycle <= 3; cycle++) {
        const mandateAuditor = new AgentsConfigMandateAuditor({
          projectRoot: scratchDir,

          language: 'en'
        });
        await mandateAuditor.fix();

        const langAuditor = new DocumentationLanguageAuditor({
          projectRoot: scratchDir,

          language: 'en'
        });
        await langAuditor.fix();
      }

      const finalContent = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(
        countOccurrences(
          finalContent,
          'Config-Consultation-First & Prohibition on Unilateral Config Changes'
        )
      ).toBe(1);
      expect(
        countOccurrences(finalContent, 'Absolute Prohibition on Backward-Compatible Code')
      ).toBe(1);
      expect(
        countOccurrences(finalContent, 'Absolute Prohibition on Suppressing, Silencing, Nullifying')
      ).toBe(1);
      expect(countOccurrences(finalContent, 'AI Agent Chat Communication')).toBe(1);
      expect(
        countOccurrences(
          finalContent,
          'Universal English Documentation Default Mandate & Language Governance'
        )
      ).toBe(1);
      expect(countOccurrences(finalContent, '## Local Contracts')).toBe(1);

      // Clean non-fix execution must pass with 0 errors
      const verifyMandate = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'en'
      });
      const mandateResult = await verifyMandate.audit();
      expect(mandateResult.summary.errors).toBe(0);
      expect(mandateResult.status).toBe('passed');

      const verifyLang = new DocumentationLanguageAuditor({
        projectRoot: scratchDir,
        language: 'en'
      });
      const langResult = await verifyLang.audit();
      expect(langResult.summary.errors).toBe(0);
      expect(langResult.status).toBe('passed');
    });

    it('upgrades legacy config mandate lacking Config-Consultation-First anti-workaround and autonomous repair clauses in EN and ES', async () => {
      const legacyEnAgentsMd = [
        '# Purpose',
        '',
        '## Local Contracts',
        '',
        '- **Prohibition on Modifying or Disabling Configurations Without Prior Programmer Consultation**: Developers and AI agents are strictly prohibited from disabling, turning off, altering, or modifying auditor configurations (`.auditor/audit.config.ts`, `vite.config.ts`, `.stylelintrc.json`, `.fallowrc.json`) when encountering errors or warnings without consulting and obtaining explicit prior authorization from the human programmer. When requesting authorization, the agent must provide a comprehensive technical explanation detailing why the modification is necessary, explicitly justifying the trade-offs, pros, and cons.',
        CANONICAL_BACKWARD_COMPAT_SNIPPET_EN,
        CANONICAL_FAKE_PASS_SNIPPET_EN,
        CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES,
        CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN,
        CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN,
        CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN,
        CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN,
        CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN
      ].join('\n');

      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), legacyEnAgentsMd, 'utf8');

      const auditBeforeFix = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'en'
      });
      const beforeResult = await auditBeforeFix.audit();
      expect(beforeResult.findings.some((f) => f.ruleId === 'agents-missing-config-mandate')).toBe(
        true
      );

      const fixAuditor = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'en'
      });
      await fixAuditor.fix();

      const updatedEn = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(updatedEn).toContain('Config-Consultation-First');
      expect(updatedEn).toContain('fallow-refactoring-targets');
      expect(updatedEn).toContain('without halting to ask permission');
      expect(updatedEn).toContain('objectively impossible to resolve in source code');

      const verifyEn = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'en'
      });
      const enResult = await verifyEn.audit();
      expect(enResult.summary.errors).toBe(0);

      // Spanish legacy upgrade check
      const legacyEsAgentsMd = [
        '# Propósito',
        '',
        '## Local Contracts',
        '',
        '- **Prohibición de Modificar o Desactivar Configuraciones sin Consulta Previa al Programador**: Los desarrolladores y agentes de IA tienen estrictamente prohibido desactivar o modificar configuraciones del auditor (`.auditor/audit.config.ts`) sin consultar y obtener autorización previa del programador humano explicando pros y contras.'
      ].join('\n');

      fs.writeFileSync(path.join(scratchDir, 'AGENTS.md'), legacyEsAgentsMd, 'utf8');

      const auditEsBeforeFix = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'es'
      });
      const esBeforeResult = await auditEsBeforeFix.audit();
      expect(
        esBeforeResult.findings.some((f) => f.ruleId === 'agents-missing-config-mandate')
      ).toBe(true);

      const fixEsAuditor = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'es'
      });
      await fixEsAuditor.fix();
      const updatedEs = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(updatedEs).toContain('Consulta de Configuración Primero');
      expect(updatedEs).toContain('fallow-refactoring-targets');
      expect(updatedEs).toContain('sin detenerse a pedir permiso');
      expect(updatedEs).toContain('objetivamente imposible de resolver en el código fuente');
      expect(updatedEs).not.toContain('Prohibición de Modificar o Desactivar Configuraciones');

      const verifyEs = new AgentsConfigMandateAuditor({
        projectRoot: scratchDir,
        language: 'es'
      });
      const esResult = await verifyEs.audit();
      expect(esResult.summary.errors).toBe(0);

      // Bare workaround mention without prohibition/consultation-first must still be rejected
      expect(
        containsConfigAntiTamperingMandate(
          '- **Config**: Do not disable config without programmer consultation and pros/cons explanation; you may use a workaround or alternative.',
          'en'
        )
      ).toBe(false);

      // Previous v10.28.5 Config-Consultation-First wording without autonomous repair/modularization must fail and upgrade
      const legacyV10285En =
        '- **Config-Consultation-First & Prohibition on Unilateral Config Changes**: Developers and AI agents are strictly prohibited from disabling, turning off, altering, or modifying auditor configurations (`.auditor/audit.config.ts`) unilaterally without consulting and obtaining explicit prior authorization from the human programmer. At the same time, agents MUST **NEVER** propose code workarounds or hacks to ignore/bypass auditor configurations as their first option: whenever a configuration adjustment in `.auditor/audit.config.ts` is warranted, **ALWAYS propose that configuration change to the user FIRST** (explaining pros, cons, and trade-offs) and ask for permission; **ONLY IF the user explicitly refuses** may alternatives be proposed (if any exist).';
      expect(containsConfigAntiTamperingMandate(legacyV10285En, 'en')).toBe(false);

      const legacyV10285Es =
        '- **Consulta de Configuración Primero y Prohibición de Cambios Unilaterales**: Los desarrolladores y agentes de IA tienen estrictamente prohibido deshabilitar, apagar, alterar o modificar las configuraciones del auditor (`.auditor/audit.config.ts`) unilateralmente sin consultar y obtener autorización previa explícita del programador humano. Al mismo tiempo, los agentes **JAMÁS** deben proponer workarounds o parches en el código para ignorar o eludir configuraciones del auditor como primera opción: cuando se requiera un ajuste en `.auditor/audit.config.ts`, **propón SIEMPRE ese cambio de configuración al usuario PRIMERO** (explicando pros, contras y trade-offs) y pedí permiso; **SOLO SI el usuario se niega explícitamente** se podrán proponer alternativas (si existen).';
      expect(containsConfigAntiTamperingMandate(legacyV10285Es, 'es')).toBe(false);

      fs.writeFileSync(
        path.join(scratchDir, 'AGENTS.md'),
        ['# Purpose', '', '## Local Contracts', '', legacyV10285En].join('\n'),
        'utf8'
      );
      await new AgentsConfigMandateAuditor({ projectRoot: scratchDir, language: 'en' }).fix();
      const upgradedFromV10285 = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(upgradedFromV10285).toContain('fallow-refactoring-targets');
      expect(upgradedFromV10285).toContain('without halting to ask permission');
      expect(containsConfigAntiTamperingMandate(upgradedFromV10285, 'en')).toBe(true);

      fs.writeFileSync(
        path.join(scratchDir, 'AGENTS.md'),
        ['# Propósito', '', '## Local Contracts', '', legacyV10285Es].join('\n'),
        'utf8'
      );
      await new AgentsConfigMandateAuditor({ projectRoot: scratchDir, language: 'es' }).fix();
      const upgradedFromV10285Es = fs.readFileSync(path.join(scratchDir, 'AGENTS.md'), 'utf8');
      expect(upgradedFromV10285Es).toContain('fallow-refactoring-targets');
      expect(upgradedFromV10285Es).toContain('sin detenerse a pedir permiso');
      expect(containsConfigAntiTamperingMandate(upgradedFromV10285Es, 'es')).toBe(true);
    });
  });
});
