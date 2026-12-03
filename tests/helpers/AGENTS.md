# Purpose

Shared test helper utilities for `@francogp/auditor` Vitest suites and real CLI/Vite+ Oxlint canaries.

## Ownership

Architecture & Tooling Engineers.

## Local Contracts

- **Cross-Platform Binary Execution**: Test helpers invoking `vp` or other local `.bin` executables MUST resolve `.cmd` on Windows (`shell: process.platform === 'win32'`) and verify required built artifacts exist before executing.

## Key Files

- [`vpLintTestHelper.ts`](./vpLintTestHelper.ts): Shared cross-platform helper (`resolveVpBin`, `runRealVpLintJson`) for running real `vp lint -f json` in canary suites.

## Work Guidance

- Keep helpers strictly scoped to shared test orchestration; never import live repository state or mutate `process.cwd()`.

## Verification

- Run canary suites consuming helpers via `npm test -- tests/oxlint_real_canaries.test.ts tests/oxlint_dynamic_overrides_canary.test.ts tests/validate_oxlint.test.ts`
