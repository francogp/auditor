/**
 * src/core/uiVerifyHook.ts
 *
 * Manages the Antigravity PreToolUse UI Verify Gate hook (.agents/hooks.json +
 * .agents/scripts/verify_ui_gate.js). Ensures agents cannot mark Stage 2c
 * (/debug-optimize-loop) complete or commit/push unverified UI changes when
 * run_checklist.md is active.
 */
import { AuditEngineConfig } from "./auditConfigTypes.js";
export declare const UI_VERIFY_HOOK_KEY = "ui-verify-gate";
export declare const UI_VERIFY_SCRIPT_REL_PATH = "scripts/verify_ui_gate.js";
export declare const UI_VERIFY_HOOK_MATCHER = "run_command|write_file|edit_file";
export interface UiVerifyHookInspection {
  readonly scriptExists: boolean;
  readonly scriptValid: boolean;
  readonly hookRegistered: boolean;
  readonly isComplete: boolean;
}
export interface UiVerifyHookSyncResult {
  readonly scriptWritten: boolean;
  readonly hookMerged: boolean;
  readonly hookPath: string;
  readonly scriptPath: string;
}
/**
 * Resolves whether the UI Verify Gate hook is active for a given project config.
 * Default: true (active unless explicitly disabled via agentPlugin.enabled or agentPlugin.uiVerifyHook).
 */
export declare function isUiVerifyHookActive(config: Partial<AuditEngineConfig>): boolean;
/**
 * Generates the standalone zero-dependency Node.js script for .agents/scripts/verify_ui_gate.js.
 */
export declare function buildUiVerifyGateScript(): string;
/**
 * Inspects whether the UI Verify Gate hook is properly installed and synchronized.
 */
export declare function inspectUiVerifyHook(projectRoot: string, primaryAgentDir?: string): UiVerifyHookInspection;
/**
 * Synchronizes .agents/scripts/verify_ui_gate.js and non-destructively merges
 * ui-verify-gate into .agents/hooks.json (preserving git-safety-gate and user hooks).
 */
export declare function syncUiVerifyHook(projectRoot: string, primaryAgentDir?: string): UiVerifyHookSyncResult;