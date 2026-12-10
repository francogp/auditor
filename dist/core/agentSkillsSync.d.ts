/**
 * src/core/agentSkillsSync.ts
 *
 * CROSS-IDE AGENT SKILLS SYMLINK / JUNCTION SYNCHRONIZATION ENGINE (Node.js 26+ Native)
 *
 * Projects @francogp/auditor skills into consumer `.agents/skills/` (Phase A),
 * maintains `.agents/skills/.gitignore` with anchored entries, and mirrors active
 * skills into `.claude/skills/` using single-hop links (Phase B).
 *
 * Cross-platform link strategy:
 * - Windows (`win32`): absolute target with `'junction'` (no Administrator/Developer Mode required).
 * - POSIX (Linux/macOS): relative target with `'dir'`.
 */
import { AuditEngineConfig } from "./auditConfigTypes.js";
export type DirLinkStatus = 'created' | 'skipped-physical';
export interface CreateDirLinkOptions {
  readonly targetAbs: string;
  readonly linkAbs: string;
  readonly platform?: NodeJS.Platform;
}
export interface AgentSkillsSyncOptions {
  readonly projectRoot: string;
  readonly config?: AuditEngineConfig;
  readonly skillsRoots?: readonly string[];
  readonly dryRun?: boolean;
  readonly platform?: NodeJS.Platform;
}
export interface AgentSkillsSyncResult {
  readonly created: readonly string[];
  readonly updated: readonly string[];
  readonly pruned: readonly string[];
  readonly gitignoreUpdated: boolean;
  readonly hasPhaseAChanges: boolean;
  readonly claudeCreated: readonly string[];
  readonly claudePruned: readonly string[];
  readonly skippedPhysicalCollisions: readonly string[];
  readonly hasChanges: boolean;
}
/**
 * Strips Windows extended-length path prefixes (`\\?\` / `\\?\UNC\`) and trailing slashes.
 */
export declare function normalizeLinkTargetRaw(rawTarget: string): string;
/**
 * Returns `true` when a resolved POSIX-normalized target path points inside
 * `node_modules/@francogp/auditor/.agents/skills/<skillName>`.
 */
export declare function isAuditorOwnedSkillSymlinkTarget(targetPath: string): boolean;
/**
 * Returns `true` if `entryPath` is a symlink/junction whose resolved target belongs
 * to `@francogp/auditor`'s distributed `.agents/skills/` directory.
 */
export declare function isManagedAuditorSkillSymlink(entryPath: string, auditorSkillsDir?: string): boolean;
/**
 * Creates a directory junction on Windows or a relative directory symlink on POSIX.
 */
export declare function createDirLink(options: CreateDirLinkOptions): DirLinkStatus;
/**
 * Formats `.agents/skills/.gitignore` deterministically with anchored entries (`/name`, no trailing `/`).
 */
export declare function formatAuditorSkillsGitignore(skillNames: readonly string[]): string;
/**
 * Orchestrates Phase A (consumer `.agents/skills/` projection) and Phase B (`.claude/skills/` mirror).
 */
export declare function syncAllAgentSkills(options: AgentSkillsSyncOptions): AgentSkillsSyncResult;