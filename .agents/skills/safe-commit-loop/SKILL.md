---
name: safe-commit-loop
description: >-
  Run /safe-commit end to end with pre-authorized auto-acceptance of the
  learning proposal gate and automatic git push once the certified commit
  succeeds. Use when the user invokes /safe-commit-loop or asks to run
  safe-commit with auto-accepted learnings and push.
---

# Safe Commit Loop

Thin orchestrator that delegates the entire commit pipeline directly to [`/safe-commit`](../safe-commit/SKILL.md), automatically approving its learning stage and pushing to the remote after a clean certified commit.

## Workflow

1. **Invoke [`/safe-commit`](../safe-commit/SKILL.md)**:
   - Actively read and execute `/safe-commit` directly from its `SKILL.md` file, passing through any user-specified arguments (such as SemVer bump type).
   - Follow `/safe-commit` strictly as written—do not skip, weaken, or duplicate its internal workflow, gates, or SemVer consultation.

2. **Auto-accept the learning stage**:
   - When `/safe-commit` reaches its `learn-with-docs` / `learning_proposal.md` approval gate, treat the invocation of `/safe-commit-loop` as explicit user pre-authorization to auto-accept and apply the generated learning proposal without halting for manual approval, then let `/safe-commit` complete its remaining steps.

3. **Push to remote after certified commit**:
   - Once `/safe-commit` completes its atomic certified commit cleanly, treat `/safe-commit-loop` as explicit user authorization to run `git push` (`git push origin <branch> --follow-tags` on the primary branch when a release tag was created; `git push origin <branch>` otherwise—never `--follow-tags` or `--tags` on non-primary branches).

4. **Deliver final output**:
   - Preserve `/safe-commit`'s completion summary and append the remote push status.

## Exit Evidence Contract

Before closing `/safe-commit-loop`:

- Record `commit=<SHA> | tag=<tag> or tag=none (<reason>) | push=<status>` in the final output and, when `<artifactDir>/run_checklist.md` exists, mark Stage 3 `[x]` with that `Evidence:`.
- If `/safe-commit` fails or halts (`HALT`), never mark Stage 3 `[x]` and never execute `git push`.

## Rules

- Always actively read and invoke `/safe-commit` directly from its `SKILL.md` file; never rewrite, summarize, override, or duplicate its internal workflow, gates, or safety rules here.
- **Autonomous Exhaustive Repair & Modularization**: Drive `/safe-commit` Phase 2 to **0 errors** by fixing, refactoring, and modularizing source code (including `fallow-refactoring-targets` and `Split high-impact file`) without pausing to ask permission; halt ONLY when a defect is objectively impossible to resolve in source code without changing configuration or when blocked by an external/environment failure.
- Never bypass `/safe-commit`'s setup, audit, test, build, or SemVer bump consultation gates.
- Never execute `git push` if `/safe-commit` failed or halted before completing the certified commit.
