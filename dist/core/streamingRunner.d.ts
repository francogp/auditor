import { AuditTaskDefinition } from "./auditContract.js";
export declare function isNodeInternalWarning(line: string): boolean;
export declare const SIGKILL_ESCALATION_DELAY_MS = 2000;
export interface ExecutedTaskOutput {
  status: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
}
export declare function executeAuditorStreaming(task: AuditTaskDefinition, args: string[], onSubProgress?: (line: string) => void): Promise<ExecutedTaskOutput>;