/**
 * src/suites/architecture/validate_agent_plugin.ts
 *
 * AGENT PLUGIN & SKILL INTEGRATION AUDITOR (Node.js 26+ Native)
 *
 * Verifies that the host project has properly integrated the official @francogp/auditor
 * AI agent plugin in `.agents/plugins.json` (via `auditor-init-agent` / `npm run init-agent`).
 * In --fix mode, automatically registers the plugin into `.agents/plugins.json`.
 */

import fs from 'node:fs';
import { enableCompileCache } from 'node:module';
import path from 'node:path';

import ts from 'typescript';
import yaml from 'yaml';

import { initAgentSkill } from '../../cli/init_agent.ts';
import { syncAllAgentSkills } from '../../core/agentSkillsSync.ts';
import { SharedAstContext } from '../../core/astContext.ts';
import { getAuditConfig, loadAuditConfig, isSelfProviderProject } from '../../core/auditConfig.ts';
import { DEFAULT_AUDIT_CONFIG } from '../../core/auditConfigDefaults.ts';
import type { RuleFixContext } from '../../core/auditContract.ts';
import { toPosixRelative } from '../../core/auditCoverage.ts';
import {
  BaseAuditor,
  type AuditorOptions,
  createRuleCapabilities
} from '../../core/auditorBase.ts';
import { isProductionEnvironment } from '../../core/auditorEnvironment.ts';
import {
  inspectGitSafetyHook,
  isGitSafetyHookActive,
  normalizePrimaryBranchName,
  syncGitSafetyHook
} from '../../core/gitSafetyHook.ts';
import {
  isLockedSkillPath,
  loadAuditorOwnedSkills,
  SKILLS_LOCK_CANDIDATE_PATHS
} from '../../core/lockedSkills.ts';
import { isPathContained } from '../../core/safePath.ts';
import { safeReadFileSync, safeJsonParse, tryOrNull } from '../../core/safeUtils.ts';
import {
  inspectUiVerifyHook,
  isUiVerifyHookActive,
  syncUiVerifyHook
} from '../../core/uiVerifyHook.ts';

enableCompileCache();

export type AgentPluginRuleId =
  | 'missing-agent-plugin-registration'
  | 'missing-agent-git-safety-hook'
  | 'missing-agent-ui-verify-hook'
  | 'agent-skills-links-out-of-sync'
  | 'host-duplicate-auditor-skill'
  | 'skill-invalid-yaml-frontmatter'
  | 'skill-invalid-asset-syntax'
  | 'skill-exceeds-line-limit';

export const AGENT_PLUGIN_RULES: readonly AgentPluginRuleId[] = [
  'missing-agent-plugin-registration',
  'missing-agent-git-safety-hook',
  'missing-agent-ui-verify-hook',
  'agent-skills-links-out-of-sync',
  'host-duplicate-auditor-skill',
  'skill-invalid-yaml-frontmatter',
  'skill-invalid-asset-syntax',
  'skill-exceeds-line-limit'
] as const;

/** Empty Set allows collecting all file types within skill directories. */
const ALL_SKILL_EXTENSIONS: ReadonlySet<string> = new Set();

/** Maximum allowed lines for custom skills to satisfy 3-tier progressive disclosure (<500 lines). */
const MAX_CUSTOM_SKILL_LINES = 500;

/** Target maximum column wrap limit for YAML folded scalars. */
const MAX_DESCRIPTION_LINE_WRAP = 82;

/** Official agentskills.io frontmatter constraints. */
const MAX_SKILL_NAME_LENGTH = 64;
const MAX_SKILL_DESCRIPTION_LENGTH = 1024;
const MAX_SKILL_COMPATIBILITY_LENGTH = 500;
const SKILL_NAME_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/u;

interface ParsedSourceFile extends ts.SourceFile {
  parseDiagnostics?: readonly ts.Diagnostic[];
}

interface SkillFileContext {
  readonly skillName: string;
  readonly skillMdPath: string;
  readonly relMdPath: string;
  readonly frontmatterRaw: string;
  readonly parsed: Record<string, unknown>;
  readonly isLocked: boolean;
}

function extractSkillName(
  absFile: string,
  projectRoot: string,
  skillsRoots: readonly string[]
): string {
  for (const root of skillsRoots) {
    const absRoot = path.resolve(projectRoot, root);
    if (isPathContained(absRoot, absFile)) {
      let current = absFile;
      while (current !== absRoot && path.dirname(current) !== absRoot) {
        current = path.dirname(current);
      }
      return path.basename(current);
    }
  }
  return path.basename(path.dirname(absFile));
}

function isPluginRegisteredInAgents(projectRoot: string, primaryAgentDir = '.agents'): boolean {
  const pluginsJsonPath = path.join(projectRoot, primaryAgentDir, 'plugins.json');
  const skillsJsonPath = path.join(projectRoot, primaryAgentDir, 'skills.json');

  const checkFile = (filePath: string): boolean => {
    if (!fs.existsSync(filePath)) return false;
    const raw = safeReadFileSync(filePath);
    if (!raw) return false;
    const data = safeJsonParse<{ entries?: Array<{ path: string }> }>(raw);
    if (!data || !Array.isArray(data.entries)) return false;
    return data.entries.some(
      (e: { path: string }) =>
        e.path.includes('@francogp/auditor') || e.path.includes('packages/auditor')
    );
  };

  return checkFile(pluginsJsonPath) && checkFile(skillsJsonPath);
}

export function fixMissingAgentPluginRegistration(
  context: RuleFixContext<'missing-agent-plugin-registration'>
): boolean {
  const result = initAgentSkill({ targetDir: context.projectRoot });
  return result.success;
}

export function fixMissingAgentGitSafetyHook(
  context: RuleFixContext<'missing-agent-git-safety-hook'>
): boolean {
  const config = getAuditConfig(context.projectRoot);
  const primaryBranch = normalizePrimaryBranchName(config.ratchet?.productionRef);
  const result = syncGitSafetyHook(context.projectRoot, '.agents', primaryBranch);
  return result.scriptWritten || result.hookMerged;
}

export function fixMissingAgentUiVerifyHook(
  context: RuleFixContext<'missing-agent-ui-verify-hook'>
): boolean {
  const config = getAuditConfig(context.projectRoot);
  const primaryAgentDir = path.posix.dirname(
    config.documentation?.skillsRoots?.[0] || '.agents/skills'
  );
  const result = syncUiVerifyHook(context.projectRoot, primaryAgentDir);
  return result.scriptWritten || result.hookMerged;
}

function fixAgentSkillsLinksOutOfSync(
  context: RuleFixContext<'agent-skills-links-out-of-sync'>
): boolean {
  const config = getAuditConfig(context.projectRoot);
  const result = syncAllAgentSkills({
    projectRoot: context.projectRoot,
    config,
    skillsRoots: config.documentation?.skillsRoots
  });
  return result.hasChanges;
}

export class AgentPluginAuditor extends BaseAuditor<AgentPluginRuleId> {
  private readonly skillsRoots: readonly string[];
  private readonly primaryAgentDir: string;

  public constructor(options: Partial<AuditorOptions<AgentPluginRuleId>> = {}) {
    const effectiveRoot = options.projectRoot ?? process.cwd();
    const config = getAuditConfig(effectiveRoot);
    const defaultRoots = DEFAULT_AUDIT_CONFIG.documentation?.skillsRoots ?? [];
    const skillsRoots = config.documentation?.skillsRoots?.length
      ? config.documentation.skillsRoots
      : defaultRoots;
    const skillsCoverageGlobs = skillsRoots.map((r) => `${r}/**`);
    const primaryAgentDir = path.posix.dirname(skillsRoots[0] || '.agents/skills');
    const pluginsJsonRel = path.posix.join(primaryAgentDir, 'plugins.json');
    const skillsJsonRel = path.posix.join(primaryAgentDir, 'skills.json');

    super({
      ruleFixers: {
        'missing-agent-plugin-registration': fixMissingAgentPluginRegistration,
        'missing-agent-git-safety-hook': fixMissingAgentGitSafetyHook,
        'missing-agent-ui-verify-hook': fixMissingAgentUiVerifyHook,
        'agent-skills-links-out-of-sync': fixAgentSkillsLinksOutOfSync
      },
      fixableRuleIds: ['host-duplicate-auditor-skill', 'skill-invalid-yaml-frontmatter'],
      usesThirdPartyTool: false,
      requiredPermissions: ['--allow-fs-write=*'],
      ruleCapabilities: createRuleCapabilities(AGENT_PLUGIN_RULES, {
        speed: 'light',
        phase: 'normal',
        md: false,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      id: 'validate_agent_plugin',
      name: 'Agent Plugin & Skill Integration Validator',
      description: 'Verifies agent audit plugin registration',
      family: 'architecture',
      ruleIds: AGENT_PLUGIN_RULES,
      ruleRemediationPhases: {
        'missing-agent-plugin-registration': 'setup',
        'missing-agent-git-safety-hook': 'setup',
        'missing-agent-ui-verify-hook': 'setup',
        'agent-skills-links-out-of-sync': 'setup',
        'host-duplicate-auditor-skill': 'setup',
        'skill-invalid-yaml-frontmatter': 'hygiene',
        'skill-invalid-asset-syntax': 'hygiene',
        'skill-exceeds-line-limit': 'hygiene'
      },
      packageName: 'Agent',
      configKey: 'agentPlugin.enabled',
      defaultConfig: {
        enabled: true,
        gitSafetyHook: true,
        uiVerifyHook: true,
        claudeCode: true
      },
      criticalConfig: {},
      icon: '🤖',
      ruleDescriptions: {
        'missing-agent-plugin-registration': 'Plugin/skills unregistered in .agents',
        'missing-agent-git-safety-hook': 'Git Safety Gate hook missing or out of sync',
        'missing-agent-ui-verify-hook': 'UI Verify Gate hook missing or stale',
        'agent-skills-links-out-of-sync': 'Skill links or gitignore out of sync',
        'host-duplicate-auditor-skill': 'Host duplicates auditor-owned skill',
        'skill-invalid-yaml-frontmatter': 'Invalid YAML frontmatter in SKILL.md',
        'skill-invalid-asset-syntax': 'Syntax error in skill asset file (JSON/TS)',
        'skill-exceeds-line-limit': 'Custom skill exceeds 500 lines limit'
      },
      ruleRemediations: {
        'missing-agent-plugin-registration':
          '📖 REMEDIATION GUIDE: missing-agent-plugin-registration\n' +
          '1. Root Cause: The host project does not have the `@francogp/auditor` plugin registered in `.agents/plugins.json` or lacks the corresponding skills catalog in `.agents/skills/`.\n' +
          '2. Diagnosis: Check if `.agents/plugins.json` exists and references the auditor plugin.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run canonical auto-fix: `npm run auditor:fix` or `auditor fix` to automatically register the plugin and sync skills.\n' +
          '   b) Or run `auditor-init` in the host project.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'missing-agent-git-safety-hook':
          '📖 REMEDIATION GUIDE: missing-agent-git-safety-hook\n' +
          '1. Root Cause: The project does not have the Git Safety Gate hook installed or synchronized in `.agents/hooks.json` and `.agents/scripts/prevent_destructive_git.js`. The hook is required to protect the working tree from destructive git commands.\n' +
          '2. Diagnosis: Check if `.agents/hooks.json` contains "git-safety-gate" and `.agents/scripts/prevent_destructive_git.js` exists.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run canonical auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject and synchronize the Git Safety Gate hook.\n' +
          '   b) Or run `npm run auditor:init-agent` in the host project.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'missing-agent-ui-verify-hook':
          '📖 REMEDIATION GUIDE: missing-agent-ui-verify-hook\n' +
          '1. Root Cause: The project does not have the UI Verify Gate hook installed or synchronized in `.agents/hooks.json` and `.agents/scripts/verify_ui_gate.js`. The hook enforces real `/debug-optimize-loop` verification evidence before closing Stage 2c or committing/pushing UI changes.\n' +
          '2. Diagnosis: Check if `.agents/hooks.json` contains "ui-verify-gate" and `.agents/scripts/verify_ui_gate.js` exists.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run canonical auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject and synchronize the UI Verify Gate hook.\n' +
          '   b) Or run `npm run auditor:init-agent` in the host project.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'agent-skills-links-out-of-sync':
          '📖 REMEDIATION GUIDE: agent-skills-links-out-of-sync\n' +
          '1. Root Cause: Cross-IDE skill symlinks/junctions in `.agents/skills/` or `.claude/skills/`, or `.agents/skills/.gitignore`, are missing, broken, stale, or out of sync with active skills.\n' +
          '2. Diagnosis: Run `npm run auditor:findings -- rule=agent-skills-links-out-of-sync` to inspect the out-of-sync skill link target.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run canonical auto-fix: `npm run auditor:fix` or `auditor fix` to project/refresh active links and prune stale auditor links.\n' +
          '   b) Or run `auditor-init` in the host project.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'host-duplicate-auditor-skill':
          '📖 REMEDIATION GUIDE: host-duplicate-auditor-skill\n' +
          '1. Root Cause: A consumer host project cloned, updated, or registered in its local `.agents/skills/` or `skills-lock.json` a skill that belongs to `@francogp/auditor` (e.g. `fallow`, `gsap-*`, `vue-*`, `vitest`, `valibot`, `pinia`, `architecture`, `auditor`).\n' +
          '2. Diagnosis: Run `npm run auditor:findings -- rule=host-duplicate-auditor-skill` to inspect the duplicated skill directory or lock entry.\n' +
          '3. Canonical Solution: Each project may ONLY manage or lock its own project-local skills. Consumer host projects must never update or duplicate skills distributed by `@francogp/auditor` (ask the `@francogp/auditor` maintainer to update auditor skills upstream). Run `npm run auditor:fix` to remove the duplicate host skill or lock entry.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix`',
        'skill-invalid-yaml-frontmatter':
          '📖 REMEDIATION GUIDE: skill-invalid-yaml-frontmatter\n' +
          '1. Root Cause: A `SKILL.md` file contains syntax errors in its YAML frontmatter, lacks required `name` or `description`, or in custom in-house skills fails to use folded block scalar (`description: >-`).\n' +
          '2. Diagnosis: Run `npm run auditor:findings -- rule=skill-invalid-yaml-frontmatter` to identify the specific skill and YAML validation error.\n' +
          '3. Canonical Solution: Use the folded block scalar `description: >-` with 2-space indentation (Invariant #15 of /architecture). Ensure `name: <name>` matches the directory name.\n' +
          '4. Example / Auto-fix command:\n' +
          '   `npm run auditor:fix` (auto-formats unquoted/quoted descriptions into canonical `description: >-`).',
        'skill-invalid-asset-syntax':
          '📖 REMEDIATION GUIDE: skill-invalid-asset-syntax\n' +
          '1. Root Cause: A secondary asset file within an agent skill (such as an evaluation schema in evals/*.json, blueprint *.json, or code template/example *.ts) contains malformed JSON or TypeScript syntax errors.\n' +
          '2. Diagnosis: Run `npm run auditor:findings -- rule=skill-invalid-asset-syntax` to inspect the reported file and parser error message.\n' +
          '3. Canonical Solution: Repair the JSON syntax (ensure double quotes on keys, remove trailing commas) or fix TypeScript syntax errors in the reported template/example file.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Inspect and repair syntax in the target file, then verify with `npm run auditor:agent-plugin`.',
        'skill-exceeds-line-limit':
          '📖 REMEDIATION GUIDE: skill-exceeds-line-limit\n' +
          '1. Root Cause: A custom in-house skill exceeds the 500-line threshold in its primary SKILL.md, violating the 3-tier progressive disclosure mandate.\n' +
          '2. Diagnosis: Run `npm run auditor:findings -- rule=skill-exceeds-line-limit` to identify the oversized skill and inspect its line count.\n' +
          '3. Canonical Solution: Extract deep technical specifications, extensive rule dictionaries, or workflows into specialized reference files under `references/` or `workflows/`, linking them relatively.\n' +
          '4. Example / Auto-fix command:\n' +
          '   Modularize large sections into `references/<topic>.md` and link them relatively from `SKILL.md`.'
      },
      coverage: {
        include: [
          pluginsJsonRel,
          skillsJsonRel,
          path.posix.join(primaryAgentDir, 'hooks.json'),
          path.posix.join(primaryAgentDir, 'scripts/prevent_destructive_git.js'),
          path.posix.join(primaryAgentDir, 'scripts/verify_ui_gate.js'),
          ...SKILLS_LOCK_CANDIDATE_PATHS,
          ...skillsCoverageGlobs
        ]
      },
      unignoreDirs: [primaryAgentDir],
      ...options
    });
    this.skillsRoots = skillsRoots;
    this.primaryAgentDir = primaryAgentDir;
  }

  private async checkGating(): Promise<boolean> {
    const config =
      this.projectRoot !== process.cwd()
        ? await loadAuditConfig(this.projectRoot)
        : getAuditConfig();
    if (config.agentPlugin?.enabled === false) {
      this.context.setMetric('Agent Plugin Status', 'Disabled');
      this.markRuleNotApplicable(
        'missing-agent-plugin-registration',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable(
        'missing-agent-git-safety-hook',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable(
        'missing-agent-ui-verify-hook',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable(
        'agent-skills-links-out-of-sync',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable(
        'host-duplicate-auditor-skill',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable(
        'skill-invalid-yaml-frontmatter',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable(
        'skill-invalid-asset-syntax',
        'config.agentPlugin.enabled = false'
      );
      this.markRuleNotApplicable('skill-exceeds-line-limit', 'config.agentPlugin.enabled = false');
      this.markSkipped('Disabled in audit.config.ts (agentPlugin.enabled: false)');
      return true;
    }
    return false;
  }

  private tryAutoFixPlugin(): boolean {
    if (!this.isFixActive()) return false;
    this.context.logProgress('Auto-fixing missing agent plugin registration...');
    const result = initAgentSkill({ targetDir: this.projectRoot });
    if (result.success) {
      this.context.logProgress(`✅ ${result.message}`);
      this.context.setMetric('Agent Plugin Status', 'Auto-Fixed');
      return true;
    }
    return false;
  }

  private reportMissingPluginViolation(): void {
    const pluginsJsonRel = path.posix.join(this.primaryAgentDir, 'plugins.json');
    const skillsJsonRel = path.posix.join(this.primaryAgentDir, 'skills.json');
    const pluginsJsonPath = path.join(this.projectRoot, pluginsJsonRel);
    const skillsJsonPath = path.join(this.projectRoot, skillsJsonRel);
    const missingFiles: string[] = [];
    if (!fs.existsSync(pluginsJsonPath)) missingFiles.push(pluginsJsonRel);
    if (!fs.existsSync(skillsJsonPath)) missingFiles.push(skillsJsonRel);
    const targetFile = missingFiles[0] || pluginsJsonRel;

    this.addViolation({
      ruleId: 'missing-agent-plugin-registration',
      severity: 'error',
      file: targetFile,
      line: 1,
      message: `Agent audit plugin and/or skills are not registered in ${pluginsJsonRel} and ${skillsJsonRel}. Run: npm run auditor:init-agent`,
      context: 'auditor:init-agent',
      fixable: true
    });
    this.context.setMetric('Agent Plugin Status', 'Missing');
  }

  private reportMissingGitSafetyHookViolation(): void {
    const hooksJsonRel = path.posix.join(this.primaryAgentDir, 'hooks.json');
    this.addViolation({
      ruleId: 'missing-agent-git-safety-hook',
      severity: 'error',
      file: hooksJsonRel,
      line: 1,
      message: `Git Safety Gate hook is missing or out of sync in ${hooksJsonRel}. Required to hard-block destructive git commands (git checkout --, git restore, git reset --hard, etc.). Run: npm run auditor:fix`,
      context: 'git-safety-gate',
      fixable: true
    });
    this.context.setMetric('Git Safety Gate Status', 'Missing');
  }

  private reportMissingUiVerifyHookViolation(): void {
    const hooksJsonRel = path.posix.join(this.primaryAgentDir, 'hooks.json');
    this.addViolation({
      ruleId: 'missing-agent-ui-verify-hook',
      severity: 'error',
      file: hooksJsonRel,
      line: 1,
      message: `UI Verify Gate hook is missing or out of sync in ${hooksJsonRel}. Required to verify real /debug-optimize-loop execution evidence before closing Stage 2c or committing UI changes. Run: npm run auditor:fix`,
      context: 'ui-verify-gate',
      fixable: true
    });
    this.context.setMetric('UI Verify Gate Status', 'Missing');
  }

  private validateSkillLineLimit(skillMdPath: string, skillName: string): void {
    if (isLockedSkillPath(skillMdPath, this.projectRoot)) {
      return;
    }
    const relMdPath = toPosixRelative(this.projectRoot, skillMdPath);
    const content = safeReadFileSync(skillMdPath);
    if (!content) return;
    const lineCount = content.split(/\r?\n/).length;
    if (lineCount > MAX_CUSTOM_SKILL_LINES) {
      this.addViolation({
        ruleId: 'skill-exceeds-line-limit',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `Custom skill ${skillName}/SKILL.md has ${lineCount} lines (exceeds the 500 lines threshold). Apply 3-tier progressive disclosure by moving detailed specifications into references/ or workflows/.`,
        context: skillName
      });
    }
  }

  private findDescriptionBlockBounds(
    fmRaw: string
  ): { startLineIdx: number; endLineIdx: number; rawValue: string } | null {
    const fmLines = fmRaw.split(/\r?\n/);
    const startLineIdx = fmLines.findIndex((line) => line.startsWith('description:'));
    if (startLineIdx === -1) return null;
    const firstValue = fmLines[startLineIdx]!.slice('description:'.length).trim();
    const valueLines = firstValue ? [firstValue] : [];
    let endLineIdx = startLineIdx;
    for (let i = startLineIdx + 1; i < fmLines.length; i++) {
      const line = fmLines[i]!;
      if (/^[ \t]+\S/.test(line)) {
        valueLines.push(line.trim());
        endLineIdx = i;
      } else {
        break;
      }
    }
    return {
      startLineIdx,
      endLineIdx,
      rawValue: valueLines
        .join(' ')
        .replace(/^[>|]-?[ \t]*/, '')
        .trim()
    };
  }

  private tryAutoFixSkillDescription(skillMdPath: string, descriptionText: string): boolean {
    if (!this.isFixActive()) return false;
    try {
      const content = safeReadFileSync(skillMdPath);
      if (!content) return false;
      const fmMatch = content.match(/^(---\r?\n)([\s\S]*?)(\r?\n---)/);
      if (!fmMatch) return false;
      const fmRaw = fmMatch[2]!;
      const bounds = this.findDescriptionBlockBounds(fmRaw);
      if (!bounds) return false;

      const words = descriptionText.replace(/\r?\n/g, ' ').split(/\s+/).filter(Boolean);
      const lines: string[] = [];
      let currentLine = '  ';
      for (const word of words) {
        if (currentLine.length + word.length + 1 > MAX_DESCRIPTION_LINE_WRAP) {
          lines.push(currentLine);
          currentLine = '  ' + word;
        } else {
          currentLine = currentLine === '  ' ? '  ' + word : currentLine + ' ' + word;
        }
      }
      if (currentLine.trim()) lines.push(currentLine);
      const formatted = 'description: >-\n' + lines.join('\n');

      const fmLines = fmRaw.split(/\r?\n/);
      fmLines.splice(bounds.startLineIdx, bounds.endLineIdx - bounds.startLineIdx + 1, formatted);
      const updatedFm = fmLines.join('\n');
      const updated = fmMatch[1]! + updatedFm + fmMatch[3]! + content.slice(fmMatch[0].length);
      fs.writeFileSync(skillMdPath, updated, 'utf8');
      const targetLabel = path.posix.join(path.basename(path.dirname(skillMdPath)), 'SKILL.md');
      this.context.logProgress(`Auto-formatted 'description: >-' in ${targetLabel}`);
      return true;
    } catch {
      return false;
    }
  }

  private tryRecoverFrontmatter(
    skillMdPath: string,
    frontmatterRaw: string
  ): { parsed: Record<string, unknown>; freshFrontmatterRaw: string } | null {
    if (!this.isFixActive()) return null;

    const bounds = this.findDescriptionBlockBounds(frontmatterRaw);
    if (!bounds || bounds.rawValue.length < 10) return null;

    const fixed = this.tryAutoFixSkillDescription(skillMdPath, bounds.rawValue);
    if (!fixed) return null;

    const freshContent = safeReadFileSync(skillMdPath);
    if (!freshContent) return null;

    const freshParts = freshContent.split('---');
    if (freshParts.length < 3) return null;

    const freshFrontmatterRaw = freshParts[1]!;
    const parsed = tryOrNull(() => yaml.parse(freshFrontmatterRaw));
    if (!parsed || typeof parsed !== 'object') return null;
    return { parsed: parsed as Record<string, unknown>, freshFrontmatterRaw };
  }

  private validateSkillFrontmatter(skillMdPath: string, skillName: string): void {
    const relMdPath = toPosixRelative(this.projectRoot, skillMdPath);
    this.recordScanned(relMdPath);
    const content = safeReadFileSync(skillMdPath);
    if (!content) return;
    const isLocked = isLockedSkillPath(skillMdPath, this.projectRoot);

    if (!content.startsWith('---')) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `File ${skillName}/SKILL.md does not contain frontmatter delimited by '---'`,
        context: skillName
      });
      return;
    }

    const parts = content.split('---');
    if (parts.length < 3) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `Frontmatter of ${skillName}/SKILL.md is not closed with '---'`,
        context: skillName
      });
      return;
    }

    let frontmatterRaw = parts[1]!;
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = yaml.parse(frontmatterRaw);
    } catch (err) {
      if (!isLocked) {
        const recovered = this.tryRecoverFrontmatter(skillMdPath, frontmatterRaw);
        if (recovered) {
          parsed = recovered.parsed;
          frontmatterRaw = recovered.freshFrontmatterRaw;
        }
      }

      if (!parsed || typeof parsed !== 'object') {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.addViolation({
          ruleId: 'skill-invalid-yaml-frontmatter',
          severity: 'error',
          file: relMdPath,
          line: 1,
          message: `YAML syntax error in frontmatter of ${skillName}/SKILL.md: ${errMsg.split('\n')[0]}`,
          context: skillName,
          fixable: !isLocked
        });
        return;
      }
    }

    if (!parsed || typeof parsed !== 'object') {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `Frontmatter of ${skillName}/SKILL.md is not a valid YAML object`,
        context: skillName
      });
      return;
    }

    const ctx: SkillFileContext = {
      skillName,
      skillMdPath,
      relMdPath,
      frontmatterRaw,
      parsed,
      isLocked
    };

    this.validateSkillName(ctx);
    this.validateSkillDescription(ctx);
    this.validateSkillCompatibility(ctx);
  }

  private reportSkillNameMismatch(ctx: SkillFileContext, parsedName: string): void {
    this.addViolation({
      ruleId: 'skill-invalid-yaml-frontmatter',
      severity: 'error',
      file: ctx.relMdPath,
      line: 1,
      message: `Skill name '${parsedName}' does not match directory name '${ctx.skillName}' in ${ctx.skillName}/SKILL.md`,
      context: ctx.skillName,
      fixable: false
    });
  }

  private validateSkillName(ctx: SkillFileContext): void {
    const { parsed, relMdPath, skillName, isLocked } = ctx;
    if (!parsed.name || typeof parsed.name !== 'string' || !parsed.name.trim()) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `Missing 'name' field in frontmatter of ${skillName}/SKILL.md`,
        context: skillName
      });
      return;
    }

    if (isLocked) {
      if (parsed.name.trim() !== skillName) {
        this.reportSkillNameMismatch(ctx, parsed.name);
      }
      return;
    }

    if (parsed.name.length > MAX_SKILL_NAME_LENGTH) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `Skill name '${parsed.name}' exceeds ${MAX_SKILL_NAME_LENGTH} characters in ${skillName}/SKILL.md`,
        context: skillName,
        fixable: false
      });
    } else if (!SKILL_NAME_PATTERN.test(parsed.name)) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: relMdPath,
        line: 1,
        message: `Skill name '${parsed.name}' must be lowercase kebab-case (^[a-z0-9]+(-[a-z0-9]+)*$) without whitespace in ${skillName}/SKILL.md`,
        context: skillName,
        fixable: false
      });
    } else if (parsed.name !== skillName) {
      this.reportSkillNameMismatch(ctx, parsed.name);
    }
  }

  private validateSkillDescription(ctx: SkillFileContext): void {
    if (
      !ctx.parsed.description ||
      typeof ctx.parsed.description !== 'string' ||
      !ctx.parsed.description.trim()
    ) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: ctx.relMdPath,
        line: 1,
        message: `Missing 'description' field in frontmatter of ${ctx.skillName}/SKILL.md`,
        context: ctx.skillName
      });
      return;
    }

    if (ctx.parsed.description.trim().length < 10) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: ctx.relMdPath,
        line: 1,
        message: `Skill description in ${ctx.skillName}/SKILL.md is too short (must be at least 10 characters)`,
        context: ctx.skillName
      });
      return;
    }

    if (!ctx.isLocked && ctx.parsed.description.trim().length > MAX_SKILL_DESCRIPTION_LENGTH) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: ctx.relMdPath,
        line: 1,
        message: `Skill description in ${ctx.skillName}/SKILL.md exceeds ${MAX_SKILL_DESCRIPTION_LENGTH} characters (${ctx.parsed.description.trim().length}); shorten it while preserving activation triggers`,
        context: ctx.skillName,
        fixable: false
      });
    }

    const descMatch = ctx.frontmatterRaw.match(/^description:\s*([^\r\n]*)/m);
    if (!descMatch) return;

    const lineAfterDesc = descMatch[1]?.trim() ?? '';
    if (ctx.isLocked) {
      const isFoldedOrBlock =
        lineAfterDesc.startsWith('>-') ||
        lineAfterDesc.startsWith('>') ||
        lineAfterDesc.startsWith('|-') ||
        lineAfterDesc.startsWith('|');
      this.validateLockedSkillDescription(ctx, lineAfterDesc, isFoldedOrBlock);
    } else {
      this.validateCustomSkillDescription(ctx, lineAfterDesc, descMatch);
    }
  }

  private validateSkillCompatibility(ctx: SkillFileContext): void {
    if (ctx.isLocked || ctx.parsed.compatibility === undefined) return;
    if (typeof ctx.parsed.compatibility !== 'string' || !ctx.parsed.compatibility.trim()) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: ctx.relMdPath,
        line: 1,
        message: `Field 'compatibility' in ${ctx.skillName}/SKILL.md must be a non-empty string`,
        context: ctx.skillName,
        fixable: false
      });
      return;
    }
    const len = ctx.parsed.compatibility.trim().length;
    if (len > MAX_SKILL_COMPATIBILITY_LENGTH) {
      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: ctx.relMdPath,
        line: 1,
        message: `Field 'compatibility' in ${ctx.skillName}/SKILL.md exceeds ${MAX_SKILL_COMPATIBILITY_LENGTH} characters (${len})`,
        context: ctx.skillName,
        fixable: false
      });
    }
  }

  private validateLockedSkillDescription(
    ctx: SkillFileContext,
    lineAfterDesc: string,
    isFoldedOrBlock: boolean
  ): void {
    const isQuoted =
      (lineAfterDesc.startsWith('"') && lineAfterDesc.endsWith('"')) ||
      (lineAfterDesc.startsWith("'") && lineAfterDesc.endsWith("'"));

    if (!isFoldedOrBlock && !isQuoted && lineAfterDesc.length > 0) {
      if (lineAfterDesc.includes(': ') || lineAfterDesc.includes('!')) {
        this.addViolation({
          ruleId: 'skill-invalid-yaml-frontmatter',
          severity: 'error',
          file: ctx.relMdPath,
          line: 1,
          message: `Unquoted single-line 'description' in locked skill ${ctx.skillName}/SKILL.md contains ': ' or '!'. Quote the string or use folded block scalar for Go YAML compatibility.`,
          context: ctx.skillName
        });
      }
    }
  }

  private hasInvalidDescriptionBlockIndentation(
    frontmatterRaw: string,
    matchedDesc: string
  ): boolean {
    const descIndex = frontmatterRaw.indexOf(matchedDesc);
    const afterDesc = frontmatterRaw.slice(descIndex + matchedDesc.length);
    const rawLines = afterDesc.split(/\r?\n/);

    for (const line of rawLines) {
      if (!line.trim()) continue;
      if (!line.startsWith(' ') && !line.startsWith('\t')) break;
      if (!/^ {2}\S/.test(line)) {
        return true;
      }
    }
    return false;
  }

  private validateCustomSkillDescription(
    ctx: SkillFileContext,
    lineAfterDesc: string,
    descMatch: RegExpMatchArray
  ): void {
    const isStrictFolded = lineAfterDesc === '>-';
    const hasInvalidIndentation = isStrictFolded
      ? this.hasInvalidDescriptionBlockIndentation(ctx.frontmatterRaw, descMatch[0])
      : false;

    if (!isStrictFolded || hasInvalidIndentation) {
      if (this.isFixActive()) {
        const fixed = this.tryAutoFixSkillDescription(
          ctx.skillMdPath,
          ctx.parsed.description as string
        );
        if (fixed) return;
      }

      const issueDetail = !isStrictFolded
        ? `must define 'description' using folded block scalar syntax ('description: >-')`
        : `must indent description block lines with exactly 2 spaces`;

      this.addViolation({
        ruleId: 'skill-invalid-yaml-frontmatter',
        severity: 'error',
        file: ctx.relMdPath,
        line: 1,
        message: `Custom skill ${ctx.skillName}/SKILL.md ${issueDetail} (Invariant #15 of /architecture). Run 'npm run auditor:fix' or 'auditor fix' to format automatically.`,
        context: ctx.skillName,
        fixable: true
      });
    }
  }

  private validateSkillAsset(
    relPath: string,
    absPath: string,
    skillName: string,
    astEngine: SharedAstContext
  ): void {
    const ext = path.extname(relPath).toLowerCase();
    if (ext === '.json') {
      const raw = safeReadFileSync(absPath);
      if (raw) {
        try {
          JSON.parse(raw);
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          this.addViolation({
            ruleId: 'skill-invalid-asset-syntax',
            severity: 'error',
            file: relPath,
            line: 1,
            message: `JSON syntax error in skill asset '${relPath}': ${errMsg}`,
            context: skillName
          });
        }
      }
    } else if (ext === '.ts' || ext === '.js' || ext === '.mjs' || ext === '.cjs') {
      const raw = safeReadFileSync(absPath);
      if (raw) {
        const sourceFile = astEngine.getSourceFile(absPath, raw) as ParsedSourceFile;
        const diagnostics = sourceFile.parseDiagnostics;
        if (diagnostics && diagnostics.length > 0) {
          const first = diagnostics[0]!;
          const message =
            typeof first.messageText === 'string'
              ? first.messageText
              : first.messageText.messageText;
          const { line } = sourceFile.getLineAndCharacterOfPosition(first.start ?? 0);
          this.addViolation({
            ruleId: 'skill-invalid-asset-syntax',
            severity: 'error',
            file: relPath,
            line: line + 1,
            message: `TypeScript syntax error in skill asset '${relPath}': ${message}`,
            context: skillName
          });
        }
      }
    }
  }

  private validateHostLockFileOwnership(
    relLockPath: string,
    absLockPath: string,
    auditorOwnedSkills: ReadonlySet<string>
  ): void {
    const raw = safeReadFileSync(absLockPath);
    if (!raw) return;
    const data = safeJsonParse<{ version?: number; skills?: Record<string, unknown> }>(raw);
    if (!data?.skills || typeof data.skills !== 'object') return;

    const offendingKeys = Object.keys(data.skills).filter((k) =>
      auditorOwnedSkills.has(k.toLowerCase())
    );
    if (offendingKeys.length === 0) return;

    if (this.isFixActive()) {
      for (const key of offendingKeys) {
        delete data.skills[key];
      }
      if (Object.keys(data.skills).length === 0) {
        fs.rmSync(absLockPath, { force: true });
      } else {
        fs.writeFileSync(absLockPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
      }
      this.context.logProgress(
        `Removed auditor-owned skill lock entries (${offendingKeys.join(', ')}) from ${relLockPath}`
      );
      return;
    }

    for (const key of offendingKeys) {
      this.addViolation({
        ruleId: 'host-duplicate-auditor-skill',
        severity: 'error',
        file: relLockPath,
        line: 1,
        message: `Host skills-lock file '${relLockPath}' locks skill '${key}' which belongs to @francogp/auditor. Each project may only lock its own project-local skills; request the @francogp/auditor maintainer to update auditor skills upstream.`,
        context: key,
        fixable: true
      });
    }
  }

  private validateHostDuplicateSkillDirs(
    auditorOwnedSkills: ReadonlySet<string>,
    removedOrDuplicateSkills: Set<string>
  ): void {
    const skillsJsonRel = path.posix.join(this.primaryAgentDir, 'skills.json');
    for (const root of this.skillsRoots) {
      const absRoot = path.resolve(this.projectRoot, root);
      if (!fs.existsSync(absRoot)) continue;
      const entries = tryOrNull(() => fs.readdirSync(absRoot, { withFileTypes: true })) ?? [];
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const skillName = entry.name;
        if (!auditorOwnedSkills.has(skillName.toLowerCase())) continue;
        removedOrDuplicateSkills.add(skillName);
        const skillDir = path.join(absRoot, skillName);
        if (this.isFixActive()) {
          fs.rmSync(skillDir, { recursive: true, force: true });
          this.context.logProgress(
            `Removed duplicate auditor-owned skill directory '${skillName}'`
          );
        } else {
          this.addViolation({
            ruleId: 'host-duplicate-auditor-skill',
            severity: 'error',
            file: skillsJsonRel,
            line: 1,
            message: `Skill '${skillName}' in '${toPosixRelative(this.projectRoot, skillDir)}' belongs to @francogp/auditor and must not be duplicated or updated in a consumer host project. Only @francogp/auditor can manage its own skills; request the @francogp/auditor maintainer to update it upstream.`,
            context: skillName,
            fixable: true
          });
        }
      }
    }
  }

  public validateHostDuplicateAuditorSkills(): Set<string> {
    const removedOrDuplicateSkills = new Set<string>();
    const auditorOwnedSkills = loadAuditorOwnedSkills(this.projectRoot);
    if (auditorOwnedSkills.size === 0) return removedOrDuplicateSkills;

    this.validateHostDuplicateSkillDirs(auditorOwnedSkills, removedOrDuplicateSkills);

    for (const relLockPath of SKILLS_LOCK_CANDIDATE_PATHS) {
      const absLockPath = path.resolve(this.projectRoot, relLockPath);
      if (!fs.existsSync(absLockPath)) continue;
      this.recordScanned(relLockPath);
      this.validateHostLockFileOwnership(relLockPath, absLockPath, auditorOwnedSkills);
    }

    return removedOrDuplicateSkills;
  }

  public repairSkillYamlFrontmatters(): void {
    const collectedFiles = this.context.collectFiles(this.skillsRoots, new Set(['.md']));
    for (const absFile of collectedFiles) {
      if (path.basename(absFile) === 'SKILL.md') {
        const skillName = extractSkillName(absFile, this.projectRoot, this.skillsRoots);
        this.validateSkillFrontmatter(absFile, skillName);
      }
    }
  }

  public override async runAudit(astContext?: SharedAstContext): Promise<void> {
    if (await this.checkGating()) return;

    const pluginsJsonRel = path.posix.join(this.primaryAgentDir, 'plugins.json');
    const skillsJsonRel = path.posix.join(this.primaryAgentDir, 'skills.json');
    const hooksJsonRel = path.posix.join(this.primaryAgentDir, 'hooks.json');
    const hookScriptRel = path.posix.join(
      this.primaryAgentDir,
      'scripts',
      'prevent_destructive_git.js'
    );
    const uiVerifyScriptRel = path.posix.join(this.primaryAgentDir, 'scripts', 'verify_ui_gate.js');
    for (const registryFile of [
      pluginsJsonRel,
      skillsJsonRel,
      hooksJsonRel,
      hookScriptRel,
      uiVerifyScriptRel,
      ...SKILLS_LOCK_CANDIDATE_PATHS
    ]) {
      if (fs.existsSync(path.join(this.projectRoot, registryFile))) {
        this.recordScanned(registryFile);
      }
    }

    const config =
      this.projectRoot !== process.cwd()
        ? await loadAuditConfig(this.projectRoot)
        : getAuditConfig();

    const isGitSafetyActive = isGitSafetyHookActive(config);
    if (!isGitSafetyActive) {
      this.markRuleNotApplicable(
        'missing-agent-git-safety-hook',
        'Git safety gate disabled in configuration'
      );
    } else {
      this.runSubAuditorSync('missing-agent-git-safety-hook', () => {
        const primaryBranch = normalizePrimaryBranchName(config.ratchet?.productionRef);
        const { isComplete } = inspectGitSafetyHook(
          this.projectRoot,
          this.primaryAgentDir,
          primaryBranch
        );
        if (isComplete) {
          this.context.setMetric('Git Safety Gate Status', 'Active');
          return;
        }

        if (this.isFixActive()) {
          this.context.logProgress('Auto-fixing missing Git Safety Gate hook...');
          const fixResult = syncGitSafetyHook(
            this.projectRoot,
            this.primaryAgentDir,
            primaryBranch
          );
          if (fixResult.scriptWritten || fixResult.hookMerged) {
            this.context.logProgress(
              '✅ Injected and synchronized Git Safety Gate hook in .agents/hooks.json'
            );
            this.context.setMetric('Git Safety Gate Status', 'Auto-Fixed');
            return;
          }
        }

        this.reportMissingGitSafetyHookViolation();
      });
    }

    const isUiVerifyActive = isUiVerifyHookActive(config);
    if (!isUiVerifyActive) {
      this.markRuleNotApplicable(
        'missing-agent-ui-verify-hook',
        'UI verify gate disabled in configuration'
      );
    } else {
      this.runSubAuditorSync('missing-agent-ui-verify-hook', () => {
        const { isComplete } = inspectUiVerifyHook(this.projectRoot, this.primaryAgentDir);
        if (isComplete) {
          this.context.setMetric('UI Verify Gate Status', 'Active');
          return;
        }

        if (this.isFixActive()) {
          this.context.logProgress('Auto-fixing missing UI Verify Gate hook...');
          const fixResult = syncUiVerifyHook(this.projectRoot, this.primaryAgentDir);
          if (fixResult.scriptWritten || fixResult.hookMerged) {
            this.context.logProgress(
              '✅ Injected and synchronized UI Verify Gate hook in .agents/hooks.json'
            );
            this.context.setMetric('UI Verify Gate Status', 'Auto-Fixed');
            return;
          }
        }

        this.reportMissingUiVerifyHookViolation();
      });
    }

    const isProvider = isSelfProviderProject(this.projectRoot);
    let duplicateSkills = new Set<string>();
    let alreadySyncedInPass = false;
    if (isProvider) {
      this.context.setMetric('Agent Plugin Status', 'Provider Validated');
      this.markRuleNotApplicable(
        'missing-agent-plugin-registration',
        'Provider project for @francogp/auditor (self-registered)'
      );
      this.markRuleNotApplicable(
        'host-duplicate-auditor-skill',
        'Provider project for @francogp/auditor (owns canonical skills)'
      );
    } else {
      this.runSubAuditorSync('host-duplicate-auditor-skill', () => {
        duplicateSkills = this.validateHostDuplicateAuditorSkills();
      });

      this.runSubAuditorSync('missing-agent-plugin-registration', () => {
        if (isPluginRegisteredInAgents(this.projectRoot, this.primaryAgentDir)) {
          this.context.setMetric('Agent Plugin Status', 'Registered');
          return;
        }

        if (this.tryAutoFixPlugin()) {
          alreadySyncedInPass = true;
          return;
        }

        this.reportMissingPluginViolation();
      });
    }

    if (isProvider && config.agentPlugin?.claudeCode === false) {
      this.markRuleNotApplicable(
        'agent-skills-links-out-of-sync',
        'claudeCode = false on provider repository'
      );
    } else if (isProductionEnvironment() && !this.isFixActive()) {
      this.runSubAuditorSync('agent-skills-links-out-of-sync', () => {
        this.markRuleNotApplicable(
          'agent-skills-links-out-of-sync',
          'Skipped in CI / production deploy environment'
        );
      });
    } else {
      this.runSubAuditorSync('agent-skills-links-out-of-sync', () => {
        if (alreadySyncedInPass) return;
        const syncResult = syncAllAgentSkills({
          projectRoot: this.projectRoot,
          config,
          skillsRoots: this.skillsRoots,
          dryRun: !this.isFixActive()
        });
        if (syncResult.skippedPhysicalCollisions.length > 0) {
          this.context.logProgress(
            `Skipped physical skill collisions: ${syncResult.skippedPhysicalCollisions.join(', ')}`
          );
        }
        if (!this.isFixActive() && syncResult.hasChanges) {
          const primarySkillsRoot = this.skillsRoots[0];
          const targetFile =
            syncResult.hasPhaseAChanges && primarySkillsRoot
              ? path.posix.join(primarySkillsRoot, '.gitignore')
              : '.claude/skills';
          this.addViolation({
            ruleId: 'agent-skills-links-out-of-sync',
            severity: 'error',
            file: targetFile,
            line: 1,
            message: `Cross-IDE skill symlinks or .gitignore are out of sync. Run 'npm run auditor:fix' to synchronize.`,
            fixable: true
          });
        }
      });
    }

    const astEngine = astContext ?? new SharedAstContext();
    const collectedFiles = this.context.collectFiles(this.skillsRoots, ALL_SKILL_EXTENSIONS);

    const skillMdFiles: Array<{ absFile: string; skillName: string }> = [];
    const skillAssetFiles: Array<{ absFile: string; relFile: string; skillName: string }> = [];

    for (const absFile of collectedFiles) {
      const relFile = toPosixRelative(this.projectRoot, absFile);
      this.recordScanned(relFile);
      const skillName = extractSkillName(absFile, this.projectRoot, this.skillsRoots);
      if (path.basename(absFile) === 'SKILL.md') {
        skillMdFiles.push({ absFile, skillName });
      } else {
        skillAssetFiles.push({ absFile, relFile, skillName });
      }
    }

    const activeSkillMdFiles =
      this.isFixActive() && duplicateSkills.size > 0
        ? skillMdFiles.filter((s) => !duplicateSkills.has(s.skillName))
        : skillMdFiles;
    const activeSkillAssetFiles =
      this.isFixActive() && duplicateSkills.size > 0
        ? skillAssetFiles.filter((s) => !duplicateSkills.has(s.skillName))
        : skillAssetFiles;

    this.runSubAuditorSync('skill-invalid-yaml-frontmatter', () => {
      for (const { absFile, skillName } of activeSkillMdFiles) {
        this.validateSkillFrontmatter(absFile, skillName);
      }
    });

    this.runSubAuditorSync('skill-exceeds-line-limit', () => {
      for (const { absFile, skillName } of activeSkillMdFiles) {
        this.validateSkillLineLimit(absFile, skillName);
      }
    });

    this.runSubAuditorSync('skill-invalid-asset-syntax', () => {
      for (const { absFile, relFile, skillName } of activeSkillAssetFiles) {
        this.validateSkillAsset(relFile, absFile, skillName, astEngine);
      }
    });
  }
}

// Canonical CLI Entrypoint
await BaseAuditor.runCliIfMain(import.meta.url, new AgentPluginAuditor());
