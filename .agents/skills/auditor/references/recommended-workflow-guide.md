# Recommended Development & Verification Workflow

Canonical end-to-end protocol for `@francogp/auditor` projects, consolidating daily quality gates, AI agent loops, mutation testing placement, and proactive maintenance.

## Table of Contents

- [1. End-to-End Development Flow](#1-end-to-end-development-flow)
- [2. Tool Selection Decision Tree](#2-tool-selection-decision-tree)
- [3. Verification & Tooling Matrix](#3-verification--tooling-matrix)
- [4. Where Mutation Testing Fits (and Where It Does NOT)](#4-where-mutation-testing-fits-and-where-it-does-not)
- [5. Companion Sub-Workflows](#5-companion-sub-workflows)

---

## 1. End-to-End Development Flow

Use `/execute-plan-loop` as the single shortcut for Stages 2 through 4 after planning, or invoke each loop standalone when needed.

```mermaid
flowchart TD
  Start["New feature, fix, or refactor"] --> Plan["1. Planning (/brainstorming, /plan, /egm-draft, /grill-me)"]
  Plan --> Exec["/execute-plan-loop (optional shortcut)"]
  Exec --> Harden["2. /fix-implementation-loop (/egm-review-loop auto-accept to 0)"]
  Harden --> Impl["3. /implementation-loop (implement all phases)"]
  Impl --> Inner["Inner loop: npm run auditor:lint"]
  Inner --> Tests["Unit & canary tests: npm test"]
  Tests --> Risk{"High-risk business logic diff?"}
  Risk -- "Yes (opt-in)" --> MutPlan["npm run auditor:mutation -- base=HEAD~1 (--plan first)"]
  MutPlan --> MutLoop["/fallow-mutation if weak assertions found"]
  MutLoop --> Review["/code-review-loop (Standards + Spec, max 5 iters)"]
  Risk -- "No" --> Review
  Review --> UI{"Web UI modified?"}
  UI -- "Yes" --> DebugUI["/debug-optimize-loop (Fresh Build + Auth Gate + Track A/B)"]
  UI -- "No" --> Gate["Work-complete gate: npm run auditor"]
  DebugUI --> Gate
  Gate --> Green{"CI green (0/0)?"}
  Green -- "No" --> FixNext["npm run auditor:next -> guide -> auditor:fix"]
  FixNext --> Gate
  Green -- "Yes" --> Commit{"Commit requested?"}
  Commit -- "Yes" --> SafeCommit["4. /safe-commit-loop (learn-with-docs + push)"]
  Commit -- "No" --> Proactive["5. Proactive hardening (optional)"]
```

---

## 2. Tool Selection Decision Tree

```mermaid
flowchart TD
  Q{"What do you need right now?"}
  Q -- "Fast check during editing" --> Lint["npm run auditor:lint (light tier)"]
  Q -- "Work-complete local gate" --> Heavy["npm run auditor (heavy tier + fallow + ratchet)"]
  Q -- "Release / CI full check" --> Full["npm run auditor:full or npm run build"]
  Q -- "Check uncovered lines" --> Cov["npm run test:coverage (V8 line coverage)"]
  Q -- "Test assertion strength" --> Mut["npm run auditor:mutation / /fallow-mutation (opt-in)"]
  Q -- "Architectural review of diff" --> Rev["npm run auditor:review (fallow audit --brief v2)"]
  Q -- "Harden config vs defaults" --> Cfg["npm run auditor:config diff"]
  Q -- "Check outdated deps/skills" --> Dep["npm run auditor:version / auditor:dependencies"]
  Q -- "Elective code cleanup" --> Dirac["Dirac: discover -> inspect -> apply worktree"]
  Q -- "Web UI / runtime perf" --> UI["/debug-optimize-loop (Chrome DevTools MCP)"]
```

---

## 3. Verification & Tooling Matrix

| Stage / Need | Command or Skill | Blocking in CI? | Speed / Scope | When to Use |
| :--- | :--- | :--- | :--- | :--- |
| Inner edit loop | `npm run auditor:lint` | Yes (fast) | Seconds; lint + `auditor:md` | After every small edit |
| Markdown-only edit | `npm run auditor:md` | Yes (subset) | Seconds; docs only | Markdown-only turns |
| Work-complete gate | `npm run auditor` | Yes | Medium; `lint` + `md` + `fallow` + ratchet | Before finishing a task |
| Full release gate | `npm run auditor:full` / `npm run build` | Yes | Full; build includes `auditor:full` + `post-build` | Releases and CI parity |
| Line coverage | `npm run test:coverage` | Configurable | Fast-Medium; V8 lines and branches | Finding untested lines (not assertion strength) |
| Mutation testing | `npm run auditor:mutation` / `/fallow-mutation` | No (opt-in) | Slow; executes mutated test suites | High-risk logic diffs and green-CI hardening |
| Diff arch review | `npm run auditor:review` | No (advisory) | Fast; `fallow audit --brief` (`schema_version: 2`) | Pre-PR structural blast-radius check |
| Code review loop | `/code-review-loop` | Loop gate | Iterative (max 5); Standards + Spec | End of `/implementation-loop` |
| UI perf & auth E2E | `/debug-optimize-loop` | UI gate | Medium; Fresh Build + Auth Gate + Track A/B | Any modified web UI |
| Config hardening | `npm run auditor:config diff` | No (advisory) | Fast; Unidirectional Config Ratchet | Green-CI maintenance |
| Deps / skills update | `npm run auditor:version` / `auditor:dependencies` | No (advisory) | Fast; registry check | Periodic maintenance |
| Dirac refactor engines | `auditor:<tool>` (`discover` -> `inspect` -> `apply worktree`) | No (elective) | Targeted (`dupes`, `magic`, `motion`, `o1`, `types`, `domain`, `hygiene`) | Green-CI proactive cleanup |

---

## 4. Where Mutation Testing Fits (and Where It Does NOT)

V8 line coverage (`npm run test:coverage`) only proves a line *executed*. It does **not** prove tests *fail* when behavior breaks.

### Exact Two Places to Run Mutation Testing

1. **High-risk business-logic diffs** (after unit and canary tests pass, before or alongside `/code-review-loop`): run `npm run auditor:mutation -- base=REF` with `--plan` preview first, then delegate targeted test strengthening to `/fallow-mutation`.
2. **Proactive hardening on green CI (`0/0`)**: run alongside `npm run auditor:config diff`, `npm run auditor:review`, `npm run auditor:dependencies`, and Dirac refactor engines.

### Where It Does NOT Belong

- Never inside `npm run auditor:lint` (inner edit loop).
- Never auto-executed inside `npm run auditor` or `npm run auditor:full`.
- Never conflated with `npm run test:coverage`.

### Runtime Notes

- Use `npm run auditor:mutation` as the canonical command (its wrapper in `package.json` runs with `--disable-warning=PERM0001 --disable-warning=PERM0002 --disable-warning=PERM0006 --permission --allow-fs-read=* --allow-fs-write=* --allow-child-process --allow-addons --allow-worker`, matching `buildMutationFallowConfigPath()` and Vitest `pool: 'threads'`).
- Detailed configuration and consumer setup: [fallow-mutation-guide.md](./fallow-mutation-guide.md).

---

## 5. Companion Sub-Workflows

### `/egm-*` Document & Plan Order

```mermaid
flowchart LR
  B["/egm-brainstorm"] --> D["/egm-draft"] --> R["/egm-review"] --> S["/egm-resolve"]
```

Use `/egm-review-loop` for automated review/resolve cycles on docs and plans, and `/egm-bootstrap` or `/egm-drift-report` for DOX index maintenance.

### Web Modernization (`/modern-web-guidance`, web projects only)

```mermaid
flowchart LR
  Srch["search"] --> Ret["retrieve"] --> Edit["Implement UI"] --> Scan["legacy-scan --json -> /plan"]
```

Run `search` and `retrieve` before editing HTML/CSS/Vue/JS; run `legacy-scan --json` and turn broad findings into a `/plan` before refactoring.

### Environment Sync & Destructive Git Safety

- **Setup / Update sequence**: `npm run auditor:version` -> `npm run auditor:update` -> `setup-windows.ps1` / `setup-linux.sh` -> `npm run auditor`.
- **Git safety**: never run destructive Git commands (`git reset --hard`, `git checkout --`, `git clean`, `git restore`, `git push --force`) without explicit human confirmation.
