/**
 * src/core/refactor/classHierarchyHoister.ts
 *
 * CANONICAL CLASS HIERARCHY HOISTING ENGINE (Node.js 26+ Native)
 * Discovers common base classes across clone instances and hoists shared methods
 * to the base class instead of external utility modules when inheritance applies.
 */
import { Project, SourceFile } from "ts-morph";
export interface HoistingTarget {
  readonly baseClassName: string;
  readonly baseClassFile: string;
  readonly derivedClassNames: readonly string[];
  readonly canHoist: boolean;
  readonly reason?: string;
}
export declare class ClassHierarchyHoister {
  /**
   * Discovers if a set of class files share a common ancestor class declaration.
   */
  static findCommonBaseClass(project: Project, targetFilePaths: readonly string[]): HoistingTarget | null;
  /**
   * Hoists a method into the target base class if not already present.
   */
  static hoistMethod(baseClassFile: SourceFile, baseClassName: string, methodSignature: string, methodBody: string, isProtected?: boolean): boolean;
}