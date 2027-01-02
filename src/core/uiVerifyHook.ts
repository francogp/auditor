/**
 * src/core/uiVerifyHook.ts
 *
 * Manages the Antigravity PreToolUse UI Verify Gate hook (.agents/hooks.json +
 * .agents/scripts/verify_ui_gate.js). Ensures agents cannot mark Stage 2c
 * (/debug-optimize-loop) complete or commit/push unverified UI changes when
 * run_checklist.md is active.
 */

import fs from 'node:fs';
import path from 'node:path';

import type { AuditEngineConfig } from './auditConfigTypes.ts';
import { safeReadFileSync } from './safeUtils.ts';

export const UI_VERIFY_HOOK_KEY = 'ui-verify-gate';
export const UI_VERIFY_SCRIPT_REL_PATH = 'scripts/verify_ui_gate.js';
export const UI_VERIFY_HOOK_MATCHER = 'run_command|write_file|edit_file';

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
export function isUiVerifyHookActive(config: Partial<AuditEngineConfig>): boolean {
  if (config.agentPlugin?.enabled === false) {
    return false;
  }
  if (config.agentPlugin?.uiVerifyHook === false) {
    return false;
  }
  return true;
}

/**
 * Generates the standalone zero-dependency Node.js script for .agents/scripts/verify_ui_gate.js.
 */
export function buildUiVerifyGateScript(): string {
  return `/**
 * .agents/scripts/verify_ui_gate.js
 *
 * PRE-TOOL USE UI VERIFICATION GATE FOR ANTIGRAVITY (@francogp/auditor)
 *
 * Deterministic friction guardrail (fail-open on internal crash/timeout per
 * Antigravity workspace hook semantics; diagnostics go to stderr, JSON to stdout):
 *   1. Blocks marking Stage 2c (/debug-optimize-loop) as [x] in run_checklist.md
 *      unless the parent transcript proves SKILL.md was read, isolatedContext
 *      new_page + take_snapshot + take_screenshot + trace (A or B+stop) + close_page
 *      executed, and any encountered login screen was actually completed.
 *   2. Blocks "N/A — no UI modified" when real UI files are modified in git.
 *   3. Blocks git commit / git push when artifactDirectoryPath/run_checklist.md
 *      exists, real UI files changed (including unpushed commits on push), and
 *      Stage 2c is incomplete, HALTed, or lacks valid transcript evidence.
 *   4. Blocks shell writes/redirects targeting run_checklist.md.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CHUNK_BYTES = 128 * 1024;
const MAX_TRANSCRIPT_BYTES = 16 * 1024 * 1024;
const CHECKLIST_FILE_NAME = 'run_checklist.md';
const STAGE_2C_LINE_RE = /^\\s*-\\s*\\[([ xX])\\]\\s*\\*\\*Stage 2c \\(\`\\/debug-optimize-loop\`\\)\\*\\*(.*)$/m;
const STAGE_2C_INIT_RE = /-\\s*\\[ \\]\\s*\\*\\*Stage 2c/;
const UI_EXTENSIONS_RE = /\\.(?:vue|jsx|tsx|svelte|astro|html|css|scss|sass|less)$/i;
const UI_CODE_EXTENSIONS_RE = /\\.(?:ts|tsx|js|jsx|mjs)$/i;
const UI_ROOTS_RE = /(?:^|\\/)(?:src\\/(?:ui|client|components|views|pages|layouts|frontend)|app\\/(?:components|views|pages|layouts|ui|client))\\//i;
const UI_EXCLUDE_PATHS_RE = /(?:^|\\/)(?:tests?|__tests__|fixtures|docs|\\.agents|api)\\//i;
const UI_EXCLUDE_FILES_RE = /(?:\\.test\\.|\\.spec\\.|\\.(?:md|json|yml|yaml|sql)$)/i;
const GIT_GLOBAL_VALUE_FLAGS = new Set(['-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env']);
const SHELL_REDIRECT_RE = /(?:>>?|\\|\\s*tee\\b)/i;
const SHELL_CODE_WRITE_RE = /\\b(?:Set-Content|Out-File|Add-Content|writeFileSync|appendFileSync|writeFile|appendFile)\\b|\\bopenSync\\s*\\([^)]*['"][wa+]/i;
const LOGIN_SNAPSHOT_PATTERNS = {
  passwordInput: /(?:type=["']password["']|\\btextbox\\b[^\\n]*(?:password|contrase[nñ]a|clave)|password\\s+field)/i,
  authHeadingWithField: /(?:textbox|email|usuario|username)[^\\n]*(?:email|usuario|username)/i,
  authHeadingOnly: /heading\\b[^\\n]*(?:iniciar sesi[oó]n|sign in|log in)/i,
  authenticatedControl: /\\b(?:logout|log out|sign out|cerrar sesi[oó]n|salir)\\b/i,
  falsePositivePassword: /\\b(?:change password|cambiar contrase[nñ]a|new password|nueva contrase[nñ]a|last login|[uú]ltimo acceso)\\b/i
};

function normalizePath(p) {
  let out = String(p || '').replace(/\\\\/g, '/').replace(/\\/{2,}/g, '/');
  if (process.platform === 'win32') out = out.toLowerCase();
  return out;
}

function unwrapTranscriptArg(val) {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return val;
    }
  }
  return val;
}

function resolveRepoRoot(payload) {
  if (payload && typeof payload.cwd === 'string' && payload.cwd.trim()) {
    return path.resolve(payload.cwd.trim());
  }
  if (payload && Array.isArray(payload.workspacePaths) && typeof payload.workspacePaths[0] === 'string' && payload.workspacePaths[0].trim()) {
    return path.resolve(payload.workspacePaths[0].trim());
  }
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (top) return path.resolve(top);
  } catch {
    // Fallback below when cwd is not inside a git repo
  }
  return path.resolve(process.cwd(), '..');
}

function splitUnquotedSegments(cmd) {
  const segments = [];
  let current = '';
  let unquoted = '';
  let quote = null;
  let escaped = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (ch === '\\\\' && quote === '"') {
      current += ch;
      escaped = true;
      continue;
    }
    if ((ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote ? null : ch;
      current += ch;
      continue;
    }
    const two = cmd.slice(i, i + 2);
    if (!quote && (two === '&&' || two === '||')) {
      if (unquoted.trim()) segments.push({ text: current.trim(), unquoted: unquoted.trim() });
      current = '';
      unquoted = '';
      i++;
      continue;
    }
    if (!quote && (ch === ';' || ch === '|' || ch === '\\n' || ch === '\\r' || ch === '{' || ch === '}')) {
      if (unquoted.trim()) segments.push({ text: current.trim(), unquoted: unquoted.trim() });
      current = '';
      unquoted = '';
      continue;
    }
    current += ch;
    if (!quote) unquoted += ch;
  }
  if (unquoted.trim()) segments.push({ text: current.trim(), unquoted: unquoted.trim() });
  return segments;
}

function tokenizeSimple(text) {
  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if ((ch === '"' || ch === "'") && (!quote || quote === ch)) {
      quote = quote ? null : ch;
      continue;
    }
    if (!quote && /\\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = ''; }
      continue;
    }
    cur += ch;
  }
  if (cur) tokens.push(cur);
  return tokens;
}

function parseGitCommitOrPush(cmd, baseDir) {
  const segments = splitUnquotedSegments(cmd);
  for (const seg of segments) {
    const cleaned = seg.text.replace(/^&\\s*/, '').trim();
    const tokens = tokenizeSimple(cleaned);
    if (tokens.length < 2) continue;
    const head = path.basename(tokens[0]).toLowerCase();
    if (head !== 'git' && head !== 'git.exe') continue;
    let targetDir = baseDir;
    let i = 1;
    while (i < tokens.length) {
      const tok = tokens[i];
      if (tok === '-C' && i + 1 < tokens.length) {
        targetDir = path.resolve(targetDir, tokens[i + 1]);
        i += 2;
        continue;
      }
      if (tok.startsWith('-C') && tok.length > 2) {
        targetDir = path.resolve(targetDir, tok.slice(2));
        i += 1;
        continue;
      }
      if (tok.startsWith('--git-dir=') || tok.startsWith('--work-tree=')) {
        i += 1;
        continue;
      }
      if (GIT_GLOBAL_VALUE_FLAGS.has(tok)) {
        i += 2;
        continue;
      }
      if (tok.startsWith('-')) {
        i += 1;
        continue;
      }
      const sub = tok.toLowerCase();
      if (sub === 'commit' || sub === 'push') {
        return { subcommand: sub, targetRepoRoot: targetDir };
      }
      break;
    }
  }
  return null;
}

function hasShellWriteToChecklist(cmd) {
  const segments = splitUnquotedSegments(cmd);
  for (const seg of segments) {
    const lowUnquoted = seg.unquoted.toLowerCase();
    const lowText = seg.text.toLowerCase();
    const mentionsChecklist =
      lowUnquoted.includes(CHECKLIST_FILE_NAME) ||
      (/\\bnode\\b/i.test(lowUnquoted) && lowText.includes(CHECKLIST_FILE_NAME));
    if (!mentionsChecklist) continue;
    if (SHELL_REDIRECT_RE.test(seg.unquoted) || SHELL_CODE_WRITE_RE.test(seg.text)) {
      return true;
    }
  }
  return false;
}

function isUiFilePath(relPath) {
  const norm = relPath.replace(/\\\\/g, '/').replace(/^\\.?\\//, '');
  if (!norm) return false;
  if (UI_EXCLUDE_PATHS_RE.test(norm) || UI_EXCLUDE_FILES_RE.test(norm)) return false;
  if (UI_EXTENSIONS_RE.test(norm)) return true;
  if (UI_CODE_EXTENSIONS_RE.test(norm) && UI_ROOTS_RE.test(norm)) return true;
  return false;
}

function runGitLines(args, cwd) {
  try {
    const out = execFileSync('git', ['-c', 'core.quotepath=false', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    });
    return out.split(/\\r?\\n/).map((line) => line.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function detectModifiedUiFiles(targetRepoRoot, isPush) {
  const candidates = new Set();
  const cmds = [
    ['diff', '--name-only', 'HEAD'],
    ['diff', '--cached', '--name-only'],
    ['diff', '--name-only'],
    ['ls-files', '--others', '--exclude-standard']
  ];
  if (isPush) {
    cmds.push(['diff', '--name-only', '@{u}..HEAD']);
  }
  for (const args of cmds) {
    for (const file of runGitLines(args, targetRepoRoot)) {
      if (isUiFilePath(file)) candidates.add(file);
    }
  }
  return [...candidates];
}

function isChecklistPath(targetPath, artifactDirectoryPath) {
  if (!targetPath) return false;
  const normTarget = normalizePath(targetPath);
  if (artifactDirectoryPath) {
    const expected = normalizePath(path.join(artifactDirectoryPath, CHECKLIST_FILE_NAME));
    return normTarget === expected;
  }
  return normTarget.endsWith('/' + CHECKLIST_FILE_NAME) || normTarget === CHECKLIST_FILE_NAME;
}

function simulateEditFile(existingContent, args) {
  let content = existingContent;
  const edits = Array.isArray(args.Edits) ? args.Edits : null;
  if (edits) {
    for (const edit of edits) {
      const target = String(edit?.Target ?? '');
      const replacement = String(edit?.Replacement ?? '');
      if (target && content.includes(target)) {
        content = content.replaceAll(target, () => replacement);
      }
    }
    return content;
  }
  const target = String(args.Target ?? '');
  const replacement = String(args.Replacement ?? '');
  if (target && content.includes(target)) {
    return content.replaceAll(target, () => replacement);
  }
  return content || replacement;
}

function isMeaningfulToken(val) {
  if (!val) return false;
  const trimmed = val.trim().replace(/^\`|\`$/g, '').trim();
  if (!trimmed) return false;
  if (/^<.*>$/.test(trimmed) || /^(?:TODO|TBD|pending)$/i.test(trimmed)) return false;
  return true;
}

function extractTokenValue(text, key) {
  const re = new RegExp('(?:^|[|\\\\s\`])' + key + '=([^|\\r\\n\`]+)', 'i');
  const m = text.match(re);
  return m ? m[1].trim() : '';
}

function inspectStage2cEvidence(fullContent) {
  const match = fullContent.match(STAGE_2C_LINE_RE);
  if (!match) return { kind: 'missing-line', checked: false };
  const checked = match[1].toLowerCase() === 'x';
  const rest = match[2] || '';
  if (!checked) {
    return { kind: /\\bHALT\\b/i.test(rest) ? 'halt' : 'unchecked', checked: false };
  }
  if (/\\bHALT\\b/i.test(rest)) {
    return { kind: 'halt-checked', checked: true };
  }
  if (/N\\/A\\s*[—–-]\\s*no UI modified/i.test(rest)) {
    return { kind: 'na-no-ui', checked: true };
  }
  if (/N\\/A\\s*[—–-]\\s*skipped by user/i.test(rest)) {
    return { kind: 'na-user', checked: true };
  }
  const missingTokens = [];
  if (extractTokenValue(rest, 'skill').toLowerCase() !== 'read') missingTokens.push('skill=read');
  if (!isMeaningfulToken(extractTokenValue(rest, 'isolatedContext'))) missingTokens.push('isolatedContext=<ctx>');
  const finalUrl = extractTokenValue(rest, 'final_url').replace(/^\`|\`$/g, '').trim();
  if (!/^https?:\\/\\//i.test(finalUrl)) missingTokens.push('final_url=<http(s)://...>');
  if (!isMeaningfulToken(extractTokenValue(rest, 'screenshots'))) missingTokens.push('screenshots=<...>');
  if (!isMeaningfulToken(extractTokenValue(rest, 'traces'))) missingTokens.push('traces=<...>');
  if (!isMeaningfulToken(extractTokenValue(rest, 'metrics'))) missingTokens.push('metrics=<...>');
  const consoleIssues = extractTokenValue(rest, 'console_issues');
  if (!/^\\d+$/.test(consoleIssues)) missingTokens.push('console_issues=<n>');
  if (extractTokenValue(rest, 'close_page') !== 'OK') missingTokens.push('close_page=OK');

  if (missingTokens.length > 0) {
    return { kind: 'invalid-tokens', checked: true, missingTokens };
  }
  return { kind: 'verified', checked: true };
}

function isLoginSnapshotText(text) {
  if (!text) return false;
  if (LOGIN_SNAPSHOT_PATTERNS.authenticatedControl.test(text)) return false;
  if (LOGIN_SNAPSHOT_PATTERNS.falsePositivePassword.test(text)) return false;
  if (LOGIN_SNAPSHOT_PATTERNS.passwordInput.test(text)) return true;
  if (LOGIN_SNAPSHOT_PATTERNS.authHeadingOnly.test(text) && LOGIN_SNAPSHOT_PATTERNS.authHeadingWithField.test(text)) {
    return true;
  }
  return false;
}

function readTranscriptTailLines(transcriptPath) {
  const fd = fs.openSync(transcriptPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    let pos = stat.size;
    let bytesReadTotal = 0;
    let tail = Buffer.alloc(0);
    const collectedNewestFirst = [];
    let foundInit = false;
    let fallbackUserIdx = -1;

    while (pos > 0 && bytesReadTotal < MAX_TRANSCRIPT_BYTES && !foundInit) {
      const readSize = Math.min(CHUNK_BYTES, pos);
      pos -= readSize;
      const chunk = Buffer.allocUnsafe(readSize);
      const n = fs.readSync(fd, chunk, 0, readSize, pos);
      bytesReadTotal += n;
      const combined = Buffer.concat([chunk.subarray(0, n), tail]);
      const parts = combined.toString('utf8').split(/\\r?\\n/);
      if (pos > 0) {
        const firstNewline = combined.indexOf(0x0a);
        tail = firstNewline >= 0 ? combined.subarray(0, firstNewline) : combined;
        parts.shift();
      } else {
        tail = Buffer.alloc(0);
      }

      for (let i = parts.length - 1; i >= 0; i--) {
        const line = parts[i].trim();
        if (!line) continue;
        collectedNewestFirst.push(line);
        try {
          const obj = JSON.parse(line);
          if (obj.type === 'USER_INPUT' && fallbackUserIdx === -1) {
            fallbackUserIdx = collectedNewestFirst.length - 1;
          }
          if (obj.type === 'PLANNER_RESPONSE' && Array.isArray(obj.tool_calls)) {
            const isInit = obj.tool_calls.some((tc) => {
              if (tc.name !== 'write_file' && tc.name !== 'edit_file') return false;
              const p = normalizePath(unwrapTranscriptArg(tc.args?.Path ?? tc.args?.path ?? ''));
              if (!p.endsWith('/' + CHECKLIST_FILE_NAME) && p !== CHECKLIST_FILE_NAME) return false;
              const body = String(unwrapTranscriptArg(tc.args?.Content ?? tc.args?.Replacement ?? '') ?? '');
              if (STAGE_2C_INIT_RE.test(body)) return true;
              const edits = unwrapTranscriptArg(tc.args?.Edits);
              if (Array.isArray(edits)) {
                return edits.some((edit) => STAGE_2C_INIT_RE.test(String(edit?.Replacement ?? '')));
              }
              return false;
            });
            if (isInit) {
              foundInit = true;
              break;
            }
          }
        } catch {
          // Skip malformed line safely
        }
      }
    }

    if (bytesReadTotal >= MAX_TRANSCRIPT_BYTES && !foundInit) {
      process.stderr.write('[UI VERIFY GATE] Hit 16 MB transcript scan cap; evaluating collected suffix.\\n');
    }

    const slicedNewestFirst =
      !foundInit && fallbackUserIdx >= 0
        ? collectedNewestFirst.slice(0, fallbackUserIdx + 1)
        : collectedNewestFirst;

    return slicedNewestFirst.reverse();
  } finally {
    fs.closeSync(fd);
  }
}

const DIGITS_ONLY_RE = /^\\d+$/;
const PAGES_HEADER_RE = /^\\s*##\\s+Pages\\b/i;
const SECTION_HEADER_RE = /^\\s*##\\s+/;
const PAGE_LINE_RE = /^\\s*(\\d+):\\s+(.*)$/;
const LIVE_PAGE_ENTRY_RE = /(?:about:|https?:\\/\\/|chrome:|data:|file:|view-source:|isolatedContext=)/i;
const ISOLATED_CONTEXT_TOKEN_RE = /(?:^|[\\s,(\\[])isolatedContext=([^\\s,)\\]]+)(?=[\\s,)\\]]|$)/g;
const SELECTED_TAB_RE = /(?:^|\\s)\\[selected\\](?=\\s|$)/;

function parsePageId(raw) {
  if (typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 0) return raw;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!DIGITS_ONLY_RE.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function findPagesSectionRange(lines, fallbackToFull = true) {
  const pagesHeaderIdx = lines.findIndex((line) => PAGES_HEADER_RE.test(line));
  if (pagesHeaderIdx < 0) {
    return fallbackToFull ? { startIdx: 0, endIdx: lines.length } : null;
  }
  const startIdx = pagesHeaderIdx + 1;
  for (let i = startIdx; i < lines.length; i++) {
    if (SECTION_HEADER_RE.test(lines[i])) return { startIdx, endIdx: i };
  }
  return { startIdx, endIdx: lines.length };
}

function collectIsolatedContexts(pageEntry) {
  const contexts = new Set();
  ISOLATED_CONTEXT_TOKEN_RE.lastIndex = 0;
  let tokenMatch;
  while ((tokenMatch = ISOLATED_CONTEXT_TOKEN_RE.exec(pageEntry)) !== null) {
    contexts.add(tokenMatch[1]);
  }
  return contexts;
}

function hasExactIsolatedContext(pageEntry, isolatedContext) {
  return collectIsolatedContexts(pageEntry).has(isolatedContext);
}

function parseLivePagesSection(resContent) {
  if (!resContent) return null;
  const lines = resContent.split(/\\r?\\n/);
  const range = findPagesSectionRange(lines, false);
  if (!range) return null;
  const livePages = new Map();
  let hasAnyIsolatedContext = false;
  for (let i = range.startIdx; i < range.endIdx; i++) {
    const lineMatch = lines[i].match(PAGE_LINE_RE);
    if (!lineMatch) continue;
    const pageId = parsePageId(lineMatch[1]);
    if (pageId === null) continue;
    const pageEntry = lineMatch[2];
    if (!LIVE_PAGE_ENTRY_RE.test(pageEntry)) continue;
    const contexts = collectIsolatedContexts(pageEntry);
    if (contexts.size > 0) hasAnyIsolatedContext = true;
    livePages.set(pageId, contexts);
  }
  if (livePages.size === 0) return null;
  return { livePages, hasAnyIsolatedContext };
}

function reconcileLiveSnapshot(snapshot, tabState) {
  if (!snapshot) return;
  if (!snapshot.hasAnyIsolatedContext) {
    tabState.openPages.clear();
    tabState.unparsedNewPageCount = 0;
    tabState.closedSinceLastUnparsed.clear();
    return;
  }
  for (const [pageId, recordedCtx] of tabState.openPages) {
    const liveContexts = snapshot.livePages.get(pageId);
    if (!liveContexts || (liveContexts.size > 0 && !liveContexts.has(recordedCtx))) {
      tabState.openPages.delete(pageId);
    }
  }
}

function reconcileLivePages(resContent, tabState) {
  reconcileLiveSnapshot(parseLivePagesSection(resContent), tabState);
}

function deleteOpenPage(tabState, pageId) {
  tabState.openPages.delete(pageId);
  tabState.closedSinceLastUnparsed.add(pageId);
}

function extractNewPageId(resContent, isolatedContext, openPages) {
  if (!resContent || !isolatedContext) return null;
  const lines = resContent.split(/\\r?\\n/);
  const { startIdx, endIdx } = findPagesSectionRange(lines);
  let selectedNewPageId = null;
  let lastMatchingNewPageId = null;
  for (let i = startIdx; i < endIdx; i++) {
    const lineMatch = lines[i].match(PAGE_LINE_RE);
    if (!lineMatch) continue;
    const pageId = parsePageId(lineMatch[1]);
    if (pageId === null || openPages.has(pageId)) continue;
    const pageEntry = lineMatch[2];
    if (!hasExactIsolatedContext(pageEntry, isolatedContext)) continue;
    lastMatchingNewPageId = pageId;
    if (SELECTED_TAB_RE.test(pageEntry)) selectedNewPageId = pageId;
  }
  return selectedNewPageId !== null ? selectedNewPageId : lastMatchingNewPageId;
}

function recordNewPage(resContent, isolatedContext, tabState) {
  const pageId = extractNewPageId(resContent, isolatedContext, tabState.openPages);
  if (pageId !== null) {
    tabState.openPages.set(pageId, isolatedContext);
    tabState.closedSinceLastUnparsed.delete(pageId);
    return;
  }
  tabState.unparsedNewPageCount++;
  tabState.closedSinceLastUnparsed.clear();
}

function handleClosePage(mcpArgs, tabState) {
  if (mcpArgs.pageId === undefined) {
    if (tabState.unparsedNewPageCount > 0) tabState.unparsedNewPageCount--;
    return;
  }
  const pageId = parsePageId(mcpArgs.pageId);
  if (pageId === null) return;
  if (tabState.openPages.has(pageId)) {
    deleteOpenPage(tabState, pageId);
    return;
  }
  if (tabState.unparsedNewPageCount > 0 && !tabState.closedSinceLastUnparsed.has(pageId)) {
    tabState.unparsedNewPageCount--;
    tabState.closedSinceLastUnparsed.add(pageId);
  }
}

function appendOpenTabFindings(tabState, missing) {
  if (tabState.openPages.size > 0) {
    missing.push(
      'chrome-devtools/close_page for open verification tab(s): ' +
        [...tabState.openPages.keys()].join(', ')
    );
  }
  if (tabState.unparsedNewPageCount > 0) {
    missing.push(
      'chrome-devtools/close_page for ' +
        (tabState.unparsedNewPageCount === 1
          ? 'the verification tab'
          : tabState.unparsedNewPageCount + ' unparsed verification tabs')
    );
  }
}

function inspectTranscriptBackwards(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return { ok: false, reason: 'transcriptPath is missing or unreadable; cannot verify real debug-optimize-loop tool calls.' };
  }
  const lines = readTranscriptTailLines(transcriptPath);
  const events = [];
  for (const line of lines) {
    try {
      events.push(JSON.parse(line));
    } catch {
      // Ignore malformed line
    }
  }

  let skillRead = false;
  let newPageSeen = false;
  const tabState = {
    openPages: new Map(),
    closedSinceLastUnparsed: new Set(),
    unparsedNewPageCount: 0
  };
  let snapshotAfterNewPage = false;
  let screenshotAfterNewPage = false;
  let traceStartReload = false;
  let traceStartAny = false;
  let traceStopSeen = false;
  let insightAfterNewPage = false;
  let lighthouseAfterNewPage = false;
  let networkAfterNewPage = false;
  let lastUiEditIdx = -1;
  let lastTraceIdx = -1;
  let pendingLoginSnapshotIdx = -1;
  let progressionAfterLogin = false;
  let callCounter = 0;

  let i = 0;
  while (i < events.length) {
    const ev = events[i];
    if (ev.type === 'PLANNER_RESPONSE' && Array.isArray(ev.tool_calls)) {
      const results = [];
      let j = i + 1;
      while (j < events.length && events[j].type === 'GENERIC') {
        results.push(events[j]);
        j++;
      }
      for (let k = 0; k < ev.tool_calls.length; k++) {
        const tc = ev.tool_calls[k];
        const res = results[k];
        const ok = Boolean(res && res.status === 'DONE');
        const resContent = String(res?.content ?? '');
        if (!ok) {
          callCounter++;
          continue;
        }
        if (tc.name === 'read_file') {
          const p = normalizePath(unwrapTranscriptArg(tc.args?.Path ?? tc.args?.path ?? ''));
          if (p.includes('debug-optimize-loop/skill.md')) {
            skillRead = true;
          }
        } else if (tc.name === 'write_file' || tc.name === 'edit_file') {
          const p = String(unwrapTranscriptArg(tc.args?.Path ?? tc.args?.path ?? ''));
          if (isUiFilePath(p)) {
            lastUiEditIdx = callCounter;
          }
        } else if (tc.name === 'call_mcp_tool') {
          const server = String(unwrapTranscriptArg(tc.args?.ServerName ?? '')).toLowerCase();
          const tool = String(unwrapTranscriptArg(tc.args?.ToolName ?? '')).toLowerCase();
          const mcpArgsRaw = unwrapTranscriptArg(tc.args?.Arguments ?? {});
          const mcpArgs = mcpArgsRaw && typeof mcpArgsRaw === 'object' ? mcpArgsRaw : {};
          if (server === 'chrome-devtools') {
            if (tool === 'new_page') {
              const isolatedContext =
                typeof mcpArgs.isolatedContext === 'string' ? mcpArgs.isolatedContext.trim() : '';
              if (newPageSeen) {
                reconcileLivePages(resContent, tabState);
              }
              if (isolatedContext) {
                newPageSeen = true;
                recordNewPage(resContent, isolatedContext, tabState);
              }
            } else if (tool === 'take_snapshot' && newPageSeen) {
              snapshotAfterNewPage = true;
              const isLogin = isLoginSnapshotText(resContent);
              if (isLogin) {
                pendingLoginSnapshotIdx = callCounter;
                progressionAfterLogin = false;
              } else if (pendingLoginSnapshotIdx >= 0 && progressionAfterLogin) {
                pendingLoginSnapshotIdx = -1;
              }
            } else if (tool === 'take_screenshot' && newPageSeen) {
              screenshotAfterNewPage = true;
            } else if (tool === 'performance_start_trace' && newPageSeen) {
              traceStartAny = true;
              if (mcpArgs.reload === true) {
                traceStartReload = true;
                lastTraceIdx = callCounter;
              }
            } else if (tool === 'performance_stop_trace' && newPageSeen) {
              traceStopSeen = true;
              if (traceStartAny) lastTraceIdx = callCounter;
            } else if (tool === 'performance_analyze_insight' && newPageSeen) {
              insightAfterNewPage = true;
            } else if (tool === 'lighthouse_audit' && newPageSeen) {
              lighthouseAfterNewPage = true;
            } else if (tool === 'list_network_requests' && newPageSeen) {
              networkAfterNewPage = true;
            } else if (tool === 'close_page' && newPageSeen) {
              const snapshot = parseLivePagesSection(resContent);
              if (snapshot?.hasAnyIsolatedContext) {
                const pageId = parsePageId(mcpArgs.pageId);
                if (pageId !== null && tabState.openPages.has(pageId)) {
                  deleteOpenPage(tabState, pageId);
                }
              } else {
                handleClosePage(mcpArgs, tabState);
              }
              reconcileLiveSnapshot(snapshot, tabState);
            } else if ((tool === 'list_pages' || tool === 'select_page') && newPageSeen) {
              reconcileLivePages(resContent, tabState);
            } else if (
              pendingLoginSnapshotIdx >= 0 &&
              (tool === 'fill' || tool === 'fill_form' || tool === 'click' || tool === 'press_key' || tool === 'navigate_page')
            ) {
              progressionAfterLogin = true;
            }
          }
        }
        callCounter++;
      }
      i = j;
      continue;
    }
    i++;
  }

  const missing = [];
  if (!skillRead) missing.push('read_file on debug-optimize-loop/SKILL.md');
  if (!newPageSeen) missing.push('chrome-devtools/new_page with non-empty isolatedContext');
  if (!snapshotAfterNewPage) missing.push('chrome-devtools/take_snapshot after new_page');
  if (!screenshotAfterNewPage) missing.push('chrome-devtools/take_screenshot after new_page');
  if (pendingLoginSnapshotIdx >= 0) {
    missing.push('login completed (snapshot showed an auth form; read .env, authenticate via fill_form/click/navigate_page, and re-run take_snapshot off the login screen)');
  }
  if (!traceStartReload && !(traceStartAny && traceStopSeen)) {
    missing.push('chrome-devtools/performance_start_trace (reload: true) or paired start/stop trace');
  }
  if (!insightAfterNewPage) {
    missing.push('chrome-devtools/performance_analyze_insight after new_page');
  }
  if (!lighthouseAfterNewPage) {
    missing.push('chrome-devtools/lighthouse_audit after new_page');
  }
  if (!networkAfterNewPage) {
    missing.push('chrome-devtools/list_network_requests after new_page');
  }
  if (lastUiEditIdx >= 0 && lastTraceIdx >= 0 && lastTraceIdx < lastUiEditIdx) {
    missing.push('a fresh chrome-devtools/performance_start_trace after the latest UI file edit');
  }
  appendOpenTabFindings(tabState, missing);

  if (missing.length > 0) {
    return { ok: false, reason: 'Missing required transcript evidence for Stage 2c: ' + missing.join('; ') };
  }
  return { ok: true };
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: 'deny', reason: '[UI VERIFY GATE] ' + reason }));
}

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}

function validateStage2cOrDeny(evidence, targetRepoRoot, isPush, transcriptPath) {
  if (evidence.kind === 'halt-checked') {
    deny('Stage 2c cannot be marked [x] while containing HALT. Leave it as - [ ] with the blocker reason.');
    return;
  }
  if (evidence.kind === 'na-user') {
    allow();
    return;
  }
  if (evidence.kind === 'na-no-ui') {
    const uiFiles = detectModifiedUiFiles(targetRepoRoot, isPush);
    if (uiFiles.length > 0) {
      deny('Cannot mark Stage 2c as "N/A — no UI modified" because UI files are modified: ' + uiFiles.slice(0, 6).join(', '));
      return;
    }
    allow();
    return;
  }
  if (evidence.kind !== 'verified') {
    const detail = evidence.missingTokens ? ' Missing tokens: ' + evidence.missingTokens.join(', ') : '';
    deny('Stage 2c Evidence is incomplete or invalid.' + detail);
    return;
  }
  const transcriptCheck = inspectTranscriptBackwards(transcriptPath);
  if (!transcriptCheck.ok) {
    deny(transcriptCheck.reason);
    return;
  }
  allow();
}

function main() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    if (!raw.trim()) {
      allow();
      return;
    }
    const payload = JSON.parse(raw);
    const toolCall = payload.toolCall ?? {};
    const toolName = String(toolCall.name ?? '').trim();
    const args = toolCall.args ?? {};
    const repoRoot = resolveRepoRoot(payload);
    const artifactDir = typeof payload.artifactDirectoryPath === 'string' ? payload.artifactDirectoryPath.trim() : '';
    const transcriptPath = typeof payload.transcriptPath === 'string' ? payload.transcriptPath.trim() : '';

    if (toolName === 'write_file' || toolName === 'edit_file') {
      const rawTarget = String(args.Path ?? args.path ?? '').trim();
      const absTarget = rawTarget ? path.resolve(repoRoot, rawTarget) : '';
      if (!isChecklistPath(absTarget, artifactDir)) {
        allow();
        return;
      }
      let nextContent = '';
      if (toolName === 'write_file') {
        nextContent = String(args.Content ?? '');
      } else {
        const existing = absTarget && fs.existsSync(absTarget) ? fs.readFileSync(absTarget, 'utf8') : '';
        nextContent = simulateEditFile(existing, args);
      }
      const evidence = inspectStage2cEvidence(nextContent);
      if (!evidence.checked) {
        allow();
        return;
      }
      validateStage2cOrDeny(evidence, repoRoot, false, transcriptPath);
      return;
    }

    if (toolName === 'run_command') {
      const cmd = String(args.CommandLine ?? '').trim();
      if (hasShellWriteToChecklist(cmd)) {
        deny('Direct shell modification of run_checklist.md is blocked. Use write_file or edit_file.');
        return;
      }
      const baseDir = typeof args.Cwd === 'string' && args.Cwd.trim() ? path.resolve(repoRoot, args.Cwd.trim()) : repoRoot;
      const gitOp = parseGitCommitOrPush(cmd, baseDir);
      if (!gitOp || !artifactDir) {
        allow();
        return;
      }
      const checklistPath = path.join(artifactDir, CHECKLIST_FILE_NAME);
      if (!fs.existsSync(checklistPath)) {
        allow();
        return;
      }
      const isPush = gitOp.subcommand === 'push';
      const uiFiles = detectModifiedUiFiles(gitOp.targetRepoRoot, isPush);
      if (uiFiles.length === 0) {
        allow();
        return;
      }
      const content = fs.readFileSync(checklistPath, 'utf8');
      const evidence = inspectStage2cEvidence(content);
      validateStage2cOrDeny(evidence, gitOp.targetRepoRoot, isPush, transcriptPath);
      return;
    }

    allow();
  } catch (err) {
    process.stderr.write('[UI VERIFY GATE] Fail-open internal error: ' + String(err?.message ?? err) + '\\n');
    allow();
  }
}

main();
`;
}

/**
 * Checks whether a hooks.json entry has a valid PreToolUse ui-verify-gate configuration
 * (order-independent matcher containing run_command, write_file, and edit_file).
 */
function hasValidUiVerifyPreToolUse(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const obj = entry as { enabled?: boolean; PreToolUse?: unknown };
  if (obj.enabled === false) return false;
  if (!Array.isArray(obj.PreToolUse)) return false;
  return obj.PreToolUse.some((item) => {
    if (!item || typeof item !== 'object') return false;
    const grp = item as { matcher?: unknown; hooks?: unknown };
    if (typeof grp.matcher !== 'string') return false;
    const m = grp.matcher;
    if (!m.includes('run_command') || !m.includes('write_file') || !m.includes('edit_file')) {
      return false;
    }
    if (!Array.isArray(grp.hooks)) return false;
    return grp.hooks.some((h) => {
      if (!h || typeof h !== 'object') return false;
      const cmd = (h as { command?: unknown }).command;
      return typeof cmd === 'string' && cmd.includes('verify_ui_gate');
    });
  });
}

/**
 * Inspects whether the UI Verify Gate hook is properly installed and synchronized.
 */
export function inspectUiVerifyHook(
  projectRoot: string,
  primaryAgentDir = '.agents'
): UiVerifyHookInspection {
  const agentDir = path.join(projectRoot, primaryAgentDir);
  const scriptPath = path.join(agentDir, UI_VERIFY_SCRIPT_REL_PATH);
  const hookPath = path.join(agentDir, 'hooks.json');

  const scriptContent = safeReadFileSync(scriptPath);
  const scriptExists = scriptContent !== null;
  const scriptValid =
    scriptContent !== null &&
    scriptContent.includes('[UI VERIFY GATE]') &&
    scriptContent.includes('inspectTranscriptBackwards') &&
    scriptContent.includes('detectModifiedUiFiles') &&
    scriptContent.includes('LOGIN_SNAPSHOT_PATTERNS') &&
    scriptContent.includes('extractNewPageId') &&
    scriptContent.includes('handleClosePage') &&
    scriptContent.includes('appendOpenTabFindings') &&
    scriptContent.includes('reconcileLivePages');

  let hookRegistered = false;
  const rawHooks = safeReadFileSync(hookPath);
  if (rawHooks) {
    try {
      const parsed = JSON.parse(rawHooks) as Record<string, unknown>;
      hookRegistered = hasValidUiVerifyPreToolUse(parsed[UI_VERIFY_HOOK_KEY]);
    } catch {
      hookRegistered = false;
    }
  }

  return {
    scriptExists,
    scriptValid,
    hookRegistered,
    isComplete: scriptExists && scriptValid && hookRegistered
  };
}

/**
 * Synchronizes .agents/scripts/verify_ui_gate.js and non-destructively merges
 * ui-verify-gate into .agents/hooks.json (preserving git-safety-gate and user hooks).
 */
export function syncUiVerifyHook(
  projectRoot: string,
  primaryAgentDir = '.agents'
): UiVerifyHookSyncResult {
  const agentDir = path.join(projectRoot, primaryAgentDir);
  const scriptsDir = path.join(agentDir, 'scripts');
  const scriptPath = path.join(agentDir, UI_VERIFY_SCRIPT_REL_PATH);
  const hookPath = path.join(agentDir, 'hooks.json');

  fs.mkdirSync(scriptsDir, { recursive: true });
  const expectedScript = buildUiVerifyGateScript();
  const currentScript = safeReadFileSync(scriptPath);
  let scriptWritten = false;
  if (currentScript !== expectedScript) {
    fs.writeFileSync(scriptPath, expectedScript, 'utf8');
    scriptWritten = true;
  }

  let hooksConfig: Record<string, unknown> = {};
  const rawHooks = safeReadFileSync(hookPath);
  if (rawHooks) {
    try {
      const parsed: Record<string, unknown> = JSON.parse(rawHooks);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        hooksConfig = parsed;
      }
    } catch {
      hooksConfig = {};
    }
  }

  let hookMerged = false;
  if (!hasValidUiVerifyPreToolUse(hooksConfig[UI_VERIFY_HOOK_KEY])) {
    hooksConfig[UI_VERIFY_HOOK_KEY] = {
      PreToolUse: [
        {
          matcher: UI_VERIFY_HOOK_MATCHER,
          hooks: [
            {
              type: 'command',
              command: `node ${UI_VERIFY_SCRIPT_REL_PATH}`,
              timeout: 10
            }
          ]
        }
      ]
    };
    fs.writeFileSync(hookPath, `${JSON.stringify(hooksConfig, null, 2)}\n`, 'utf8');
    hookMerged = true;
  }

  return {
    scriptWritten,
    hookMerged,
    hookPath,
    scriptPath
  };
}
