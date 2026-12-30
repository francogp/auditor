# Run Checklist

- **Invoked Skill**: `<execute-plan-loop | fix-implementation-loop | implementation-loop>`
- **Target Plan**: `<plan path>`
- **Baseline Ref**: `<HEAD SHA or N/A>`
- **Confirmed Domain Skills**: `<skill list>`
- **Debug/Optimize Scope**: `<UI targets or N/A>`
- **Stage 3 Commit/Push**: `<run | skip | N/A>`

## Canonical `update_steps` Titles

Use the applicable atomic titles in Antigravity's `update_steps` tool (never collapse loops into one generic title):

- `Run /fix-implementation-loop to 0 findings` *(Stage 1)*
- `Implement all plan phases` *(Stage 2a)*
- `Run /code-review-loop to 0 findings` *(Stage 2b)*
- `Run /debug-optimize-loop on UI targets` *(Stage 2c, omit if N/A)*
- `Run /safe-commit-loop (commit + push)` *(Stage 3, omit if skipped)*

## Stage Gates

- [ ] **Setup Inputs Confirmed** — Evidence: `<ask_question options + confirmed domain SKILL.md paths read>`
- [ ] **Stage 1 (`/fix-implementation-loop`)** — Evidence: `<SKILL.md read + delegate Exit Evidence, or N/A — standalone>`
- [ ] **Stage 2a (Implementation)** — Evidence: `<SKILL.md read + targeted tests + auditor:lint exit 0, or N/A — standalone>`
- [ ] **Stage 2b (`/code-review-loop`)** — Evidence: `<SKILL.md read + delegate Exit Evidence, or N/A — standalone>`
- [ ] **Stage 2c (`/debug-optimize-loop`)** — Evidence: `skill=read | isolatedContext=<ctx> | final_url=<url> | screenshots=<baseline+final> | traces=<Track A/B> | metrics=<summary> | console_issues=<n> | close_page=OK` *(or `N/A — no UI modified`)*
- [ ] **Stage 3 (`/safe-commit-loop`)** — Evidence: `<SKILL.md read + delegate Exit Evidence, or N/A — skipped per upfront choice>`

## Hard Closure Gate

Before marking the final `update_steps` item `done` or emitting the final report:

1. Re-read `<artifactDir>/run_checklist.md` with `read_file`.
2. Confirm **0** unchecked `- [ ]` items, **0** empty `Evidence:` fields, and **0** literal `<...>` / `TODO` / `TBD` placeholders.
3. For intentionally omitted stages, mark `- [x]` with `Evidence: N/A — <reason>`.
4. If any delegated loop **halted** (`HALT` or iteration-5 stop), **never** mark its gate `- [x]`; halt and report the blocker truthfully.
