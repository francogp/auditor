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
     - **Implementation plan**: unless the user explicitly named the exact plan document in the prompt invoking `/implementation-loop`, **always** ask the user to select/confirm which plan to implement using `ask_question` (list candidate plans found in the conversation or repository as click-to-choose options, even if only one candidate exists). Never silently auto-pick a plan or jump straight to its internal questions without confirming the plan first.
     - **Target scope for [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md)**: determine whether the user specified code sectors or UI targets, or confirm the default (all graphical interfaces modified by the implementation, if any exist).
     - **Any open decisions or missing context** inside the confirmed plan needed to complete the entire run without interrupting mid-flow.
   - Use Antigravity's `ask_question` tool (interactive click-to-choose options) and batch every question that applies upfront (if multiple candidate plans exist, confirm the plan first, then ask any plan-specific open questions before editing code).
   - Briefly explain in plain language what each question is about and the practical impact of every option before or alongside `ask_question`—avoid dumping raw technical jargon without context.
   - Do not start working until every required input is confirmed.

2. **Implement the plan**:
   - Execute all steps of the approved plan cleanly until the implementation is complete.
   - Pin the baseline reference (e.g. `HEAD` before implementation started) so the subsequent skills evaluate everything implemented.

3. **Invoke [`/code-review-loop`](../code-review-loop/SKILL.md)**:
   - Actively read and invoke `/code-review-loop` covering everything implemented.
   - Follow that skill exactly as written—do not override, duplicate, or alter its process.

4. **Invoke [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md)**:
   - Use the scope confirmed in Step 1 (user-specified code sectors or UI targets, or by default all graphical interfaces modified by the implementation, if any exist).
   - If there are modified graphical interfaces or user-specified targets, actively read and invoke `/debug-optimize-loop` on that scope.
   - Follow that skill exactly as written—do not override, duplicate, clarify, or alter its process.
   - If no graphical interfaces were modified and the user did not specify any target, skip this step and note why in the final summary.

5. **Deliver a unified final report**:
   - After all invoked steps complete, combine every report produced during the run into one final report, separated by topic (e.g. Implementation, Code Review Loop, and Debug & Optimize Loop).
   - Preserve each skill's reported findings, metrics, and outcomes without dropping or rewriting them.

## Rules

- Always actively invoke `/code-review-loop` and `/debug-optimize-loop` directly from their `SKILL.md` files; never rewrite, summarize, override, or customize their internal workflows here.
- Ask every clarifying question upfront via `ask_question` (click-to-choose options) before starting implementation—never start without confirmed inputs or interrupt mid-execution for avoidable questions.
- Always consolidate all individual skill reports into a single topic-separated final report at the end of the run.
