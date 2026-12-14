/**
 * src/core/configPropertySemantics.ts
 *
 * Single Source of Truth (SSoT) for classifying audit.config.ts property keys
 * across configuration validation, config advising, and config ratcheting.
 * Pure, O(1) per-key classification with zero filesystem or CLI dependencies.
 */

import { createDomainSet } from './domainCollections.ts';

const EXEMPTION_ARRAY_KEY_PATTERN =
  /^(?:exempt|ignore|allowed|allowList|allows|disabled|safe|acknowledged)|(?:Exemptions|ExemptTokens|Whitelist|AllowList)$/;

const PATH_SUFFIX_PATTERN = /(?:Roots|Paths|Files|Globs|Patterns|Dirs)$/;

const EXPLICIT_PATH_EXEMPTION_FIELDS = createDomainSet([
  'dataRoots',
  'demoRoots',
  'cliRoots',
  'languageExemptions'
] as const);

/**
 * Returns true if the property key represents an exemption, exclusion, or allowlist array.
 */
export function isExemptionArrayKey(key: string): boolean {
  return EXEMPTION_ARRAY_KEY_PATTERN.test(key);
}

/**
 * Returns true if the property key represents a spatial path or glob exemption field
 * evaluated via path/glob containment rather than discrete string equality.
 */
export function isPathExemptionField(key: string): boolean {
  if (EXPLICIT_PATH_EXEMPTION_FIELDS.has(key)) return true;
  return isExemptionArrayKey(key) && PATH_SUFFIX_PATTERN.test(key);
}

/**
 * Returns true if the property key is protected against unauthorized additions
 * by the Unidirectional Config Ratchet.
 *
 * Invariant: isRatchetedExemptionField(k) === (isPathExemptionField(k) || isExemptionArrayKey(k)).
 */
export function isRatchetedExemptionField(key: string): boolean {
  return isPathExemptionField(key) || isExemptionArrayKey(key);
}

function sortObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeys);
  }
  if (typeof value === 'object' && value !== null) {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      sorted[key] = sortObjectKeys(Reflect.get(value, key));
    }
    return sorted;
  }
  return value;
}

/**
 * Deterministically serializes an exemption array item (string, primitive, or object)
 * for set comparison without `[object Object]` collisions or key-order sensitivity.
 */
export function serializeExemptionItem(item: unknown): string {
  if (typeof item === 'string') return item;
  if (typeof item === 'object' && item !== null) {
    return JSON.stringify(sortObjectKeys(item)) ?? '';
  }
  if (
    typeof item === 'number' ||
    typeof item === 'boolean' ||
    typeof item === 'bigint' ||
    item === null ||
    item === undefined
  ) {
    return String(item);
  }
  return '';
}
