/**
 * src/core/npmCommandUtils.ts
 *
 * CANONICAL VITE+ (vp), NPM & NPX COMMAND UTILITIES (Node.js 26+)
 * Provides shared parsers, package scripts / binaries resolvers, and violation evaluators
 * for both documentation auditors (Markdown) and executable script auditors (Shell, PowerShell, Docker, CI).
 */
import { SpawnSyncReturns, StdioOptions } from "node:child_process";
export declare const VALID_NPM_BUILTINS: ReadonlySet<string>;
export declare const VALID_VP_BUILTINS: ReadonlySet<string>;
export declare const COMMAND_INVOCATION_TYPES: readonly ["npm-run", "npm-direct", "npx", "vp-run", "vp-direct", "vp-dlx"];
export type CommandInvocationType = (typeof COMMAND_INVOCATION_TYPES)[number];
export interface ExtractedCommand {
  readonly lineNum: number;
  readonly rawText: string;
  readonly type: CommandInvocationType;
  readonly target: string;
}
export interface NpmCommandValidationEnv {
  readonly scripts: ReadonlySet<string>;
  readonly declaredBins: ReadonlySet<string>;
  readonly installedBins: ReadonlySet<string>;
  readonly allowedNpx: ReadonlySet<string>;
}
export declare function isPlaceholder(token: string): boolean;
export declare function loadPackageScriptsAndBins(rootDir: string): {
  scripts: Set<string>;
  declaredBins: Set<string>;
  installedBins: Set<string>;
};
export declare const KNOWN_OPTIONAL_ENVIRONMENT_HOOKS: readonly ["env:post-setup", "env:pre-setup"];
export type KnownOptionalEnvironmentHook = (typeof KNOWN_OPTIONAL_ENVIRONMENT_HOOKS)[number];
export declare const KNOWN_OPTIONAL_ENVIRONMENT_HOOKS_SET: ReadonlySet<string>;
export declare function cleanTarget(raw: string): string;
export declare const VP_RUN_REGEX: RegExp;
export declare const VP_DIRECT_REGEX: RegExp;
export declare const VP_DLX_REGEX: RegExp;
export declare const NPM_RUN_REGEX: RegExp;
export declare const NPM_DIRECT_REGEX: RegExp;
export declare const NPX_REGEX: RegExp;
/**
 * Extracts Vite+ (vp), npm, and npx invocations from a single line of text.
 */
export declare function extractCommandsFromLine(line: string, lineNum: number, out: ExtractedCommand[], overrideRawText?: string): void;
export type GenericCommandViolationKind = 'unregistered-npm' | 'invalid-npm-syntax' | 'unregistered-npx';
export interface GenericCommandViolation {
  readonly kind: GenericCommandViolationKind;
  readonly message: string;
  readonly context: string;
  readonly line: number;
}
export declare function evaluateGenericCommandViolation(cmd: ExtractedCommand, env: NpmCommandValidationEnv): GenericCommandViolation | null;
/**
 * Joins a command and arguments into a single shell command line string so callers passing
 * `shell: true` never pass an `args` array (preventing Node.js 26+ `DEP0190`).
 */
export declare function formatShellCommandLine(command: string, args: readonly string[], platform?: NodeJS.Platform): string;
/**
 * Resolves the underlying JavaScript `npm-cli.js` entrypoint so npm can be invoked directly
 * via `process.execPath` with `shell: false` (eliminating `npm.cmd` + `shell: true` / `DEP0190` on Windows).
 */
export declare function resolveNpmCliScript(): string | null;
export interface RunNpmCommandOptions {
  readonly cwd?: string;
  readonly stdio?: StdioOptions;
  readonly encoding?: BufferEncoding;
  readonly timeout?: number;
  readonly maxBuffer?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly windowsHide?: boolean;
}
/**
 * Standardized cross-platform synchronous execution of npm commands.
 * Prefers invoking `npm-cli.js` directly via `process.execPath` (`shell: false`) to prevent `DEP0190`.
 */
export declare function runNpmCommandSync(args: readonly string[], options?: RunNpmCommandOptions): SpawnSyncReturns<string>;