---
name: code-review-loop
description: >-
  Run iterative /code-review and fix cycles until /code-review reports zero
  remaining suggestions, defects, or improvements. Use when the user invokes
  /code-review-loop or asks to repeatedly review and fix changes until clean.
---

# Code Review Loop

Orchestrates an automated review-and-repair loop around `/code-review` until a full two-axis review (`Standards` + `Spec`) returns zero actionable findings or suggestions.

## Workflow

1. **Pin the review baseline**:
   - Use the fixed point supplied by the user (e.g. `HEAD`, `main`, commit SHA), or `HEAD` if unspecified.
   - Read and follow [`/code-review`](../code-review/SKILL.md) for every review pass.
   - Resolve `Relevant domain skills`: accept any list passed by `/implementation-loop` **and** scan the diff (`git diff --name-only --merge-base <fixed-point>` plus untracked files), imports, and originating plan/spec (if provided; in standalone invocations without a plan, rely on the diff and repo standards) against `Available skills` to add any matching domain skills (UI, Vue, SCSS, GSAP, accessibility, security, backend, SQL/database, Docker, testing, architecture, etc.). Resolve their `SKILL.md` paths at runtime (never hardcode absolute paths in this file) so fresh-context sub-agents verify real domain rules instead of guessing.

2. **Execute `/code-review` (Iteration $N$)**:
   - Spawn the two parallel `/code-review` sub-agents (`Standards` and `Spec`) with fresh context windows against the current diff.
   - Follow [`/code-review`](../code-review/SKILL.md) exactly as written without dropping or rewriting any of its required inputs.
   - Additionally, append the runtime-resolved `Relevant domain skills` paths to both sub-agent prompts instructing each sub-agent to read them before reviewing:
     - **`Standards` axis**: check the diff for compliance with the domain rules/best practices in those skills alongside the repo's documented standards.
     - **`Spec` axis**: use those skills only to verify domain-specific technical requirements explicitly referenced by the spec (do not merge or rerank findings with `Standards`).
   - Aggregate their findings under `## Standards` and `## Spec`.

3. **Evaluate exit condition**:
   - If both axes report **zero** actionable violations, smells, missing spec items, bugs, or improvement suggestions, **exit the loop** and present the clean final summary.
   - If the iteration count reaches **5** and findings persist (or two requirements conflict), **halt**, report the remaining items, and ask the user how to proceed via `ask_question` (interactive click-to-choose options, never plain-text bullets) instead of looping indefinitely.
   - Include `**Skills Invoked**: <runtime-resolved Relevant domain skills>` in both the clean exit summary and the iteration-5 halt report.
   - On a clean exit in a standalone invocation (outside `/implementation-loop`), end the final summary with a clear **Next Step** recommendation: advise running [`/debug-optimize-loop`](../debug-optimize-loop/SKILL.md) if the project has a web UI and UI/client code was affected, or [`/safe-commit-loop`](../safe-commit-loop/SKILL.md) otherwise—without running either automatically.

4. **Apply fixes and re-verify**:
   - Read and follow the active `Relevant domain skills` while applying fixes so repairs do not introduce domain regressions.
   - Fix all reported findings and suggestions across both axes.
   - Run the project's fast verification gate (e.g. targeted tests + `npm run auditor:lint`) so fixes do not introduce regressions.
   - Return to **Step 2** for the next `/code-review` iteration.

## Exit Evidence Contract

Before exiting `/code-review-loop` cleanly:

- Record `iter=<N> (after last edit) | Standards=0 | Spec=0 | subagents=<id1>, <id2>` in the final summary and, when `<artifactDir>/run_checklist.md` exists, mark Stage 2b `[x]` with that `Evidence:`.
- On an iteration-5 `HALT`, never mark Stage 2b `[x]`; report the remaining findings truthfully.

## Rules

- Do not skip `/code-review` or self-declare the diff clean without running both parallel review sub-agents on the updated code.
- Always resolve, read, and propagate `Relevant domain skills` into both `/code-review` sub-agents and into every Step 4 repair pass; never edit locked `code-review/SKILL.md`.
- Do not introduce unrelated scope creep when fixing review findings.
- Respect repository immutability and configuration rules (never silence linter/auditor rules to force a clean review).
- On a clean standalone exit, always end the summary by recommending `/debug-optimize-loop` when the project has a web UI and UI/client code was affected (or `/safe-commit-loop` otherwise), without starting either automatically.
