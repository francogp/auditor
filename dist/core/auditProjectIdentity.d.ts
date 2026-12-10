/**
 * packages/auditor/src/core/auditProjectIdentity.ts
 *
 * Project identity predicates and framework self-provider detection.
 */
export declare const AUDITOR_PACKAGE_NAME = "@francogp/auditor";
export declare function isAuditorPackageName(name: string | undefined): boolean;
/**
 * Resolves the installed `@francogp/auditor` package root from `projectRoot`,
 * supporting direct `node_modules`, hoisted monorepos, and pnpm/yarn workspaces.
 */
export declare function resolveAuditorPackageRoot(projectRoot: string): string | null;
/**
 * Determines whether the specified project root is the @francogp/auditor provider repository itself.
 */
export declare function isSelfProviderProject(projectRoot: string): boolean;