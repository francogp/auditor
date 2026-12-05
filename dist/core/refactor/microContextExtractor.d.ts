/**
 * src/core/refactor/microContextExtractor.ts
 *
 * HASH-ANCHORED MICRO-CONTEXT EXTRACTOR (Dirac Pattern)
 * Extracts ±5 lines around clone instances, computes sha256 integrity anchor,
 * analyzes variable dataflow (parameters vs return values), and quantifies token savings.
 */
import { FallowCloneGroup, MicroContextPacket } from "./refactorContracts.js";
export declare const MIN_DIRAC_TOKEN_THRESHOLD = 100;
export declare class MicroContextExtractor {
  /**
   * Evaluates if a clone group meets the minimum Dirac token threshold (>100 tokens)
   * to ensure micro-context compression focuses on consequential architectural clones.
   */
  static isDiracCandidate(group: FallowCloneGroup): boolean;
  /**
   * Extracts Hash-Anchored micro-context packet for a clone group.
   */
  extract(projectRoot: string, group: FallowCloneGroup): MicroContextPacket;
  /**
   * Parses snippet as TypeScript AST and analyzes variable reads vs assignments.
   */
  private analyzeDataflow;
}