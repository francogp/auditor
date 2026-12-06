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

2. **Execute `/code-review` (Iteration $N$)**:
   - Spawn the two parallel `/code-review` sub-agents (`Standards` and `Spec`) with fresh context windows against the current diff.
   - Aggregate their findings under `## Standards` and `## Spec`.

3. **Evaluate exit condition**:
   - If both axes report **zero** actionable violations, smells, missing spec items, bugs, or improvement suggestions, **exit the loop** and present the clean final summary.
   - If the iteration count reaches **5** and findings persist (or two requirements conflict), **halt** and report the remaining items to the user instead of looping indefinitely.

4. **Apply fixes and re-verify**:
   - Fix all reported findings and suggestions across both axes.
   - Run the project's fast verification gate (e.g. targeted tests + `npm run auditor:lint`) so fixes do not introduce regressions.
   - Return to **Step 2** for the next `/code-review` iteration.

## Rules

- Do not skip `/code-review` or self-declare the diff clean without running both parallel review sub-agents on the updated code.
- Do not introduce unrelated scope creep when fixing review findings.
- Respect repository immutability and configuration rules (never silence linter/auditor rules to force a clean review).
