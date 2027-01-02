# Standard Operating Protocol for Projects

Cross-repository standard reusable across development repositories (reference implementation: `PROTOCOLO.md`).

> [!NOTE]
> Sections **1, 2, and 5** apply to any Git repository. Sections **3 and 7** (web frontend) and **4 / 6** (`@francogp/auditor`) are **optional depending on the project stack**.
> If a repo uses `@francogp/auditor` with `documentation.language: 'en'` and wants to keep `PROTOCOLO.md` in Spanish at the root, declare `documentation.languageExemptions: ['PROTOCOLO.md']` and approve the `RELAX-<8hex>` code requested by the _Config Ratchet_.

---

## 1. Main Development Workflow (Recommended)

> [!IMPORTANT]
> **This chain is the default workflow** for any non-trivial feature, refactor, or change. **Do not invoke internal skills individually** (`/egm-review`, `/egm-resolve`, `/code-review`, `/code-review-loop`, `/debug-optimize-loop`, `/safe-commit`) except for targeted audits or point fixes. Each stage explicitly recommends the next one without auto-executing it.

### Stage 1 — How to Prepare a Work Plan (includes `/egm-*` order)

The **EGM** (_Elephant & Goldfish Model_) separates two contexts:

- **Elephant (persistent context):** the main conversation that remembers decisions and history.
- **Goldfish (clean context):** fresh reviewer subagents without prior history to detect gaps, ambiguities, or drift without bias.

Before writing code, combine data gathering, conceptual design, a decision interview, and plan drafting:

```mermaid
flowchart TD
    subgraph PLAN_BOX ["1. Work Plan Preparation (includes /egm-* order)"]
        IDEA["Idea, complex bug, or requirement"] --> DR["1a. /deep-research\n(Gather evidence, codebase, and external sources)"]
        DR --> BS["1b. /egm-brainstorm · /brainstorming\n(Conceptual brief / RFC and alternatives)"]
        BS --> GM["1c. /grill-me (/grilling)\n(Interactive interview: resolve decisions and ambiguities)"]
        GM -->|"Alignment confirmed"| DRAFT["1d. /egm-draft · /plan\n(Draft actionable, verifiable technical plan)"]
        DRAFT --> REV["1e. /egm-review → /egm-resolve\n(Optional manual; automatic in Stage 2)"]
        REV -->|"Re-audit if needed"| DRAFT
        REV --> READY["Work plan ready\n(Approved for execution)"]
    end
```

|    Order     | Skill                                | Purpose                                                                                                                                                                                                   | How to use                                                                                                       |
| :----------: | :----------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------- |
|    **1a**    | `/deep-research`                     | Gather verifiable evidence from the codebase, documentation, and external sources in parallel.                                                                                                            | Run at the start when data, precedents, or technical context are missing.                                        |
|    **1b**    | `/egm-brainstorm` · `/brainstorming` | Turn an idea into a conceptual brief / RFC while exploring alternatives.                                                                                                                                  | Run once initial context is gathered and the approach needs framing.                                             |
|    **1c**    | `/grill-me` (`/grilling`)            | Interactive interview (in rounds of questions with recommended answers) to resolve decisions and ambiguities.                                                                                             | Run before drafting the final plan to confirm complete alignment.                                                |
|    **1d**    | `/egm-draft` · `/plan`               | Draft the design document or technical plan section by section.                                                                                                                                           | Run once requirements and solution approach are aligned.                                                         |
|    **1e**    | `/egm-review` → `/egm-resolve`       | 5-stage Goldfish review (_Zoom Out_, _Comprehension_, _Design Critique_, _Intermediate Zoom Out_, _Implementation Readiness_) and finding triage/fixes (`PROPOSE FIX`, `CONTEST`, `ESCALATE`, `DECLINE`). | Manual only for standalone docs/plans; normal development automates it via `/fix-implementation-loop` (Stage 2). |
| **Optional** | `/egm-review-loop`                   | Run automated adversarial review and remediation cycles on docs, READMEs, or plans.                                                                                                                       | Useful to audit and polish an existing document in a loop until clean.                                           |

> [!TIP]
> After drafting the plan (`/egm-draft` / `/plan`), do not run `/egm-review` + `/egm-resolve` manually: run **`/execute-plan-loop`** (or **`/fix-implementation-loop`**), which orchestrates `/egm-review-loop` with `auto accept` until `0` recommendations remain.

#### Documentation Maintenance (`/egm-*`)

| Skill               | Purpose                                                           | When to use                                             |
| :------------------ | :---------------------------------------------------------------- | :------------------------------------------------------ |
| `/egm-bootstrap`    | Generate directory `README.md` files across a repository subtree. | When adding new modules or folders without a doc index. |
| `/egm-drift-report` | Detect drift between design docs / `README.md` and actual code.   | Periodically or after major structural changes.         |

### Stages 2 to 4 — End-to-End Execution (`/execute-plan-loop`)

> [!TIP]
> **End-to-end shortcut (`/execute-plan-loop`):** once your plan is ready (Stage 1), you can invoke **`/execute-plan-loop`** directly to run Stages 2 and 3 in one continuous flow (`/fix-implementation-loop` → `/implementation-loop`), choosing upfront whether to also run Stage 4 (`/safe-commit-loop` for commit + push) or stop after implementation to review before committing.

```mermaid
flowchart TD
    P["1. Work plan ready\n(Output of Stage 1: /deep-research → /egm-brainstorm → /grill-me → /egm-draft · /plan)"]

    subgraph EXEC_BOX ["End-to-end shortcut: /execute-plan-loop"]
        F["2. Plan Hardening — /fix-implementation-loop\n(/egm-review-loop with auto accept to 0 recommendations)"]
        I["3. Implementation & Quality — /implementation-loop\n(Implement full plan → /code-review-loop → /debug-optimize-loop if UI)"]
        S["4. Certified Closure — /safe-commit-loop (optional)\n(/safe-commit with auto-accept learnings → git push)"]
        F -->|"Final report\n→ Recommends /implementation-loop"| I
        I -->|"Unified final report\n→ Recommends /safe-commit-loop (optional)"| S
    end

    P --> F
```

| Stage | Skill / Command                                                                                         | What it orchestrates internally                                                                                                                          | What it recommends at completion                             |
| :---: | :------------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| **1** | `/deep-research`, `/brainstorming`, `/egm-brainstorm`, `/grill-me` (`/grilling`), `/egm-draft`, `/plan` | Data research, conceptual design, decision interview, and plan drafting                                                                                  | **`/execute-plan-loop`** (or **`/fix-implementation-loop`**) |
| **2** | `/fix-implementation-loop`                                                                              | `/egm-review-loop` cycles with `auto accept` until `0` recommendations remain                                                                            | **`/implementation-loop`** (against the hardened plan)       |
| **3** | `/implementation-loop`                                                                                  | Full plan implementation → `/code-review-loop` → `/debug-optimize-loop` (if UI changed)                                                                  | **`/safe-commit-loop`**                                      |
| **4** | `/safe-commit-loop`                                                                                     | Full `/safe-commit` (`auditor:setup` → tests + `build` → auto-accepted `learn-with-docs` → commit/tag) → `git push` _(optional in `/execute-plan-loop`)_ | _(Workflow complete)_                                        |

- **Standalone invocations:** when `/code-review-loop` runs standalone and closes clean, it recommends `/debug-optimize-loop` (if the project has a web UI and UI/client code changed) or `/safe-commit-loop`; when `/debug-optimize-loop` runs standalone and closes with `STOP`, it recommends `/safe-commit-loop`.

---

## 2. Implementation & Code Review (`/implementation-loop`, `/code-review`, and `/code-review-loop`)

> [!IMPORTANT]
> **This section applies only if you want to run the workflow step by step.** In normal usage, once the plan is ready (Stage 1), **`/execute-plan-loop`** already orchestrates everything together end to end (`/fix-implementation-loop` → `/implementation-loop` [including `/code-review-loop` and `/debug-optimize-loop` if UI] → optional `/safe-commit-loop`).

```mermaid
flowchart LR
    F["/fix-implementation-loop"] -->|"Recommends"| B["/implementation-loop"]
    B --> C["Full implementation"]
    C --> D["/code-review-loop"]
    D --> E["/debug-optimize-loop (if UI)"]
    E --> G["Final report → Recommends /safe-commit-loop"]
```

> [!NOTE]
> `/code-review`, `/code-review-loop`, and `/debug-optimize-loop` are internal building blocks orchestrated by **`/implementation-loop`**. Use them standalone only for targeted audits of already-written changes.

| Skill                  | Purpose                                                                                                                                                                                                                                                                                                                 | When to use                                                                              |
| :--------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------- |
| `/implementation-loop` | Executes the ready implementation plan (or asks which document to implement if unspecified), actively invokes `/code-review-loop` over all implemented changes, then `/debug-optimize-loop` over specified sectors or all modified graphical interfaces by default, and delivers a single topic-separated final report. | Moving from an approved plan to finished code ready to commit.                           |
| `/code-review`         | Reviews the diff since a fixed point (default `HEAD`) along two parallel axes: **Standards** (repo standards + Fowler smells) and **Spec** (plan or issue fidelity).                                                                                                                                                    | After implementing a feature or fix before committing (or when a single pass is needed). |
| `/code-review-loop`    | Runs repeated `/code-review` + fix + quick verification cycles until both axes report **0 findings** (max 5 iterations).                                                                                                                                                                                                | When code is already implemented and you want a clean diff without manual iteration.     |
| `/debug-optimize-loop` | Verifies initial load (`reload: true`) and live interaction (`reload: false`) via Chrome DevTools MCP after a fresh build and auth gate.                                                                                                                                                                                | When web UI changed and you want step-by-step performance/visual verification.           |
| `/safe-commit`         | Full certified commit pipeline (`auditor:setup` → tests + `build` → manual approval of `learn-with-docs` → commit/tag, **without** automatic `git push`).                                                                                                                                                               | When you want to review `learning_proposal.md` manually and push yourself later.         |
| `/safe-commit-loop`    | Same as `/safe-commit`, but auto-accepts `learning_proposal.md` and runs `git push` automatically after the certified commit succeeds.                                                                                                                                                                                  | When you want to close the full flow in one step (`commit` + `tag` + `push`).            |

---

## 3. Web & UI Modernization (`/modern-web-guidance`) _(web frontend projects only)_

```mermaid
flowchart LR
    A["UI / CSS / JS task"] --> B["search '<capability>'"]
    B --> C["retrieve '<id>'"]
    C --> D["Implement + verify"]
    E["Broad audit"] --> F["legacy-scan --json"]
    F --> G["Modernization /plan"]
    G --> D
```

Applies **only** to projects with client-side HTML, CSS, or JS (modals, `<dialog>`, popovers, tables, _dark mode_, accessibility, CWV, sanitization, dates/timezones, animations).

- **When starting a UI/CSS task:** search the specific guide before writing code or adding dependencies.
- **When auditing/modernizing existing code:** run `legacy-scan` and turn applicable improvements into a `/plan`.
- **Skip in:** projects without a web UI, pure backends (SQL, API), CLI tools, Docker, CI/CD, or tooling configs.

---

## 4. Governance & Proactive Improvements with `/auditor` _(`@francogp/auditor` repos only)_

### Updating `@francogp/auditor` and skills

- **Update the `@francogp/auditor` engine:** `npm run auditor:update` (updates the package and runs `auditor:fix` and `auditor phase=setup` automatically).
- **Check for updates / changelogs:** `npm run auditor:version` or ask `"/auditor are there updates?"`.
- **Update project skills (`skills-lock.json`):** never edit hashes by hand; use `npm exec --yes -- skills update -p -y`.

### Proactive improvements when CI is green (0 errors / 0 warnings)

```mermaid
flowchart LR
    A["0 errors / 0 warnings"] --> B["auditor:config diff / review / mutation"]
    A --> C["Engines: discover -> inspect"]
    B --> D["Approve changes / plan"]
    C --> D
    D --> E["apply / auditor:fix"]
    E --> F["npm run auditor"]
    F --> A
```

- **Harden configuration (_Config Ratchet_):** `npm run auditor:config` / `npm run auditor:config diff` (compare `.auditor/audit.config.ts` against defaults before `apply`).
- **Reviews and test quality (opt-in):**
  - `npm run auditor:review` — Architectural brief of recent changes (`fallow audit --brief`, `schema_version: 2`: coupling, public contracts, _blast radius_).
  - `npm run auditor:mutation` — Mutation testing (opt-in, never inside `auditor:lint` / `auditor` / `auditor:full`; preview with `--plan` first and delegate weak assertions to `/fallow-mutation`). Both `auditor:mutation` and `auditor:fallow:mutation` are injected into `package.json` only when `fallow.mutation.enabled` is not `false` in `.auditor/audit.config.ts`. See [fallow-mutation-guide.md](./fallow-mutation-guide.md).
  - `npm run auditor:dependencies` — Library minimum floors and upgrade opportunities.
- **Interactive refactor engines (`discover` → `inspect` → `apply`):** `auditor:dupes`, `auditor:magic`, `auditor:motion`, `auditor:o1`, `auditor:types`, `auditor:domain`, `auditor:hygiene`.
- **Golden rule:** never edit satellite files (`.fallowrc.json`, `vite.config.ts`, `.stylelintrc.json`, `tsconfig.json`) or `node_modules/` by hand; every approved change goes into `.auditor/audit.config.ts` and is synchronized with `npm run auditor:fix`.

---

## 5. Remote Reset & Sync

> [!WARNING]
> **Destructive action:** discards all uncommitted local changes and deletes untracked files/directories (`git clean -fd`). Check `git status` first.

**Windows (PowerShell):**

```powershell
git status
git reset HEAD --hard
git clean -fd
git pull
```

**Linux / Bash:**

```bash
git status
git reset HEAD --hard && git clean -fd && git pull
```

---

## 6. Installing & Updating `@francogp/auditor` _(`@francogp/auditor` repos with `setup-*` scripts only)_

```mermaid
flowchart LR
    A["npm run auditor:version"] --> B["npm run auditor:update"]
    B --> C["setup-windows.ps1 / setup-linux.sh"]
    C --> D["npm run auditor"]
    D -->|"Setup notices"| E["auditor:findings phase=setup"]
    E --> F["auditor:config"]
```

**Environment install or re-sync (after clone, `git pull`, or updating `@francogp/auditor`):**

```powershell
# Windows (PowerShell):
.\setup-windows.ps1
```

```bash
# Linux / Bash:
./setup-linux.sh
```

**Update `@francogp/auditor`:**

```powershell
# 1. Update package (runs auditor:fix and auditor phase=setup automatically)
npm run auditor:update

# 2. If Node/dependencies changed, re-run environment setup
# Windows: .\setup-windows.ps1  |  Linux: ./setup-linux.sh

# 3. Verify full audit
npm run auditor
```

---

## 7. Web Debugging & Performance with `/chrome-devtools` (`chrome-devtools-mcp`) _(web frontend projects only)_

> [!IMPORTANT]
> The `chrome-devtools-plugin` plugin **only** installs `skills/` (`plugin.json` + `skills/`) and does **not** include `mcp_config.json`. For `/chrome-devtools`, `/debug-optimize-lcp`, `/a11y-debugging`, `/cookie-debugging`, and `/memory-leak-debugging` to work, declare the MCP server manually in `~/.gemini/config/mcp_config.json`.

### Quick tutorial (verified Windows setup)

1. **Register the MCP server in `~/.gemini/config/mcp_config.json` in dedicated-instance mode (without `--autoConnect`):** avoids the Chrome permission dialog and the collision/timeout (`60 s`) with Antigravity's built-in `--autoConnect` server, unlocking all `53` native tools:

   ```json
   {
     "mcpServers": {
       "chrome-devtools": {
         "command": "npx",
         "args": [
           "-y",
           "chrome-devtools-mcp@latest",
           "--memoryDebugging",
           "--categoryNetworkMocks",
           "--backgroundNewPages",
           "--screenshotFormat=webp",
           "--screenshotQuality=80",
           "--screenshotMaxWidth=1600",
           "--no-usage-statistics"
         ]
       }
     }
   }
   ```

   _(On Windows the path is `C:\Users\<User>\.gemini\config\mcp_config.json`.)_

2. **Optional — `--autoConnect` for authenticated sessions only:** if you need to inspect an already-open session in your primary Chrome (144+), enable **Allow remote debugging for this browser instance** at `chrome://inspect/#remote-debugging` and add `--autoConnect` (accepting the Chrome permission prompt and potential collision if Antigravity's internal browser also uses `--autoConnect`).
3. **Restart/reload Antigravity** (or start a new session) so it discovers the MCP tools (`list_pages`, `navigate_page`, `performance_start_trace`, `performance_analyze_insight`, `list_network_requests`, `lighthouse_audit`, etc.) and verify with `list_pages`.

> [!TIP]
> **Performance verification rule:** in every web frontend project, run **`/debug-optimize-loop`** as the primary orchestrator (invokes **`/chrome-devtools`**, **`/debug-optimize-lcp`**, **`/performance-optimization`**, and **`/modern-web-guidance`** across initial load `reload: true` and live interactive frames `reload: false` with 100% visual/functional parity, always preferring the full MCP server and omitting `filePath` to avoid sandbox `Access denied`).
> Complete manuals, optional flags (`--slim`, `--browser-url`, `--categoryExtensions`), and error troubleshooting (`Could not find DevToolsActivePort`, permissions, etc.) live directly in **`/chrome-devtools`**, **`/debug-optimize-lcp`**, and **`/troubleshooting`** (not duplicated here).
