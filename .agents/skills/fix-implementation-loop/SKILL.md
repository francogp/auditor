---
name: fix-implementation-loop
description: >-
  Iteratively harden and fix an implementation plan before coding by explicitly
  invoking /egm-review-loop in cycles with auto accept until zero actionable
  recommendations remain, while discovering and propagating all relevant domain
  skills as context. Use when the user invokes /fix-implementation-loop or asks
  to run repeated /egm-review-loop auto-accept cycles on a plan until there are
  no more suggestions.
---

# Fix Implementation Loop

Thin orchestrator modeled on [`/implementation-loop`](../implementation-loop/SKILL.md) that hardens a plan document before coding by explicitly invoking `/egm-review-loop` in cycles with `auto accept` until `/egm-review-loop` has no remaining recommendations.

## Workflow

1. **Gather and confirm all inputs upfront**:
   - Before running any review cycle or editing the plan, confirm every required input:
     - **Target plan**: unless the user explicitly named the exact plan document in the prompt invoking `/fix-implementation-loop`, **always** ask the user to select/confirm which plan to refine using `ask_question` (even if only one candidate exists). If the user already named the plan, skip the plan-selection question and confirm the remaining items below with `ask_question`.
     - **Relevant domain skills**: enumerate installed skills from `Available skills` matching the plan's files, imports, and domains (UI, Vue, SCSS, GSAP, accessibility, security, backend, SQL/database, Docker, testing, architecture, etc.), deduplicate them, and include them in `ask_question` so the user can confirm or adjust the active skill set upfront.
     - **Any open decisions or missing inputs** needed to run `/egm-review-loop` end to end without interrupting mid-flow.
   - Use Antigravity's `ask_question` tool (interactive click-to-choose options) for every confirmation—**never** output plain-text bullet confirmations (even for a single candidate plan or yes/no check) so the user can confirm with a single click—and batch every question that applies upfront.
   - Briefly explain in plain language what each question is about and the practical impact of every option before or alongside `ask_question`—avoid dumping raw technical jargon without context.
   - If `<artifactDir>/run_checklist.md` already exists for the same `Target Plan` (orchestrated by `/execute-plan-loop`), reuse it; otherwise instantiate it from [`../execute-plan-loop/references/run-checklist-template.md`](../execute-plan-loop/references/run-checklist-template.md), marking Setup `[x]` and Stage 2/Stage 3 as `- [x] ... N/A — standalone /fix-implementation-loop`, and initialize `update_steps` with the canonical Stage 1 title.
   - Do not start working until every required input is confirmed.

2. **Invoke `/egm-review-loop` in cycles with `auto accept`**:
   - Actively read and invoke `/egm-review-loop` directly from its `SKILL.md` file.
   - Pass the target plan, its referenced codebase files, and the runtime-resolved `Relevant domain skills` (`SKILL.md` paths) explicitly as context so every reviewer shares the exact same domain context.
   - Follow `/egm-review-loop` exactly as written—do not override, duplicate, or rewrite its internal workflow, reviewer rules, convergence criteria, or resolution semantics.
   - Run `/egm-review-loop` in cycles using `auto accept` until `/egm-review-loop` finishes with no remaining recommendations (or stops per its own exit rules, pausing via `ask_question` only when `/egm-review-loop` itself requires user input).
   - Wait for `/egm-review-loop` to finish completely before advancing to Step 3.

3. **Deliver a unified final report and recommend the next step**:
   - After `/egm-review-loop` completes, record Stage 1's `Exit Evidence` in `<artifactDir>/run_checklist.md`. In standalone mode (outside `/execute-plan-loop`), enforce the **Hard Closure Gate** (re-read `run_checklist.md` with 0 `[ ]` and 0 placeholder `Evidence:`) and link `run_checklist.md` in the final report.
   - Combine all cycle outcomes into one concise report separated by topic (Target Plan, `Skills Invoked:`, and `/egm-review-loop` Results).
   - Preserve `/egm-review-loop`'s reported findings, metrics, and outcomes without dropping or rewriting them.
   - End the report with a clear **Next Step** recommendation advising the user to run [`/implementation-loop`](../implementation-loop/SKILL.md) against the hardened plan (naming its path) to execute the implementation, `/code-review-loop`, and `/debug-optimize-loop` (if UI changed). Do not start implementing code automatically.

## Exit Evidence Contract

Before marking Stage 1 `[x]` in `<artifactDir>/run_checklist.md` or closing `/fix-implementation-loop`:

- Log `rounds=<N> | final_clean_round=<N> > last_edit_round=<M> | 0 actionable recommendations` (confirming a full clean round ran **after** the last plan edit).
- If `/egm-review-loop` **halted** (`HALT`), never mark Stage 1 `[x]`; report the blocker truthfully.

## Rules

- Always actively read and invoke `/egm-review-loop` directly from its `SKILL.md` file; never rewrite, summarize, override, or duplicate its internal workflow here.
- Never substitute plain-text bullet confirmations for `ask_question` in Step 1 (even for single-option or yes/no checks).
- Always resolve, read, and pass every relevant installed skill matching the plan's domains into `/egm-review-loop` at runtime.
- Ask every clarifying question upfront via `ask_question` before starting—never start without confirmed inputs or interrupt mid-execution for avoidable questions.
- Always consolidate all cycle outcomes into a single topic-separated final report at the end of the run.
- Always end the final report by recommending `/implementation-loop` as the next step in the development workflow, without starting implementation automatically.
