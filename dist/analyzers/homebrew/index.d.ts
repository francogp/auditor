/**
 * src/analyzers/homebrew/index.ts
 *
 * Public entrypoint and default registry bootstrap for homebrew detectors.
 */
import { braceCountingDetector } from "./detectors/braceCountingDetector.js";
import { commentStrippingDetector } from "./detectors/commentStrippingDetector.js";
import { fileWalkerDetector } from "./detectors/fileWalkerDetector.js";
import { hardcodedConfigDetector } from "./detectors/hardcodedConfigDetector.js";
import { inefficientFileScanDetector } from "./detectors/inefficientFileScanDetector.js";
import { manualStepLoggingDetector } from "./detectors/manualStepLoggingDetector.js";
import { manualTimingDetector } from "./detectors/manualTimingDetector.js";
import { packageJsonDetector } from "./detectors/packageJsonDetector.js";
import { predicatesDetector } from "./detectors/predicatesDetector.js";
import { rawConsoleDetector } from "./detectors/rawConsoleDetector.js";
import { redundantRuleEvaluatedDetector } from "./detectors/redundantRuleEvaluatedDetector.js";
import { thirdPartyToolContractDetector } from "./detectors/thirdPartyToolContractDetector.js";
import { tsAstDetector } from "./detectors/tsAstDetector.js";
import { unmeasuredRuleDetector } from "./detectors/unmeasuredRuleDetector.js";
import { vueSfcRegexDetector } from "./detectors/vueSfcRegexDetector.js";
import { AUDITOR_HOMEBREW_RULES, AuditorHomebrewRuleId, HomebrewDetector, HomebrewFinding, HomebrewInspectionContext, LineDetectorOptions, createLineDetector, isInsideStringLiteral } from "./homebrewTypes.js";
import { HomebrewDetectorRegistry, HomebrewDetectorRegistryImpl, IHomebrewDetectorRegistry } from "./homebrewRegistry.js";
export { AUDITOR_HOMEBREW_RULES, AuditorHomebrewRuleId, HomebrewDetector, HomebrewDetectorRegistry, HomebrewDetectorRegistryImpl, HomebrewFinding, HomebrewInspectionContext, IHomebrewDetectorRegistry, LineDetectorOptions, braceCountingDetector, commentStrippingDetector, createLineDetector, fileWalkerDetector, hardcodedConfigDetector, inefficientFileScanDetector, isInsideStringLiteral, manualStepLoggingDetector, manualTimingDetector, packageJsonDetector, predicatesDetector, rawConsoleDetector, redundantRuleEvaluatedDetector, thirdPartyToolContractDetector, tsAstDetector, unmeasuredRuleDetector, vueSfcRegexDetector };