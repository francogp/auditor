/**
 * src/analyzers/agentsSizeBudgetAnalyzer.ts
 *
 * Pure Node.js 26+ analyzer for root AGENTS.md size, token budget,
 * inline @include expansion, read_file limits, and DOX modularization hints.
 */

import fs from 'node:fs';
import path from 'node:path';

import { isCanonicalFrameworkMandateLine } from './agentsMandateAnalyzer.ts';

export const AGENTS_SAFE_BYTES = 18_000;
export const AGENTS_MAX_BYTES = 24_000;
export const READ_FILE_MAX_BYTES = 46_080;
export const AGENTS_RECOMMENDED_MAX_LINES = 150;
export const READ_FILE_MAX_LINES = 800;
export const AGENTS_ROOT_MAX_ESTIMATED_TOKENS = 5_000;
export const MODULARIZATION_SECTION_BYTES_THRESHOLD = 6_000;
export const MODULARIZATION_LONG_LINE_BYTES_THRESHOLD = 1_000;

export const DEFAULT_AGENTS_SIZE_BUDGET = {
  safeBytes: AGENTS_SAFE_BYTES,
  maxBytes: AGENTS_MAX_BYTES,
  readFileMaxBytes: READ_FILE_MAX_BYTES,
  recommendedMaxLines: AGENTS_RECOMMENDED_MAX_LINES,
  readFileMaxLines: READ_FILE_MAX_LINES,
  maxEstimatedTokens: AGENTS_ROOT_MAX_ESTIMATED_TOKENS,
  modularizationSectionBytes: MODULARIZATION_SECTION_BYTES_THRESHOLD,
  modularizationLongLineBytes: MODULARIZATION_LONG_LINE_BYTES_THRESHOLD
} as const;

const INLINE_INCLUDE_PATTERN = /@\[([^\]]+)\]\(([^)\s]+)\)/g;
const SECTION_HEADER_PATTERN = /^#{1,2}\s+(.+?)\s*$/;

interface AgentsInlineIncludeMetric {
  readonly label: string;
  readonly target: string;
  readonly line: number;
  readonly bytes: number;
  readonly resolved: boolean;
}

export interface AgentsSectionMetric {
  readonly heading: string;
  readonly startLine: number;
  readonly bytes: number;
  readonly modularizableBytes: number;
  readonly lineCount: number;
  readonly recommendation: string;
}

export interface AgentsLongLineMetric {
  readonly line: number;
  readonly bytes: number;
  readonly section: string;
  readonly preview: string;
}

export interface AgentsSizeBudgetMetrics {
  readonly exists: boolean;
  readonly rawBytes: number;
  readonly expandedBytes: number;
  readonly lineCount: number;
  readonly wordCount: number;
  readonly estimatedTokens: number;
  readonly inlineIncludeCount: number;
  readonly inlineIncludes: readonly AgentsInlineIncludeMetric[];
  readonly sections: readonly AgentsSectionMetric[];
  readonly longLines: readonly AgentsLongLineMetric[];
}

function getSectionModularizationAdvice(heading: string): string {
  const normalized = heading.toLowerCase();
  if (normalized.includes('local contracts')) {
    return 'Extract verbose contract tables/catalogs to `docs/` or `.agents/skills/<skill>/references/` (progressive disclosure) and delegate directory-specific contracts to child `AGENTS.md` files.';
  }
  if (normalized.includes('work guidance')) {
    return 'Offload multi-step procedural workflows to on-demand `.agents/skills/<skill>/SKILL.md` files and keep only high-level invariants in root `AGENTS.md`.';
  }
  if (normalized.includes('key files') || normalized.includes('child dox index')) {
    return 'Split subsystem file inventories into nearest child `AGENTS.md` files following the DOX proximity principle.';
  }
  return 'Move detailed reference material to `docs/` or `.agents/skills/<skill>/references/` and link with standard Markdown `[label](./path.md)`.';
}

function collectInlineIncludes(
  projectRoot: string,
  lines: readonly string[]
): AgentsInlineIncludeMetric[] {
  const resolvedRoot = path.resolve(projectRoot);
  const seenPaths = new Set<string>();
  const includes: AgentsInlineIncludeMetric[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const lineText = lines[idx] ?? '';
    INLINE_INCLUDE_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null = INLINE_INCLUDE_PATTERN.exec(lineText);
    while (match !== null) {
      const label = match[1] ?? '';
      const target = match[2] ?? '';
      if (/^https?:\/\//i.test(target)) {
        match = INLINE_INCLUDE_PATTERN.exec(lineText);
        continue;
      }

      const cleanTarget = target.split('#')[0] ?? target;
      const absTarget = path.resolve(resolvedRoot, cleanTarget);
      const isInsideRoot =
        absTarget === resolvedRoot || absTarget.startsWith(`${resolvedRoot}${path.sep}`);

      let bytes = 0;
      let resolved = false;
      if (isInsideRoot && !seenPaths.has(absTarget) && fs.existsSync(absTarget)) {
        const stat = fs.statSync(absTarget);
        if (stat.isFile()) {
          bytes = Buffer.byteLength(fs.readFileSync(absTarget, 'utf8'), 'utf8');
          resolved = true;
          seenPaths.add(absTarget);
        }
      }

      includes.push({ label, target, line: idx + 1, bytes, resolved });
      match = INLINE_INCLUDE_PATTERN.exec(lineText);
    }
  }

  return includes;
}

function collectSectionAndLineMetrics(
  lines: readonly string[],
  longLineBytesThreshold: number
): {
  sections: AgentsSectionMetric[];
  longLines: AgentsLongLineMetric[];
} {
  const sections: AgentsSectionMetric[] = [];
  const longLines: AgentsLongLineMetric[] = [];

  let currentHeading = '(preamble)';
  let currentStartLine = 1;
  let currentLines: string[] = [];
  let currentCanonicalBytes = 0;

  const flushSection = (): void => {
    if (currentLines.length === 0) return;
    const bytes = Buffer.byteLength(currentLines.join('\n'), 'utf8');
    sections.push({
      heading: currentHeading,
      startLine: currentStartLine,
      bytes,
      modularizableBytes: Math.max(0, bytes - currentCanonicalBytes),
      lineCount: currentLines.length,
      recommendation: getSectionModularizationAdvice(currentHeading)
    });
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const lineText = lines[idx] ?? '';
    const lineNum = idx + 1;
    const headerMatch = SECTION_HEADER_PATTERN.exec(lineText);
    const lineBytes = Buffer.byteLength(lineText, 'utf8');
    const isCanonical = isCanonicalFrameworkMandateLine(lineText);

    if (headerMatch) {
      flushSection();
      currentHeading = headerMatch[1] ?? lineText;
      currentStartLine = lineNum;
      currentLines = [lineText];
      currentCanonicalBytes = 0;
    } else {
      currentLines.push(lineText);
      if (isCanonical) {
        currentCanonicalBytes += lineBytes + 1;
      }
    }

    if (!isCanonical && lineBytes > longLineBytesThreshold) {
      longLines.push({
        line: lineNum,
        bytes: lineBytes,
        section: currentHeading,
        preview: `${lineText.slice(0, 72).trim()}...`
      });
    }
  }

  flushSection();
  return { sections, longLines };
}

/**
 * Analyzes root `AGENTS.md` size, inline `@include` expansion, token budget,
 * and modularization opportunities.
 */
export function analyzeRootAgentsBudget(
  projectRoot: string,
  longLineBytesThreshold = MODULARIZATION_LONG_LINE_BYTES_THRESHOLD
): AgentsSizeBudgetMetrics {
  const agentsPath = path.join(projectRoot, 'AGENTS.md');
  if (!fs.existsSync(agentsPath)) {
    return {
      exists: false,
      rawBytes: 0,
      expandedBytes: 0,
      lineCount: 0,
      wordCount: 0,
      estimatedTokens: 0,
      inlineIncludeCount: 0,
      inlineIncludes: [],
      sections: [],
      longLines: []
    };
  }

  const content = fs.readFileSync(agentsPath, 'utf8');
  const rawBytes = Buffer.byteLength(content, 'utf8');
  const lines = content.split(/\r?\n/);
  const lineCount = lines.length;
  const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;

  const inlineIncludes = collectInlineIncludes(projectRoot, lines);
  const includedBytes = inlineIncludes.reduce((sum, item) => sum + item.bytes, 0);
  const expandedBytes = rawBytes + includedBytes;
  const estimatedTokens = Math.ceil(expandedBytes / 4);
  const { sections, longLines } = collectSectionAndLineMetrics(lines, longLineBytesThreshold);

  return {
    exists: true,
    rawBytes,
    expandedBytes,
    lineCount,
    wordCount,
    estimatedTokens,
    inlineIncludeCount: inlineIncludes.length,
    inlineIncludes,
    sections,
    longLines
  };
}
