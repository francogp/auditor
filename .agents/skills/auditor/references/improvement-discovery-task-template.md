# Improvement Discovery Task Ledger

> Location: `<appDataDir>/brain/<conversation-id>/task.md`
> Status: IN_PROGRESS

---

## Task Progress Checklist

- [ ] **Phase 0: Context Classification & Trust Boundaries**
  - [ ] Read `package.json` and `.auditor/audit.config.ts` (if present) directly via `read_file` (NEVER `node -e` or `node_modules/@francogp/auditor/` grep).
  - [ ] Classify `AUDITOR_REPO` vs `CONSUMER_PROJECT`.
  - [ ] Classify `WEB_PROJECT` vs `NON_WEB_PROJECT` and resolve `<webRoot>` dynamically from `.auditor/audit.config.ts` `paths.*`.
  - [ ] Classify `SECURITY_SURFACE` (`FULL` vs `MINIMAL`) and map trust boundaries.
- [ ] **Phase 1: CI Baseline, Advisory Tools & Targeted Refactor Discovery**
  - [ ] Run `npm run auditor` (if `phase: 'setup'` fails, HALT elective discovery and run `npm run auditor:next` / `npm run auditor:fix`).
  - [ ] Run `npm run auditor:config` and `npm run auditor:dependencies` (one command per turn, no `--`).
  - [ ] Run targeted `npm run auditor:<tool> discover` on relevant engines only.
- [ ] **Phase 2: Modern Web Guidance (`/modern-web-guidance` — Web Only)**
  - [ ] If `NON_WEB_PROJECT`: mark `SKIPPED (Non-Web Project)`.
  - [ ] If `WEB_PROJECT`: verify `modern-web-guidance-plugin` (or CLI fallback with `--offline` support), run `legacy-scan <webRoot> --json` + `keepWhen`/`dropWhen`, and run `search`/`retrieve` for detected UI primitives.
- [ ] **Phase 3: Security Review & Hardening (`/security-review` + `/security-and-hardening`)**
  - [ ] Check dependency CVEs via `validate_dependency_vulnerabilities` findings from Phase 1 (or fallback `npm audit --json`).
  - [ ] Run `/security-review` (HIGH CONFIDENCE data-flow findings only).
  - [ ] Run `/security-and-hardening` (STRIDE check over trust boundaries per `SECURITY_SURFACE`).
- [ ] **Phase 4: Consolidated Report & Single Approval Gate**
  - [ ] Render prioritized findings tables and `### Modern Web Guidance` disclosure (if `WEB_PROJECT`).
  - [ ] Pause for explicit user approval (covering `Ask First` security items, SSoT config changes, and `worktree` plans).
- [ ] **Phase 5: Approved Execution & Verification (Only After User Approval)**
  - [ ] Apply approved manual Security/Web edits and re-scan `legacy-scan <webRoot> --json` (if `WEB_PROJECT`).
  - [ ] Apply approved refactor plans sequentially via `npm run auditor:<tool> apply <plan.json> worktree`.
  - [ ] Verify with `npm test` and a single `npm run auditor` gate; mark `task.md` `Status: COMPLETED`.

---

## Discovery Records & Report Tables

### Project Context Classification

| Attribute              | Value                                | Notes                               |
| :--------------------- | :----------------------------------- | :---------------------------------- |
| **Repository Mode**    | `<AUDITOR_REPO \| CONSUMER_PROJECT>` | `<package.json#name>`               |
| **Web Classification** | `<WEB_PROJECT \| NON_WEB_PROJECT>`   | `<webRoot>` resolved from `paths.*` |
| **Security Surface**   | `<FULL \| MINIMAL>`                  | `<mapped trust boundaries>`         |
| **CI Baseline**        | `<GREEN \| RED>`                     | `<npm run auditor status>`          |

### Security Review & Hardening Findings

| Severity    | Confidence | Pillar | Location | Finding & Mitigation |
| :---------- | :--------- | :----- | :------- | :------------------- |
| `(pending)` | `-`        | `-`    | `-`      | `-`                  |

### Modern Web Guidance Findings (Web Only)

| Guide ID               | Status | Location | Recommendation & Fallback |
| :--------------------- | :----- | :------- | :------------------------ |
| `(pending or SKIPPED)` | `-`    | `-`      | `-`                       |

### Advisory Tools & Targeted Refactor Candidates

| Tool        | Candidates | Priority | Suggested Action |
| :---------- | :--------- | :------- | :--------------- |
| `(pending)` | `-`        | `-`      | `-`              |

### Prioritized Improvement Plan

- `(list approved security, web, config, dependency, and targeted refactor actions)`
