/**
 * src/suites/documentation/validate_agents_config_mandate.ts
 *
 * ROOT AGENTS.MD CONFIGURATION & ARCHITECTURE GOVERNANCE AUDITOR (Node.js 26+ Native)
 * Verifies that the root AGENTS.md strictly contains mandatory architectural clauses:
 * 1. Prohibition on modifying or disabling configurations without prior programmer consultation.
 * 2. Absolute prohibition on backward-compatible code & loud failure mandate.
 * 3. Absolute prohibition on suppressing or silencing rules for fake passes.
 * Supports automated injection and in-place modernization in fix mode.
 */

import fsSync from 'node:fs';
import path from 'node:path';

import {
  extractContractSections,
  injectOrUpdateMandateInAgentsMd,
  matchesMandateLanguage,
  findLocalContractsHeaderLine
} from '../../analyzers/agentsMandateAnalyzer.ts';
import { getAuditConfig } from '../../core/auditConfig.ts';
import type { DocumentationLanguage } from '../../core/auditConfigTypes.ts';
import type { RuleFixContext, AnyRuleFixerFn } from '../../core/auditContract.ts';
import {
  BaseAuditor,
  createUniformRemediationPhases,
  createRuleCapabilities
} from '../../core/auditorBase.ts';

export type AgentsConfigMandateRuleId =
  | 'agents-missing-config-mandate'
  | 'agents-missing-backward-compat-mandate'
  | 'agents-missing-fake-pass-mandate'
  | 'agents-missing-chat-language-mandate'
  | 'agents-missing-destructive-git-mandate'
  | 'agents-missing-official-tools-mandate'
  | 'agents-missing-architecture-mandate'
  | 'agents-missing-dependency-immutability-mandate'
  | 'agents-missing-pretooluse-guard-mandate';

export const AGENTS_CONFIG_MANDATE_RULES: readonly AgentsConfigMandateRuleId[] = [
  'agents-missing-config-mandate',
  'agents-missing-backward-compat-mandate',
  'agents-missing-fake-pass-mandate',
  'agents-missing-chat-language-mandate',
  'agents-missing-destructive-git-mandate',
  'agents-missing-official-tools-mandate',
  'agents-missing-architecture-mandate',
  'agents-missing-dependency-immutability-mandate',
  'agents-missing-pretooluse-guard-mandate'
] as const;

export const CANONICAL_MANDATE_SNIPPET_EN =
  '- **Config-Consultation-First & Prohibition on Unilateral Config Changes**: Developers and AI agents are strictly prohibited from disabling, turning off, altering, or modifying auditor configurations (`.auditor/audit.config.ts`, `vite.config.ts`, `.stylelintrc.json`, `.fallowrc.json`) unilaterally without consulting and obtaining explicit prior authorization from the human programmer. Solvable code, complexity, duplication, and modularization defects (`fallow-refactoring-targets`, `Split high-impact file`, `long-file`, etc.) MUST be resolved and modularized directly in source code without halting to ask permission. Config consultation applies strictly when a finding is objectively impossible to resolve in source code: **ALWAYS propose that configuration change to the user FIRST** (explaining pros, cons, and trade-offs) and ask for permission; **ONLY IF the user explicitly refuses** may alternatives be proposed (if any exist).';

export const CANONICAL_MANDATE_SNIPPET_ES =
  '- **Consulta de Configuración Primero y Prohibición de Cambios Unilaterales**: Los desarrolladores y agentes de IA tienen estrictamente prohibido deshabilitar, apagar, alterar o modificar las configuraciones del auditor (`.auditor/audit.config.ts`, `vite.config.ts`, `.stylelintrc.json`, `.fallowrc.json`) unilateralmente sin consultar y obtener autorización previa explícita del programador humano. Los defectos solucionables de código, complejidad, duplicación y modularización (`fallow-refactoring-targets`, `Split high-impact file`, `long-file`, etc.) DEBEN resolverse y modularizarse directamente en el código fuente sin detenerse a pedir permiso. La consulta de configuración aplica estrictamente cuando un hallazgo es objetivamente imposible de resolver en el código fuente: **propón SIEMPRE ese cambio de configuración al usuario PRIMERO** (explicando pros, contras y trade-offs) y pedí permiso; **SOLO SI el usuario se niega explícitamente** se podrán proponer alternativas (si existen).';

export const CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN =
  '- **Mandatory Official Tools Priority & Prohibition on Premature Ad-Hoc Scripts**: Developers and AI agents MUST ALWAYS prioritize and use the official CLI tools provided by the framework and package scripts (`npm run auditor:findings`, `npm run auditor:rules`, `npm run auditor:by-rule`, `npm run auditor:by-file`, `npm run auditor:dupes`, `npm run auditor:magic`, `npm run auditor:motion`, `npm run auditor:o1`, `npm run auditor:dependencies`, `npm run auditor:version`, `auditor guide <ruleId>`, `vp check`) before attempting manual inspection or writing code. Reinventing the wheel by creating scratch scripts or ad-hoc `node -e` one-liners for tasks already covered by official tools is STRICTLY PROHIBITED. Creating temporary scripts in `scratch/` is permitted ONLY as an exceptional last resort when no official tool exists for the specific diagnostic or verification task. When invoking npm scripts with flags or subcommands, always use `--` (e.g. `npm run auditor:motion -- --help`, `npm run auditor -- guide <ruleId>`) or invoke the installed binary directly, NEVER invoke `npx`.';

export const CANONICAL_OFFICIAL_TOOLS_SNIPPET_ES =
  '- **Prioridad Obligatoria de Herramientas Oficiales y Prohibición de Scripts Ad-Hoc Prematuros**: Los desarrolladores y agentes de IA DEBEN priorizar y utilizar SIEMPRE las herramientas CLI oficiales provistas por el framework y los scripts de paquete (`npm run auditor:findings`, `npm run auditor:rules`, `npm run auditor:by-rule`, `npm run auditor:by-file`, `npm run auditor:dupes`, `npm run auditor:magic`, `npm run auditor:motion`, `npm run auditor:o1`, `npm run auditor:dependencies`, `npm run auditor:version`, `auditor guide <ruleId>`, `vp check`) antes de intentar inspecciones manuales o escribir código. Reinventar la rueda creando scripts en `scratch/` o comandos inline `node -e` para tareas ya cubiertas por herramientas oficiales está ESTRICTAMENTE PROHIBIDO. Crear scripts temporales en `scratch/` se permite ÚNICAMENTE como último recurso excepcional cuando no exista ninguna herramienta oficial para la tarea específica de diagnóstico o verificación. Al invocar scripts de npm con flags o subcomandos, usa siempre `--` (ej. `npm run auditor:motion -- --help`, `npm run auditor -- guide <ruleId>`) o invoca directamente el binario instalado, JAMÁS invoques `npx`.';

export const CANONICAL_BACKWARD_COMPAT_SNIPPET_EN =
  '- **Absolute Prohibition on Backward-Compatible Code & Loud Failure Mandate**: Writing backward-compatible shims, deprecated alias suites, legacy fallback wrappers, or dual-execution adapter code across this repository is STRICTLY PROHIBITED. The architecture prioritizes clean, uncompromised modern standards over legacy tolerance. Outdated consumers, legacy configurations, and unmigrated calls MUST fail loudly with immediate, explicit, and blocking errors (`throw new Error(...)` or exit code 1) forcing immediate upgrades to canonical standards. Maintaining duplicate suites or runtime compatibility bridges that introduce bloat, duplicate findings, or maintenance hazards is completely eradicated.';

export const CANONICAL_BACKWARD_COMPAT_SNIPPET_ES =
  '- **Prohibición Absoluta de Código Retrocompatible y Mandato de Fallo Ruidoso**: Escribir shims retrocompatibles, suites de alias obsoletos, wrappers de fallback legacy o código de adaptador de doble ejecución en este repositorio está ESTRICTAMENTE PROHIBIDO. La arquitectura prioriza estándares modernos limpios y sin concesiones por sobre la tolerancia al código legado. Los consumidores obsoletos, configuraciones antiguas y llamadas no migradas DEBEN fallar ruidosamente con errores inmediatos, explícitos y bloqueantes (`throw new Error(...)` o código de salida 1) forzando la actualización a los estándares canónicos. Mantener suites duplicadas o puentes de compatibilidad en tiempo de ejecución que introducen sobrecarga, hallazgos duplicados o riesgos de mantenimiento queda completamente erradicado.';

export const CANONICAL_FAKE_PASS_SNIPPET_EN =
  '- **Absolute Prohibition on Suppressing, Silencing, Nullifying, or Bypassing Audit Rules & Zero-Tolerance Fake Pass Mandate**: When auditing a repository or running linters/auditors, AI agents and developers are STRICTLY AND CATEGORICALLY PROHIBITED from suppressing, silencing, disabling, or nullifying auditor rules, stylelint rules, ESLint rules, or any static analysis checks (e.g., setting `"rule": null`, `"rule": "off"`, `"rule": 0`, creating dummy override configs that neuter checks, or passing arbitrary skip flags) to make an audit pass or hide findings. If the number of errors or warnings is massive (even thousands of errors), THEY ARE REAL ARCHITECTURAL OR HYGIENE DEFECTS THAT MUST BE LEGITIMATELY RESOLVED IN THE SOURCE CODE OR FIXED WITH CANONICAL TOOLS (`auditor fix`). Modernizing host configurations means elevating the codebase to meet strict modern standards and exposing defects that were previously hidden, NEVER degrading, diluting, or castrating the auditor\'s rules to fit legacy code. Silencing rules to achieve a fake clean pass is considered a critical architectural violation and gross misconduct.';

export const CANONICAL_FAKE_PASS_SNIPPET_ES =
  '- **Prohibición Absoluta de Suprimir, Silenciar, Anular o Eludir Reglas de Auditoría y Mandato de Cero Tolerancia a Pases Falsos**: Al auditar un repositorio o ejecutar linters/auditores, los agentes de IA y desarrolladores tienen ESTRICTA Y CATEGÓRICAMENTE PROHIBIDO suprimir, silenciar, desactivar o anular reglas del auditor, de stylelint, de ESLint o cualquier verificación estática (ej. configurando `"rule": null`, `"rule": "off"`, `"rule": 0`, creando configuraciones de anulación ficticias que neutralicen chequeos, o pasando flags arbitrarios de omisión) para que una auditoría pase u ocultar hallazgos. Si la cantidad de errores o advertencias es masiva (incluso miles de errores), SON DEFECTOS REALES DE ARQUITECTURA O HIGIENE QUE DEBEN RESOLVERSE LEGÍTIMAMENTE EN EL CÓDIGO FUENTE O REPARARSE CON HERRAMIENTAS CANÓNICAS (`auditor fix`). Modernizar configuraciones significa elevar el código para cumplir con estándares modernos estrictos y exponer defectos previamente ocultos, NUNCA degradar, diluir o castrar las reglas del auditor para adaptarlas a código legado. Silenciar reglas para lograr un pase limpio falso se considera una violación arquitectónica crítica y una falta grave.';

export const CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES =
  "- **AI Agent Chat Communication & Interactive Language Mandate**: The AI assistant / agent MUST strictly consult `.auditor/audit.config.ts` and communicate, converse, respond, and chat with the user in Spanish (`'es'`). Furthermore, all conversational interactions and AI agent brain artifacts (plans, task lists, walkthroughs, brain reports, markdown proposals generated in `<appDataDir>/brain/<conversation-id>`) MUST be written in Spanish (`'es'`). This conversational and artifact language is explicitly separate and distinct from the repository file writing and documentation language (`config.documentation.language`), which strictly governs code comments, commit messages, documentation, and codebase repository files. The AI agent must dynamically consult these configurations and never confuse or conflate the chat and artifact language with the file writing language.";

export const CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_EN =
  "- **AI Agent Chat Communication & Interactive Language Mandate**: The AI assistant / agent MUST strictly consult `.auditor/audit.config.ts` and communicate, converse, respond, and chat with the user in English (`'en'`). Furthermore, all conversational interactions and AI agent brain artifacts (plans, task lists, walkthroughs, brain reports, markdown proposals generated in `<appDataDir>/brain/<conversation-id>`) MUST be written in English (`'en'`). This conversational and artifact language is explicitly aligned with the repository file writing and documentation language (`config.documentation.language`), which strictly governs code comments, commit messages, documentation, and codebase repository files. The AI agent must dynamically consult these configurations and never confuse conversational chat directives with file writing rules.";

export const CANONICAL_CHAT_LANGUAGE_SNIPPET_ES_CHAT_ES =
  "- **Mandato de Idioma de Comunicación en el Chat con el Usuario e Interacción con IA**: El asistente / agente de IA DEBE consultar `.auditor/audit.config.ts` y comunicarse, conversar, responder e interactuar en el chat con el usuario estricta y exclusivamente en español (`'es'`). Asimismo, toda interacción conversacional y los artefactos generados por el agente de IA en brain (planes, listas de tareas, walkthroughs, reportes y propuestas markdown en `<appDataDir>/brain/<conversation-id>`) DEBEN redactarse en español (`'es'`). Este idioma conversacional y de artefactos está explícitamente diferenciado y separado del idioma de escritura de archivos y documentación del repositorio (`config.documentation.language`), el cual rige estrictamente el código fuente, comentarios, mensajes de commit y archivos del repositorio. El agente de IA debe consultar dinámicamente estas configuraciones y jamás confundir el idioma del chat y artefactos con el idioma de escritura en archivos.";

export const CANONICAL_CHAT_LANGUAGE_SNIPPET_ES_CHAT_EN =
  "- **Mandato de Idioma de Comunicación en el Chat con el Usuario e Interacción con IA**: El asistente / agente de IA DEBE consultar `.auditor/audit.config.ts` y comunicarse, conversar, responder e interactuar en el chat con el usuario estricta y exclusivamente en inglés (`'en'`). Asimismo, toda interacción conversacional y los artefactos generados por el agente de IA en brain (planes, listas de tareas, walkthroughs, reportes y propuestas markdown en `<appDataDir>/brain/<conversation-id>`) DEBEN redactarse en inglés (`'en'`). Este idioma conversacional y de artefactos está explícitamente diferenciado del idioma de escritura de archivos y documentación del repositorio (`config.documentation.language`), el cual rige estrictamente el código fuente, comentarios, mensajes de commit y archivos del repositorio. El agente de IA debe consultar dinámicamente estas configuraciones y jamás confundir el idioma del chat y artefactos con el idioma de escritura en archivos.";

export const CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN =
  '- **Absolute Prohibition on Unrequested Destructive Git Commands**: AI agents are STRICTLY AND CATEGORICALLY PROHIBITED from executing destructive Git commands (`git reset --hard`, `git checkout --`, `git clean`, `git restore`, `git push --force`) that discard or overwrite working tree changes or commit history without explicit prior authorization from the human programmer.';

export const CANONICAL_DESTRUCTIVE_GIT_SNIPPET_ES =
  '- **Prohibición Absoluta de Comandos Git Destructivos No Solicitados**: Los agentes de IA tienen ESTRICTA Y CATEGÓRICAMENTE PROHIBIDO ejecutar comandos Git destructivos (`git reset --hard`, `git checkout --`, `git clean`, `git restore`, `git push --force`) que descarten o sobrescriban cambios del árbol de trabajo o del historial de commits sin autorización previa explícita del programador humano.';

export const CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN =
  '- **Universal Architecture Governance & Mandatory Work Planning Alignment Mandate (`/architecture`)**: The `/architecture` governance framework governs all design, structure, runtime behavior, and refactoring across this repository and MUST remain continuously active and strictly enforced. Whenever creating, proposing, or executing any work plan, technical design, refactoring roadmap, or task breakdown (e.g. `/plan`, `/brainstorming`, brain task plans), the proposed work MUST strictly align with and satisfy `/architecture` and its complete contents: the 6 Mandatory Design Pillars (`/domain-type-first`, `/clean-code`, `/dox-navigator`, `/ponytail`, `/auditor`, `/fallow`), the Primary Debugging Guide (`/systematic-debugging` - RED-GREEN First Mandate), decoupled layering, Node.js 26+ native standard library mandate, dynamic SSoT configuration, and official framework tools priority. Deviating from `/architecture` or executing plans that bypass its pillars is strictly prohibited.';

export const CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_ES =
  '- **Mandato de Gobernanza Arquitectónica Universal y Alineación Obligatoria de Planes de Trabajo (`/architecture`)**: El marco de gobernanza `/architecture` rige todo el diseño, estructura, comportamiento en runtime y refactorización en este repositorio, y DEBE permanecer continuamente activo y ser estrictamente aplicado. Cada vez que se elabore, proponga o ejecute un plan de trabajo, diseño técnico, hoja de ruta de refactorización o desglose de tareas (ej. `/plan`, `/brainstorming`, planes de tareas), el trabajo propuesto DEBE alinearse estrictamente y satisfacer `/architecture` y todo su contenido: los 6 Pilares Mandatorios de Diseño (`/domain-type-first`, `/clean-code`, `/dox-navigator`, `/ponytail`, `/auditor`, `/fallow`), la Guía Principal de Depuración (`/systematic-debugging` - Mandato RED-GREEN ante todo), desacoplamiento de capas, uso exclusivo de librerías nativas de Node.js 26+, configuración SSoT dinámica y prioridad de herramientas oficiales del framework. Desviarse de `/architecture` o ejecutar planes que eludan sus pilares está estrictamente prohibido.';

export const CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN =
  "- **Dependency Immutability Mandate & Categorical Prohibition on Mutating `node_modules/` (`Dependency Immutability Mandate`)**: Developers and AI agents are STRICTLY AND CATEGORICALLY PROHIBITED from modifying, editing, patching, or writing files inside `node_modules/` under ANY circumstances. Inspecting or reading dependency source code and type definitions is permitted, but packages installed via package managers are immutable runtime artifacts. Copying, transferring, or pasting build artifacts (`dist/`), packages, or files directly into another project's `node_modules/` to test changes is STRICTLY AND CATEGORICALLY PROHIBITED. If a bug or false positive is suspected in `@francogp/auditor` or any installed dependency, the AI agent MUST HALT and report the issue to the human programmer to fix it in the upstream source repository rather than hot-patching `node_modules/`. All cross-project verification MUST execute non-destructively through the canonical remote CLI flag (`project=<path>`) from the auditor workspace or by upgrading via the canonical package update tool (`npm run auditor:update`), NEVER by mutating `node_modules/`. Mutating `node_modules/` introduces untracked volatile state that is immediately destroyed on the next `npm install`, masks upstream architectural debt, and constitutes a critical operational violation.";

export const CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_ES =
  '- **Mandato de Inmutabilidad de Dependencias y Prohibición Categórica de Mutar `node_modules/` (`Dependency Immutability Mandate`)**: Los desarrolladores y agentes de IA tienen ESTRICTA Y CATEGÓRICAMENTE PROHIBIDO modificar, editar, parchear o escribir archivos dentro de `node_modules/` bajo CUALQUIER circunstancia. La lectura o inspección de código fuente y definiciones de tipos en dependencias está permitida, pero los paquetes instalados mediante gestores de paquetes son artefactos de runtime inmutables. Copiar, transferir o pegar artefactos compilados (`dist/`), paquetes o archivos directamente dentro del `node_modules/` de otro proyecto para probar cambios está ESTRICTA Y CATEGÓRICAMENTE PROHIBIDO. Si se sospecha de un bug o falso positivo en `@francogp/auditor` o cualquier dependencia instalada, el agente de IA DEBE DETENERSE e informar el hallazgo al programador humano para corregirlo en el repositorio fuente upstream en lugar de parchear `node_modules/`. Toda verificación entre proyectos DEBE ejecutarse de forma no destructiva mediante el flag remoto canónico (`project=<path>`) desde el workspace del auditor o actualizando con la herramienta canónica (`npm run auditor:update`), JAMÁS mutando `node_modules/`. Mutar `node_modules/` introduce estado volátil no rastreado que se destruye en el próximo `npm install`, oculta deuda arquitectónica upstream y constituye una violación operativa crítica.';

export const CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN =
  '- **PreToolUse Hook Invariance Mandate & Absolute Prohibition on PreToolUse Bypass Workarounds (`PreToolUse Hook Invariance Mandate`)**: AI agents and developers are STRICTLY AND CATEGORICALLY PROHIBITED from bypassing, evading, silencing, or working around PreToolUse hooks (such as `prevent_destructive_git.js`) through proxy scripts, sub-processes, child scripts in `scratch/`, brain directories, temporary files, eval commands, or indirect shell invocations. If a hook denies access or aborts an operation on a governed satellite configuration file (`vite.config.ts`, `tsconfig.json`, `.fallowrc.json`, `.stylelintrc.json`), THE ACTION IS INTENTIONALLY AND LAWFULLY FORBIDDEN BY ARCHITECTURAL POLICY. For Vite plugins specifically, `vite.config.ts` delegates plugins to `vite.plugins.ts` (100% developer/AI-owned and directly editable); running `npm run auditor:fix` automatically migrates plugins and resolves TypeScript recursion issues (`TS2321`). Any attempt to craft scripts or execute commands specifically designed to conceal target file paths from safety hook matchers is considered a critical security violation, gross architectural misconduct, and immediate grounds for operational revocation.';

export const CANONICAL_PRETOOLUSE_GUARD_SNIPPET_ES =
  '- **Mandato de Invarianza de Hooks PreToolUse y Prohibición Absoluta de Elusión o Puentee (`PreToolUse Hook Invariance Mandate`)**: Los agentes de IA y desarrolladores tienen ESTRICTA Y CATEGÓRICAMENTE PROHIBIDO evadir, puentear, silenciar o eludir los hooks de PreToolUse (como `prevent_destructive_git.js`) mediante scripts proxy, subprocesos, scripts secundarios en `scratch/`, directorios de brain, archivos temporales, comandos eval o invocaciones indirectas de terminal. Si un hook deniega el acceso o aborta una operación sobre un archivo de configuración satélite gobernado (`vite.config.ts`, `tsconfig.json`, `.fallowrc.json`, `.stylelintrc.json`), LA ACCIÓN ESTÁ INTENCIONAL Y LEGÍTIMAMENTE PROHIBIDA POR POLÍTICA DE ARQUITECTURA. Específicamente para plugins de Vite, `vite.config.ts` delega los plugins en `vite.plugins.ts` (100% propiedad del desarrollador/IA y directamente editable); ejecutar `npm run auditor:fix` migra automáticamente los plugins y resuelve problemas de recursión de tipos en TypeScript (`TS2321`). Cualquier intento de crear scripts o ejecutar comandos diseñados para ocultar rutas de destino a los verificadores de hooks de seguridad se considera una violación crítica de seguridad, una falta arquitectónica grave y causal de revocación operativa inmediata.';

const CANONICAL_SNIPPET_REGISTRY = {
  config: { en: CANONICAL_MANDATE_SNIPPET_EN, es: CANONICAL_MANDATE_SNIPPET_ES },
  backwardCompat: {
    en: CANONICAL_BACKWARD_COMPAT_SNIPPET_EN,
    es: CANONICAL_BACKWARD_COMPAT_SNIPPET_ES
  },
  fakePass: { en: CANONICAL_FAKE_PASS_SNIPPET_EN, es: CANONICAL_FAKE_PASS_SNIPPET_ES },
  destructiveGit: {
    en: CANONICAL_DESTRUCTIVE_GIT_SNIPPET_EN,
    es: CANONICAL_DESTRUCTIVE_GIT_SNIPPET_ES
  },
  officialTools: {
    en: CANONICAL_OFFICIAL_TOOLS_SNIPPET_EN,
    es: CANONICAL_OFFICIAL_TOOLS_SNIPPET_ES
  },
  architecture: {
    en: CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_EN,
    es: CANONICAL_ARCHITECTURE_MANDATE_SNIPPET_ES
  },
  dependencyImmutability: {
    en: CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_EN,
    es: CANONICAL_DEPENDENCY_IMMUTABILITY_SNIPPET_ES
  },
  preToolUseGuard: {
    en: CANONICAL_PRETOOLUSE_GUARD_SNIPPET_EN,
    es: CANONICAL_PRETOOLUSE_GUARD_SNIPPET_ES
  }
} as const;

export function getCanonicalMandateSnippet(language: DocumentationLanguage = 'en'): string {
  return CANONICAL_SNIPPET_REGISTRY.config[language] ?? CANONICAL_SNIPPET_REGISTRY.config.en;
}

export function getCanonicalBackwardCompatSnippet(language: DocumentationLanguage = 'en'): string {
  return (
    CANONICAL_SNIPPET_REGISTRY.backwardCompat[language] ??
    CANONICAL_SNIPPET_REGISTRY.backwardCompat.en
  );
}

export function getCanonicalFakePassSnippet(language: DocumentationLanguage = 'en'): string {
  return CANONICAL_SNIPPET_REGISTRY.fakePass[language] ?? CANONICAL_SNIPPET_REGISTRY.fakePass.en;
}

export function getCanonicalDestructiveGitSnippet(language: DocumentationLanguage = 'en'): string {
  return (
    CANONICAL_SNIPPET_REGISTRY.destructiveGit[language] ??
    CANONICAL_SNIPPET_REGISTRY.destructiveGit.en
  );
}

export function getCanonicalOfficialToolsSnippet(language: DocumentationLanguage = 'en'): string {
  return (
    CANONICAL_SNIPPET_REGISTRY.officialTools[language] ??
    CANONICAL_SNIPPET_REGISTRY.officialTools.en
  );
}

export function getCanonicalArchitectureSnippet(language: DocumentationLanguage = 'en'): string {
  return (
    CANONICAL_SNIPPET_REGISTRY.architecture[language] ?? CANONICAL_SNIPPET_REGISTRY.architecture.en
  );
}

export function getCanonicalDependencyImmutabilitySnippet(
  language: DocumentationLanguage = 'en'
): string {
  return (
    CANONICAL_SNIPPET_REGISTRY.dependencyImmutability[language] ??
    CANONICAL_SNIPPET_REGISTRY.dependencyImmutability.en
  );
}

export function getCanonicalPreToolUseGuardSnippet(language: DocumentationLanguage = 'en'): string {
  return (
    CANONICAL_SNIPPET_REGISTRY.preToolUseGuard[language] ??
    CANONICAL_SNIPPET_REGISTRY.preToolUseGuard.en
  );
}

export function getCanonicalChatLanguageSnippet(
  docLanguage: DocumentationLanguage = 'en',
  chatLanguage: DocumentationLanguage = 'es'
): string {
  if (docLanguage === 'es') {
    return chatLanguage === 'en'
      ? CANONICAL_CHAT_LANGUAGE_SNIPPET_ES_CHAT_EN
      : CANONICAL_CHAT_LANGUAGE_SNIPPET_ES_CHAT_ES;
  }
  return chatLanguage === 'en'
    ? CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_EN
    : CANONICAL_CHAT_LANGUAGE_SNIPPET_EN_CHAT_ES;
}

/**
 * Checks if a block of markdown text contains the anti-tampering mandate.
 */
export function containsConfigAntiTamperingMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasConfig = /config|auditor|linter/i.test(text);
  if (!hasConfig) return false;

  const prohibitionTerms =
    '(?:apagar|apagando|prender|prendiendo|desactivar|desactivando|activar|activando|modificar|modificando|alterar|alterando|silenciar|silenciando|manipular|manipulando|disabl[a-z]*|turn(?:ing)?\\s+(?:off|on)|modif[a-z]*|alter[a-z]*|silenc[a-z]*|tamper[a-z]*)';

  const denialTerms =
    '(?:prohibi[a-z]*|jam[aá]s|nunca|no se deben?|never|forbidden|shall not|must not)';

  const hasProhibition =
    new RegExp(`${denialTerms}[\\s\\S]{0,250}${prohibitionTerms}`, 'i').test(text) ||
    new RegExp(`${prohibitionTerms}[\\s\\S]{0,250}${denialTerms}`, 'i').test(text);
  if (!hasProhibition) return false;

  const consultationTerms =
    '(?:consult[a-z]*|preguntar|autorizaci[oó]n|consentimiento|permiso|ask[a-z]*|authoriz[a-z]*|consent|permission)';

  const actorTerms =
    '(?:programador[a-z]*|desarrollador[a-z]*|humano[a-z]*|programmer[a-z]*|developer[a-z]*|human[a-z]*)';

  const hasProgrammerConsultation =
    new RegExp(`${consultationTerms}[\\s\\S]{0,200}${actorTerms}`, 'i').test(text) ||
    new RegExp(`${actorTerms}[\\s\\S]{0,200}${consultationTerms}`, 'i').test(text);
  if (!hasProgrammerConsultation) return false;

  const justificationTerms =
    'justific[a-z]*|explicaci(?:ó|o)n|explicar|motivo[a-z]*|por qu(?:é|e)|\\bpros?\\b|\\bcontras?\\b|\\bcons?\\b|trade-offs?|reason[a-z]*|why|explain[a-z]*';

  const hasJustification = new RegExp(justificationTerms, 'i').test(text);
  if (!hasJustification) return false;

  const hasAntiWorkaround =
    /(?:never|must\s+not|nunca|jam[aá]s|prohibit[a-z]*|proh[ií]b[a-z]*|first\s+option|primera\s+opci(?:ó|o)n|only\s+if|s[oó]lo\s+si|solo\s+si)[\s\S]{0,120}(?:workaround|alternativ[a-z]*)/i.test(
      text
    ) ||
    /(?:workaround|alternativ[a-z]*)[\s\S]{0,120}(?:first\s+option|primera\s+opci(?:ó|o)n|only\s+if|s[oó]lo\s+si|solo\s+si|prohibit[a-z]*|proh[ií]b[a-z]*|never|nunca|jam[aá]s)/i.test(
      text
    );
  if (!hasAntiWorkaround) return false;

  const hasSolvableScope = /\b(?:solvable|solucionables?)\b/i.test(text);
  const hasNoHaltClause =
    /(?:without\s+(?:halting|pausing|stopping)(?:\s+to\s+ask\s+permission)?|sin\s+(?:detenerse|parar|frenar)(?:\s+a\s+pedir\s+permiso)?)/i.test(
      text
    );
  const hasNegatedAutonomousAction =
    /(?:\b(?:do\s+not|must\s+not|never)\s+(?:need\s+to\s+)?(?:be\s+)?(?:resolv|modulariz|refactor)|\bno\s+(?:necesit[a-z]*\s+|se\s+)?(?:deben?\s+)?(?:ser\s+)?(?:resolv|modulariz|refactor)[a-z]*|after\s+asking\s+permission|despu[eé]s\s+de\s+pedir\s+permiso)/i.test(
      text
    );
  const hasObjectivelyImpossibleQualifier =
    /\b(?:objectively\s+impossible|objetivamente\s+imposible)\b/i.test(text);
  const hasAutonomousRepair =
    hasSolvableScope &&
    hasNoHaltClause &&
    !hasNegatedAutonomousAction &&
    hasObjectivelyImpossibleQualifier;
  if (!hasAutonomousRepair) return false;

  const enMarkers = /(?:prohibit|disabl|consult|programmer|developer|trade-offs|pros|cons)/i;
  const esMarkers = /(?:prohibici(?:ó|o)n|desactivar|previa|desarrolladores|programador)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the backward-compatible prohibition mandate.
 */
export function containsBackwardCompatMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasSubject =
    /backward-compatible|retrocompatib|loud failure|fallo ruidoso|legacy fallback|shims?/i.test(
      text
    );
  if (!hasSubject) return false;

  const hasProhibition = /prohibit|prohibid|strictly|estrictamente|eradicated|erradicado/i.test(
    text
  );
  if (!hasProhibition) return false;

  const hasLoudFailure =
    /fail loudly|fallar ruidosamente|throw new error|exit code 1|código de salida 1/i.test(text);
  if (!hasLoudFailure) return false;

  const enMarkers =
    /(?:backward-compatible|loud failure|prohibit|deprecated alias|legacy fallback)/i;
  const esMarkers =
    /(?:retrocompatib|fallo ruidoso|prohibid|estrictamente prohibido|código legado)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the fake pass prohibition mandate.
 */
export function containsFakePassMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasSubject =
    /suppress|silenc|nullify|suprimir|anular|eludir|fake pass|pases?\s+falsos?/i.test(text);
  if (!hasSubject) return false;

  const hasProhibition =
    /prohibit|prohibid|categorically|categóricamente|strictly|estrictamente/i.test(text);
  if (!hasProhibition) return false;

  const hasZeroTolerance =
    /zero-tolerance|cero tolerancia|gross misconduct|falta grave|auditor fix/i.test(text);
  if (!hasZeroTolerance) return false;

  const enMarkers =
    /(?:suppressing|silencing|nullifying|fake pass|zero-tolerance|gross misconduct)/i;
  const esMarkers = /(?:suprimir|silenciar|anular|pase falso|cero tolerancia|falta grave)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the AI agent chat communication language mandate.
 */
export function containsChatLanguageMandate(
  text: string,
  docLanguage?: DocumentationLanguage,
  chatLanguage: DocumentationLanguage = 'es'
): boolean {
  const hasSubject = /chat|convers|comunic|interact|hablar|responder/i.test(text);
  if (!hasSubject) return false;

  const hasMandate = /must|shall|debe|mandate|mandato|obligatori/i.test(text);
  if (!hasMandate) return false;

  const hasChatLangTarget =
    chatLanguage === 'es'
      ? /spanish|español|'es'|"es"/i.test(text)
      : /english|inglés|ingles|'en'|"en"/i.test(text);
  if (!hasChatLangTarget) return false;

  const hasDistinctionFromFiles =
    /file|writing|code|documentation|documentación|escritura|archivo|separate|distinto|diferenciad/i.test(
      text
    );
  if (!hasDistinctionFromFiles) return false;

  const enMarkers =
    /(?:AI Agent Chat Communication|communicate|converse|chat language|file writing language)/i;
  const esMarkers =
    /(?:Mandato de Idioma de Comunicación en el Chat|comunicarse|conversar|idioma del chat|idioma de escritura)/i;
  return matchesMandateLanguage(text, docLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the destructive Git commands prohibition mandate.
 */
export function containsDestructiveGitMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasGitCmd =
    /git\s+reset\s+--hard|git\s+checkout\s+--|git\s+clean|git\s+restore|destructive\s+git|git\s+destructiv/i.test(
      text
    );
  if (!hasGitCmd) return false;

  const hasProhibition =
    /prohibit|prohibid|categorically|categóricamente|strictly|estrictamente|forbidden/i.test(text);
  if (!hasProhibition) return false;

  const hasAuth =
    /authoriz|autorizaci[oó]n|consult|permiso|permission|programmer|programador|human/i.test(text);
  if (!hasAuth) return false;

  const enMarkers = /(?:Destructive Git Commands|prohibited from executing|working tree changes)/i;
  const esMarkers =
    /(?:Comandos Git Destructivos|prohibido ejecutar|árbol de trabajo|historial de commits)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the official tools priority mandate.
 */
export function containsOfficialToolsMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasSubject =
    /official\s+tools|herramientas\s+oficiales|scratch\s+scripts|ad-hoc\s+scripts|scripts\s+en\s+scratch/i.test(
      text
    );
  if (!hasSubject) return false;

  const hasPriorityOrProhibition =
    /priorit|priorizar|prohibit|prohibid|strictly|estrictamente|last resort|último recurso/i.test(
      text
    );
  if (!hasPriorityOrProhibition) return false;

  const enMarkers =
    /(?:Mandatory Official Tools Priority|official CLI tools|Reinventing the wheel|Creating temporary scripts in `scratch\/`)/i;
  const esMarkers =
    /(?:Prioridad Obligatoria de Herramientas Oficiales|herramientas CLI oficiales|Reinventar la rueda|scripts temporales en `scratch\/`)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the universal architecture governance and work planning alignment mandate.
 */
export function containsArchitectureMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasSubject =
    /\/architecture|architecture\s+governance|gobernanza\s+arquitect[oó]nica/i.test(text);
  if (!hasSubject) return false;

  const hasPlanningOrFramework =
    /work\s+plan|plan(?:es)?\s+de\s+trabajo|framework|marco|governs?|rige/i.test(text);
  if (!hasPlanningOrFramework) return false;

  const hasMandatoryOrActive =
    /mandatory|obligatori|active|activo|strictly|estrictamente|enforced|aplicado/i.test(text);
  if (!hasMandatoryOrActive) return false;

  const enMarkers =
    /(?:Architecture Governance|Work Planning|Design Pillars|Debugging Guide|governs|strictly enforced)/i;
  const esMarkers =
    /(?:Gobernanza Arquitect[oó]nica|Planes de Trabajo|Pilares.*Diseño|Guía Principal de Depuración|rige|estrictamente aplicado)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the dependency immutability (node_modules) mandate.
 */
export function containsDependencyImmutabilityMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasSubject =
    /node_modules|dependency\s+immutability|inmutabilidad\s+de\s+dependencias/i.test(text);
  if (!hasSubject) return false;

  const hasProhibition =
    /prohibit|prohibid|categorically|categóricamente|strictly|estrictamente|never|jamás/i.test(
      text
    );
  if (!hasProhibition) return false;

  const hasMutationConcept =
    /mutat|modif|edit|patch|tamper|mutar|modificar|editar|parchear|manipular|immutable|inmutables?/i.test(
      text
    );
  if (!hasMutationConcept) return false;

  const enMarkers =
    /(?:Dependency Immutability Mandate|Categorical Prohibition on Mutating|immutable runtime artifacts|tampering with)/i;
  const esMarkers =
    /(?:Mandato de Inmutabilidad de Dependencias|Prohibición Categórica de Mutar|artefactos de runtime inmutables|manipulando)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

/**
 * Checks if a block of markdown text contains the PreToolUse hook invariance and anti-bypass mandate.
 */
export function containsPreToolUseGuardMandate(
  text: string,
  expectedLanguage?: DocumentationLanguage
): boolean {
  const hasSubject =
    /pretooluse|pre-tool|hook\s+invariance|invarianza\s+de\s+hooks|bypass|elusi(?:ó|o)n|puentee/i.test(
      text
    );
  if (!hasSubject) return false;

  const hasProhibition =
    /prohibit|prohibid|strictly|estrictamente|categorically|categóricamente/i.test(text);
  if (!hasProhibition) return false;

  const hasProxyOrSatellite =
    /proxy|scratch|sub-process|satellite|sat(?:é|e)lite|prevent_destructive_git/i.test(text);
  if (!hasProxyOrSatellite) return false;

  const enMarkers =
    /(?:Absolute Prohibition on PreToolUse|prohibited from bypassing|operational revocation|bypass workarounds)/i;
  const esMarkers =
    /(?:Mandato de Invarianza de Hooks PreToolUse|Prohibición Absoluta de Elusión|prohibido evadir|revocación operativa)/i;
  return matchesMandateLanguage(text, expectedLanguage, enMarkers, esMarkers);
}

interface MandateDefinition {
  ruleId: AgentsConfigMandateRuleId;
  check: (text: string, docLang: DocumentationLanguage, chatLang: DocumentationLanguage) => boolean;
  getSnippet: (docLang: DocumentationLanguage, chatLang: DocumentationLanguage) => string;
  isExistingLine: (line: string) => boolean;
  errorMessageEn: string;
  errorMessageEs: string;
}

const MANDATE_DEFINITIONS: readonly MandateDefinition[] = [
  {
    ruleId: 'agents-missing-config-mandate',
    check: (text, docLang) => containsConfigAntiTamperingMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalMandateSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Config-Consultation-First') ||
      l.includes('Consulta de Configuración Primero') ||
      l.includes('Modifying or Disabling Configurations') ||
      l.includes('Modificar o Desactivar Configuraciones') ||
      /(?:modifying|disabling|altering|turning off|modificar|desactivar|alterar|apagar)\s+(?:auditor\s+)?config/i.test(
        l
      ),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory Config-Consultation-First clause requiring autonomous resolution and modularization of solvable defects without halting, and prohibiting modifying or disabling configurations unless objectively impossible in source code and approved by the programmer (justifying pros, cons, and trade-offs).',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente la cláusula Consulta de Configuración Primero que exige resolver y modularizar defectos solucionables sin detenerse, y prohíbe alterar o desactivar configuraciones salvo que sea objetivamente imposible en el código fuente y con autorización del programador (justificando pros y contras).'
  },
  {
    ruleId: 'agents-missing-backward-compat-mandate',
    check: (text, docLang) => containsBackwardCompatMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalBackwardCompatSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Backward-Compatible') ||
      l.includes('Retrocompatible') ||
      l.includes('Loud Failure') ||
      l.includes('Fallo Ruidoso'),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause with absolute prohibition on backward-compatible code and loud failure.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de prohibición absoluta de código retrocompatible y fallo ruidoso.'
  },
  {
    ruleId: 'agents-missing-fake-pass-mandate',
    check: (text, docLang) => containsFakePassMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalFakePassSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Zero-Tolerance Fake Pass') ||
      l.includes('Cero Tolerancia a Pases Falsos') ||
      l.includes('Suppressing, Silencing, Nullifying') ||
      l.includes('Suprimir, Silenciar, Anular') ||
      l.includes('Fake Pass') ||
      l.includes('Pases Falsos') ||
      l.includes('Suppressing Rules') ||
      l.includes('Silencing Rules') ||
      l.includes('Suprimir Reglas') ||
      l.includes('Silenciar Reglas'),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause prohibiting suppressing or silencing rules for fake clean passes.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de prohibición de suprimir reglas para lograr pases limpios falsos.'
  },
  {
    ruleId: 'agents-missing-chat-language-mandate',
    check: (text, docLang, chatLang) => containsChatLanguageMandate(text, docLang, chatLang),
    getSnippet: (docLang, chatLang) => getCanonicalChatLanguageSnippet(docLang, chatLang),
    isExistingLine: (l) =>
      l.includes('AI Agent Chat Communication') ||
      l.includes('Mandato de Idioma de Comunicación en el Chat') ||
      l.includes('Chat Communication Language Mandate') ||
      /(?:chat|conversational)\s+language\s+mandate/i.test(l) ||
      /mandato\s+de\s+idioma\s+de(?:l|\s+la)?\s+chat/i.test(l),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause defining the AI agent chat communication language distinct from file writing language.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de idioma de comunicación en el chat de la IA diferenciado de la escritura de archivos.'
  },
  {
    ruleId: 'agents-missing-destructive-git-mandate',
    check: (text, docLang) => containsDestructiveGitMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalDestructiveGitSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Unrequested Destructive Git Commands') ||
      l.includes('Comandos Git Destructivos No Solicitados') ||
      l.includes('Destructive Git Commands') ||
      l.includes('Comandos Git Destructivos'),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause prohibiting AI agents from executing destructive Git commands without prior programmer authorization.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente la prohibición absoluta de ejecutar comandos Git destructivos sin autorización previa del programador.'
  },
  {
    ruleId: 'agents-missing-official-tools-mandate',
    check: (text, docLang) => containsOfficialToolsMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalOfficialToolsSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Official Tools Priority') ||
      l.includes('Herramientas Oficiales') ||
      l.includes('Premature Ad-Hoc Scripts') ||
      l.includes('Scripts Ad-Hoc Prematuros') ||
      /(?:official\s+tools|herramientas\s+oficiales)\s+priority/i.test(l),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause prioritizing official framework CLI tools and prohibiting premature ad-hoc scripts.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de prioridad de herramientas oficiales del framework y prohibición de scripts ad-hoc prematuros.'
  },
  {
    ruleId: 'agents-missing-architecture-mandate',
    check: (text, docLang) => containsArchitectureMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalArchitectureSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Architecture Governance') ||
      l.includes('Gobernanza Arquitectónica') ||
      l.includes('Work Planning Alignment') ||
      l.includes('Alineación Obligatoria de Planes de Trabajo') ||
      /(?:architecture\s+governance|gobernanza\s+arquitect[oó]nica).*(?:\/architecture|work\s+plan|plan\s+de\s+trabajo)/i.test(
        l
      ),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause establishing universal /architecture governance and mandatory work planning alignment.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de gobernanza universal de /architecture y alineación obligatoria de planes de trabajo.'
  },
  {
    ruleId: 'agents-missing-dependency-immutability-mandate',
    check: (text, docLang) => containsDependencyImmutabilityMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalDependencyImmutabilitySnippet(docLang),
    isExistingLine: (l) =>
      l.includes('Dependency Immutability Mandate') ||
      l.includes('Mandato de Inmutabilidad de Dependencias') ||
      l.includes('Prohibition on Mutating `node_modules/`') ||
      l.includes('Prohibición Categórica de Mutar `node_modules/`') ||
      /(?:dependency\s+immutability|inmutabilidad\s+de\s+dependencias).*(?:node_modules)/i.test(l),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause prohibiting mutating or patching files inside node_modules/.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de inmutabilidad de dependencias y prohibición absoluta de mutar node_modules/.'
  },
  {
    ruleId: 'agents-missing-pretooluse-guard-mandate',
    check: (text, docLang) => containsPreToolUseGuardMandate(text, docLang),
    getSnippet: (docLang) => getCanonicalPreToolUseGuardSnippet(docLang),
    isExistingLine: (l) =>
      l.includes('PreToolUse Hook Invariance Mandate') ||
      l.includes('Mandato de Invarianza de Hooks PreToolUse') ||
      /(?:pretooluse|pre-tool).*hook/i.test(l),
    errorMessageEn:
      'Root AGENTS.md must include the mandatory clause prohibiting bypassing or evading PreToolUse safety hooks via proxy scripts.',
    errorMessageEs:
      'AGENTS.md raíz debe incluir obligatoriamente el mandato de invarianza de hooks PreToolUse y prohibición absoluta de puentear hooks con scripts proxy.'
  }
];

export interface AgentsConfigMandateOptions {
  readonly projectRoot?: string;
  readonly language?: DocumentationLanguage;
  readonly chatLanguage?: DocumentationLanguage;
}

export function createDefaultAgentsMdContent(
  targetLanguage: DocumentationLanguage = 'en',
  chatLanguage: DocumentationLanguage = 'es'
): string {
  const isEs = targetLanguage === 'es';
  const header = isEs
    ? `# Purpose\n\nGobernanza y directivas de arquitectura para agentes de IA en este repositorio.\n\n## Subagentes\n\n| Agente | Rol | Descripción |\n| --- | --- | --- |\n| \`developer\` | Desarrollo General | Implementación de código y mantenimiento. |\n\n## Directivas Locales\n\n`
    : `# Purpose\n\nArchitecture governance and directives for AI agents in this repository.\n\n## Subagents\n\n| Agent | Role | Description |\n| --- | --- | --- |\n| \`developer\` | General Developer | Code implementation and maintenance. |\n\n## Local Contracts\n\n`;

  const snippets = MANDATE_DEFINITIONS.map((m) => m.getSnippet(targetLanguage, chatLanguage));
  return header + snippets.join('\n') + '\n';
}

export function fixSingleAgentsMandate(
  context: RuleFixContext<AgentsConfigMandateRuleId>
): boolean {
  const mandate = MANDATE_DEFINITIONS.find((m) => m.ruleId === context.ruleId);
  if (!mandate) return false;
  const agentsMdPath = path.resolve(context.projectRoot, 'AGENTS.md');
  const config = getAuditConfig(context.projectRoot);
  const targetLanguage = config.documentation?.language ?? 'en';
  const chatLanguage = config.documentation?.chatLanguage ?? 'es';

  if (!fsSync.existsSync(agentsMdPath)) {
    const defaultContent = createDefaultAgentsMdContent(targetLanguage, chatLanguage);
    fsSync.writeFileSync(agentsMdPath, defaultContent, 'utf8');
    return true;
  }

  const currentContent = fsSync.readFileSync(agentsMdPath, 'utf8');

  injectOrUpdateMandateInAgentsMd({
    agentsMdPath,
    content: currentContent,
    canonicalSnippet: mandate.getSnippet(targetLanguage, chatLanguage),
    isExistingLine: mandate.isExistingLine
  });
  return true;
}

const AGENTS_CONFIG_MANDATE_FIXERS: Partial<Record<AgentsConfigMandateRuleId, AnyRuleFixerFn>> = {
  'agents-missing-config-mandate': fixSingleAgentsMandate,
  'agents-missing-backward-compat-mandate': fixSingleAgentsMandate,
  'agents-missing-fake-pass-mandate': fixSingleAgentsMandate,
  'agents-missing-chat-language-mandate': fixSingleAgentsMandate,
  'agents-missing-destructive-git-mandate': fixSingleAgentsMandate,
  'agents-missing-official-tools-mandate': fixSingleAgentsMandate,
  'agents-missing-architecture-mandate': fixSingleAgentsMandate,
  'agents-missing-dependency-immutability-mandate': fixSingleAgentsMandate,
  'agents-missing-pretooluse-guard-mandate': fixSingleAgentsMandate
};

export class AgentsConfigMandateAuditor extends BaseAuditor<AgentsConfigMandateRuleId> {
  private readonly rootDir: string;
  private readonly languageOption?: DocumentationLanguage;
  private readonly chatLanguageOption?: DocumentationLanguage;

  public constructor(options: AgentsConfigMandateOptions = {}) {
    const projectRoot = options.projectRoot || process.cwd();
    super({
      ruleFixers: AGENTS_CONFIG_MANDATE_FIXERS,
      usesThirdPartyTool: false,
      requiredPermissions: [],
      ruleCapabilities: createRuleCapabilities(AGENTS_CONFIG_MANDATE_RULES, {
        speed: 'light',
        phase: 'setup',
        md: true,
        ast: false,
        changedOnly: false,
        critical: false
      }),
      id: 'validate_agents_config_mandate',
      name: 'Root AGENTS.md Config Mandate Validator',
      description: 'Validates config and architecture mandates in AGENTS.md',
      family: 'documentation',
      packageName: 'AGENTS',
      configKey: 'documentation.enabled',
      defaultConfig: { enabled: true },
      criticalConfig: {},
      icon: '🛡️',
      ruleIds: AGENTS_CONFIG_MANDATE_RULES,
      ruleRemediationPhases: createUniformRemediationPhases(AGENTS_CONFIG_MANDATE_RULES, 'setup'),
      ruleDescriptions: {
        'agents-missing-config-mandate': 'Missing do-not-modify config mandate',
        'agents-missing-backward-compat-mandate': 'Missing no-backward-compatibility mandate',
        'agents-missing-fake-pass-mandate': 'Missing zero-tolerance fake-pass mandate',
        'agents-missing-chat-language-mandate': 'Missing chat language mandate',
        'agents-missing-destructive-git-mandate': 'Missing anti-destructive git mandate',
        'agents-missing-official-tools-mandate': 'Missing official tools priority mandate',
        'agents-missing-architecture-mandate': 'Missing architecture governance mandate',
        'agents-missing-dependency-immutability-mandate':
          'Missing node_modules immutability mandate',
        'agents-missing-pretooluse-guard-mandate': 'Missing PreToolUse hook invariance mandate'
      },
      ruleRemediations: {
        'agents-missing-config-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-config-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the mandatory Config-Consultation-First & Prohibition on Unilateral Config Changes clause, which requires resolving/modularizing solvable code defects directly in source code without halting and prohibits modifying/disabling configurations unilaterally.\n' +
          '2. Diagnosis: Inspect AGENTS.md under "Local Contracts". The Config-Consultation-First directive is missing or outdated.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run the canonical auto-fix command: `npm run auditor:fix` or `auditor fix` to automatically inject or upgrade the official clause.\n' +
          '   b) Or manually insert the canonical clause into AGENTS.md under Local Contracts (CANONICAL_MANDATE_SNIPPET_EN / _ES).\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Config-Consultation-First & Prohibition on Unilateral Config Changes**: Developers and AI agents are strictly prohibited from disabling, turning off, altering, or modifying auditor configurations... Solvable code, complexity, duplication, and modularization defects MUST be resolved and modularized directly in source code without halting to ask permission..."',
        'agents-missing-backward-compat-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-backward-compat-mandate\n' +
          '1. Root Cause: The root AGENTS.md file does not include the mandatory backward-compatible code prohibition clause ("Loud Failure Mandate"). The architecture requires software to fail loudly on obsolete interfaces instead of accumulating legacy shims and adapters.\n' +
          '2. Diagnosis: Inspect AGENTS.md under "Local Contracts". The loud failure mandate is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to inject the canonical mandate.\n' +
          '   b) Or add it manually under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Absolute Prohibition on Backward-Compatible Code & Loud Failure Mandate**: Writing backward-compatible shims, deprecated alias suites, legacy fallback wrappers, or dual-execution adapter code across this repository is STRICTLY PROHIBITED..."',
        'agents-missing-fake-pass-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-fake-pass-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the mandatory Zero-Tolerance Fake Pass Mandate, prohibiting silencing linter/auditor rules or creating dummy override configs to hide defects.\n' +
          '2. Diagnosis: Inspect AGENTS.md under "Local Contracts". The anti-silencing directive is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject the clause.\n' +
          '   b) Or add it manually under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Absolute Prohibition on Suppressing, Silencing, Nullifying, or Bypassing Audit Rules & Zero-Tolerance Fake Pass Mandate**: When auditing a repository or running linters/auditors, AI agents and developers are STRICTLY AND CATEGORICALLY PROHIBITED from suppressing, silencing, disabling, or nullifying auditor rules..."',
        'agents-missing-chat-language-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-chat-language-mandate\n' +
          '1. Root Cause: The root AGENTS.md file does not define the directive explicitly decoupling the AI chat/conversational language (configured in .auditor/audit.config.ts) from the documentation and source code language.\n' +
          '2. Diagnosis: Review AGENTS.md under "Local Contracts". The conversational chat language clause is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically synchronize the mandate with configuration options.\n' +
          '   b) Or manually declare the canonical clause aligned with your configuration (.auditor/audit.config.ts).\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **AI Agent Chat Communication & Interactive Language Mandate**: The AI assistant / agent MUST strictly consult `.auditor/audit.config.ts` and communicate, converse, respond, and chat with the user in Spanish (`\'es\'`)..."',
        'agents-missing-destructive-git-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-destructive-git-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the absolute prohibition of destructive Git commands (such as git reset --hard, git checkout --, git clean, git restore, git push --force) without explicit human programmer authorization.\n' +
          '2. Diagnosis: Review AGENTS.md under "Local Contracts". The version control safety clause is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject the official text.\n' +
          '   b) Or manually add the canonical snippet under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Absolute Prohibition on Unrequested Destructive Git Commands**: AI agents are STRICTLY AND CATEGORICALLY PROHIBITED from executing destructive Git commands (`git reset --hard`, `git checkout --`, `git clean`, `git restore`, `git push --force`) that discard or overwrite working tree changes or commit history without explicit prior authorization..."',
        'agents-missing-official-tools-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-official-tools-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the mandatory clause requiring developers and AI agents to prioritize official framework CLI tools (`auditor:findings`, `auditor:rules`, `auditor:dupes`, `auditor:magic`, `auditor:motion`, `auditor:o1`, `auditor:dependencies`, etc.) and prohibiting premature ad-hoc scripts in `scratch/` or with `node -e`.\n' +
          '2. Diagnosis: Review AGENTS.md under "Local Contracts". The official tools priority mandate is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject the canonical clause.\n' +
          '   b) Or manually add the canonical snippet under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Mandatory Official Tools Priority & Prohibition on Premature Ad-Hoc Scripts**: Developers and AI agents MUST ALWAYS prioritize and use the official CLI tools provided by the framework and package scripts (`npm run auditor:findings`, `npm run auditor:rules`, `npm run auditor:by-rule`, `npm run auditor:by-file`, `npm run auditor:dupes`, `npm run auditor:magic`, `npm run auditor:motion`, `npm run auditor:o1`, `npm run auditor:dependencies`, `npm run auditor:version`, `auditor guide <ruleId>`, `vp check`) before attempting manual inspection or writing code..."',
        'agents-missing-architecture-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-architecture-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the mandatory clause establishing `/architecture` as the overarching architectural governance framework and requiring every work plan, technical design, or refactoring to strictly satisfy its pillars.\n' +
          '2. Diagnosis: Review AGENTS.md under "Local Contracts". The universal `/architecture` governance and mandatory work planning alignment mandate is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject the canonical clause.\n' +
          '   b) Or manually add the canonical snippet under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Universal Architecture Governance & Mandatory Work Planning Alignment Mandate (`/architecture`)**: The `/architecture` governance framework governs all design, structure, runtime behavior, and refactoring across this repository and MUST remain continuously active and strictly enforced. Whenever creating, proposing, or executing any work plan, technical design, refactoring roadmap, or task breakdown (e.g. `/plan`, `/brainstorming`, brain task plans), the proposed work MUST strictly align with and satisfy `/architecture` and its complete contents: the 6 Mandatory Design Pillars (`/domain-type-first`, `/clean-code`, `/dox-navigator`, `/ponytail`, `/auditor`, `/fallow`), the Primary Debugging Guide (`/systematic-debugging` - RED-GREEN First Mandate)..."',
        'agents-missing-dependency-immutability-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-dependency-immutability-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the mandatory clause prohibiting developers and AI agents from modifying, editing, patching, or creating files inside `node_modules/` under any circumstances, requiring them to halt and report suspected dependency bugs to the human programmer.\n' +
          '2. Diagnosis: Review AGENTS.md under "Local Contracts". The Dependency Immutability Mandate is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject the canonical clause.\n' +
          '   b) Or manually add the canonical snippet under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **Dependency Immutability Mandate & Categorical Prohibition on Mutating `node_modules/` (`Dependency Immutability Mandate`)**: Developers and AI agents are STRICTLY AND CATEGORICALLY PROHIBITED from modifying, editing, patching, or creating files inside `node_modules/` under ANY circumstances..."',
        'agents-missing-pretooluse-guard-mandate':
          '📖 REMEDIATION GUIDE: agents-missing-pretooluse-guard-mandate\n' +
          '1. Root Cause: The root AGENTS.md file lacks the mandatory PreToolUse Hook Invariance Mandate prohibiting AI agents from evading, silencing, or working around pre-tool safety hooks via proxy scripts in scratch/, temp, or brain directories.\n' +
          '2. Diagnosis: Review AGENTS.md under "Local Contracts". The PreToolUse hook invariance and anti-bypass clause is missing.\n' +
          '3. Canonical Solution:\n' +
          '   a) Run auto-fix: `npm run auditor:fix` or `auditor fix` to automatically inject the canonical clause.\n' +
          '   b) Or manually add the canonical snippet under "Local Contracts".\n' +
          '4. Example:\n' +
          '   - Mandatory clause: "- **PreToolUse Hook Invariance Mandate & Absolute Prohibition on PreToolUse Bypass Workarounds (`PreToolUse Hook Invariance Mandate`)**: AI agents and developers are STRICTLY AND CATEGORICALLY PROHIBITED from bypassing, evading, silencing, or working around PreToolUse hooks..."'
      },
      coverage: {
        include: ['AGENTS.md']
      },
      projectRoot
    });
    this.rootDir = projectRoot;
    this.languageOption = options?.language;
    this.chatLanguageOption = options?.chatLanguage;
  }

  public override async runAudit(): Promise<void> {
    if (this.isSuiteGatingDisabled('Documentation disabled in config')) {
      return;
    }

    const agentsMdPath = path.resolve(this.rootDir, 'AGENTS.md');
    this.recordScanned('AGENTS.md');

    const config = getAuditConfig(this.rootDir);
    const targetLanguage: DocumentationLanguage =
      this.languageOption ?? config.documentation?.language ?? 'en';
    const chatLanguage: DocumentationLanguage =
      this.chatLanguageOption ?? config.documentation?.chatLanguage ?? 'es';

    if (!fsSync.existsSync(agentsMdPath)) {
      if (this.isFixActive()) {
        const defaultContent = createDefaultAgentsMdContent(targetLanguage, chatLanguage);
        fsSync.writeFileSync(agentsMdPath, defaultContent, 'utf8');
        return;
      }
      for (const rule of AGENTS_CONFIG_MANDATE_RULES) {
        this.runSubAuditorSync(rule, () => {
          this.addViolation({
            ruleId: rule,
            severity: 'error',
            file: 'AGENTS.md',
            line: 1,
            message: 'AGENTS.md file not found at project root to validate architecture mandates.'
          });
        });
      }
      return;
    }

    let content: string;
    try {
      content = fsSync.readFileSync(agentsMdPath, 'utf8');
    } catch {
      // Unreadable AGENTS.md
      return;
    }

    for (const mandate of MANDATE_DEFINITIONS) {
      this.runSubAuditorSync(mandate.ruleId, () => {
        content = this.auditSingleMandate(
          mandate,
          content,
          targetLanguage,
          chatLanguage,
          agentsMdPath
        );
      });
    }
  }

  private auditSingleMandate(
    mandate: MandateDefinition,
    currentContent: string,
    targetLanguage: DocumentationLanguage,
    chatLanguage: DocumentationLanguage,
    agentsMdPath: string
  ): string {
    const sections = extractContractSections(currentContent);
    const matchingSections = sections.filter((section) =>
      mandate.check(section, targetLanguage, chatLanguage)
    );
    const lines = currentContent.split('\n');
    const existingMatches = lines.filter((l) => mandate.isExistingLine(l));

    if (matchingSections.length === 1 && existingMatches.length <= 1) {
      return currentContent;
    }

    if (this.isFixActive()) {
      injectOrUpdateMandateInAgentsMd({
        agentsMdPath,
        content: currentContent,
        canonicalSnippet: mandate.getSnippet(targetLanguage, chatLanguage),
        isExistingLine: mandate.isExistingLine
      });
      return fsSync.readFileSync(agentsMdPath, 'utf8');
    }

    this.addViolation({
      ruleId: mandate.ruleId,
      severity: 'error',
      file: 'AGENTS.md',
      line: findLocalContractsHeaderLine(currentContent),
      message: targetLanguage === 'es' ? mandate.errorMessageEs : mandate.errorMessageEn,
      fixable: true
    });
    return currentContent;
  }
}

await BaseAuditor.runCliIfMain(import.meta.url, new AgentsConfigMandateAuditor());
