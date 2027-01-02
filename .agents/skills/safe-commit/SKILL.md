---
name: safe-commit
description: >-
  MANDATORY safeguard for repository operations. You MUST trigger and follow this
  skill whenever the user asks to commit, push, git commit, push changes, save
  changes, or safe-commit (including variations like "commit seguro", "safe
  commit", "subir cambios", "guardar cambios", "guardar seguro", "commit this",
  "push this"). Standard commits or pushes are STRICTLY FORBIDDEN without running
  this validation pipeline first — doing so would push broken or unvalidated code
  into history, which is irreversible. Do NOT trigger for automatic agent-internal
  saves.
license: MIT
metadata:
  author: Franco Gastón Pellegrini
  organization: FrancoGP Core Architecture
  date: October 2026
---

# Safe Commit Workflow (@francogp/auditor Edition)

> [!CAUTION]
> **PRIMORDIAL & FOUNDATIONAL MANDATE: ABSOLUTE PROHIBITION ON DISABLING OR MODIFYING CONFIGURATION TO BYPASS ERRORS & ABSOLUTE BAN ON DESTRUCTIVE GIT CHECKOUTS**
> You MUST NEVER turn off, disable, relax, revert, or modify auditor configuration (`.auditor/audit.config.ts`, `vite.config.ts`, `.stylelintrc.json`, `.fallowrc.json`, etc.) because a verification suite reported errors or warnings. If a check fails (even with hundreds or thousands of errors), **THEY ARE REAL DEFECTS**.
>
> Executing `git checkout --`, `git restore`, or discarding working tree changes pre-existing before the session is **CATEGORICALLY FORBIDDEN**. Pre-existing uncommitted modifications belong exclusively to the programmer. Furthermore, manual editing of hashes in `skills-lock.json` is strictly prohibited—updating skills MUST be executed deterministically via `npm exec --yes -- skills update -p -y`.
>
> Making changes to configurations or reverting working tree files to produce a "fake pass" is **STRICTLY AND CATEGORICALLY PROHIBITED**. At the same time, **Config-Consultation-First applies ONLY after confirming a defect is objectively impossible to resolve in source code**: solvable code, complexity, duplication, and modularization defects (`fallow-refactoring-targets`, `Split high-impact file`, `long-file`, Oxlint, Stylelint, tests) **MUST be fixed and modularized directly in source code without halting**. If a defect is objectively impossible to resolve in source code without changing `.auditor/audit.config.ts`, **propose that configuration change to the user FIRST** (explaining pros, cons, and trade-offs) and ask for permission; **ONLY IF the user explicitly refuses** may alternatives be proposed (if any exist). If blocked by a genuine external/environment blocker (missing credentials, unreachable service) or an objectively unresolvable defect, **HALT SAFE-COMMIT**, report the exact defect truthfully, and consult the human programmer.

---

> [!IMPORTANT]
> **PROMPT-DRIVEN TRIGGER ONLY**: Activate when the user explicitly requests a commit or push. Do NOT activate for automatic agent-internal saves or background operations.
>
> **SINGLE AUDIT GATE (`npm run auditor`)**: There is no separate differential commit gate. The full `npm run auditor` enforces **0 errors AND 0 new warnings** through the built-in warning ratchet, which compares every warning fingerprint against `.auditor/audit-baseline.json` committed at `ratchet.productionRef` (default `origin/main`). The removed `audit:for-commit` / `auditor-commit` commands MUST NOT be invoked or recreated.

---

## ⚡ Sequential Execution Contract

This workflow is a **strict state machine**, not a loose checklist. Each step produces output that the next step consumes.

| Rule                                                                                                                  | What it means                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One command per turn**                                                                                              | Issue one tool call, read its output, then decide the next step. Never batch.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **Read before continuing**                                                                                            | "I ran it" ≠ "I verified the result." Read every output before proceeding.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| **No optional phases**                                                                                                | Phases 0–4 are mandatory. Skipping phases is STRICTLY FORBIDDEN.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Config Ratchet & Setup Pre-Flight Integrity Gate (`auditor:setup`)**                                                | BEFORE initiating Phase 0 (prior to creating `task.md` or running version bumps), the agent MUST execute `npm run auditor:setup` (or `npm run auditor phase=setup`). All setup phase suites run to validate the online configuration ratchet against `ratchet.productionRef` (default `origin/main`) and verify that 100% of satellite configurations (.fallowrc.json, .stylelintrc.json, vite.config.ts, tsconfig.json, .htmlvalidate.json, .markdownlint.json) are synchronized with zero undeclared exemptions or relaxations. If ANY rule relaxation, satellite desynchronization, or unauthorized configuration tampering is detected without verified Antigravity user authorization (`RELAX-<8hex>`), **SAFE-COMMIT MUST NOT START**. The process halts immediately in pre-flight.                                                                                                                                                                                                     |
| **Update `task.md` continuously**                                                                                     | Update `<appDataDir>/brain/<conversation-id>/task.md` after each step.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| **Unbroken Repair Loop**                                                                                              | You MUST NEVER exit Phase 2 until both Phase 2 validation gates (Gates 2.1 and 2.2) exit cleanly with code 0 on the final code.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| **Autonomous Exhaustive Repair & Modularization Mandate (Zero Premature Halts)**                                      | Phase 2 MUST resolve **100% of solvable source-code errors** autonomously—including extracting helpers, reducing cognitive/cyclomatic complexity, deduplicating clones, and splitting/modularizing large or high-impact files (`fallow-refactoring-targets`, `Split high-impact file`, `long-file`), even across dozens of findings or files outside the initial feature diff—verifying behavioral parity with `test:coverage`, `build`, and `test:e2e`. **STRICTLY PROHIBITED excuses to halt**: "large/structural refactor", "many errors (20+/100+)", "risk of regressions", "high-impact file", or "outside the original diff". **ONLY valid reasons to HALT Phase 2**: (1) a defect is **objectively impossible to resolve in source code** without changing `.auditor/audit.config.ts` (e.g., an intentional public API export requiring `fallow.ignoreExports`, or a verified upstream tool false positive), or (2) a real external/environment blocker (missing credentials, unreachable service). |
| **Zero Gatekeeper Tampering & Proactive Evolution**                                                                   | Agents MUST NEVER unilaterally weaken, alter, relax, or reinterpret the verification rules, thresholds, ratchet logic (`auditRatchet.ts`), `audit_bundle.ts`, or any quality gatekeeper to make checks pass. Hand-editing `.auditor/audit-baseline.json` to add fingerprints, re-running `--init-baseline`, or disabling `ratchet.enabled` to absorb new warnings is gross misconduct. All errors and NEW warnings must be resolved at the code source.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| **Categorical Prohibition on Modifying or Turning Off Audit Configurations (`audit.config.ts`, Linters, Subsystems)** | During `/safe-commit`, agents are STRICTLY AND CATEGORICALLY FORBIDDEN from disabling, turning off, reverting, or tampering with `.auditor/audit.config.ts` (such as setting `domain.enabled: false`, `bundle.enabled: false`, `enforceTargets: false`, neutering thresholds, or adding ad-hoc whitelist entries), Vite+ configurations, Stylelint configurations, or Fallow configurations to make gates pass or silence findings. If an audit gate reveals errors or warnings (even hundreds or thousands), THEY ARE REAL DEFECTS. The agent MUST NOT touch configuration to fake a clean pass. Only if a defect is objectively impossible to resolve in source code or via canonical auto-fix (`npm run auditor:fix`) may the agent STOP the safe-commit, halt Phase 2, report the exact defect to the user, and ask how they wish to proceed. Silencing rules or flipping config toggles during safe-commit is considered a critical architectural violation and gross misconduct. |
| **Dynamic Modules & Domain Exports Analysis**                                                                         | When resolving unused exports (Fallow), NEVER blindly strip `export` without analyzing whether the symbol is needed by dynamically loaded modules, test suites, or public contracts. If an export is a legitimate public contract, consult the human programmer to declare it in `.auditor/audit.config.ts` under `fallow.ignoreExports` and synchronize `.fallowrc.json` via `npm run auditor:fix` (NEVER manually edit `.fallowrc.json`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Strict Single Build Mandate**                                                                                       | `npm run build` MUST run exactly once per safe-commit cycle (in Gate 2.2). Because the version bump decision occurs in Phase 1 (Step 1.4), the build in Gate 2.2 already compiles the freshly stamped version. Re-running `build` in Phase 4 is strictly eliminated.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Mandatory User Consultation for SemVer Bump Gate & Ban on Unilateral Bump Selection**                               | AI agents are STRICTLY AND CATEGORICALLY PROHIBITED from unilaterally deciding or selecting a SemVer bump (`major`, `minor`, `patch`, `build`) during safe-commit when the user requested a commit without specifying the bump type (e.g. "hace commit", "safe-commit"). If the user's initial prompt explicitly specifies the bump type (e.g. "hace commit como fix", "commit patch", "commit como minor", "commit major", "commit build"), the agent applies that type directly (`fix` maps canonically to `patch`). If unspecified or ambiguous (e.g. "refactor", "docs", "chore"), the agent MUST display the candidate version analysis table in visible chat and invoke `ask_question` in Step 1.4, pausing execution until the user chooses. Autonomous version bumping in unspecified commits is considered a critical operational violation.                                                                                                                                         |
| **Mandatory Atomic Tag Mandate (Primary Branch Only)**                                                                | Because Git `refs/tags/*` is repository-global, annotated release tags (`v<base_version>`) may ONLY be created on the repository's primary branch (resolved dynamically from `config.ratchet.productionRef` with `origin/` stripped, or `git symbolic-ref --short refs/remotes/origin/HEAD`). On any non-primary/personal/feature branch (or detached `HEAD`), NEVER create release tags, NEVER perform `major`/`minor`/`patch` release bumps (use `build`-only versioning), and NEVER pass `--follow-tags` or `--tags` when pushing. When on the primary branch and a release bump is approved in Step 1.4, creating the git commit without simultaneously creating the annotated Git tag (annotated with the FULL synthesized commit message / release notes via `; if ($LASTEXITCODE -eq 0) { ... }` in Windows PowerShell or `&&` in Bash) is STRICTLY FORBIDDEN.                                                                                                                         |
| **Mandatory 3-Pillar Documentation Audit & Anti-Bypass Mandate**                                                      | Agents are CATEGORICALLY PROHIBITED from skipping Phase 3, self-declaring "zero updates exist", or bypassing `learn-with-docs` whenever source code (`src/**`), package scripts (`package.json`), or configurations have changed. In such cases, generating `learning_proposal.md` with `RequestFeedback: true` and obtaining explicit user approval at the 🛑 HARD STOP is strictly mandatory before advancing to Phase 4.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| **Strict Template Adherence Mandate**                                                                                 | `task.md` MUST match `task-template.md` 100% byte-for-byte in structure, exact headings (`# Safe Commit Task Ledger`, `## Task Progress Checklist`, `## Step Records & Execution Metrics`), and checklist hierarchy. Any pre-existing `task.md` from previous planning or features MUST be completely overwritten (`Overwrite: true`). Inventing ad-hoc checklist names (e.g. `Safe-Commit Pipeline Progress`), placing commit drafts before the checklist, reordering sections, altering step wording, or omitting the execution metrics is STRICTLY FORBIDDEN.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| **Dynamic Configuration-Driven Language Resolution (Zero Hardcoding)**                                                | The agent MUST inspect `.auditor/audit.config.ts`: `config.documentation.chatLanguage` dynamically governs interactive chat messages, step notifications, user review dialogs (`ask_question` in Step 1.4, regular text review in Step 3.4), the completion template, AND the narrative explanations in brain artifacts (`learning_proposal.md`, `walkthrough.md`); `config.documentation.language` dynamically governs repository files, code, comments, documentation, markdown files, commit messages, `scratch/release_notes.txt`, and git tags, as well as code contracts and diffs embedded within artifacts. Zero hardcoded languages.                                                                                                                                                                                                                                                                                                                                                 |

> [!CAUTION]
> The most common failure modes are batching commands, assuming a fix worked without re-running the gate, skipping output verification, or **modifying auditor scripts to suppress warnings instead of fixing source code**. The cost is committing unverified or degraded code into **permanent, irreversible** git history.

---

## Workflow Overview

```mermaid
graph TD
    PRE["Gate 0.0\nPre-Flight Setup & Ratchet\nnpm run auditor:setup"] -->|"Ratchet Relaxation / Setup Error 🛑"| STOP_PRE{"🛑 HALT SAFE-COMMIT\nUnauthorized config relaxation or satellite desync"}
    PRE -->|"Passed (Exit 0) ✅"| A0["Phase 0\nCreate task.md"]
    A0 --> A1["Phase 1\nTest Gaps + Safety Backup\n+ Version Bump Decision"]
    A1 --> LOOP

    subgraph LOOP ["🔁 Phase 2 — Active Repair Loop (Workspace)"]
        direction TB
        T["2.1 Tests & Coverage\n(npm run test:coverage / test / Skip)"] -->|"Pass or Coverage Skip"| B["2.2 The Master Build Gate\nnpm run build\n(auditor:full [incl. fallow, md, lint] + compile + post-build)"]
        B -->|"Pass"| E["2.3 E2E Tests\n(npm run test:e2e / Skip if absent)"]

        T -->|"Tests Fail / Low Coverage"| REPAIR["🛠️ Repair:\n1. npm run auditor:fix\n2. Code & test edits"]
        B -->|"Exit Code != 0 / Error"| REPAIR
        E -->|"E2E Fail"| REPAIR
        REPAIR -->|"src/ or tests/ changed"| T
        REPAIR -->|"Only docs/styles/config changed"| B
        REPAIR -->|"Only e2e/ changed"| E
    end

    E -->|"Exit 0 or Skip ✅"| EXIT_GATE["✅ Loop Exit"]
    EXIT_GATE --> A3["Phase 3\nDocumentation Alignment\n+ Lessons (learn-with-docs)"]
    A3 -->|"Updates / Lessons Identified"| STOP1{"🛑 USER APPROVES\nlearning_proposal.md?"}
    STOP1 -->|Approved| A4["Phase 4\nSingle Atomic Certified Commit\n+ Conditional auditor:md\n+ Atomic Tag (No Auto-Push)"]
    A3 -->|"Zero Lessons & Zero Updates (Skip Stop)"| A4

    style PRE fill:#e94560,stroke:#fff,stroke-width:2px,color:#fff
    style STOP_PRE fill:#533483,stroke:#fff,stroke-width:2px,color:#fff
    style LOOP fill:#1a1a2e,stroke:#e94560,stroke-width:2px,color:#fff
    style T fill:#1f4068,stroke:#00b4d8,stroke-width:2px,color:#fff
    style B fill:#e94560,stroke:#fff,stroke-width:2px,color:#fff
    style EXIT_GATE fill:#0f3460,stroke:#00b4d8,stroke-width:2px,color:#fff
    style STOP1 fill:#533483,stroke:#fff,stroke-width:2px,color:#fff
```

---

## Phase 0: Pre-Flight Configuration Ratchet & Setup Gate & Artifact Initialization

> [!CAUTION]
> **GATE 0.0 PRE-FLIGHT SETUP & RATCHET BLOCKING**: Before creating `task.md`, before running any script, and before touching anything, the agent MUST run all setup suites (`npm run auditor:setup` or `npm run auditor phase=setup`). If any unauthorized rule relaxation, config tampering, or satellite configuration desynchronization (undeclared entries, diverged configs in `.fallowrc.json`, `.stylelintrc.json`, etc.) exists, safe-commit MUST NOT START.

**Step 0.0** — Pre-Flight Configuration Ratchet & Setup Gate (Blocking Pre-Condition)

1. Execute the canonical setup phase evaluating the online configuration ratchet and satellite configuration alignment:

   ```bash
   npm run auditor:setup
   # or: npm run auditor phase=setup
   ```

2. **Evaluation & Immediate Blocking Mandate**:
   - **Passed (Exit 0 ✅)**: The setup phase validated the online configuration ratchet against `ratchet.productionRef` (default `origin/main`), confirmed zero rule relaxations, verified satellite config synchronization (.fallowrc.json, .stylelintrc.json, vite.config.ts, tsconfig.json, .htmlvalidate.json, .markdownlint.json), verified `.gitignore`, and validated all setup constraints. Proceed immediately to Step 0.1.
   - **🛑 FORBIDDEN & IMMEDIATE PRE-FLIGHT HALT**: If `auditor:setup` fails with `audit-config-ratchet-relaxation`, `fallow-undeclared-config-entry`, `stylelint-undeclared-config-entry`, `tsconfig-undeclared-config-entry`, `vite-plus-undeclared-config-entry`, `html-validate-undeclared-config-entry`, `markdownlint-undeclared-config-entry`, or any setup error in `phase: 'setup'`:
     - **DO NOT PROCEED TO STEP 0.1**.
     - **DO NOT CREATE `task.md`**.
     - **DO NOT RUN TESTS, BUILDS, OR VERSION BUMPS**.
     - A rule was weakened or a satellite configuration was desynchronized from the Single Source of Truth (`.auditor/audit.config.ts`) without authorization.
     - Halt immediately. Display the Red Boxen Alert with the detected error, the specific path or file, and any required authorization code (`RELAX-<8hex>`).
     - Instruct the user that they must explicitly approve the relaxation code or resolve the desynchronization before safe-commit can begin.

**Step 0.1** — Initialize `task.md` (Strict Overwrite)

Call `write_to_file` to create or completely overwrite (`Overwrite: true`) `<appDataDir>/brain/<conversation-id>/task.md` using the exact structure and headings from [task-template.md](./references/task-template.md). Agents MUST view `references/task-template.md` and replicate it verbatim without inventing custom headings, moving sections above the checklist, altering step wording, or omitting the `## Step Records & Execution Metrics` section. All phase items start as `[ ]`.

**Step 0.2** — Note scratch directory

The temporary working directory is `<appDataDir>/brain/<conversation-id>/scratch/`.

**✓ Completion gate**: Mark Phase 0 `[x]` in `task.md` and include a snippet in your response. Proceed to Phase 1.

---

## Phase 1: Test Gap Analysis & Zero-Commit Safety Backup

This phase audits test coverage for modified logic and captures a zero-commit safety backup in the workspace. If subsequent audit auto-fixes or repairs corrupt logic, the patch file in `scratch/backups/` allows instantaneous recovery without polluting git history with premature, unverified commits.

**Step 1.1** — Inspect changes (`git status` & `git diff`)

- Run `git status` to identify 100% of modified, untracked, and deleted files across the entire repository.
- Pay special attention to `.auditor/audit-baseline.json`: if warnings were resolved during the task, `npm run auditor` auto-shrinks this file. It is a versioned framework artifact and MUST be staged and committed alongside your code changes.
- Record the full list under `### Workspace Safety Backup` in `task.md`.

**Step 1.2** — Test Gap Analysis

- Verify if any non-trivial logic was modified in `src/` without corresponding unit tests.
- If gaps exist, write the unit tests immediately in `tests/` before moving forward.

**Step 1.3** — Create Code-Only Safety Patch

- Create a UTF-8 code-only backup patch before auto-fixes or version bumps run (do NOT run `npm run auditor:fallow` separately here, as Gate 2.2 `npm run build` already executes `validate_fallow`):

  ```bash
  # Windows PowerShell:
  New-Item -ItemType Directory -Force -Path scratch/backups | Out-Null ; git diff HEAD --output=scratch/backups/pre_audit_backup.patch -- "*.ts" "*.vue" "*.js" "*.scss" "*.css" "*.sql" ":!*.json"

  # Linux / macOS / Bash:
  mkdir -p scratch/backups && git diff HEAD --output=scratch/backups/pre_audit_backup.patch -- '*.ts' '*.vue' '*.js' '*.scss' '*.css' '*.sql' ':!*.json'
  ```

**Step 1.4** — Version Bump Analysis & User Decision (`ask_question`)

- **Primary Branch Check (Non-Primary Branch = `build` Only)**: Before evaluating or executing any version bump, compare `git branch --show-current` against the primary branch resolved from `config.ratchet.productionRef` (strip `origin/`) or `git symbolic-ref --short refs/remotes/origin/HEAD`. If on a non-primary branch or detached `HEAD`, ONLY `build` bump (or keeping current version intact) is permitted — never bump `major`/`minor`/`patch` and never create release tags on non-primary branches.
- **Clean Base Version Invariant**: Prior to executing `version:analyze`, the agent MUST verify via `git show HEAD:package.json` that `package.json` and `src/core/version.ts` do not contain uncommitted, unapproved version alterations from aborted turns in the current session. The base SemVer version evaluated MUST strictly reflect `HEAD`. NEVER invoke `git checkout` or `git restore` (blocked by safety hooks), and NEVER revert pre-existing user changes; if an aborted version stamp from the current session exists, restore only the `version` string using standard file editing tools.
- **User Intent & Explicit vs Unspecified Bump Evaluation**:
  - **Branch A — Explicit Bump Type in User Prompt**:
    If the user explicitly specified the canonical bump type in their initial prompt (e.g. `"hace commit como fix"`, `"commit patch"`, `"commit como minor"`, `"commit major"`, `"commit build"`):
    1. Map the request to canonical types: `fix` maps canonically to `patch`. Valid canonical types are strictly: `major`, `minor`, `patch`, `build`.
    2. The agent is permitted to proceed directly to execute `npm run version:bump -- <approved_type>` without interrupting with `ask_question`.
    3. Proceed directly to Step 1.5.
  - **Branch B — Unspecified or Ambiguous Bump Type (Mandatory Interactive Consultation)**:
    If the user's prompt did NOT specify a canonical bump type (e.g. `"hace commit"`, `"commit"`, `"safe-commit"`, `"guardar cambios"`) or used non-SemVer descriptive words (e.g. `"refactor"`, `"docs"`, `"chore"`, `"update"`):
    1. **Strict Prohibition on Unilateral Bump Selection**: The agent is CATEGORICALLY FORBIDDEN from deciding the bump type autonomously or executing `version:bump` before obtaining the user's explicit response to `ask_question`.
    2. Execute `npm run version:analyze -- json` (or `auditor-version analyze json`) in the background to evaluate Git diff metrics, affected subsystems, and candidate version stamps.
       - **PowerShell & NPM Flag Interoperability Mandate**: Always pass the bare positional argument `json` rather than double-dashed flags like `-- --json`. In Windows PowerShell, passing `-- --json` or `-- --help` causes `npm` to intercept the flag as an unrecognized npm option and emit the generic `Run "npm help run"` manual without executing the tool. The Citty harness automatically normalizes bare positional mode arguments (`json`, `human`, `help`) into structured options.
    3. **Mandatory Analysis Presentation in Chat Before Prompting**:
       Before calling `ask_question`, the agent MUST display the complete Version Analysis breakdown table directly in the visible chat message (detected Git diff metrics, affected subsystems, candidate version options with their freshly updated build identifiers and timestamps `-build.YYYYMMDD-HHmmss`, and SemVer rationale), along with a clickable link to `task.md`. Calling `ask_question` blindly without displaying the version candidates table in chat is STRICTLY FORBIDDEN, as the modal blocks the UI and conceals the analysis.
    4. **Solicit explicit user review via `ask_question` (Mandatory Halt)**:
       - **MANDATORY UPDATED BUILD & TIMESTAMP ACROSS ALL 3 SEMVER OPTIONS**:
         The build identifier and timestamp (`-build.YYYYMMDD-HHmmss`) **MUST ALWAYS BE FRESHLY UPDATED AND EXPLICITLY INCLUDED IN ALL 3 VERSION OPTIONS (MAJOR, MINOR, BUGFIX/PATCH)** as well as in the build-only option.
         - **Foundational Rationale**: The build and timestamp ALWAYS change on every build/commit (`generateBuildId()`), whereas the base SemVer version (major, minor, bugfix) may change or not depending on the commit scope.
         - **Strict Prohibition on Naked Versions**: Presenting bare base versions without the updated build timestamp (e.g. `(1.0.0)`, `(0.7.0)`, `(0.6.3)`) or preserving stale build timestamps across options is STRICTLY AND CATEGORICALLY PROHIBITED.
         - The agent MUST retrieve the freshly computed candidate strings from the `npm run version:analyze -- json` output (`candidates.major`, `candidates.minor`, `candidates.patch`, `candidates.build`).
       - **Canonical Options Structure for `ask_question` (translate labels dynamically into `config.documentation.chatLanguage`)**:
         1. `(Recommended) Apply SemVer bump: <RECOMMENDED> (<candidates.recommended>) - <analyze rationale>`
         2. `Apply SemVer bump: <OTHER_OPTION_1> (<candidates.other_1>) - <scope summary>`
         3. `Apply SemVer bump: <OTHER_OPTION_2> (<candidates.other_2>) - <scope summary>`
         4. `Update build and timestamp only: BUILD (<candidates.build>) - Keep base version <baseVersion> unchanged and stamp a fresh build and timestamp`
         5. `Keep current version intact (<currentVersion>) without updating build or base version (intermediate feature branches only)`
       - **🛑 MANDATORY STOP**: Categorical prohibition on autonomously assuming the recommendation. The agent MUST pause and wait for user interaction.
    5. If the user approves a bump, execute immediately with clean positional syntax:

       ```bash
       npm run version:bump -- <approved_type>
       # Canonical Examples:
       # npm run version:bump -- patch
       # npm run version:bump -- minor
       # npm run version:bump -- major
       # npm run version:bump -- build
       ```

       _(This ensures that `package.json` has the definitive release version BEFORE Phase 2 runs, allowing Gate 2.2 (`npm run build`) to compile the final stamped version in a single pass without needing a redundant second build! `version:bump` does NOT run a build in Step 1.4.)_

**Step 1.5** — Pre-Draft Commit Message

- Pre-draft the commit message in `task.md` following [commit-standards.md](./references/commit-standards.md).

**✓ Completion gate**: Mark Phase 1 `[x]` in `task.md`. Proceed to Phase 2.

---

## Phase 2: Active Verification & Repair Loop 🔁

You must execute the sequential gates without redundant sub-commands. (`validate_fallow`, `validate_similar_code`, `auditor:md`, `oxfmt`, and `oxlint` all run inside `npm run build` via `auditor:full`; do NOT run them separately before or after `npm run build`.)

### 2.1 Dynamic Test Suite & Coverage Gate (`npm run test:coverage` / `npm test` / Skip)

- **Dynamic Configuration Check**: Consult `.auditor/audit.config.ts` (`config.testCoverage`):
  - **Coverage Active (`testCoverage.enabled !== false && testCoverage.enforceInAudit !== false`)**:
    Run `npm run test:coverage` (or `vp test run --coverage`) **once** (never run `npm test` beforehand — E2E suites declared as `test:e2e` run in Gate 2.3 after `dist/` is built). 100% of automated unit and integration suites must pass AND emit a freshly updated `scratch/coverage/coverage-final.json` (or configured `testCoverage.path`) artifact for the upstream auditor.
  - **Coverage Inactive / Disabled (`testCoverage.enabled === false || testCoverage.enforceInAudit === false`)**:
    The coverage reporting requirement is dynamically marked as **`[SKIPPED]`**. Run `npm run test` (or `npm test`) to verify that 100% of test suites pass without coverage instrumentation overhead.
  - **No Tests Declared / Deactivated**:
    If the project does not declare automated test scripts in `package.json` or tests are explicitly disabled in configuration, Gate 2.1 is marked as **`[SKIPPED]`** and execution advances immediately to Gate 2.2.

### 2.2 The Master Build & Audit Gate (`npm run build`)

- Run `npm run build` **once**.
- **Strict Single Build & Atomic Verification**: Because `validate_package_scripts` mandates that `"build"` chains `"npm run auditor:full && <compile> && npm run auditor:post-build"`:
  1. **Pre-build Exhaustive Source Audit & Ratchet (`auditor:full` / `speed=full` `🐘`)**: Runs all suites including `validate_test_coverage` (reading Gate 2.1 coverage), `validate_fallow` (health, dead code, complexity, refactor targets, boundaries), `validate_similar_code`, `oxlint`, `oxfmt`, and all `auditor:md` suites, enforcing 0 errors and 0 new warnings vs `ratchet.productionRef`.
  2. **Production Compilation**: TypeScript / bundler compiles the stamped code into `dist/` with strict exit code 0.
  3. **Post-build Artifact Audit (`auditor:post-build` / `phase=post-build`)**: Evaluates chunk budgets, entrypoint types, and distribution hygiene in `dist/`.
- Strict exit code 0. Zero bypasses. (Only run `npm run auditor:fallow` as a diagnostic drill-down if `validate_fallow` fails during `build`.)

### 2.3 End-to-End Test Gate (if `scripts["test:e2e"]` is declared)

- **Dynamic Script Check**: Inspect `package.json` (`scripts["test:e2e"]`):
  - **If `scripts["test:e2e"]` is declared** (and was not already executed by Gate 2.1): run the declared `test:e2e` npm script **after Gate 2.2 (`npm run build`)** so Playwright / E2E tests verify the freshly built production bundle in `dist/`. 100% of E2E tests must pass with exit code 0.
  - **If `scripts["test:e2e"]` is not declared**: mark Gate 2.3 as **`[SKIPPED]`** and advance immediately to Phase 3.

### Repair Protocol (on ANY Gate Failure)

1. **Inspect & Auto-Repair**: Use `npm run auditor:next` / `npm run auditor:findings` on `scratch/audits/latest_audit.json`, then run `npm run auditor:fix` for auto-fixable issues.
2. **Manual Repair & Targeted Re-check**: Fix 100% of remaining solvable defects directly in source code—including full modularization and splitting high-impact files (`fallow-refactoring-targets`, `Split high-impact file`, `long-file`) whenever required—never halting to ask permission on solvable code defects. Verify each repaired suite (`npm run auditor task=<id>`) before re-running the heavy gate. Halt ONLY if a defect is objectively impossible to resolve in source code without changing configuration or due to an external/environment blocker.
3. **Zero-Redundancy Loop Restart**:
   - If the repair modified `src/` or `tests/`, restart from **Gate 2.1** (`test:coverage` -> `build` -> `test:e2e` if present).
   - If the repair ONLY touched docs, styles, or configs (and Gate 2.1 already passed on the current `src/`/`tests/`), resume directly at **Gate 2.2** (`npm run build` -> `test:e2e` if present).
   - If the repair ONLY touched `e2e/` specs, re-run **Gate 2.3** (the project's `test:e2e` script).

**✓ Completion gate**: Gates 2.1, 2.2, and 2.3 (or `[SKIPPED]` when `test:e2e` is absent) passed consecutively on the final code. Mark Phase 2 `[x]` in `task.md`. Proceed to Phase 3.

---

## Phase 3: Documentation Alignment, Lessons Extraction & User Approval Gate (🛑 HARD STOP)

**Step 3.1** — Workspace Scratch Cleanup

- Remove transient debug files, leaving only `scratch/backups/`. Ensure cleanup runs before writing final artifacts.

**Step 3.2** — Create Informative Walkthrough

- Document changes and verification evidence in `<appDataDir>/brain/<conversation-id>/walkthrough.md`.
- Save `walkthrough.md` using `write_to_file` with `ArtifactMetadata` (`UserFacing: true`, `RequestFeedback: false`, and a detailed `Summary`).
- `walkthrough.md` is an informative verification record of past actions and MUST NOT request execution feedback (`RequestFeedback: false`).

**Step 3.3** — Documentation Alignment, Lessons Extraction & Conditional Approval Gate (`learn-with-docs`)

- Activate [learn-with-docs](../learn-with-docs/SKILL.md) to govern documentation synchronization, lessons extraction, and DOX placement.
- **Mandatory 3-Pillar Documentation, Skills & DOX Alignment Sweep**:
  Analyze the full scope of changes, newly introduced features, interfaces, architectural decisions, or user corrections made during the session, and thoroughly inspect all documentation surfaces across the repository:
  1. **Host Program & Repository Documentation (`README.md`, `docs/**`, architecture guides, manuals)**:
     Thoroughly inspect the documentation of the program/application where the auditor is installed and running:
     - Root and nested `README.md` files (usage instructions, script tables, setup prerequisites, architectural overview).
     - Dedicated project documentation folders (`docs/**`, `manual/**`, `guides/**`, `specs/**`).
     - Actively search for and resolve:
       - **Outdated / Legacy Documentation**: Eradicate obsolete instructions, deprecated commands, removed flags/options, or legacy code signatures that no longer reflect the codebase.
       - **Contradictions with New Code**: Correct any statement, workflow, or architectural description that contradicts the newly implemented behavior or contracts.
       - **Missing New Content**: Document newly added commands, configurations, parameters, architectural standards, or public features introduced in the session so program documentation stays 100% synchronized with reality.
  2. **Hierarchical DOX Indices (`AGENTS.md`)**:
     Inspect the relevant `AGENTS.md` boundaries across the project tree:
     - Update local contracts, directory summaries, and documentation tables.
     - Eliminate obsolete statements, legacy patterns, or rules contradicting the new code.
     - Document new architectural invariants and module responsibilities.
  3. **Agent Skills & Bundled Resources (`.agents/skills/**`)**:
     Inspect affected agent skills and their internal assets:
     - Skill instructions (`SKILL.md`)
     - Internal references, tutorials, and guides (`references/**`)
     - Code examples and sample implementations (`examples/**`)
     - Bundled templates or asset files (`templates/**`, `assets/**`)
       Ensure skill guidance reflects newly introduced patterns, removes deprecated legacy syntax, resolves contradictions, and incorporates missing new content so agents always consult up-to-date guidance.
- **Differentiating Scope**:
  - **MANDATORY**: Synchronizing host program documentation (`README.md`, `docs/**`), DOX indices, and affected skills directly related to or impacted by the session's changes.
  - **STRICTLY PROHIBITED**: Unrelated repository-wide sweeps (fixing random typos in unrelated files or auditing unimpacted modules).
- **Mandatory 3-Pillar Documentation Audit Gate & Anti-Bypass Mandate**:
  - **Categorical Prohibition on Declaring "Zero Lessons" When Code/Configs Changed**:
    AI agents and developers are **STRICTLY AND CATEGORICALLY PROHIBITED** from declaring "zero updates exist", skipping Phase 3, or advancing to Phase 4 whenever the session modified, added, or deleted:
    1. Functional code, suites, or analyzers (`src/**`)
    2. Package scripts or CLI entrypoints (`package.json`, `src/cli/**`, `scripts/**`)
    3. Configuration SSoT, defaults, schemas, or AST projections (`.auditor/audit.config.ts`, `auditConfigDefaults.ts`, `vite.plugins.ts`, etc.)
    4. Architectural policies, user directives, or bug resolutions.
  - **Mandatory Generation of `learning_proposal.md`**:
    Whenever ANY non-documentation file was changed and the corresponding documentation updates are not ALREADY applied and staged on disk across all 3 pillars (`README.md`, target `AGENTS.md`, and affected skills), `learn-with-docs` **MUST ALWAYS** generate `<appDataDir>/brain/<conversation-id>/learning_proposal.md` detailing:
    1. The primary architectural contract to persist in the target `AGENTS.md` (e.g. user directives, invariants, bug root causes).
    2. Missing command/script documentation or option tables to add to `README.md`.
    3. Updates or harmonizations for affected skills (`.agents/skills/**`).
  - **MANDATORY 🛑 HARD STOP**:
    - **CRITICAL SEQUENCING RULE**: `learning_proposal.md` MUST be the **FINAL tool call** executed in the turn so the native feedback card remains active in the UI.
    - Present direct clickable Markdown links (`👉 [learning_proposal.md](file://...)` and `[walkthrough.md](file://...)`) and **STOP EXECUTION IMMEDIATELY** to wait for user confirmation.
    - Advancing to Phase 4 without user approval on `learning_proposal.md` when functional changes were made is strictly forbidden.
  - **Strictly Limited Exception (When Phase 3 May Advance Without a Proposal)**:
    Phase 3 may ONLY advance directly to Phase 4 without generating `learning_proposal.md` IF AND ONLY IF:
    1. The git diff consists **exclusively** of non-functional markdown/documentation fixes (`git status` shows only `*.md` files), OR
    2. The 3 documentation surfaces (`README.md`, `AGENTS.md`, and relevant skills) have **ALREADY** been modified and verified on disk in the current `git status` diff alongside the code changes, AND zero unpersisted user directives or lessons remain.
       If functional code changed and documentation was not updated on disk, claiming "zero updates exist" is considered a critical architectural violation and gross misconduct.

**✓ Completion gate**: `learning_proposal.md` was generated, presented, and explicitly approved by the user; or all 3 documentation surfaces are already fully updated on disk in the git diff. Proceed to Phase 4.

---

## Phase 4: Single Atomic Certified Commit & Release

Once the user approves:

- **Step 4.1**: Apply approved lessons and modernizations across targeted `AGENTS.md` files and affected documentation.
- **Step 4.2**: Run pre-commit sanity checks:
  1. Documentation hygiene: **only if Step 4.1 modified any `.md` files**, run `npm run auditor:md` (otherwise skip, as Gate 2.2 `npm run build` -> `auditor:full` already verified 100% of Markdown suites).
  2. Staged secret leak check: `git diff --cached -i -G'password|secret|api_key|token' --name-only` (prints exclusively matching file names without leaking raw secrets or tokens into terminal logs or agent histories; if any file name is printed, inspect and unstage/clean before committing).
  3. **Self-provider `dist/` version parity check (`@francogp/auditor` only)**: run `node src/cli/check_dist_version.ts` (read-only, `<10 ms`, no AST). If it exits with code `1`, **DO NOT execute `git commit` or `git tag`** until `npm run build` has been run to synchronize `dist/`. (On consumer repositories it exits `0` immediately.)
- **Step 4.3**: Synthesize the final commit message following [commit-standards.md](./references/commit-standards.md).
- **Step 4.4**: **Single Atomic Commit & Tag**:
  - Prefer **One command per turn** across verification and release steps; when atomic chaining is explicitly required on Windows PowerShell, guard every step with `; if ($LASTEXITCODE -eq 0) { ... }`.
  - If **on the primary branch** AND version was bumped (`major`, `minor`, or `patch`) in Step 1.4, write the synthesized message to a temporary file (`scratch/release_notes.txt`) and run the atomic chained command:

    ```bash
    # Windows PowerShell (short-circuit explicitly with $LASTEXITCODE; never use unconditional ';' or '&&'):
    git add . ; if ($LASTEXITCODE -eq 0) { git commit -F scratch/release_notes.txt } ; if ($LASTEXITCODE -eq 0) { git tag -a v<base_version> -F scratch/release_notes.txt }

    # Linux / macOS / Bash:
    git add . && git commit -F scratch/release_notes.txt && git tag -a v<base_version> -F scratch/release_notes.txt
    ```

    _(The tag annotation MUST contain 100% of the synthesized commit message and subsystem breakdown, ensuring GitHub Tags and Releases display the technical details rather than a blank "Release v...". The tag name MUST be strictly `v<base_version>` e.g. `v1.2.0`)._

  - If **on a non-primary branch / detached `HEAD`**, OR if no release bump occurred (`build`-only or unchanged):

    ```bash
    # Windows PowerShell:
    git add . ; if ($LASTEXITCODE -eq 0) { git commit -F scratch/release_notes.txt }

    # Linux / macOS / Bash:
    git add . && git commit -F scratch/release_notes.txt
    ```

    _(Record `Tag Created: None - Non-primary branch (build-only)` in the completion summary. Never run `git tag` or push `--tags`/`--follow-tags` outside the primary branch.)_

- **Step 4.5**: **Autonomous Git Push Prohibition & User Handoff**:
  - **AI AGENTS MUST NEVER EXECUTE `git push` AUTONOMOUSLY**: Publishing commits and tags to remote repositories (`origin`) is an external, irreversible operation. Once the atomic commit and tag are created locally, Phase 4 execution stops.
  - Do NOT run `git push` unless the user explicitly gave an unambiguous command in their prompt (e.g. "hace push", "push changes to remote").
  - Conclude the workflow by rendering the **Mandatory Safe-Commit Completion Template** in the chat response, providing the user with the exact command to push when they are ready.
- **Step 4.6**: Mark Phase 4 `[x]` in `task.md` and render the final completion response.

---

## Mandatory Safe-Commit Completion Template

Every completed safe-commit run MUST finish with the standardized Markdown report structure below, dynamically translated and rendered in the language resolved from `config.documentation.chatLanguage` (never hardcoding a fixed chat language):

````markdown
# ✅ SAFE-COMMIT SUCCESSFULLY COMPLETED

### Operation Summary

- **Commit Hash**: `<commit-hash>`
- **Tag Created**: `v<version>` (or `None - Version maintained`)
- **Message**: `<commit-title>`
- **Modified Files**: `<count>` files

### Quality Gates Verified (4/4)

| Gate | Description                                                                          |       Status       |
| :--- | :----------------------------------------------------------------------------------- | :----------------: |
| 0.0  | `npm run auditor:setup` (Pre-Flight Setup, Config Ratchet & Satellites)              | ✅ Passed (Exit 0) |
| 2.1  | `npm run test:coverage` (Automated Unit/Integration Tests & Dynamic Coverage)        |  ✅ Passed / Skip  |
| 2.2  | `npm run build` (Master Build: `auditor:full` [incl. Fallow] + Compile + Post-Build) | ✅ Passed (Exit 0) |
| 2.3  | `npm run test:e2e` (E2E Tests against freshly built `dist/`, if declared)            |  ✅ Passed / Skip  |

### Remote Publishing (Git Push)

> ⚠️ **Security Control**: Repository governance strictly bars automated push to remote branches without prior explicit instructions.

To publish commits and tags to the remote repository, execute manually:

```bash
# On primary branch (with release tag):
git push origin <branch> --follow-tags

# On non-primary branch (NO release tags):
git push origin <branch>
```

_Or explicitly instruct me to push if you want me to execute it for you._
````
