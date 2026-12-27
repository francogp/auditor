/**
 * packages/auditor/src/core/auditZLayers.ts
 *
 * Z-Layers resolution helpers, TypeScript parser, and canonical default layer map.
 */
/**
 * Resolves the primary SCSS file path for Z-Layers from config or stylesRoots.
 */
export declare function resolveZLayersScssPath(projectRoot?: string): string | undefined;
/**
 * Canonical fallback Z-Layers scale matching framework standards.
 */
export declare const Z_LAYERS: Readonly<Record<string, number>>;
/**
 * Parses `Z_LAYERS` declarations from TypeScript source code using the TypeScript AST,
 * supporting plain object literals, `Object.freeze(...)`, `...CANONICAL_Z_LAYERS` spreads,
 * and `resolveModalZLayers({ ... })` factory calls with custom domain keys.
 */
export declare function parseZLayersFromSource(content: string): Record<string, number> | null;
export type ZLayersTsErrorReason = 'missing' | 'read-error' | 'unparseable';
export interface ZLayersTsError {
  readonly tsFile: string;
  readonly reason: ZLayersTsErrorReason;
  readonly detail?: string;
}
export interface ZLayersResolutionResult {
  readonly layers: Record<string, number>;
  readonly tsError?: ZLayersTsError;
}
/**
 * Single point of truth for Z-Layers precedence and TS file diagnostics:
 * 1. Non-empty config.styles.zLayers takes priority (TS file is not read).
 * 2. Configured config.styles.zLayersTsFile / config.domain.zLayersFile.
 * 3. Canonical in-memory Z_LAYERS fallback (never throws).
 */
export declare function resolveEffectiveZLayersWithStatus(projectRoot?: string): ZLayersResolutionResult;
/**
 * Resolves the effective Z-Layers dictionary from config.styles.zLayers,
 * or by parsing the TypeScript file defined in config.styles.zLayersTsFile or config.domain.zLayersFile,
 * or falls back to the default Z_LAYERS.
 */
export declare function getEffectiveZLayers(projectRoot?: string): Record<string, number>;