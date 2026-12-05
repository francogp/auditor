/**
 * packages/auditor/src/core/taskStreamCoordinator.ts
 *
 * Thread-safe serial console stream coordinator for multi-task auditor runners.
 * Encapsulates print locking, progress percentages, and formatted box output.
 */
import { ConsoleOutputMode, TaskStreamProgressParams } from "./streamingFormat.js";
export interface TaskStreamCoordinatorOptions {
  indent?: string;
  mode?: ConsoleOutputMode;
}
export declare class TaskStreamCoordinator {
  private completedCount;
  private readonly totalTasks;
  private readonly indent;
  private readonly mode;
  private printLock;
  constructor(totalTasks: number, options?: TaskStreamCoordinatorOptions);
  onTaskComplete(params: TaskStreamProgressParams): Promise<void>;
  private printTaskItem;
}