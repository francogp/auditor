/**
 * src/suites/architecture/validate_agent_plugin.ts
 *
 * AGENT PLUGIN & SKILL INTEGRATION AUDITOR (Node.js 26+ Native)
 *
 * Verifies that the host project has properly integrated the official @francogp/auditor
 * AI agent plugin in `.agents/plugins.json` (via `auditor-init-agent` / `npm run init-agent`).
 * In --fix mode, automatically registers the plugin into `.agents/plugins.json`.
 */
import { SharedAstContext } from "../../core/astContext.js";
import { RuleFixContext } from "../../core/auditContract.js";
import { AuditorOptions, BaseAuditor } from "../../core/auditorBase.js";
export type AgentPluginRuleId = 'missing-agent-plugin-registration' | 'missing-agent-git-safety-hook' | 'missing-agent-ui-verify-hook' | 'agent-skills-links-out-of-sync' | 'host-duplicate-auditor-skill' | 'skill-invalid-yaml-frontmatter' | 'skill-invalid-asset-syntax' | 'skill-exceeds-line-limit';
export declare const AGENT_PLUGIN_RULES: readonly AgentPluginRuleId[];
export declare function fixMissingAgentPluginRegistration(context: RuleFixContext<'missing-agent-plugin-registration'>): boolean;
export declare function fixMissingAgentGitSafetyHook(context: RuleFixContext<'missing-agent-git-safety-hook'>): boolean;
export declare function fixMissingAgentUiVerifyHook(context: RuleFixContext<'missing-agent-ui-verify-hook'>): boolean;
export declare class AgentPluginAuditor extends BaseAuditor<AgentPluginRuleId> {
  private readonly skillsRoots;
  private readonly primaryAgentDir;
  constructor(options?: Partial<AuditorOptions<AgentPluginRuleId>>);
  private checkGating;
  private tryAutoFixPlugin;
  private reportMissingPluginViolation;
  private reportMissingGitSafetyHookViolation;
  private reportMissingUiVerifyHookViolation;
  private validateSkillLineLimit;
  private findDescriptionBlockBounds;
  private tryAutoFixSkillDescription;
  private tryRecoverFrontmatter;
  private validateSkillFrontmatter;
  private reportSkillNameMismatch;
  private validateSkillName;
  private validateSkillDescription;
  private validateSkillCompatibility;
  private validateLockedSkillDescription;
  private hasInvalidDescriptionBlockIndentation;
  private validateCustomSkillDescription;
  private validateSkillAsset;
  private validateHostLockFileOwnership;
  private validateHostDuplicateSkillDirs;
  validateHostDuplicateAuditorSkills(): Set<string>;
  repairSkillYamlFrontmatters(): void;
  runAudit(astContext?: SharedAstContext): Promise<void>;
}