# Update Discovery Protocol (`"hay actualizaciones"` / `"busca actualizaciones"`)

This guide defines the standardized workflow whenever the user asks to check or search for updates (`"hay actualizaciones"`, `"hay actualizaciones?"`, `"actualizaciones"`, `"busca actualizaciones"`, `"buscar actualizaciones"`, `"revisar actualizaciones"`, `"check for updates"`, `"changelogs"`).

---

## 1. Mandatory Template & Consistent Execution

At the start of every update-discovery request (including typos and compound requests such as `"busca actualizaciones y corregí errores nuevos"`), copy [`update-discovery-task-template.md`](./update-discovery-task-template.md) from the active skill directory (`.agents/skills/auditor/references/`) into `<appDataDir>/brain/<conversation-id>/task.md` (`Status: IN_PROGRESS`) and follow Phases 0–4 in exact order so every report uses the same structure and tables.

- **All-Surfaces-By-Default Mandate**: Unless the user explicitly restricts scope (e.g. `"solo librerías"` or `"solo skills"`), the discovery report MUST audit **ALL** four surfaces:
  1. npm libraries (`npm outdated --json` + `npm run auditor:dependencies`).
  2. `@francogp/auditor` itself (`npm run auditor:update check` in `CONSUMER_PROJECT`).
  3. Agent skills (`npm exec --yes -- skills check` + `/find-skills` + `.agents/skills/`).
  4. Configured upstream runtimes/stacks (Node.js, Docker Engine/Desktop via `docker --version`, and `supabase/supabase` `docker/` when applicable).
     Returning a libraries-only report without the **Skills Status Table** on an unqualified query is strictly incomplete.
- **Active Skill Path**: Always read these guides from `.agents/skills/auditor/references/` — NEVER search or grep inside `node_modules/@francogp/auditor/`.
- **Compound Prompts Rule**: If the user asks to search for updates **and** fix audit errors in the same turn, you may diagnose/fix blocking audit errors, but you MUST still produce the complete Update Discovery report (Phases 0–3) and you MUST NOT run `node -e` or modify `package.json` / `package-lock.json` to upgrade libraries until Phase 4 approval.

---

## 2. Context-Aware Scoping (`AUDITOR_REPO` vs `CONSUMER_PROJECT`)

Inspect `package.json#name` at the active workspace root first:

| Mode               | Condition                                   | Scope of `/find-skills` & `npm outdated`                                                                                                       | How `@francogp/auditor` Updates Are Handled                                                                                                                                                                                                                                         |
| :----------------- | :------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AUDITOR_REPO`     | `package.json#name === '@francogp/auditor'` | Auditor's own `dependencies`, `devDependencies`, `peerDependencies`, `skills-lock.json`, and upstream `supabase/supabase` `docker/` changelog. | Updates may be executed normally inside the repo upon user approval (updating `peerDependencies`, skills, and `SUPABASE_DOCKER_SCHEMA_VERSION` if needed).                                                                                                                          |
| `CONSUMER_PROJECT` | `package.json#name !== '@francogp/auditor'` | Strictly the **user's host project** (`package.json`, `skills-lock.json`, and stack-relevant skills).                                          | Check read-only via `npm run auditor:update check` (NEVER run `npm run auditor:update` during discovery). If outdated, report `@francogp/auditor` as **one more row** in the Pending Libraries table with its changelog summary and `npm run auditor:update` as the upgrade action. |

---

## 3. Step-by-Step Discovery Rules

1. **Skills Check via `/find-skills` & Auditor Deduplication (Phase 1 — NEVER Skipped in Consumers)**:
   - Unless the user explicitly asked for libraries only, Phase 1 is mandatory in both `AUDITOR_REPO` and `CONSUMER_PROJECT`.
   - Activate `/find-skills` to check for updates to installed skills and discover new official skills relevant to the active project's stack. In `CONSUMER_PROJECT`, scope `/find-skills` and `skills update` strictly to **host-owned local skills** (never install, clone, or run `skills update` on `@francogp/auditor`-owned ecosystem skills, which are governed by `host-duplicate-auditor-skill` and `../../architecture/references/skills-lock.md`).
   - Run `npm exec --yes -- skills check` (never `npx`). If no local `skills-lock.json` exists in a consumer project, record that explicitly in the **Skills Status Table** (noting that `@francogp/auditor`-owned skills are consumed via `npm run auditor:update` once released upstream, or requested from the `@francogp/auditor` maintainer) instead of omitting the table.
   - **Auditor Deduplication**: Before recommending installing or keeping a skill, verify whether `@francogp/auditor` already documents/provides that capability natively (e.g., `supabase-docker-guide.md` for multi-server `.env` parsing like `env-multi-server-parser`, `modal-stack-governance-guide.md`, `vite-plus-guide.md`). Mark overlapping skills as `REDUNDANT (covered by /auditor)` and recommend removing or skipping them.
2. **Libraries, Compatibility Guard & Changelogs (Phase 2)**:
   - Run `npm outdated --json` AND `npm run auditor:dependencies` (plus `npm run auditor:update check` in `CONSUMER_PROJECT`). Never use `node -e` to inspect `package.json`.
   - **Compatibility & Ceiling Guard**: Cross-check every outdated package against `AUDITOR_MAXIMUM_VERSIONS` (e.g. `typescript >= 7.0.0`, which drops `ts.createProgram()` and breaks AST analyzers / `vue-tsc`) and `vite-plus` toolchain pinning (`@vitest/coverage-v8`, `vitest`, `vite`). Mark held/pinned packages explicitly as `HOLD / PINNED` — NEVER place them in "Safe Updates" batches.
   - **Coupled Toolchain Upgrades (`vite-plus` + `@vitest/coverage-v8`)**: Only mark `@vitest/coverage-v8` as `HOLD / PINNED` when `vite-plus` itself is held; when upgrading `vite-plus`, update `@vitest/coverage-v8` concurrently to match `vite-plus`'s bundled `vitest` version.
   - **Contract-First Verification**: Before adapting CLI reporters or config validators to a newly upgraded tool (`fallow`, `vite-plus`, etc.), inspect its installed `.d.ts` / `schema.json` output and config contracts rather than trusting legacy test mocks.
   - Fetch official changelogs or GitHub release notes for every outdated package so the **Changelog Summary** column explains real new features, deprecations, and breaking changes rather than version numbers alone.
   - Check configured upstream runtimes/stacks (`node -v`, `docker --version`, and `supabase/supabase` `docker/` when applicable) against latest stable releases.
3. **Required Project Changes Plan (Phase 3)**:
   - Always close the report with a concrete **Required Project Changes** checklist covering:
     - Code migrations or breaking-change adaptations.
     - Configuration updates in `.auditor/audit.config.ts` or `package.json`.
     - Supabase Docker regeneration (`auditor-supabase clone` / `generate`) when `SUPABASE_DOCKER_SCHEMA_VERSION` or upstream Compose changed.
     - Skill additions/updates and post-update verification (`npm run auditor:fix`, `npm run test:coverage`, `npm run build` / `npm run auditor`).
4. **Approval Gate (Phase 4)**:
   - Do not modify `package.json`, `package-lock.json`, or `.agents/skills/` until the user confirms which updates to apply via Antigravity's `ask_question` tool (interactive click-to-choose options—never plain-text bullet questions); follow the Clean Chat Presentation rule in [`SKILL.md`](../SKILL.md).
