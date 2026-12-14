/**
 * src/core/configPropertySemantics.ts
 *
 * Single Source of Truth (SSoT) for classifying audit.config.ts property keys
 * across configuration validation, config advising, and config ratcheting.
 * Pure, O(1) per-key classification with zero filesystem or CLI dependencies.
 */
/**
 * Returns true if the property key represents an exemption, exclusion, or allowlist array.
 */
export declare function isExemptionArrayKey(key: string): boolean;
/**
 * Returns true if the property key represents a spatial path or glob exemption field
 * evaluated via path/glob containment rather than discrete string equality.
 */
export declare function isPathExemptionField(key: string): boolean;
/**
 * Returns true if the property key is protected against unauthorized additions
 * by the Unidirectional Config Ratchet.
 *
 * Invariant: isRatchetedExemptionField(k) === (isPathExemptionField(k) || isExemptionArrayKey(k)).
 */
export declare function isRatchetedExemptionField(key: string): boolean;
/**
 * Deterministically serializes an exemption array item (string, primitive, or object)
 * for set comparison without `[object Object]` collisions or key-order sensitivity.
 */
export declare function serializeExemptionItem(item: unknown): string;