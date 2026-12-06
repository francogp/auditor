import fsSync from "node:fs";
import path from "node:path";
import { isCanonicalFrameworkMandateLine } from "./agentsMandateAnalyzer.js";
// src/analyzers/agentsSizeBudgetAnalyzer.ts
/**
* src/analyzers/agentsSizeBudgetAnalyzer.ts
*
* Pure Node.js 26+ analyzer for root AGENTS.md size, token budget,
* inline @include expansion, read_file limits, and DOX modularization hints.
*/
const AGENTS_SAFE_BYTES = 18e3;
const AGENTS_MAX_BYTES = 24e3;
const READ_FILE_MAX_BYTES = 46080;
const AGENTS_RECOMMENDED_MAX_LINES = 150;
const READ_FILE_MAX_LINES = 800;
const AGENTS_ROOT_MAX_ESTIMATED_TOKENS = 5e3;
const MODULARIZATION_SECTION_BYTES_THRESHOLD = 6e3;
const MODULARIZATION_LONG_LINE_BYTES_THRESHOLD = 1e3;
const DEFAULT_AGENTS_SIZE_BUDGET = {
	safeBytes: AGENTS_SAFE_BYTES,
	maxBytes: AGENTS_MAX_BYTES,
	readFileMaxBytes: READ_FILE_MAX_BYTES,
	recommendedMaxLines: 150,
	readFileMaxLines: 800,
	maxEstimatedTokens: AGENTS_ROOT_MAX_ESTIMATED_TOKENS,
	modularizationSectionBytes: MODULARIZATION_SECTION_BYTES_THRESHOLD,
	modularizationLongLineBytes: MODULARIZATION_LONG_LINE_BYTES_THRESHOLD
};
const INLINE_INCLUDE_PATTERN = /@\[([^\]]+)\]\(([^)\s]+)\)/g;
const SECTION_HEADER_PATTERN = /^#{1,2}\s+(.+?)\s*$/;
function getSectionModularizationAdvice(heading) {
	const normalized = heading.toLowerCase();
	if (normalized.includes("local contracts")) return "Extract verbose contract tables/catalogs to `docs/` or `.agents/skills/<skill>/references/` (progressive disclosure) and delegate directory-specific contracts to child `AGENTS.md` files.";
	if (normalized.includes("work guidance")) return "Offload multi-step procedural workflows to on-demand `.agents/skills/<skill>/SKILL.md` files and keep only high-level invariants in root `AGENTS.md`.";
	if (normalized.includes("key files") || normalized.includes("child dox index")) return "Split subsystem file inventories into nearest child `AGENTS.md` files following the DOX proximity principle.";
	return "Move detailed reference material to `docs/` or `.agents/skills/<skill>/references/` and link with standard Markdown `[label](./path.md)`.";
}
function collectInlineIncludes(projectRoot, lines) {
	const resolvedRoot = path.resolve(projectRoot);
	const seenPaths = /* @__PURE__ */ new Set();
	const includes = [];
	for (let idx = 0; idx < lines.length; idx++) {
		const lineText = lines[idx] ?? "";
		INLINE_INCLUDE_PATTERN.lastIndex = 0;
		let match = INLINE_INCLUDE_PATTERN.exec(lineText);
		while (match !== null) {
			const label = match[1] ?? "";
			const target = match[2] ?? "";
			if (/^https?:\/\//i.test(target)) {
				match = INLINE_INCLUDE_PATTERN.exec(lineText);
				continue;
			}
			const cleanTarget = target.split("#")[0] ?? target;
			const absTarget = path.resolve(resolvedRoot, cleanTarget);
			const isInsideRoot = absTarget === resolvedRoot || absTarget.startsWith(`${resolvedRoot}${path.sep}`);
			let bytes = 0;
			let resolved = false;
			if (isInsideRoot && !seenPaths.has(absTarget) && fsSync.existsSync(absTarget)) {
				if (fsSync.statSync(absTarget).isFile()) {
					bytes = Buffer.byteLength(fsSync.readFileSync(absTarget, "utf8"), "utf8");
					resolved = true;
					seenPaths.add(absTarget);
				}
			}
			includes.push({
				label,
				target,
				line: idx + 1,
				bytes,
				resolved
			});
			match = INLINE_INCLUDE_PATTERN.exec(lineText);
		}
	}
	return includes;
}
function collectSectionAndLineMetrics(lines, longLineBytesThreshold) {
	const sections = [];
	const longLines = [];
	let currentHeading = "(preamble)";
	let currentStartLine = 1;
	let currentLines = [];
	let currentCanonicalBytes = 0;
	const flushSection = () => {
		if (currentLines.length === 0) return;
		const bytes = Buffer.byteLength(currentLines.join("\n"), "utf8");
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
		const lineText = lines[idx] ?? "";
		const lineNum = idx + 1;
		const headerMatch = SECTION_HEADER_PATTERN.exec(lineText);
		const lineBytes = Buffer.byteLength(lineText, "utf8");
		const isCanonical = isCanonicalFrameworkMandateLine(lineText);
		if (headerMatch) {
			flushSection();
			currentHeading = headerMatch[1] ?? lineText;
			currentStartLine = lineNum;
			currentLines = [lineText];
			currentCanonicalBytes = 0;
		} else {
			currentLines.push(lineText);
			if (isCanonical) currentCanonicalBytes += lineBytes + 1;
		}
		if (!isCanonical && lineBytes > longLineBytesThreshold) longLines.push({
			line: lineNum,
			bytes: lineBytes,
			section: currentHeading,
			preview: `${lineText.slice(0, 72).trim()}...`
		});
	}
	flushSection();
	return {
		sections,
		longLines
	};
}
/**
* Analyzes root `AGENTS.md` size, inline `@include` expansion, token budget,
* and modularization opportunities.
*/
function analyzeRootAgentsBudget(projectRoot, longLineBytesThreshold = MODULARIZATION_LONG_LINE_BYTES_THRESHOLD) {
	const agentsPath = path.join(projectRoot, "AGENTS.md");
	if (!fsSync.existsSync(agentsPath)) return {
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
	const content = fsSync.readFileSync(agentsPath, "utf8");
	const rawBytes = Buffer.byteLength(content, "utf8");
	const lines = content.split(/\r?\n/);
	const lineCount = lines.length;
	const wordCount = content.trim() ? content.trim().split(/\s+/).length : 0;
	const inlineIncludes = collectInlineIncludes(projectRoot, lines);
	const expandedBytes = rawBytes + inlineIncludes.reduce((sum, item) => sum + item.bytes, 0);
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
export { AGENTS_MAX_BYTES, AGENTS_RECOMMENDED_MAX_LINES, AGENTS_ROOT_MAX_ESTIMATED_TOKENS, AGENTS_SAFE_BYTES, DEFAULT_AGENTS_SIZE_BUDGET, MODULARIZATION_LONG_LINE_BYTES_THRESHOLD, MODULARIZATION_SECTION_BYTES_THRESHOLD, READ_FILE_MAX_BYTES, READ_FILE_MAX_LINES, analyzeRootAgentsBudget };
