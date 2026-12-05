/**
 * packages/auditor/src/core/gitIgnoreRegistry.ts
 *
 * CENTRALIZED GITIGNORE REQUIREMENTS REGISTRY (Node.js 26+ Native)
 * Allows the core framework, built-in sub-auditors, and user-extended modules
 * to dynamically register required .gitignore patterns without hardcoded lists.
 */
import { AuditEngineConfig } from "./auditConfigTypes.js";
import { GitIgnoreRequirement } from "./auditContract.js";
import { BaseEntityRegistry, IBaseEntityRegistry } from "./baseRegistry.js";
/**
 * Resolves dynamic `resolvePattern` / `resolveSamplePath` hooks on a `GitIgnoreRequirement`.
 */
export declare function resolveGitIgnoreRequirement(requirement: GitIgnoreRequirement, config: AuditEngineConfig): GitIgnoreRequirement;
export declare const CORE_GITIGNORE_REQUIREMENTS: readonly GitIgnoreRequirement[];
export type IGitIgnoreRegistry = IBaseEntityRegistry<GitIgnoreRequirement>;
export declare class GitIgnoreRegistryImpl extends BaseEntityRegistry<GitIgnoreRequirement> implements IGitIgnoreRegistry {
  constructor();
  /**
   * Registers a single gitignore requirement with validation.
   */
  register(requirement: GitIgnoreRequirement): void;
}
/**
 * Universal singleton instance for GitIgnoreRegistry.
 * Inherits directly from BaseEntityRegistry to eliminate Middle Man delegation.
 */
export declare const GitIgnoreRegistry: IGitIgnoreRegistry;
export type GitIgnoreRegistry = IGitIgnoreRegistry;