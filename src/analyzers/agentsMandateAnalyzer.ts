/**
 * src/analyzers/agentsMandateAnalyzer.ts
 *
 * AGENTS.MD MANDATE ANALYZER & AUTO-REPAIR HELPER (Node.js 26+ Native)
 * Provides shared utilities to parse, validate, and inject canonical governance
 * mandates into the root AGENTS.md document without code duplication.
 */

import fsSync from 'node:fs';

import type { DocumentationLanguage } from '../core/auditConfigTypes.ts';

const CANONICAL_MANDATE_PREFIX_PATTERNS: readonly RegExp[] = [
  /^\s*-\s+\*\*(?:Config-Consultation-First|Prohibition on Modifying or Disabling Configurations|Consulta de Configuración Primero)/i,
  /^\s*-\s+\*\*(?:Absolute Prohibition on Backward-Compatible Code|Prohibición Absoluta de Código Retrocompatible)/i,
  /^\s*-\s+\*\*(?:Absolute Prohibition on Suppressing, Silencing|Prohibición Absoluta de Suprimir, Silenciar)/i,
  /^\s*-\s+\*\*(?:AI Agent Chat Communication|Mandato de Idioma de Comunicación)/i,
  /^\s*-\s+\*\*(?:Absolute Prohibition on Unrequested Destructive Git|Prohibición Absoluta de Comandos Git Destructivos)/i,
  /^\s*-\s+\*\*(?:Mandatory Official Tools Priority|Prioridad Obligatoria de Herramientas Oficiales)/i,
  /^\s*-\s+\*\*(?:Universal Architecture Governance|Mandato de Gobernanza Arquitectónica Universal)/i,
  /^\s*-\s+\*\*(?:Dependency Immutability Mandate|Mandato de Inmutabilidad de Dependencias)/i,
  /^\s*-\s+\*\*(?:PreToolUse Hook Invariance Mandate|Mandato de Invarianza de Hooks PreToolUse)/i,
  /^\s*-\s+\*\*(?:Universal English Documentation Default Mandate|Language Governance|Gobernanza de Idioma)/i
];

/**
 * Returns true if a markdown bullet line is an auto-managed canonical framework mandate
 * governed by `validate_agents_config_mandate` or `validate_documentation_language`.
 */
export function isCanonicalFrameworkMandateLine(line: string): boolean {
  return CANONICAL_MANDATE_PREFIX_PATTERNS.some((pattern) => pattern.test(line));
}

/**
 * Splits markdown content into structural contract sections / paragraph chunks,
 * properly respecting bullet lists and whitespace.
 */
export function extractContractSections(content: string): readonly string[] {
  const fileLines = content.split('\n');
  const sections: string[] = [];
  let currentLines: string[] = [];

  for (const line of fileLines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed === '') {
      if (currentLines.length > 0) {
        sections.push(currentLines.join('\n'));
        currentLines = [];
      }
    }
    if (trimmed !== '') {
      currentLines.push(line);
    }
  }
  if (currentLines.length > 0) {
    sections.push(currentLines.join('\n'));
  }

  return sections;
}

/**
 * Checks whether text satisfies the expected documentation language constraint.
 */
export function matchesMandateLanguage(
  text: string,
  expectedLanguage: DocumentationLanguage | undefined,
  englishTokens: RegExp,
  spanishTokens: RegExp
): boolean {
  if (expectedLanguage === 'en') {
    return englishTokens.test(text) && !spanishTokens.test(text);
  }
  if (expectedLanguage === 'es') {
    return spanishTokens.test(text);
  }
  return true;
}

export interface InjectMandateOptions {
  agentsMdPath: string;
  content: string;
  canonicalSnippet: string;
  isExistingLine: (line: string) => boolean;
}

/**
 * Injects or updates a canonical mandate under `## Local Contracts` in AGENTS.md in-place,
 * guaranteeing zero duplicate lines on repeated executions.
 */
export function injectOrUpdateMandateInAgentsMd(options: InjectMandateOptions): void {
  const { agentsMdPath, content, canonicalSnippet, isExistingLine } = options;
  const lines = content.split('\n');
  const matchingIndices: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (isExistingLine(line) || line.trim() === canonicalSnippet.trim()) {
      matchingIndices.push(i);
    }
  }

  if (matchingIndices.length > 0) {
    const firstIndex = matchingIndices[0]!;
    lines[firstIndex] = canonicalSnippet;
    for (let i = matchingIndices.length - 1; i > 0; i--) {
      lines.splice(matchingIndices[i]!, 1);
    }
    fsSync.writeFileSync(agentsMdPath, lines.join('\n'), 'utf8');
    return;
  }

  const contractHeaderIndex = lines.findIndex((l) => l.trim().startsWith('## Local Contracts'));
  if (contractHeaderIndex !== -1) {
    if (lines[contractHeaderIndex + 1] === '') {
      lines.splice(contractHeaderIndex + 2, 0, canonicalSnippet);
    } else {
      lines.splice(contractHeaderIndex + 1, 0, '', canonicalSnippet);
    }
    fsSync.writeFileSync(agentsMdPath, lines.join('\n'), 'utf8');
    return;
  }

  const appended = content.trimEnd() + '\n\n## Local Contracts\n\n' + canonicalSnippet + '\n';
  fsSync.writeFileSync(agentsMdPath, appended, 'utf8');
}

/**
 * Finds the 1-indexed line number of the `## Local Contracts` header in AGENTS.md content.
 */
export function findLocalContractsHeaderLine(content: string): number {
  const fileLines = content.split('\n');
  const index = fileLines.findIndex((line) => line.trim().startsWith('## Local Contracts'));
  return index !== -1 ? index + 1 : 1;
}
