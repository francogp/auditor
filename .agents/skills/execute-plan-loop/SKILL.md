---
name: execute-plan-loop
description: >-
  Orchestrate the post-planning delivery pipeline end to end from a ready
  implementation plan by sequentially invoking /fix-implementation-loop,
  /implementation-loop, and optionally /safe-commit-loop (configurable upfront).
  Use when the user invokes /execute-plan-loop or asks to harden, implement,
  review, optimize, and optionally commit and push a plan in one workflow.
---

# Execute Plan Loop

Thin super-orchestrator that drives an implementation plan through the delivery pipeline by explicitly invoking [`/fix-implementation-loop`](../fix-implementation-loop/SKILL.md), [`/implementation-loop`](../implementation-loop/SKILL.md), and optionally [`/safe-commit-loop`](../safe-commit-loop/SKILL.md) in sequence.

## Workflow

1. **Gather and confirm all inputs upfront**:
   - Before starting Stage 1, use Antigravity's `ask_question` tool (interactive click-to-choose options, never plain-text bullet confirmations) with brief plain-language explanations to confirm:
     - **Target plan**: unless the user explicitly named the exact plan document in the prompt, ask them to select or confirm which plan to execute.
     - **Relevant domain skills**: enumerate installed skills from `Available skills` matching the plan's files, imports, and domains (UI, Vue, SCSS, GSAP, accessibility, security, backend, SQL/database, Docker, testing, architecture, etc.), deduplicate them, and include them so the user can confirm or adjust the active set upfront.
     - **Target scope for [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md)**: confirm whether to use the default (all graphical interfaces modified by the implementation, if any) or user-specified targets.
     - **Commit & push at the end (`run /safe-commit-loop` vs. `skip`)**: unless explicitly stated in the user's prompt, ask whether to run [`/safe-commit-loop`](../safe-commit-loop/SKILL.md) at the end (auto-accept learnings + certified commit/tag + `git push`) or skip Stage 3 and stop after `/implementation-loop` leaving verified changes uncommitted in the working tree. Do not add a separate SemVer bump question in Step 1 (`ask_question` renders all questions in the batch unconditionally); if Stage 3 is enabled and the user did not specify a bump type in their prompt, let [`/safe-commit`](../safe-commit/SKILL.md) run its standard SemVer analysis and consultation when Stage 3 starts, and never ask about SemVer when Stage 3 is skipped.
   - After confirming inputs, read [`references/run-checklist-template.md`](references/run-checklist-template.md) and instantiate `<artifactDir>/run_checklist.md` (overwriting if any existing file belongs to a different `Target Plan`), pre-marking Setup `[x]` and Stage 3 as `- [x] ... N/A — skipped per upfront choice` if Stage 3 was opted out.
   - Sync Antigravity's `update_steps` tool with the template's canonical atomic titles (never collapse nested loops into vague summaries).
   - Do not start Stage 1 until every required input is confirmed and `run_checklist.md` is initialized.

2. **Stage 1 — Invoke [`/fix-implementation-loop`](../fix-implementation-loop/SKILL.md)**:
   - Actively read and execute `/fix-implementation-loop` directly from its `SKILL.md` file using the confirmed plan and `Relevant domain skills` (skipping redundant re-confirmation of already confirmed inputs).
   - Follow `/fix-implementation-loop` strictly as written—do not override, summarize, or duplicate its internal workflow.
   - Wait for `/fix-implementation-loop` to finish completely before advancing to Stage 2.

3. **Stage 2 — Invoke [`/implementation-loop`](../implementation-loop/SKILL.md)**:
   - Actively read and execute `/implementation-loop` directly from its `SKILL.md` file against the hardened plan, passing the confirmed `Relevant domain skills` and `/debug-optimize-loop` scope (skipping redundant re-confirmation of already confirmed inputs).
   - Follow `/implementation-loop` strictly as written—do not override, summarize, or duplicate its internal workflow.
   - Wait for `/implementation-loop` to finish completely before advancing to Stage 3.

4. **Pre-Stage 3 Gate & Stage 3 — Invoke [`/safe-commit-loop`](../safe-commit-loop/SKILL.md) (if enabled)**:
   - **Pre-Stage 3 Gate**: Before invoking `/safe-commit-loop`, re-read `<artifactDir>/run_checklist.md` with `read_file` and confirm Stage 1, Stage 2a, Stage 2b, and Stage 2c are all `- [x]` with valid `Exit Evidence` (never defer this check until after `git commit` / `git push`). If Stage 2c is unchecked, `HALT`ed, or lacks required tokens (`skill=read`, `isolatedContext=`, `final_url=`, `screenshots=`, `traces=`, `metrics=`, `console_issues=`, `close_page=OK`), **do not** invoke `/safe-commit-loop`; halt and report the blocker truthfully.
   - If the user chose to run commit and push in Step 1 and the Pre-Stage 3 Gate passed, actively read and execute `/safe-commit-loop` directly from its `SKILL.md` file, passing an explicit SemVer bump only if the user already specified it in their prompt (otherwise letting `/safe-commit` run its standard SemVer analysis and consultation).
   - Follow `/safe-commit-loop` strictly as written—do not override, summarize, or duplicate its internal workflow.
   - Wait for the certified commit, tag (when applicable), and remote push to finish before delivering the final report.
   - If the user opted to skip Stage 3 in Step 1, omit `/safe-commit-loop`, record it as skipped in the final report, and end with a clear **Next Step** recommending `/safe-commit-loop` when ready.

5. **Enforce the Hard Closure Gate and deliver a unified final report**:
   - Before emitting the final report, re-read `<artifactDir>/run_checklist.md` with `read_file` and enforce the **Hard Closure Gate** (0 unchecked `[ ]`, 0 empty or `<...>` / `TODO` / `TBD` `Evidence:` fields, and 0 halted delegates).
   - Consolidate all executed stages into one topic-separated final report (`Fix Implementation Loop`, `Implementation Loop`, `Safe Commit Loop`), linking `<artifactDir>/run_checklist.md` and preserving each stage's `Skills Invoked:`, metrics, findings, commit/tag hash, and remote push outcome (or `Skipped per upfront choice` for Stage 3) without dropping or rewriting them.

## Rules

- Always actively read and invoke `/fix-implementation-loop`, `/implementation-loop`, and `/safe-commit-loop` directly from their `SKILL.md` files; never rewrite, summarize, override, or duplicate their internal workflows, gates, or safety rules here.
- Never substitute plain-text bullet confirmations for `ask_question` in Step 1, and never bundle conditional follow-up questions (such as SemVer bump selection) inside the Step 1 `ask_question` batch or ask about SemVer when Stage 3 is skipped.
- Never skip a stage (except Stage 3 when the user opted out in Step 1), mark `update_steps` done, or close the run with missing `run_checklist.md` evidence or after a delegated `HALT`.
- Never run `git commit` or `git push` directly outside `/safe-commit-loop`, and never commit or push when the user opted to skip Stage 3.
