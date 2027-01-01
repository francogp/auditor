---
name: implementation-loop
description: >-
  Execute a ready implementation plan end to end, then actively invoke
  /code-review-loop over all implemented changes and /debug-optimize-loop over
  modified graphical interfaces (or user-specified sectors). Use when the user
  invokes /implementation-loop or asks to implement a plan and run the full
  review and debug-optimize loop afterward.
---

# Implementation Loop

Thin orchestrator that executes an implementation plan and then delegates quality and performance verification directly to [`/code-review-loop`](../code-review-loop/SKILL.md) and [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md).

## Workflow

1. **Gather and confirm all inputs upfront**:
   - Before writing any code or running any loop, check every required input:
     - **Implementation plan**: unless the user explicitly named the exact plan document in the prompt invoking `/implementation-loop`, **always** ask the user to select/confirm which plan to implement using `ask_question` (even if only one candidate exists). If the user already named the plan, skip the plan-selection question and confirm the remaining items below with `ask_question`.
     - **Target scope for [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md)**: confirm via `ask_question` whether to use the default (all graphical interfaces modified by the implementation, if any) or user-specified sectors/targets.
     - **Relevant domain skills**: enumerate installed skills from `Available skills` matching the plan's files, imports, and domains (UI, Vue, SCSS, GSAP, accessibility, security, backend, SQL/database, Docker, testing, architecture, etc.), deduplicate them, and include them in `ask_question` so the user can confirm or adjust the active skill set upfront.
     - **Any open decisions or missing context** inside the confirmed plan needed to complete the entire run without interrupting mid-flow.
   - Use Antigravity's `ask_question` tool (interactive click-to-choose options) for every confirmation—**never** output plain-text bullet confirmations (even for a single candidate plan or yes/no scope check) so the user can confirm with a single click—and batch every question that applies upfront (if multiple candidate plans exist, confirm the plan first, then ask any plan-specific open questions before editing code).
   - Briefly explain in plain language what each question is about and the practical impact of every option before or alongside `ask_question`—avoid dumping raw technical jargon without context.
   - If `<artifactDir>/run_checklist.md` already exists for the same `Target Plan` (orchestrated by `/execute-plan-loop`), reuse it; otherwise instantiate it from [`../execute-plan-loop/references/run-checklist-template.md`](../execute-plan-loop/references/run-checklist-template.md), marking Setup `[x]` and Stage 1/Stage 3 as `- [x] ... N/A — standalone /implementation-loop`, and initialize `update_steps` with the canonical Stage 2 titles.
   - Do not start working until every required input is confirmed.

2. **Implement the plan**:
   - Read and apply every confirmed skill in `Relevant domain skills` while executing the plan.
   - Execute **all** phases and steps of the approved plan until the implementation is complete before invoking `/code-review-loop` or `/debug-optimize-loop`, so downstream reviews evaluate a coherent, finished diff rather than partial state.
   - If the user introduces a new requirement or scope change before or during `/code-review-loop` or `/debug-optimize-loop`, pause the active review/optimize loop, implement the requested change first, re-evaluate `Relevant domain skills` if new domains were touched, and then restart the review loop from a fresh iteration over the full diff.
   - Pin the baseline reference (e.g. `HEAD` before implementation started) so the subsequent skills evaluate everything implemented, and record Stage 2a `Evidence:` (targeted tests + `npm run auditor:lint` exit 0) in `<artifactDir>/run_checklist.md`.

3. **Invoke [`/code-review-loop`](../code-review-loop/SKILL.md)**:
   - Actively read and invoke `/code-review-loop` covering everything implemented.
   - Pass the runtime-resolved `Relevant domain skills` list (`SKILL.md` paths) explicitly as input to `/code-review-loop` so both review axes share the exact same domain context.
   - Follow that skill exactly as written—do not override, duplicate, or alter its process.
   - Wait for `/code-review-loop` to finish completely before advancing to Step 4.

4. **Invoke [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md)**:
   - Use the scope confirmed in Step 1 (user-specified code sectors or UI targets, or by default all graphical interfaces modified by the implementation, if any exist).
   - If there are modified graphical interfaces or user-specified targets, actively read and invoke `/debug-optimize-loop` on that scope—ensuring its **Fresh Build & Runtime Sync Gate** rebuilds compiled sources, restarts non-HMR servers, or rebuilds/recreates Docker services whenever applicable so tests never run against stale code.
   - Pass the runtime-resolved `Relevant domain skills` list (`SKILL.md` paths) explicitly as input to `/debug-optimize-loop` so optimization planning and fixes respect the same domain context.
   - Follow that skill exactly as written—do not override, duplicate, clarify, or alter its process.
   - Wait for `/debug-optimize-loop` to finish completely before advancing to Step 5.
   - If no graphical interfaces were modified and the user did not specify any target, verify with `git diff --name-only` (and `git ls-files --others --exclude-standard`) that zero real UI files changed before skipping this step; then mark ``- [x] **Stage 2c (`/debug-optimize-loop`)** — Evidence: N/A — no UI modified`` in `<artifactDir>/run_checklist.md`, and note why in the final summary.

5. **Enforce the Hard Closure Gate and deliver a unified final report**:
   - Always verify (both standalone and orchestrated) that `/code-review-loop` (Stage 2b) and `/debug-optimize-loop` (Stage 2c, or verified `N/A — no UI modified`) recorded their `Exit Evidence` in `<artifactDir>/run_checklist.md` before exiting Stage 2. Enforce the **Hard Closure Gate** (re-read `run_checklist.md` confirming 0 `[ ]`, 0 placeholders, and 0 `HALT` states) and link `run_checklist.md` in the final report.
   - After all invoked steps complete, combine every report produced during the run into one final report, separated by topic (e.g. Implementation, Code Review Loop, and Debug & Optimize Loop).
   - Preserve each skill's reported findings, metrics, and outcomes without dropping or rewriting them.
   - Include each loop's `Skills Invoked:` list in its corresponding section of the final report.
   - End the report with a clear **Next Step** recommendation advising the user to run [`/safe-commit-loop`](../safe-commit-loop/SKILL.md) to complete full verification, build, documentation alignment, certified commit, and remote push. Do not run `git commit` or `git push` automatically.

## Rules

- Always actively invoke `/code-review-loop` and `/debug-optimize-loop` directly from their `SKILL.md` files; never rewrite, summarize, override, or customize their internal workflows here (passing `Relevant domain skills` is part of the supported handoff contract).
- Never substitute plain-text bullet confirmations for `ask_question` in Step 1 (even for single-option or yes/no checks).
- Always resolve, read, and pass every relevant installed skill matching the plan's domains into implementation, `/code-review-loop`, and `/debug-optimize-loop`.
- Ask every clarifying question upfront via `ask_question` (click-to-choose options) before starting implementation—never start without confirmed inputs or interrupt mid-execution for avoidable questions.
- Always consolidate all individual skill reports into a single topic-separated final report at the end of the run, and never mark `update_steps` done or close while any `run_checklist.md` gate is `[ ]`, empty, or in `HALT`.
- Always end the final report by recommending `/safe-commit-loop` as the next step in the development workflow, without running `git commit` or `git push` automatically.
