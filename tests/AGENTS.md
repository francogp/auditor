# Purpose

Hermetic unit and integration tests for `@francogp/auditor`. Executed under Vitest in Node.js environment. Guarantees 100% test coverage across all sub-auditor rules, BaseAuditor lifecycle methods, CLI scripts, and architecture conformance.

## Ownership

Architecture & Tooling Engineers.

## Local Contracts

- **Hermetic Isolation**: Tests must never scan the live repository root. They must use `testScanFile(...)` or isolated temporary sandboxes via `projectRoot: tempDir`.
- **Negative Verification Mandate**: Every test file must include a test asserting that compliant code yields exactly 0 errors and `status: 'passed'` (`missing-clean-auditor-test`).
- **Complete RuleId Coverage & Rule Description Verification**: Every declared rule ID in `ruleDescriptions` of every sub-auditor has dedicated dirty fixture assertions for both error and warning severities. `validate_auditor_tests.ts` statically enforces that 100% of declared rules are exercised by corresponding test files.
- **Mandatory Constructor Metadata Enforcement Tests**: `tests/auditor_contract_enforcement.test.ts` and `tests/validate_critical_config.test.ts` rigorously prove the impossibility of instantiating `BaseAuditor` or registering extensions without mandatory `configKey`, `defaultConfig` (with explicit boolean `enabled`), and `criticalConfig`.
- **Idempotent Injection & Anti-Duplication Pruning Tests**: `tests/validate_agents_config_mandate.test.ts` and `tests/validate_documentation_language.test.ts` rigorously test and prove that auto-repair operations in `AGENTS.md` never duplicate mandates or whitespace across repeated fix runs.
- **Mandatory Universal Canary Testing Across All Scenarios Mandate**: Whenever testing any sub-auditor, rule, CLI command, or architectural checker, test suites MUST include dedicated canary tests (`describe('Canary Tests & Auto-Repair', ...)`) systematically exercising all operational scenarios: missing files/configurations, syntax errors and corrupted content, anti-castration enforcement of strict baselines, automated `--fix` scaffolding and repair idempotency, clean path compliance (0 errors, status passed), and clean conditional skips (status skipped). Writing tests that omit canary coverage across positive, negative, and auto-fix failure modes is strictly prohibited.
- **Single Test File Per Source Module**: New tests for a source module MUST be added to that module's existing test file instead of a new file, otherwise `validate_test_fragmentation` fails.
- **Zero Hardcoded Paths & Dynamic Root Resolution Verification**: `tests/all_auditors_zero_hardcoded_paths.test.ts` dynamically scans 100% of discovered sub-auditor classes in the repository to guarantee that constructor root resolution derives dynamically from `config.paths`, `DEFAULT_AUDIT_CONFIG.paths`, or `options: FileScanRootsOptions` without hardcoded fallback arrays (`?? ['src']`, `?? ['scripts']`).
- **Single Options Object Constructor Enforcement**: All sub-auditors and extensions must accept a single typed options object (`options: FileScanRootsOptions = {}`); positional arguments or constructors without options are strictly rejected by contract verification tests (`all_auditors_contract_conformance.test.ts`).
- **Entity Registries SSoT & Zero Legacy Aliases**: All framework registries inherit from `BaseEntityRegistry<T>` (`src/core/baseRegistry.ts`) and adhere to its standard lifecycle API (`register`, `registerMany`, `get`, `getAll`, `has`, `delete`, `reset`, `size`, `dispose()`, `BaseEntityRegistry.unregister()`). Legacy aliases (`getRequirements`, `clear`, `unregister(id)`) are permanently eradicated.
- **Zero Backward Compatibility & Strict Interface Mandate Canary (`zero_backward_compatibility_mandate.test.ts`)**: Dedicated Vitest canary verifying zero backward compatibility annotations, zero shims, zero legacy alias methods (`count()`), exact compile-time type invariance (`VerifyExact`), and strict prototype interface conformance across registries and engines against module-scoped `REGISTRY_ALLOWED_PROTO_METHODS`.
- **Path Exemption & Canonical Ignore SSoT Isolation**: Path exemption logic resides exclusively in `src/core/reportUtils.ts` (`isPathExempt`), and canonical directory ignores reside exclusively in `src/core/canonicalIgnoreRegistry.ts` (`CANONICAL_IGNORE_DIRS`). Re-exporting these helpers through proxy intermediate modules is strictly prohibited.
- **Worker Threads Hermeticity & `process.chdir()` Ban**: Vitest executes under `pool: 'threads'`. Worker threads strictly prohibit global working directory mutation (`process.chdir()`). All test suites and test helpers MUST parameterize target directory roots (`projectRoot`) or evaluate `process.env.AUDIT_PROJECT_ROOT` without calling `process.chdir()`.
- **Heavy Setup & Discovery Hoisting in Test Suites**: Multi-suite discoveries (`discoverAuditors()`), script requirements collections, or git repository initializations MUST NOT execute inside `beforeEach`. They must be hoisted to `beforeAll` or scoped strictly to the individual test cases requiring them to prevent multi-second suite stalls.
- **Zero Test Degradation & Anti-Falsification Mandate (`Zero Test Degradation Mandate`)**: Developers and AI agents are STRICTLY AND CATEGORICALLY PROHIBITED from weakening, degrading, bypassing, mocking out, or substituting real-world integration scans with artificial single-file mocks or sandboxes solely to make tests run faster or bypass timeouts. All test suites MUST retain 100% of their intended functional scope, verification depth, assertions, and target file coverage. Performance optimizations in test suites MUST be achieved strictly and exclusively through legitimate concurrency and execution structure (e.g. `Promise.all` in bounded batches, granular Vitest `it()` block partitioning, caching, or calibrating timeouts within permitted thresholds `< 30000ms`), NEVER by reducing what is tested, skipping auditor runs, or altering integration test targets to achieve false passes or superficial speedups.
- **Cross-Platform Directory Symlinks in Canary Sandboxes**: Whenever temporary Vitest sandboxes symlink `node_modules` or directories on disk, always pass `process.platform === 'win32' ? 'junction' : 'dir'` as the third argument to `fs.symlink` / `fs.symlinkSync` to prevent `EPERM` failures on Windows hosts.

## Key Files

- [`agents_mandate_analyzer.test.ts`](./agents_mandate_analyzer.test.ts): Tests for AGENTS.md mandate parsing, language validation, and in-place injection helper.
- [`all_auditors_contract_conformance.test.ts`](./all_auditors_contract_conformance.test.ts): Dynamic 5-point contract conformance test across all discovered suites.
- [`all_auditors_ignores_conformance.test.ts`](./all_auditors_ignores_conformance.test.ts): Tests asserting uniform escape hatch and ignore directives across all sub-auditors.
- [`all_auditors_zero_hardcoded_paths.test.ts`](./all_auditors_zero_hardcoded_paths.test.ts): Dynamic meta-test asserting zero hardcoded path fallbacks across 100% of discovered sub-auditor suites.
- [`audit_build.test.ts`](./audit_build.test.ts): Tests for post-build compiled artifact audit runner (`auditor-post-build`, `phase=post-build`).
- [`audit_bundle.test.ts`](./audit_bundle.test.ts): Tests for `audit_bundle.ts` treemap parsing and budget enforcement.
- [`audit_executive_output.test.ts`](./audit_executive_output.test.ts): Tests for compact AI-friendly console theme output and summary rendering.
- [`audit_metadata_contract.test.ts`](./audit_metadata_contract.test.ts): Verification of `AuditRunMetadata` serialization and freshness.
- [`audit_ratchet.test.ts`](./audit_ratchet.test.ts): Git-sandbox tests for the warning ratchet (fingerprint stability, new-warning detection, shrink-only baseline, tamper rejection).
- [`auditor_architecture_conformance.test.ts`](./auditor_architecture_conformance.test.ts): Meta-test verifying 100% companion test coverage and rule descriptors.
- [`auditor_base.test.ts`](./auditor_base.test.ts): Tests for `BaseAuditor` and `FileScanAuditor` base class lifecycle.
- [`auditor_capabilities.test.ts`](./auditor_capabilities.test.ts): Tests for dynamic sub-auditor capability detection, zero-boilerplate inheritance, and fix mode filtering.
- [`auditor_contract_enforcement.test.ts`](./auditor_contract_enforcement.test.ts): Rigorous verification of mandatory constructor metadata contract, dynamic gating, and dynamic scaffolding.
- [`auditor_permissions_contract.test.ts`](./auditor_permissions_contract.test.ts): Tests for requiredPermissions constructor contract enforcement across all sub-auditors.
- [`auditor_subsystem_ignore_isolation.test.ts`](./auditor_subsystem_ignore_isolation.test.ts): Tests asserting complete isolation of subsystem-level ignore rules.
- [`auditor_subsystem_ignores.test.ts`](./auditor_subsystem_ignores.test.ts): Tests asserting subsystem-level ignore configuration adherence.
- [`base_auditor_polymorphic_fix.test.ts`](./base_auditor_polymorphic_fix.test.ts): Tests for contract-driven polymorphic rule fixing and Zero False-Fix mandate.
- [`base_registry.test.ts`](./base_registry.test.ts): Tests for BaseEntityRegistry lifecycle, unregistration, and disposal.
- [`canonical_ignore_registry.test.ts`](./canonical_ignore_registry.test.ts): Tests for canonical ignore registry, dynamic cache registration, and ignore predicates.
- [`cli_permission_execution.test.ts`](./cli_permission_execution.test.ts): Tests for Node.js Permission Model flag propagation and PERM0002 suppression.
- [`config_advisor.test.ts`](./config_advisor.test.ts): Tests for interactive configuration hardening advisor (`auditor:config`) dynamic recommendations and AST diff generation.
- [`config_file_registry.test.ts`](./config_file_registry.test.ts): Tests for centralized `ConfigFileRegistry`, declarative sub-auditor configuration requirements, and auto-scaffolding in fix mode.
- [`config_property_semantics.test.ts`](./config_property_semantics.test.ts): Unit tests for `configPropertySemantics.ts` covering exemption key matching, spatial path/glob field classification, ratchet union invariants, and deterministic item serialization.
- [`config_ratchet.test.ts`](./config_ratchet.test.ts): Tests for unidirectional config ratchet, relaxation code hashing, and branded types.
- [`config_ratchet_hardening_subsumption.test.ts`](./config_ratchet_hardening_subsumption.test.ts): Tests for spatial path containment, discrete exemption subsets, and ratchet relaxation prevention on tightening.
- [`docker_governance_analyzer.test.ts`](./docker_governance_analyzer.test.ts): Unit tests for `dockerGovernanceAnalyzer.ts` covering Dockerfile stage lexing, distroless tags, Compose YAML AST edge cases, and idempotent `# syntax=` header injection.
- [`entity_registries_ssot.test.ts`](./entity_registries_ssot.test.ts): Tests asserting entity registry inheritance and zero legacy alias methods.
- [`function_identity_deduplication.test.ts`](./function_identity_deduplication.test.ts): Tests verifying single execution for shared sub-auditor audit and fix functions.
- [`markdown_lint_config_remediations.test.ts`](./markdown_lint_config_remediations.test.ts): Tests for markdownlint configuration remediation and MD033 table line break auto-injection.
- [`modal_dom_and_motion.test.ts`](./modal_dom_and_motion.test.ts): Tests for `ModalDomController`, two-step backdrop light-dismiss pointer guard, history back-navigation guard, customizable motion presets, WAAPI/GSAP drivers, and browser isomorphic purity.
- [`modal_sequence_queue.test.ts`](./modal_sequence_queue.test.ts): Tests for priority-ordered sequential modal execution (`ModalSequenceQueue`), zero-polling `waitForClose`/`waitUntilIdle`, error isolation, and cancellation.
- [`modal_stack_manager.test.ts`](./modal_stack_manager.test.ts): Tests for LIFO modal stack governance (`ModalStackManager`), customizable Z-layer scales, hierarchical simplification, background occlusion, dirty-form async guards, and concurrent exit freeze.
- [`oxlint_native_paths_migration.test.ts`](./oxlint_native_paths_migration.test.ts): Canary migration tests for native path and URL analyzer rules in Oxlint.
- [`path_exemption_ssot.test.ts`](./path_exemption_ssot.test.ts): Tests asserting SSoT path exemption resolution in reportUtils.ts.
- [`refactor_harness_compact.test.ts`](./refactor_harness_compact.test.ts): Tests for refactoring harness execution under compact console mode.
- [`report_coverage_map.test.ts`](./report_coverage_map.test.ts): Tests for audit coverage map CLI and reporting.
- [`report_test_coverage.test.ts`](./report_test_coverage.test.ts): Tests for test execution coverage reporting CLI.
- [`satellite_config_undeclared_entries.test.ts`](./satellite_config_undeclared_entries.test.ts): Tests for all 6 satellite configs (`tsconfig.json`, `vite.config.ts`, `.stylelintrc.json`, `.htmlvalidate.json`, `.markdownlint.json`, `.fallowrc.json`) verifying detection and auto-fix of undeclared entries in `phase: 'setup'`.
- [`scanner_utils.test.ts`](./scanner_utils.test.ts): Tests for lexical scanner utilities, delimiter balancing, and multiline comment lookbacks.
- [`script_command_extractors.test.ts`](./script_command_extractors.test.ts): Tests for AST and syntax-aware command extraction across Shell, YAML, Dockerfile, PowerShell, and TypeScript scripts.
- [`third_party_tool_contract.test.ts`](./third_party_tool_contract.test.ts): Tests for `usesThirdPartyTool: true` requiring `explainSatelliteConfig`, fail-loud instantiation rejection on omission, and clean path with external configurations and `undefined`.
- [`transcript_authorization_tampering_precision.test.ts`](./transcript_authorization_tampering_precision.test.ts): Tests for anti-tamper precision in `transcriptAuthorizationVerifier.ts`, ensuring read-only tool calls and inline node inspection scripts do not trigger false tampering flags.
- [`similar_code_audit_target.test.ts`](./similar_code_audit_target.test.ts): Tests for similar-code package.json and audit.config.ts target attribute resolution.
- [`streaming_row_colorization.test.ts`](./streaming_row_colorization.test.ts): Tests for streaming row colorization based on error vs warning presence.
- [`streaming_runner.test.ts`](./streaming_runner.test.ts): Tests for out-of-order immediate console streaming and atomic print lock.
- [`stylelint_and_security_config_sync.test.ts`](./stylelint_and_security_config_sync.test.ts): Tests for stylelint and security configuration synchronization.
- [`test_coverage_core.test.ts`](./test_coverage_core.test.ts): Tests for coverage metric calculation, unmapped file detection, and parsing.
- [`transcript_authorization_verifier.test.ts`](./transcript_authorization_verifier.test.ts): Tests for Antigravity conversation transcript parsing, CI fallback, and tampering detection.
- [`validate_accessibility.test.ts`](./validate_accessibility.test.ts): Tests for WCAG 2.2 accessibility verification via AST template checks and living specification standards.
- [`validate_agents_config_mandate.test.ts`](./validate_agents_config_mandate.test.ts): Tests for mandatory architecture, anti-tampering configuration, and AI chat language clauses in root `AGENTS.md`.
- [`validate_agents_size_budget.test.ts`](./validate_agents_size_budget.test.ts): Tests for root `AGENTS.md` byte limits, line limits, token budget, `@include` expansion, canonical mandate exclusion, and modularization hints.
- [`validate_audit_config.test.ts`](./validate_audit_config.test.ts): Tests for `.auditor/` configuration integrity (paths, scripts, ratchet ref and baseline) and the AST-based migration of root-level configs.
- [`validate_cli_contracts.test.ts`](./validate_cli_contracts.test.ts): Tests for Citty CLI contract validation, banned parsers, homebrew flags, and positional arg normalization.
- [`oxlint_code_simplification_migration.test.ts`](./oxlint_code_simplification_migration.test.ts): Tests for code simplification, boolean traps, and nesting reduction in Oxlint.
- [`validate_critical_config.test.ts`](./validate_critical_config.test.ts): Exhaustive tests for the mandatory AuditorCriticalConfig contract across BaseAuditor, manifests, constructor validation, and ValidateAuditConfigAuditor enforcement.
- [`validate_dependency_vulnerabilities.test.ts`](./validate_dependency_vulnerabilities.test.ts): Tests for dependency CVE vulnerability scanning via npm audit.
- [`validate_documentation_language.test.ts`](./validate_documentation_language.test.ts): Tests for documentation language verification, root AGENTS mandate auto-fix and modernization, and exemption matching.
- [`oxlint_domain_types_migration.test.ts`](./oxlint_domain_types_migration.test.ts): Tests for nominal domain types, untyped collections, ambiguous unions, and chained literal comparisons in Oxlint.
- [`oxlint_cli_contracts_migration.test.ts`](./oxlint_cli_contracts_migration.test.ts): Tests for CLI contract AST analysis in Oxlint.
- [`validate_oxlint.test.ts`](./validate_oxlint.test.ts): Tests for Vite+ Oxlint and code hygiene validator.
- [`validate_package_hygiene.test.ts`](./validate_package_hygiene.test.ts): Tests for orphan dependency and unused script detection via Knip.
- [`oxlint_query_performance_migration.test.ts`](./oxlint_query_performance_migration.test.ts): Tests for SQL indexing, query limits, and N+1 loop pattern detection in Oxlint.
- [`validate_script_commands.test.ts`](./validate_script_commands.test.ts): Tests for npm run, direct npm commands, and npx binary verification in scripts, Dockerfiles, and CI/CD pipelines.
- [`validate_scss_architecture.test.ts`](./validate_scss_architecture.test.ts): Tests for SCSS architecture, :deep() governance, and theme token usage.
- [`oxlint_secret_leaks_migration.test.ts`](./oxlint_secret_leaks_migration.test.ts): Tests for high-entropy secret, API key, and token leak detection in Oxlint.
- [`oxlint_security_hardening_migration.test.ts`](./oxlint_security_hardening_migration.test.ts): Tests for security hardening and OWASP Top 10 guardrails in Oxlint.
- [`validate_similar_code.test.ts`](./validate_similar_code.test.ts): Tests for semantic and structural code similarity verification.
- [`validate_stylelint.test.ts`](./validate_stylelint.test.ts): Tests for Stylelint CSS/SCSS hygiene, nesting, Vue 3 SFCs, and configuration overrides.
- [`validate_test_coverage.test.ts`](./validate_test_coverage.test.ts): Tests for test execution coverage thresholds and uncovered files detection.
- [`validate_type_coverage.test.ts`](./validate_type_coverage.test.ts): Tests for quantitative TypeScript type coverage threshold enforcement.
- [`oxlint_valibot_parity_migration.test.ts`](./oxlint_valibot_parity_migration.test.ts): Tests for Valibot schema and save persistence parity in Oxlint.
- [`validate_vite_plus_config.test.ts`](./validate_vite_plus_config.test.ts): Tests for Vite+ unified configuration and Domain-Type-First enforcement.
- [`validate_web_performance.test.ts`](./validate_web_performance.test.ts): Tests for web asset optimization and Core Web Vitals auditor.
- [`validate_z_index.test.ts`](./validate_z_index.test.ts): Tests for Z-index scale, token mapping, and elevation governance.
- [`version_bump.test.ts`](./version_bump.test.ts): Tests for SemVer bump calculation, build timestamp formatting, and git diff heuristics.
- [`zero_backward_compatibility_mandate.test.ts`](./zero_backward_compatibility_mandate.test.ts): Dedicated Vitest canary verifying zero backward compatibility shims, exact type invariance, and prototype purity.

## Work Guidance

- Test fixtures must be isolated from the live repository using temporary scratch directories or virtual file inputs.
- Always include clean path tests verifying that valid code produces 0 errors and status 'passed'.
- Always author comprehensive canary tests covering all cases (missing config scaffolding, syntax errors, anti-castration enforcement, auto-repair, clean paths, and conditional skips).
- Concatenate banned strings (such as banned import tokens) in fixtures to prevent static scanners from misidentifying test fixtures as live code violations.

## Verification

- Run full test suite (single-run mode): `vp test run` (or `npm test`)
- Run architecture conformance tests: `vp test run tests/auditor_architecture_conformance.test.ts` (or `npm test -- tests/auditor_architecture_conformance.test.ts`)

## Child DOX Index

- [`core/refactor/AGENTS.md`](./core/refactor/AGENTS.md): Test suites and verification contracts for the deterministic code refactoring engine.
- [`helpers/AGENTS.md`](./helpers/AGENTS.md): Shared cross-platform test helper utilities for Vitest and real `vp lint` canaries.
