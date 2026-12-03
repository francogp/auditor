// src/core/auditorEnvironment.ts
/**
* packages/auditor/src/core/auditorEnvironment.ts
*
* Single Source of Truth for auditor runtime environment detection (Node.js 26+ Native).
* Governs whether the auditor is running under production mode via AUDITOR_ENV=production.
*/
/**
* Checks whether the auditor is executing in a production deployment or container build.
* When true, development-only suites/checks (similar-code Candle ML embeddings, test coverage,
* git config, and Playwright Chromium binary presence) are cleanly omitted, while all other
* architectural and quality gates run with full rigor.
*/
function isProductionEnvironment() {
	return process.env.AUDITOR_ENV === "production" || process.env.CI === "true" || process.env.GITHUB_ACTIONS === "true" || process.env.CONTINUOUS_INTEGRATION === "true";
}
const SAC_BLOCK_PATTERN = /An Application Control policy has blocked this file|0xc0e90002/i;
const NATIVE_NODE_BINARY_PATTERN = /([a-zA-Z0-9._-]+\.node)\b/i;
/**
* Detects Windows Smart App Control (SAC / Code Integrity) blocks on unsigned native .node addons
* (such as Vite+, Oxlint, Oxfmt, or Rolldown bindings) and returns an actionable diagnosis.
*/
function detectWindowsSmartAppControlBlock(rawOutput) {
	if (!rawOutput || !SAC_BLOCK_PATTERN.test(rawOutput)) return { blocked: false };
	const blockedBinary = rawOutput.match(NATIVE_NODE_BINARY_PATTERN)?.[1] ?? "native .node addon";
	return {
		blocked: true,
		blockedBinary,
		diagnosticMessage: `Windows Smart App Control (Code Integrity) blocked unsigned native addon "${blockedBinary}". Deleting node_modules or running npm install will not fix this. Workarounds: (1) run .\\setup-windows.ps1 and reboot Windows first, (2) run inside a Linux Docker container (node:26-bookworm), WSL2, or Dev Container, (3) disable Smart App Control in Windows Security on personal dev machines, or (4) track upstream Authenticode signing at https://github.com/oxc-project/oxc/issues/27486.`
	};
}
function buildSmartAppControlViolationFields(diagnosticMessage) {
	return {
		severity: "error",
		file: "vite.config.ts",
		line: 1,
		col: 1,
		context: "windows-smart-app-control-block",
		message: diagnosticMessage,
		fixable: false
	};
}
export { buildSmartAppControlViolationFields, detectWindowsSmartAppControlBlock, isProductionEnvironment };
