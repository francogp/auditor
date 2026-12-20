/**
 * @file validate_mermaid_syntax.ts
 * @description Sub-auditor that validates syntax and escapes in Mermaid diagrams within Markdown files
 * using the official modern Mermaid engine (mermaid.parse).
 */
import { Brand } from "../../core/auditContract.js";
import { FileScanAuditor, FileScanRootsOptions } from "../../core/auditorBase.js";
export declare const MERMAID_SYNTAX_RULES: readonly ["mermaid-syntax-error", "mermaid-unquoted-special-chars"];
export type MermaidSyntaxRuleId = (typeof MERMAID_SYNTAX_RULES)[number];
export declare const MERMAID_KNOWN_DIAGRAM_TYPES: readonly ["flowchart", "flowchart-v2", "graph", "sequence", "classDiagram", "class", "stateDiagram", "state", "er", "gantt", "pie", "gitGraph", "mindmap", "timeline", "quadrantChart", "xychart", "sankey", "block", "packet", "kanban", "architecture", "unknown"];
export type MermaidKnownDiagramType = (typeof MERMAID_KNOWN_DIAGRAM_TYPES)[number];
export type MermaidDiagramType = MermaidKnownDiagramType | Brand<string, 'MermaidDiagramType'>;
export interface MermaidValidationError {
  line: number;
  column?: number;
  code?: string;
  message: string;
}
export interface MermaidValidationResult {
  valid: boolean;
  diagramType?: MermaidDiagramType;
  error?: MermaidValidationError;
}
/**
 * Validates syntax of a Mermaid diagram block using the official DOM-free Mermaid v13 parser.
 */
export declare function validateMermaid(diagramCode: string): Promise<MermaidValidationResult>;
export declare class ValidateMermaidSyntaxAuditor extends FileScanAuditor<MermaidSyntaxRuleId> {
  constructor(options?: FileScanRootsOptions);
  private fixMermaidLine;
  private checkSpecialCharacters;
  private validateDiagramBlock;
  private processMermaidContentLine;
  protected scanFile(relPath: string, content: string): Promise<void>;
  runAudit(): Promise<void>;
}