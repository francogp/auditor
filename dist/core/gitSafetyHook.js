import fsSync from "node:fs";
import path from "node:path";
import { safeJsonParse, safeReadFileSync } from "./safeUtils.js";
import { GOVERNED_SATELLITE_FILES } from "./satelliteConfigParity.js";
// src/core/gitSafetyHook.ts
/**
* src/core/gitSafetyHook.ts
*
* CANONICAL GIT SAFETY GATE GENERATOR & INSPECTOR (Node.js 26+ Native)
*
* Manages the Antigravity PreToolUse lifecycle hook in `.agents/hooks.json`
* and `.agents/scripts/prevent_destructive_git.js`.
*
* Hard-blocks destructive git commands (git checkout --, git restore, git reset --hard,
* git clean -f, git push --force, etc.) executed by AI agents without human confirmation.
* Instructs the AI agent to inform the human user and provide the exact command for manual execution.
*/
/**
* Destructive Git Command Regular Expression Patterns.
* Matches operations that discard working tree modifications or rewrite history.
*/
const DESTRUCTIVE_GIT_PATTERNS = Object.freeze([
	/\bgit\b.*?\brestore\b/i,
	/\bgit\b.*?\bcheckout\s+(?:--\s+|-[a-zA-Z]*f[a-zA-Z]*\b|--force\b|\.\s*$|HEAD\s+--)/i,
	/\bgit\b.*?\bcheckout\s+(?!-b\b|-B\b|--orphan\b)[^\s]+\.(?:json|ts|js|mjs|cjs|vue|css|scss|md|html|ya?ml|lock|txt|sh|ps1)\b/i,
	/\bgit\b.*?\breset\s+--(?:hard|merge|keep)\b/i,
	/\bgit\b.*?\bclean\s+(?:-[a-zA-Z]*f[a-zA-Z]*|--force)\b/i,
	/\bgit\b.*?\bpush\b.*?(?:--force\b|-f\b|--force-with-lease\b)/i,
	/\bgit\b.*?\bbranch\s+(?:-[a-zA-Z]*[dD][a-zA-Z]*|--delete)\b/i
]);
/**
* Evaluates whether a given command line executes a destructive git command.
*/
function isDestructiveGitCommand(commandLine) {
	const trimmed = commandLine.trim();
	if (!trimmed) return { isDestructive: false };
	for (const pattern of DESTRUCTIVE_GIT_PATTERNS) if (pattern.test(trimmed)) return {
		isDestructive: true,
		matchedPattern: pattern.source,
		reason: `[GIT SAFETY GATE] Destructive command hard-blocked: "${trimmed}". The repository governance strictly forbids AI agents from discarding working tree changes, reverting files with git checkout/restore, or forcing git operations. INSTRUCTION FOR AI AGENT: Do NOT attempt workarounds or alternative destructive commands. Explain to the human user that this destructive operation was blocked for safety, and provide them with the exact command so they can run it manually in their terminal if they choose:\n  ${trimmed}`
	};
	return { isDestructive: false };
}
function splitUnquotedCommandSegments(cmd) {
	const segments = [];
	let current = "";
	let currentUnquoted = "";
	let separatorBefore = "";
	let quote = null;
	let escaped = false;
	for (let i = 0; i < cmd.length; i++) {
		const ch = cmd[i];
		if (escaped) {
			current += ch;
			escaped = false;
			continue;
		}
		if (ch === "\\" && quote === "\"") {
			current += ch;
			escaped = true;
			continue;
		}
		if ((ch === "\"" || ch === "'") && (!quote || quote === ch)) {
			quote = quote ? null : ch;
			current += ch;
			continue;
		}
		if (!quote && ch === ";") {
			if (current.trim()) segments.push({
				text: current.trim(),
				unquotedText: currentUnquoted.trim(),
				separatorBefore
			});
			current = "";
			currentUnquoted = "";
			separatorBefore = ";";
			continue;
		}
		if (!quote && ch === "&" && cmd[i + 1] === "&") {
			if (current.trim()) segments.push({
				text: current.trim(),
				unquotedText: currentUnquoted.trim(),
				separatorBefore
			});
			current = "";
			currentUnquoted = "";
			separatorBefore = "&&";
			i++;
			continue;
		}
		current += ch;
		if (!quote) currentUnquoted += ch;
	}
	if (current.trim()) segments.push({
		text: current.trim(),
		unquotedText: currentUnquoted.trim(),
		separatorBefore
	});
	return segments;
}
function isSetupOrGuardSegment(seg) {
	return /^(?:Set-Location|cd|Push-Location|New-Item|mkdir|if\s*\(\s*\$(?:\?|LASTEXITCODE))/i.test(seg.trim());
}
function packageHasSeparateE2eTests(rootDir = process.cwd()) {
	try {
		const pkgPath = path.join(rootDir, "package.json");
		if (!fsSync.existsSync(pkgPath)) return false;
		const scripts = JSON.parse(fsSync.readFileSync(pkgPath, "utf-8")).scripts;
		if (!scripts) return false;
		const e2eScript = scripts["test:e2e"];
		const covScript = scripts["test:coverage"];
		if (typeof e2eScript !== "string" || e2eScript.trim().length === 0) return false;
		if (typeof covScript === "string" && /\b(?:test:e2e|playwright)\b/i.test(covScript)) return false;
		return true;
	} catch {
		return false;
	}
}
function findRedundantCommandPair(cmd, cwd = process.cwd()) {
	const hasFix = /\bnpm\s+run\s+auditor:fix\b/i.test(cmd);
	const hasFmt = /\bnpm\s+run\s+fmt\b/i.test(cmd);
	const hasLint = /\bnpm\s+run\s+auditor:lint\b/i.test(cmd);
	const hasAuditor = /\bnpm\s+run\s+auditor(?::full)?\b/i.test(cmd);
	const hasBuild = /\bnpm\s+run\s+build\b/i.test(cmd);
	const hasTest = /\bnpm\s+(?:run\s+)?test\b(?!:)/i.test(cmd);
	const hasTestCov = /\bnpm\s+run\s+test:coverage\b/i.test(cmd);
	if (hasFix && hasFmt) return "\"auditor:fix\" already formats; do not chain \"fmt\" after it.";
	if (hasFmt && (hasLint || hasAuditor || hasBuild)) return "\"fmt\" is already included in auditor:lint / auditor / build; remove \"npm run fmt\".";
	if ((hasLint || hasAuditor) && hasBuild) return "\"npm run build\" already runs \"auditor:full\"; do not chain auditor:lint/auditor with build.";
	if (hasTest && hasTestCov && !packageHasSeparateE2eTests(cwd)) return "\"npm run test:coverage\" already runs all unit tests; do not run \"npm test\" before it.";
	return null;
}
/**
* Evaluates whether a command line violates Windows PowerShell execution hygiene
* (unconditional ';' chaining, '&&' on Windows PowerShell 5.1, or redundant script chains).
*/
function evaluateCommandExecutionHygiene(commandLine, platform = process.platform, cwd = process.cwd()) {
	const trimmed = commandLine.trim();
	if (!trimmed) return { blocked: false };
	const segments = splitUnquotedCommandSegments(trimmed);
	if (platform === "win32" && segments.some((s) => s.separatorBefore === "&&")) return {
		blocked: true,
		reason: "[EXECUTION HYGIENE GATE] \"&&\" fails in Windows PowerShell 5.1. Run ONE command per turn, or guard explicitly with \"; if ($LASTEXITCODE -eq 0) { ... }\"."
	};
	let execSegCount = 0;
	for (const seg of segments) {
		if (isSetupOrGuardSegment(seg.text)) continue;
		if (seg.separatorBefore === ";" && execSegCount > 0) return {
			blocked: true,
			reason: "[EXECUTION HYGIENE GATE] Unconditional \";\" chaining in PowerShell executes subsequent commands even after failure. Run ONE command per turn, or guard with \"; if ($LASTEXITCODE -eq 0) { ... }\"."
		};
		if (/^(?:npm|vp|node|git)\b/i.test(seg.text)) execSegCount++;
	}
	const redundantReason = findRedundantCommandPair(segments.map((s) => s.unquotedText).join(" "), cwd);
	if (redundantReason) return {
		blocked: true,
		reason: `[EXECUTION HYGIENE GATE] Redundant command chain blocked: ${redundantReason}`
	};
	return { blocked: false };
}
const RELEASE_TAG_NAME_REGEX = /^v\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const TAG_READ_OR_DELETE_FLAGS = /* @__PURE__ */ new Set([
	"-l",
	"--list",
	"-v",
	"--verify",
	"-d",
	"--delete",
	"--contains",
	"--points-at",
	"--merged",
	"--no-merged",
	"--sort",
	"--format",
	"--column"
]);
const TAG_VALUE_FLAGS = /* @__PURE__ */ new Set([
	"-m",
	"--message",
	"-F",
	"--file",
	"-u",
	"--local-user"
]);
const GIT_GLOBAL_VALUE_FLAGS = /* @__PURE__ */ new Set([
	"-C",
	"-c",
	"--git-dir",
	"--work-tree",
	"--namespace",
	"--exec-path",
	"--super-prefix",
	"--config-env"
]);
/**
* Strips remote / ref prefixes from a configured git ref (e.g. `origin/main` -> `main`).
*/
function normalizePrimaryBranchName(productionRef) {
	if (!productionRef) return null;
	const trimmed = productionRef.trim();
	if (!trimmed) return null;
	if (trimmed.startsWith("refs/heads/")) return trimmed.slice(11);
	if (trimmed.startsWith("refs/remotes/")) {
		const rest = trimmed.slice(13);
		const slashIdx = rest.indexOf("/");
		return slashIdx >= 0 ? rest.slice(slashIdx + 1) : rest;
	}
	const slashIdx = trimmed.indexOf("/");
	return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed;
}
function parseGitSubcommandTokens(unquotedText) {
	const tokens = unquotedText.trim().split(/\s+/).filter(Boolean);
	if (tokens.length < 2 || tokens[0]?.toLowerCase() !== "git") return null;
	let i = 1;
	while (i < tokens.length) {
		const tok = tokens[i];
		if (!tok.startsWith("-")) return {
			subcommand: tok.toLowerCase(),
			args: tokens.slice(i + 1)
		};
		i += GIT_GLOBAL_VALUE_FLAGS.has(tok) ? 2 : 1;
	}
	return null;
}
function extractCreatedTagName(cmdTokens) {
	for (const token of cmdTokens) {
		const eqIdx = token.indexOf("=");
		const optionName = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
		if (TAG_READ_OR_DELETE_FLAGS.has(optionName)) return null;
	}
	let i = 0;
	while (i < cmdTokens.length) {
		const tok = cmdTokens[i];
		if (tok === "--") return cmdTokens[i + 1] ?? null;
		if (TAG_VALUE_FLAGS.has(tok)) {
			i += 2;
			continue;
		}
		if (tok.startsWith("-")) {
			i += 1;
			continue;
		}
		return tok;
	}
	return null;
}
function isReleaseTagPushArg(refToken) {
	if (refToken === "--tags" || refToken === "--follow-tags") return true;
	if (refToken.startsWith("-")) return false;
	const colonIdx = refToken.indexOf(":");
	const refPart = colonIdx >= 0 ? refToken.slice(colonIdx + 1) : refToken;
	const cleaned = refPart.startsWith("+") ? refPart.slice(1) : refPart;
	const tagName = cleaned.startsWith("refs/tags/") ? cleaned.slice(10) : cleaned;
	return RELEASE_TAG_NAME_REGEX.test(tagName);
}
function isReleaseTagPushArgs(args) {
	return args.some(isReleaseTagPushArg);
}
function isReleaseTagUpdateRefArgs(args) {
	return args.some((arg) => arg.startsWith("refs/tags/") && RELEASE_TAG_NAME_REGEX.test(arg.slice(10)));
}
function splitReleaseTagCommandUnits(unquotedText) {
	return unquotedText.split(/[{}|()\r\n]+/).map((unit) => unit.trim().replace(/^&\s*/, "")).filter(Boolean);
}
/**
* Evaluates whether a command attempts to create or push a release tag (`vX.Y.Z`)
* while outside the repository's primary branch (or in detached HEAD).
*/
function evaluateReleaseTagBranchGuard(commandLine, context) {
	const segments = splitUnquotedCommandSegments(commandLine);
	let matchedOp = null;
	for (const seg of segments) {
		for (const unit of splitReleaseTagCommandUnits(seg.unquotedText)) {
			const parsed = parseGitSubcommandTokens(unit);
			if (!parsed) continue;
			if (parsed.subcommand === "tag") {
				const tagName = extractCreatedTagName(parsed.args);
				if (tagName && RELEASE_TAG_NAME_REGEX.test(tagName)) {
					matchedOp = `git tag ${tagName}`;
					break;
				}
			} else if (parsed.subcommand === "push" && isReleaseTagPushArgs(parsed.args)) {
				matchedOp = "git push (release tags)";
				break;
			} else if (parsed.subcommand === "update-ref" && isReleaseTagUpdateRefArgs(parsed.args)) {
				matchedOp = "git update-ref (release tag)";
				break;
			}
		}
		if (matchedOp) break;
	}
	if (!matchedOp) return { blocked: false };
	const current = context.currentBranch?.trim() || null;
	const primary = normalizePrimaryBranchName(context.primaryBranch);
	if (current && primary && current === primary) return { blocked: false };
	return {
		blocked: true,
		reason: `[RELEASE TAG BRANCH GATE] Blocked "${matchedOp}" on branch "${current ?? "(detached HEAD)"}". Release tags (vX.Y.Z) are global across Git and may ONLY be created or pushed from the primary branch "${primary ?? "(unresolved primary branch)"}". On feature/personal branches, use build-only versioning and commit without creating or pushing release tags.`
	};
}
/**
* Canonical source code for `.agents/scripts/prevent_destructive_git.js`.
* Zero-dependency, ultra-fast Node.js 26+ native script for Antigravity PreToolUse.
* Hard-blocks destructive Git commands, satellite config writes, and off-branch release tags.
*/
function buildPreventDestructiveGitScript(primaryBranch = null) {
	const normalizedPrimary = normalizePrimaryBranchName(primaryBranch);
	return `/**
 * .agents/scripts/prevent_destructive_git.js
 *
 * HARD PRE-TOOL USE GIT & SATELLITE CONFIG SAFETY GATE FOR ANTIGRAVITY (@francogp/auditor)
 *
 * Intercepts 'run_command', 'write_file', and 'edit_file' invocations before execution:
 *   1. Blocks any destructive Git commands that discard uncommitted working tree
 *      modifications or rewrite commit history without explicit prior human approval.
 *   2. Blocks any direct write/edit to governed satellite configuration files (.fallowrc.json,
 *      vite.config.ts, .stylelintrc.json, tsconfig.json, .htmlvalidate.json, etc.).
 *   3. Blocks creating or pushing release tags (vX.Y.Z) outside the primary branch.
 *
 * Instructs the AI agent to declare configuration changes in .auditor/audit.config.ts
 * and run 'npm run auditor:fix' for deterministic synchronization.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const GOVERNED_SATELLITE_FILES = ${JSON.stringify(GOVERNED_SATELLITE_FILES, null, 2)};
const GOVERNED_SATELLITE_FILES_SET = new Set(GOVERNED_SATELLITE_FILES);
const CONFIGURED_PRIMARY_BRANCH = ${JSON.stringify(normalizedPrimary)};
const RELEASE_TAG_NAME_REGEX = /^v\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const TAG_READ_OR_DELETE_FLAGS = new Set(['-l', '--list', '-v', '--verify', '-d', '--delete', '--contains', '--points-at', '--merged', '--no-merged', '--sort', '--format', '--column']);
const TAG_VALUE_FLAGS = new Set(['-m', '--message', '-F', '--file', '-u', '--local-user']);
const GIT_GLOBAL_VALUE_FLAGS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);

function parseGitSubcommandTokens(unquotedText) {
  const tokens = unquotedText.trim().split(/\\s+/).filter(Boolean);
  if (tokens.length < 2 || tokens[0].toLowerCase() !== 'git') return null;
  let i = 1;
  while (i < tokens.length) {
    const tok = tokens[i];
    if (!tok.startsWith('-')) return { subcommand: tok.toLowerCase(), args: tokens.slice(i + 1) };
    i += GIT_GLOBAL_VALUE_FLAGS.has(tok) ? 2 : 1;
  }
  return null;
}

function extractCreatedTagName(args) {
  for (const arg of args) {
    const flag = arg.includes('=') ? arg.slice(0, arg.indexOf('=')) : arg;
    if (TAG_READ_OR_DELETE_FLAGS.has(flag)) return null;
  }
  let i = 0;
  while (i < args.length) {
    const tok = args[i];
    if (tok === '--') return args[i + 1] ?? null;
    if (TAG_VALUE_FLAGS.has(tok)) { i += 2; continue; }
    if (tok.startsWith('-')) { i += 1; continue; }
    return tok;
  }
  return null;
}

function runGitQuery(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
}

function resolvePrimaryBranch(repoRoot) {
  if (CONFIGURED_PRIMARY_BRANCH) return CONFIGURED_PRIMARY_BRANCH;
  const originHead = runGitQuery(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], repoRoot);
  if (originHead) {
    const slashIdx = originHead.indexOf('/');
    return slashIdx >= 0 ? originHead.slice(slashIdx + 1) : originHead;
  }
  return null;
}

function isReleaseTagPushArg(arg) {
  if (arg === '--tags' || arg === '--follow-tags') return true;
  if (arg.startsWith('-')) return false;
  const colonIdx = arg.indexOf(':');
  const refPart = colonIdx >= 0 ? arg.slice(colonIdx + 1) : arg;
  const cleaned = refPart.startsWith('+') ? refPart.slice(1) : refPart;
  const tagName = cleaned.startsWith('refs/tags/') ? cleaned.slice('refs/tags/'.length) : cleaned;
  return RELEASE_TAG_NAME_REGEX.test(tagName);
}

function splitReleaseTagCommandUnits(unquotedText) {
  return unquotedText
    .split(/[{}|()\\r\\n]+/)
    .map((unit) => unit.trim().replace(/^&\\s*/, ''))
    .filter(Boolean);
}

function checkReleaseTagBranchGuard(cmd) {
  const segments = splitUnquotedCommandSegments(cmd);
  let matchedOp = null;
  for (const seg of segments) {
    for (const unit of splitReleaseTagCommandUnits(seg.unquotedText)) {
      const parsed = parseGitSubcommandTokens(unit);
      if (!parsed) continue;
      if (parsed.subcommand === 'tag') {
        const tagName = extractCreatedTagName(parsed.args);
        if (tagName && RELEASE_TAG_NAME_REGEX.test(tagName)) { matchedOp = 'git tag ' + tagName; break; }
      } else if (parsed.subcommand === 'push' && parsed.args.some(isReleaseTagPushArg)) {
        matchedOp = 'git push (release tags)';
        break;
      } else if (parsed.subcommand === 'update-ref' && parsed.args.some((arg) =>
        arg.startsWith('refs/tags/') && RELEASE_TAG_NAME_REGEX.test(arg.slice('refs/tags/'.length))
      )) {
        matchedOp = 'git update-ref (release tag)';
        break;
      }
    }
    if (matchedOp) break;
  }
  if (!matchedOp) return null;
  const repoRoot = runGitQuery(['rev-parse', '--show-toplevel'], process.cwd()) || process.cwd();
  const currentBranch = runGitQuery(['branch', '--show-current'], repoRoot);
  const primaryBranch = resolvePrimaryBranch(repoRoot);
  if (currentBranch && primaryBranch && currentBranch === primaryBranch) return null;
  return \`[RELEASE TAG BRANCH GATE] Blocked "\${matchedOp}" on branch "\${currentBranch || '(detached HEAD)'}". Release tags (vX.Y.Z) are global across Git and may ONLY be created or pushed from the primary branch "\${primaryBranch || '(unresolved primary branch)'}". On feature/personal branches, use build-only versioning and commit without creating or pushing release tags.\`;
}

function checkSatelliteRedirect(cmd) {
  if (!/>+|>>|\\|\\s*tee\\b/i.test(cmd)) return false;
  for (const satFile of GOVERNED_SATELLITE_FILES) {
    if (cmd.includes(satFile)) {
      return satFile;
    }
  }
  return false;
}

function splitUnquotedCommandSegments(cmd) {
  const segments = [];
  let current = '';
  let currentUnquoted = '';
  let separatorBefore = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (escaped) { current += ch; escaped = false; continue; }
    if (ch === '\\\\' && quote === '"') { current += ch; escaped = true; continue; }
    if ((ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote ? null : ch;
      current += ch;
      continue;
    }
    if (!quote && ch === ';') {
      if (current.trim()) segments.push({ text: current.trim(), unquotedText: currentUnquoted.trim(), separatorBefore });
      current = '';
      currentUnquoted = '';
      separatorBefore = ';';
      continue;
    }
    if (!quote && ch === '&' && cmd[i + 1] === '&') {
      if (current.trim()) segments.push({ text: current.trim(), unquotedText: currentUnquoted.trim(), separatorBefore });
      current = '';
      currentUnquoted = '';
      separatorBefore = '&&';
      i++;
      continue;
    }
    current += ch;
    if (!quote) currentUnquoted += ch;
  }
  if (current.trim()) segments.push({ text: current.trim(), unquotedText: currentUnquoted.trim(), separatorBefore });
  return segments;
}

function checkExecutionHygiene(cmd) {
  const segments = splitUnquotedCommandSegments(cmd);
  if (process.platform === 'win32' && segments.some((s) => s.separatorBefore === '&&')) {
    return '[EXECUTION HYGIENE GATE] "&&" fails in Windows PowerShell 5.1. Run ONE command per turn, or guard explicitly with "; if ($LASTEXITCODE -eq 0) { ... }".';
  }
  let execSegCount = 0;
  for (const seg of segments) {
    if (/^(?:Set-Location|cd|Push-Location|New-Item|mkdir|if\\s*\\(\\s*\\$(?:\\?|LASTEXITCODE))/i.test(seg.text)) {
      continue;
    }
    if (seg.separatorBefore === ';' && execSegCount > 0) {
      return '[EXECUTION HYGIENE GATE] Unconditional ";" chaining in PowerShell executes subsequent commands even after failure. Run ONE command per turn, or guard with "; if ($LASTEXITCODE -eq 0) { ... }".';
    }
    if (/^(?:npm|vp|node|git)\\b/i.test(seg.text)) execSegCount++;
  }
  const unquotedCmd = segments.map((s) => s.unquotedText).join(' ');
  const hasFix = /\\bnpm\\s+run\\s+auditor:fix\\b/i.test(unquotedCmd);
  const hasFmt = /\\bnpm\\s+run\\s+fmt\\b/i.test(unquotedCmd);
  const hasLint = /\\bnpm\\s+run\\s+auditor:lint\\b/i.test(unquotedCmd);
  const hasAuditor = /\\bnpm\\s+run\\s+auditor(?::full)?\\b/i.test(unquotedCmd);
  const hasBuild = /\\bnpm\\s+run\\s+build\\b/i.test(unquotedCmd);
  const hasTest = /\\bnpm\\s+(?:run\\s+)?test\\b(?!:)/i.test(unquotedCmd);
  const hasTestCov = /\\bnpm\\s+run\\s+test:coverage\\b/i.test(unquotedCmd);
  if (hasFix && hasFmt) return '[EXECUTION HYGIENE GATE] Redundant chain: "auditor:fix" already formats; do not chain "fmt".';
  if (hasFmt && (hasLint || hasAuditor || hasBuild)) return '[EXECUTION HYGIENE GATE] Redundant chain: "fmt" is already included in auditor:lint / auditor / build.';
  if ((hasLint || hasAuditor) && hasBuild) return '[EXECUTION HYGIENE GATE] Redundant chain: "npm run build" already runs "auditor:full".';
  if (hasTest && hasTestCov && !hasSeparateE2eTests()) return '[EXECUTION HYGIENE GATE] Redundant chain: "npm run test:coverage" already runs all unit tests.';
  return null;
}

function hasSeparateE2eTests() {
  try {
    const pkgPath = path.join(process.cwd(), 'package.json');
    if (!fs.existsSync(pkgPath)) return false;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    const scripts = pkg && pkg.scripts;
    if (!scripts) return false;
    const e2eScript = scripts['test:e2e'];
    const covScript = scripts['test:coverage'];
    if (typeof e2eScript !== 'string' || e2eScript.trim().length === 0) return false;
    if (typeof covScript === 'string' && /\\b(?:test:e2e|playwright)\\b/i.test(covScript)) return false;
    return true;
  } catch {
    return false;
  }
}

function main() {
  try {
    const rawInput = fs.readFileSync(0, 'utf-8');
    if (!rawInput.trim()) {
      process.stdout.write(JSON.stringify({ decision: 'allow' }));
      return;
    }

    const payload = JSON.parse(rawInput);
    const toolCall = payload.toolCall ?? {};
    const toolName = String(toolCall.name ?? '').trim();
    const args = toolCall.args ?? {};

    // 1. Guard against direct manual editing of satellite configuration files
    if (toolName === 'write_file' || toolName === 'edit_file') {
      const targetPath = String(args.Path ?? args.path ?? '').trim();
      const fileName = targetPath.split(/[\\/\\\\]/).pop() || '';

      if (GOVERNED_SATELLITE_FILES_SET.has(fileName)) {
        let specificGuidance = '';
        if (fileName.startsWith('vite.config.')) {
          specificGuidance =
            '\\n\\nCANONICAL PATH FOR VITE PLUGINS & APPLICATION SETTINGS:\\n' +
            '1. If you need to add, remove, or configure Vite plugins (e.g. vue(), vite-plugin-pwa, basicSsl(), custom plugins):\\n' +
            '   Declare and configure them in "vite.plugins.ts". Editing "vite.plugins.ts" is 100% PERMITTED for both developers and AI agents.\\n' +
            '2. If "vite.plugins.ts" does not exist yet and "vite.config.ts" has inline plugins:\\n' +
            '   Run "npm run auditor:fix" to automatically migrate and extract plugins into "vite.plugins.ts".\\n' +
            '3. If you encountered TypeScript error TS2321 (Excessive stack depth comparing types):\\n' +
            '   Running "npm run auditor:fix" solves it automatically by isolating plugins to "vite.plugins.ts" as "PluginOption[]".\\n' +
            '4. If you need linter/formatter/test rule or path adjustments:\\n' +
            '   Declare them in ".auditor/audit.config.ts" and run "npm run auditor:fix".';
        }

        process.stdout.write(
          JSON.stringify({
            decision: 'deny',
            reason:
              '[SATELLITE CONFIG SOVEREIGNTY GATE] Direct manual editing of satellite configuration file "' +
              fileName +
              '" is STRICTLY PROHIBITED. All satellite configurations are derived artifacts owned exclusively by @francogp/auditor.\\n\\n' +
              'INSTRUCTION FOR AI AGENT:\\n' +
              '1. Do NOT modify "' +
              fileName +
              '" directly with write_file or edit_file.\\n' +
              '2. If an exemption, rule, threshold, or setting is required, declare it in ".auditor/audit.config.ts".\\n' +
              '3. Run "npm run auditor:fix" so @francogp/auditor synchronizes and projects the configuration automatically.' +
              specificGuidance
          })
        );
        return;
      }
    }

    // 2. Guard against shell commands modifying satellite configurations or running destructive git
    if (toolName === 'run_command') {
      const cmd = String(args.CommandLine ?? '').trim();

      // Check for shell redirects into satellite configs
      const satFile = checkSatelliteRedirect(cmd);
      if (satFile) {
        process.stdout.write(
          JSON.stringify({
            decision: 'deny',
            reason: \`[SATELLITE CONFIG SOVEREIGNTY GATE] Shell commands modifying satellite configuration file "\${satFile}" are STRICTLY PROHIBITED. Declare changes in ".auditor/audit.config.ts" and run "npm run auditor:fix".\`
          })
        );
        return;
      }

      // Regex matching destructive git actions
      const destructivePatterns = [
        // 1. git restore (discards uncommitted modifications or unstages files)
        /\\bgit\\b.*?\\brestore\\b/i,

        // 2. git checkout discarding working tree changes
        /\\bgit\\b.*?\\bcheckout\\s+(?:--\\s+|-[a-zA-Z]*f[a-zA-Z]*\\b|--force\\b|\\.\\s*$|HEAD\\s+--)/i,
        /\\bgit\\b.*?\\bcheckout\\s+(?!-b\\b|-B\\b|--orphan\\b)[^\\s]+\\.(?:json|ts|js|mjs|cjs|vue|css|scss|md|html|ya?ml|lock|txt|sh|ps1)\\b/i,

        // 3. git reset destructive (hard, merge, keep)
        /\\bgit\\b.*?\\breset\\s+--(?:hard|merge|keep)\\b/i,

        // 4. git clean with force (-f, -fd, -df, -xdf, --force)
        /\\bgit\\b.*?\\bclean\\s+(?:-[a-zA-Z]*f[a-zA-Z]*|--force)\\b/i,

        // 5. git push with force (--force, -f, --force-with-lease)
        /\\bgit\\b.*?\\bpush\\b.*?(?:--force\\b|-f\\b|--force-with-lease\\b)/i,

        // 6. git branch destructive delete (-D, -d, --delete)
        /\\bgit\\b.*?\\bbranch\\s+(?:-[a-zA-Z]*[dD][a-zA-Z]*|--delete)\\b/i
      ];

      const isDestructive = destructivePatterns.some((pattern) => pattern.test(cmd));

      if (isDestructive) {
        process.stdout.write(
          JSON.stringify({
            decision: 'deny',
            reason: \`[GIT SAFETY GATE] Destructive command hard-blocked: "\${cmd}". The repository governance strictly forbids AI agents from discarding working tree changes, reverting files with git checkout/restore, or forcing git operations. INSTRUCTION FOR AI AGENT: Do NOT attempt workarounds or alternative destructive commands. Explain to the human user that this destructive operation was blocked for safety, and provide them with the exact command so they can run it manually in their terminal if they choose:\\n  \${cmd}\`
          })
        );
        return;
      }

      const releaseTagReason = checkReleaseTagBranchGuard(cmd);
      if (releaseTagReason) {
        process.stdout.write(JSON.stringify({ decision: 'deny', reason: releaseTagReason }));
        return;
      }

      const hygieneReason = checkExecutionHygiene(cmd);
      if (hygieneReason) {
        process.stdout.write(JSON.stringify({ decision: 'deny', reason: hygieneReason }));
        return;
      }
    }

    process.stdout.write(JSON.stringify({ decision: 'allow' }));
  } catch {
    // If parsing fails, fail open or safely allow
    process.stdout.write(JSON.stringify({ decision: 'allow' }));
  }
}

main();
`;
}
const CANONICAL_PREVENT_DESTRUCTIVE_GIT_SCRIPT = buildPreventDestructiveGitScript();
/**
* Evaluates whether git safety hook enforcement is active in configuration.
* Defaults to true unless explicitly disabled.
*/
function isGitSafetyHookActive(config) {
	if (config.gitSafety?.enabled === false) return false;
	if (config.agentPlugin?.gitSafetyHook === false || config.agentPlugin?.preventDestructiveGit === false) return false;
	return true;
}
function hasMatchingGateHook(hooks) {
	if (!Array.isArray(hooks)) return false;
	return hooks.some((h) => Boolean(h) && typeof h === "object" && typeof h["command"] === "string" && h["command"].includes("prevent_destructive_git"));
}
function hasPreToolUseHook(gate) {
	if (!gate || typeof gate !== "object") return false;
	const entries = gate["PreToolUse"];
	if (!Array.isArray(entries)) return false;
	return entries.some((entry) => {
		if (!entry || typeof entry !== "object") return false;
		const rawMatcher = entry["matcher"];
		if (!(typeof rawMatcher === "string" ? rawMatcher : "").includes("run_command")) return false;
		return hasMatchingGateHook(entry["hooks"]);
	});
}
/**
* Inspects whether the Git Safety Gate script and lifecycle hook exist and are up-to-date.
*/
function inspectGitSafetyHook(projectRoot, primaryAgentDir = ".agents", primaryBranch) {
	const scriptPath = path.join(projectRoot, primaryAgentDir, "scripts", "prevent_destructive_git.js");
	const hooksJsonPath = path.join(projectRoot, primaryAgentDir, "hooks.json");
	const expectedBranchLine = primaryBranch !== void 0 ? `const CONFIGURED_PRIMARY_BRANCH = ${JSON.stringify(normalizePrimaryBranchName(primaryBranch))};` : null;
	let isScriptValid = false;
	if (fsSync.existsSync(scriptPath)) {
		const scriptContent = safeReadFileSync(scriptPath);
		if (scriptContent && scriptContent.includes("[GIT SAFETY GATE]") && scriptContent.includes("destructivePatterns") && scriptContent.includes("INSTRUCTION FOR AI AGENT") && scriptContent.includes("SATELLITE CONFIG SOVEREIGNTY GATE") && scriptContent.includes("[RELEASE TAG BRANCH GATE]") && scriptContent.includes("isReleaseTagPushArg") && scriptContent.includes("splitReleaseTagCommandUnits") && (expectedBranchLine === null || scriptContent.includes(expectedBranchLine))) isScriptValid = true;
	}
	let isHookRegistered = false;
	if (fsSync.existsSync(hooksJsonPath)) {
		const raw = safeReadFileSync(hooksJsonPath);
		const parsed = raw ? safeJsonParse(raw) : null;
		if (parsed) isHookRegistered = hasPreToolUseHook(parsed["git-safety-gate"]);
	}
	return {
		isScriptValid,
		isHookRegistered,
		isComplete: isScriptValid && isHookRegistered
	};
}
/**
* Injects or synchronizes the Git Safety Gate script and lifecycle hook into the project.
* Merges into `.agents/hooks.json` in a non-destructive manner, preserving all other hooks.
*/
function syncGitSafetyHook(projectRoot, primaryAgentDir = ".agents", primaryBranch = null) {
	const agentsDir = path.join(projectRoot, primaryAgentDir);
	const scriptsDir = path.join(agentsDir, "scripts");
	const scriptPath = path.join(scriptsDir, "prevent_destructive_git.js");
	const hooksJsonPath = path.join(agentsDir, "hooks.json");
	if (!fsSync.existsSync(scriptsDir)) fsSync.mkdirSync(scriptsDir, { recursive: true });
	const expectedScript = buildPreventDestructiveGitScript(primaryBranch);
	let scriptWritten = false;
	if ((fsSync.existsSync(scriptPath) ? safeReadFileSync(scriptPath) : null) !== expectedScript) {
		fsSync.writeFileSync(scriptPath, expectedScript, "utf8");
		scriptWritten = true;
	}
	let hookMerged = false;
	let hooksConfig = {};
	if (fsSync.existsSync(hooksJsonPath)) {
		const raw = safeReadFileSync(hooksJsonPath);
		hooksConfig = (raw ? safeJsonParse(raw) : null) ?? {};
	}
	const canonicalGateEntry = { PreToolUse: [{
		matcher: "run_command|write_file|edit_file",
		hooks: [{
			type: "command",
			command: "node scripts/prevent_destructive_git.js"
		}]
	}] };
	const currentGate = hooksConfig["git-safety-gate"];
	if (JSON.stringify(currentGate) !== JSON.stringify(canonicalGateEntry)) {
		hooksConfig["git-safety-gate"] = canonicalGateEntry;
		fsSync.writeFileSync(hooksJsonPath, JSON.stringify(hooksConfig, null, 2) + "\n", "utf8");
		hookMerged = true;
	}
	return {
		scriptWritten,
		hookMerged
	};
}
export { CANONICAL_PREVENT_DESTRUCTIVE_GIT_SCRIPT, DESTRUCTIVE_GIT_PATTERNS, RELEASE_TAG_NAME_REGEX, buildPreventDestructiveGitScript, evaluateCommandExecutionHygiene, evaluateReleaseTagBranchGuard, inspectGitSafetyHook, isDestructiveGitCommand, isGitSafetyHookActive, normalizePrimaryBranchName, syncGitSafetyHook };
