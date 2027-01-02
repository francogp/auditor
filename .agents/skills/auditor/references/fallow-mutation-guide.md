# Fallow Mutation Testing Guide (Consumer Configuration & Troubleshooting)

Guide for configuring, diagnosing, and running opt-in mutation testing in any project governed by `@francogp/auditor` (via `fallow mutation`).

## Why Mutation Testing Is Separate From `test:coverage`

- **`npm run test:coverage`** measures execution coverage (lines, branches, functions via V8/Istanbul). It tells you which lines ran, not whether assertions actually catch broken behavior.
- **`npm run auditor:mutation`** mutates changed source code and runs your tests against each mutant to detect weak assertions or unprotected logic. It is **opt-in** and never runs automatically inside `auditor:lint`, `auditor`, or `test:coverage`.

## Canonical Configuration (SSoT in `.auditor/audit.config.ts`)

Never edit `.fallowrc.json` directly. Declare `fallow.mutation` in `.auditor/audit.config.ts` and run `npm run auditor:fix` to project it:

```ts
fallow: {
  enabled: true,
  mutation: {
    enabled: true,                  // opt-in (default: false)
    runner: 'auto',                 // vitest (incl. vite-plus/test), node:test, or bun
    runnerConfig: 'vite.config.ts', // optional: use a Node-only config if workspaces include browser projects
    mutantsPerLine: 2,
    functionScope: true,
    typecheck: true
  }
}
```

## Critical Gotcha: `tests/**` in `.fallowrc.json` `ignorePatterns`

By design, `validate_fallow_config` adds `paths.testRoots/**` (for example `tests/**`) to `.fallowrc.json`'s `ignorePatterns` so `dead-code`, `duplication`, and `health` do not scan test helpers and fixtures.

However, if you run the raw `fallow mutation` binary directly against `.fallowrc.json`, Fallow hides all test files and reports:

- `test_files: []`
- `no_test_files: true`
- `planned: 0` with `no_coverage` on every mutant

**Always run mutation testing through `npm run auditor:mutation`** (or `npm run auditor:fallow mutation`). Inside `src/cli/report_fallow.ts`, `buildMutationFallowConfigPath()` generates an ephemeral config under `scratch/` that removes only `paths.testRoots` ignore globs, passes `--config <tmp>` to `fallow mutation`, and deletes the temp file in `finally`. Non-mutation checks stay untouched.

## Canonical Commands

Both `npm run auditor:mutation` and `npm run auditor:fallow:mutation` (plus `npm run auditor:fallow:mutation:tasks`) are canonical scripts registered in `PackageScriptRegistry`. They are **only injected into a project's `package.json` when `fallow.enabled !== false && fallow.mutation.enabled !== false`** in `.auditor/audit.config.ts`. If a consumer repository sets `fallow.mutation.enabled: false`, neither script is added.

Pass Citty arguments without `--` (never use `npx`):

```bash
# Safe preview of changed code (zero test execution; default mode is --plan)
npm run auditor:mutation

# Preview against a specific Git ref in JSON (inspect test_files and counts)
npm run auditor:mutation -- base=origin/main json

# List pending mutation tasks or inspect a single mutant
npm run auditor:fallow mutation tasks
npm run auditor:fallow mutation inspect mutant=<id>

# Execute mutants against tests (opt-in; warns before running the suite)
npm run auditor:fallow mutation run base=origin/main
npm run auditor:fallow mutation recheck
```

For full test-strengthening loops, delegate to `/fallow-mutation`.

## Diagnostic Checklist When `Planned: 0` or Many `no_coverage`

1. **Check the diff scope:** On a clean working tree against `HEAD`, `changed` scope has zero source edits. Pass `base=<ref>` (for example `base=origin/main` or a prior tag).
2. **Inspect discovery JSON:** Run `npm run auditor:mutation -- base=<ref> json` and check `test_files`, `no_test_files`, and `runner`.
   - If `no_test_files: true`, verify `paths.testRoots` in `.auditor/audit.config.ts` matches where the test files live and that you are running via `npm run auditor:mutation` (not raw `fallow mutation`).
3. **Browser or multi-project Vitest configs:** If `runner` skips files because `vite.config.ts` contains browser or unsupported file-based projects, create a lightweight Node-only config (for example `vitest.mutation.config.ts`) and set `fallow.mutation.runnerConfig`.
4. **Toolchain compatibility (`vite-plus/test`):** Fallow 4.2.0 supports `vite-plus/test` (`vitest` `>=4.1.0 <6.0.0`) out of the box once test files are visible in the graph.

## Fallow 4.2.0 Notes

- **Regression gating:** `fallow mutation --compare --fail-on-regression` exits `1` when a previously killed mutant survives or loses coverage, and `2` when two runs are not comparable.
- **Auto-fix journal recovery:** If `fallow fix` exits with code `2` after a partial batch failure, run `fallow fix --restore-journal` or `fallow fix --discard-journal` before retrying.
