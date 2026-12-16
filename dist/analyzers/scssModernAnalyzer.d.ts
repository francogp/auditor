/**
 * src/analyzers/scssModernAnalyzer.ts
 *
 * AST-DRIVEN MODERN CSS / SCSS ARCHITECTURE ANALYZER (Node.js 26+ Native)
 *
 * Parses CSS/SCSS stylesheets and Vue <style> blocks into a recursive rule and
 * declaration AST using canonical lexical scanners (`advancePastStringOrComment`,
 * `scanBalancedBraces`) and `postcss-value-parser`, with surgical auto-fixes
 * powered by MagicString.
 */
export declare const MODERN_SCSS_RULES: readonly ["scss-viewport-overflow-and-dvh", "scss-overflow-clip-margin-trap", "scss-prefer-user-invalid", "scss-focus-outline-removal", "typography-unclamped-viewport-font", "scss-flexbox-dead-properties", "scss-universal-expensive-selectors", "dark-mode-color-scheme-missing"];
export declare const UNIVERSAL_SCSS_ANIMATION_RULES: readonly ["scss-transition-all", "scss-layout-property-animation", "scss-will-change-in-keyframes", "scss-animation-reduced-motion-missing", "scss-dead-keyframes"];
export declare const GSAP_SCSS_ANIMATION_RULES: readonly ["scss-gsap-transform-important", "scss-gsap-smooth-scroll", "scss-gsap-stagger-for-loop", "scss-gsap-auto-alpha-candidate", "scss-gsap-svg-stroke-animation", "scss-gsap-css-collision"];
export declare const SCSS_ANIMATION_RULES: readonly ["scss-transition-all", "scss-layout-property-animation", "scss-will-change-in-keyframes", "scss-animation-reduced-motion-missing", "scss-dead-keyframes", "scss-gsap-transform-important", "scss-gsap-smooth-scroll", "scss-gsap-stagger-for-loop", "scss-gsap-auto-alpha-candidate", "scss-gsap-svg-stroke-animation", "scss-gsap-css-collision"];
export type ScssAnimationRuleId = (typeof SCSS_ANIMATION_RULES)[number];
export type ModernScssRuleId = (typeof MODERN_SCSS_RULES)[number] | ScssAnimationRuleId;
export interface AnalyzeModernScssOptions {
  readonly hasGsap?: boolean;
}
export interface ModernScssFinding {
  readonly ruleId: ModernScssRuleId;
  readonly line: number;
  readonly message: string;
  readonly fixable: boolean;
}
export interface KeyframeDeclarationInfo {
  readonly name: string;
  readonly line: number;
}
export interface AnimationUsageInfo {
  readonly selector: string;
  readonly keyframeNames: readonly string[];
  readonly line: number;
}
declare const CSS_MOTION_TARGET_KINDS: readonly ["animation", "transition"];
export type CssMotionTargetKind = (typeof CSS_MOTION_TARGET_KINDS)[number];
export interface CssMotionTargetInfo {
  readonly selector: string;
  readonly kind: CssMotionTargetKind;
  readonly properties: readonly string[];
  readonly line: number;
}
export interface ScssMotionMetadata {
  readonly declaredKeyframes: readonly KeyframeDeclarationInfo[];
  readonly animationUsages: readonly AnimationUsageInfo[];
  readonly reducedMotionSelectors: readonly string[];
  readonly hasGlobalReducedMotionReset: boolean;
  readonly cssMotionTargets: readonly CssMotionTargetInfo[];
}
export interface ModernScssAnalysisResult {
  readonly findings: readonly ModernScssFinding[];
  readonly fixedContent?: string;
  readonly motionMetadata: ScssMotionMetadata;
}
export interface ScssAstDeclaration {
  readonly prop: string;
  readonly value: string;
  readonly startOffset: number;
  readonly endOffset: number;
  readonly valueStartOffset: number;
  readonly valueEndOffset: number;
  readonly line: number;
}
export interface ScssAstRuleNode {
  readonly selector: string;
  readonly isAtRule: boolean;
  readonly selectorStartOffset: number;
  readonly selectorEndOffset: number;
  readonly bodyStartOffset: number;
  readonly bodyEndOffset: number;
  readonly line: number;
  readonly declarations: readonly ScssAstDeclaration[];
  readonly children: readonly ScssAstRuleNode[];
}
export declare function parseScssBlockNodes(content: string, start: number, end: number, lineOffsets: readonly number[]): {
  declarations: ScssAstDeclaration[];
  children: ScssAstRuleNode[];
};
export declare function analyzeModernScss(styleContent: string, lineOffset: number, enableFix: boolean, options?: AnalyzeModernScssOptions): ModernScssAnalysisResult;
export {};