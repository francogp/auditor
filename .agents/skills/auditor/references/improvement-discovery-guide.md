# Improvement Suggestions Protocol (`"sugerencias de mejoras"`)

This guide defines the standardized workflow whenever the user asks `/auditor` for broad project improvement recommendations (`"sugerencias de mejoras"`, `"qué mejoras recomiendas"`, `"oportunidades de mejora"`, `"mejoras para el proyecto"`, `"improvement suggestions"`).

> **Scope Differentiation**: If the user explicitly asks only for configuration hardening (e.g. `"auditor:config"`, `"sugerir configuraciones"`), run `npm run auditor:config` directly instead of this full 6-phase sweep.

---

## 1. Mandatory Template & Execution Guardrails

At the start of every broad improvement-suggestions request, copy [`improvement-discovery-task-template.md`](./improvement-discovery-task-template.md) from `.agents/skills/auditor/references/` into `<appDataDir>/brain/<conversation-id>/task.md` (`Status: IN_PROGRESS`) and follow Phases 0–5 in strict order.

- **Active Skill Path**: Read guides strictly from `.agents/skills/auditor/references/` — NEVER search or grep inside `node_modules/@francogp/auditor/`.
- **Execution Hygiene**: Execute **one command per turn** in `run_command` (never chain commands with `;` or `&&` in Windows PowerShell). Pass Citty subcommands (`discover`, `inspect`, `apply`, `diff`) directly **without `--`** and never invoke npx.

---

## 2. Phase 0: Context Classification & Trust Boundaries

Inspect `package.json` and `.auditor/audit.config.ts` (if present) directly using `read_file` (NEVER via `node -e`):

1. **Repository Mode (`AUDITOR_REPO` vs `CONSUMER_PROJECT`)**:
   - `AUDITOR_REPO` (`package.json#name === '@francogp/auditor'`): evaluate internal framework suites, skills, and self-hosted config.
   - `CONSUMER_PROJECT` (`package.json#name !== '@francogp/auditor'`): scope recommendations to the host app (including `npm run auditor:update check` or plugin activation if relevant).
2. **Web Project Detection (`WEB_PROJECT` vs `NON_WEB_PROJECT`) & `<webRoot>` Resolution**:
   - Classify as `WEB_PROJECT` when ANY of these holds:
     - `package.json` declares frontend UI dependencies (`vue`, `react`, `svelte`, `astro`, `nuxt`, `next`, `solid-js`) or a root `index.html` exists.
     - `.vue`, `.html`, `.scss`, or `.css` files exist inside the roots configured in `.auditor/audit.config.ts` (`paths.componentsRoots`, `paths.viewsRoots`, `paths.stylesRoots`, `paths.codeRoots`; when `audit.config.ts` is absent, inspect the project's source root).
   - Resolve `<webRoot>` dynamically from those configured `paths.*` roots (never hardcode `src/`).
   - Otherwise classify as `NON_WEB_PROJECT` (e.g. pure Node.js CLI or library); Phase 2 will be marked `SKIPPED (Non-Web Project)`.
3. **Security Surface Classification (`SECURITY_SURFACE`)**:
   - `FULL`: projects with HTTP/API routes, auth/sessions, SQL/Supabase, file uploads, external webhooks/APIs, or `child_process` handling external inputs.
   - `MINIMAL`: pure in-memory libraries/utilities without external network/auth/DB surfaces (focus on dependency CVEs and filesystem/path boundaries if applicable).

---

## 3. Phase 1: CI Baseline, Advisory Tools & Targeted Refactor Discovery

1. **Baseline Invariant & Imperative Setup Blocking**:
   - Run `npm run auditor` first.
   - If `npm run auditor` fails in `phase: 'setup'`, **HALT elective improvement discovery** and follow the Correction Protocol (`npm run auditor:next`, `npm run auditor:fix`). Never propose or apply Phase 5 elective refactors on a red CI baseline.
2. **Advisory Tools**:
   - Run `npm run auditor:config` (configuration hardening under Unidirectional Config Ratchet) and `npm run auditor:dependencies` (version floors & `HOLD` constraints).
3. **Targeted Refactor Engine Discovery**:
   - Avoid running all 7 `discover` engines blindly (which creates hundreds of low-impact candidates). Select only the engines matching the user's request or project signals:
     - General code health: `npm run auditor:dupes discover`, `npm run auditor:o1 discover`, `npm run auditor:types discover`, `npm run auditor:domain discover`, `npm run auditor:hygiene discover`.
     - Test strength & surviving mutants (opt-in, safe plan): `npm run auditor:mutation` (`--plan` runs no tests; delegate test-hardening runs to `/fallow-mutation` only upon user approval).
     - Web UI only (`WEB_PROJECT`): `npm run auditor:magic discover`, `npm run auditor:motion discover`.

---

## 4. Phase 2: Modern Web Guidance Pillar (`/modern-web-guidance`, Web Only)

- If `NON_WEB_PROJECT`: record `SKIPPED (Non-Web Project)` in `task.md` and proceed directly to Phase 3.
- If `WEB_PROJECT`:
  1. Ensure `modern-web-guidance-plugin` is installed/enabled (use `search_marketplace` if missing, or run the CLI directly).
  2. Run `npm exec --yes -- modern-web-guidance@latest legacy-scan <webRoot> --json` (use `npm exec --offline -- modern-web-guidance@latest ...` if offline and cached).
  3. Delegate filtering (`keepWhen`/`dropWhen`) and UI primitive lookups (`search` + `retrieve`) strictly to `/modern-web-guidance` and [`modern-web-guidance-guide.md`](./modern-web-guidance-guide.md) without duplicating its rules here.

---

## 5. Phase 3: Security Review & Hardening (`/security-review` + `/security-and-hardening`)

1. **Dependency Vulnerability Check (Precedence Rule)**:
   - If `validate_dependency_vulnerabilities` already executed in Phase 1 (`npm run auditor`), reuse its findings first via `npm run auditor:findings rule=dependency-cve-critical,dependency-cve-high,dependency-cve-moderate` (or `npm run auditor task=validate_dependency_vulnerabilities`).
   - Run `npm audit --json` directly only as a fallback when the suite is disabled or absent.
2. **Exploitable Vulnerability Trace (`/security-review`)**:
   - Delegate to `/security-review` to report only **HIGH CONFIDENCE** findings with a confirmed attacker-controlled input-to-sink data flow (XSS, SQL/shell injection, auth/IDOR, SSRF, path traversal, weak cryptography / hardcoded secrets), excluding constants, server env vars, and tests.
3. **Threat Model & Hardening (`/security-and-hardening`)**:
   - Delegate to `/security-and-hardening` according to `SECURITY_SURFACE`: run a concise **STRIDE** check over mapped trust boundaries (input validation, CSP/HSTS/CORS headers, `httpOnly`/`secure`/`sameSite` cookies, secret/log hygiene, generic error responses).

---

## 6. Phase 4: Consolidated Report & Single Approval Gate

> **Chat Output Rule**: Follow the canonical Clean Chat Presentation rule in [`SKILL.md`](../SKILL.md) (keep phase numbers internal to `task.md`; use natural headings localized to `config.documentation.chatLanguage`).

Present prioritized tables in `task.md` and chat (`Security`, `Config & Dependencies`, `Modern Web Guidance`, `Refactor Engines`):

- Include the mandatory `### Modern Web Guidance` summary (listing applied `<id>`s and fallback policies) whenever `WEB_PROJECT` ran Phase 2.
- Unify **all** confirmations in this single pause before editing any file:
  - `/security-and-hardening` **Ask First** items (auth flows, PII, CORS, uploads, rate limiting).
  - **SSoT Sovereignty** changes (channel config/tooling hardening exclusively through `.auditor/audit.config.ts` or `vite.plugins.ts` + `npm run auditor:fix`; never propose manual edits to satellite files).
  - Selected `worktree` refactor plans.

---

## 7. Phase 5: Approved Execution & Verification (Strict Order)

Execute only user-approved improvements in this exact sequence:

1. **Manual Security & Web Modernizations First**: Apply approved security and web fixes directly, then re-run `legacy-scan <webRoot> --json` (only if `WEB_PROJECT` UI files changed) to confirm resolution.
2. **Sequential Worktree Refactors**: Apply approved refactor plans one at a time via `npm run auditor:<tool> apply <plan.json> worktree` on a clean working tree to avoid merge conflicts.
3. **Final Verification**: Run `npm test` (if tests exist) and finish with a single `npm run auditor` gate (0 errors, 0 new warnings), then mark `task.md` `Status: COMPLETED`.
