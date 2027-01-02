---
name: debug-optimize-loop
description: >-
  Run an active, iterative web performance debugging and optimization loop using
  the full Chrome DevTools MCP server. Orchestrates /chrome-devtools,
  /debug-optimize-lcp, /performance-optimization, and /modern-web-guidance (plus
  specialist skills for GSAP, SCSS, memory, a11y, or connection troubleshooting)
  using native MCP tools first—minimizing evaluate_script and omitting filePath
  when sandboxed. Measures both initial load (reload: true, CWV, LCP, CLS, INP,
  Lighthouse, network waterfall, console issues) and live interactive graphics
  (reload: false traces, native DevTools insights, pure untraced rAF frame
  pacing adapted to monitor refresh rate, GPU/CSS layers, flicker, and
  screenshots). Enforces 100% visual and functional parity until budgets pass or
  plateau. Use when invoking /debug-optimize-loop or optimizing load or runtime
  smoothness in a measure-fix-remeasure cycle.
---

# Debug & Optimize Loop

Thin **orchestrator** for an evidence-based, iterative performance optimization
loop powered by the full **Chrome DevTools** MCP server. This skill **does not
duplicate** other skills' rules, tables, or optimization recipes—instead, it
**actively reads and invokes** the authoritative skills below and prioritizes
native MCP tools across every iteration.

## Priority #1: Full Chrome DevTools MCP Compatibility

Running on the **full `chrome-devtools` MCP server** (all native tools) is the
#1 non-negotiable requirement of this skill:

- **Always execute against the full `chrome-devtools` MCP server** exposing
  `list_pages`, `new_page`, `close_page`, `navigate_page`, `click`, `hover`,
  `drag`, `press_key`, `fill`, `fill_form`, `wait_for`,
  `performance_start_trace`, `performance_stop_trace`,
  `performance_analyze_insight`, `performance_analyze_custom_track`,
  `take_screenshot`, `take_snapshot`, `get_css_styles`, `evaluate_script`,
  `emulate`, `list_network_requests`, `get_network_request`,
  `list_console_messages`, and `lighthouse_audit`.
- **Never downgrade to an incomplete toolset**: Never route this loop through a
  trimmed internal `browser` subagent that strips tracing, insight analysis,
  evaluation, network, or screenshot tools, and never substitute Playwright,
  `curl`, or ad-hoc scripts for MCP DevTools profiling. If delegating to a
  subagent, verify it has full MCP access (`EnableMCPTools: true`) to the
  complete `chrome-devtools` server.
- **On connection/timeout failure**: If `list_pages` times out or collides with
  an existing `--autoConnect` session, invoke `/troubleshooting` and switch to a
  dedicated `chrome-devtools` MCP instance (without `--autoConnect`) rather than
  falling back to a degraded browser tool.
- **No subagent delegation under `ui-verify-gate`**: When running Stage 2c
  governed by `.agents/hooks.json` (`ui-verify-gate`), execute the MCP tool
  calls directly in the parent conversation so `new_page`, `take_snapshot`,
  `take_screenshot`, `performance_start_trace`, and `close_page` are recorded
  in the parent `transcriptPath`.

## Skill Orchestration (Mandatory Active Invocation)

Before measuring or editing code, **actively read and follow** every core
skill, plus any conditional specialist skill triggered by the trace findings or
connection errors. Never improvise rules that belong to these skills.

### Core Skills (Invoke in Every Session)

| Skill                                                               | Role in the Loop                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/chrome-devtools`                                                  | Live browser control, `reload: true` / `reload: false` traces, `performance_analyze_insight`, `performance_analyze_custom_track`, `take_screenshot`, `take_snapshot`, `get_css_styles`, `emulate`, `lighthouse_audit`, network, and console issues. |
| `/debug-optimize-lcp`                                               | Track A (initial load) workflow: LCP subparts breakdown, insights, element/HTML audit snippets, waterfall checks, and load-optimization strategy order.                                                                                             |
| [`/performance-optimization`](../performance-optimization/SKILL.md) | CWV budgets, bottleneck triage, strict `Measure -> Identify -> Fix -> Verify` discipline, noise/revert rule ("neutral is a revert"), and the Attempt Ledger.                                                                                        |
| `/modern-web-guidance`                                              | Mandatory consultation (`search` + `retrieve`) before editing any HTML, CSS, or client-side JS (containment, `content-visibility`, images, fonts, animations, complex interactions, Baseline fallbacks).                                            |

### Conditional Specialist Skills (Invoke When Trace Findings Match)

| Symptom / Domain                                                                       | Skill to Invoke Actively                                  |
| -------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| GSAP tweens, timelines, `ScrollTrigger`, SVG/DOM motion jank                           | [`/gsap-performance`](../gsap-performance/SKILL.md)       |
| SCSS/CSS rules, GPU layer promotion, `will-change`, transition vs. animation conflicts | [`/scss-best-practices`](../scss-best-practices/SKILL.md) |
| GC pauses, growing heap, detached DOM nodes hurting FPS                                | `/memory-leak-debugging`                                  |
| Focus, ARIA, contrast, or `prefers-reduced-motion` impacted by a fix                   | `/a11y-debugging`                                         |
| `list_pages` timeout, `--autoConnect` collision, or MCP connection failure             | `/troubleshooting`                                        |

### Dynamic Plan & Scope Skills

In addition to the 4 core skills and 5 conditional trace skills above, always accept any `Relevant domain skills` list passed by `/implementation-loop` and check `Available skills` for any other installed skill matching the modified UI/client code (e.g. Vue/Pinia/Router, GSAP, SCSS, `better-*` UI/layout/typography/colors/accessibility). Only load backend/API, SQL/database, security, or Docker skills when a measured bottleneck (such as TTFB or API latency) or user-specified sector involves those layers. Resolve `SKILL.md` paths at runtime when delegating to subagents.

### Native MCP Tools First (Minimize `evaluate_script`)

Prefer built-in `/chrome-devtools` MCP tools over handwritten DOM/JS probes so
measurements reflect the real browser compositor, hit-testing, and DevTools
analyzers:

- **Emulation & viewport**: Use `emulate` (`viewport`, `networkConditions`,
  `cpuThrottlingRate`, `colorScheme`) instead of repeated `resize_page` calls or
  JS overrides.
- **Gestures**: Use `take_snapshot` + `click` / `hover` / `drag` / `press_key`
  to drive real browser input. Reserve `evaluate_script` only for gestures with
  no native tool (e.g., `wheel` zoom or continuous pixel pan on SVG/Canvas),
  the frame-pacing sampler, or `/debug-optimize-lcp` snippets.
- **Styles & layers**: Use `take_snapshot` (`uid`) + `get_css_styles`
  (`pageId`, `uid`, `computedProperties`) as the authoritative source for
  cascade rules and computed styles—never manual `getComputedStyle()` loops in
  `evaluate_script`.
- **Omit disk-output path params by default**: Passing `filePath`
  (`performance_start_trace`, `performance_stop_trace`, `take_screenshot`,
  `take_snapshot`, `evaluate_script`), `requestFilePath`/`responseFilePath`
  (`get_network_request`), or `outputDirPath` (`lighthouse_audit`) often fails
  under MCP workspace-root sandboxing (`Access denied: path ... is not within
  any of the configured workspace roots`). Omit them so MCP returns in-memory
  trace summaries/insights and auto-offloads screenshots cleanly. Pass them only
  if the user explicitly configures an allowed output root.
- **Console & browser issues**: Check `list_console_messages` for errors,
  warnings, **and** browser DevTools Issues (e.g., form-field `id`/`name`,
  cookie, or deprecation issues).

## Visual & Functional Fidelity Invariant (Non-Negotiable)

An optimization that improves metrics by stripping visual quality or dropping
functionality is a **regression**, not a win. Every change kept by this loop
must preserve:

- **100% visual parity**: Rendered layout, shadows, glows, blurs, gradients,
  borders, colors, typography, SVG/Canvas sharpness, and motion match the
  Iteration 1 baseline screenshots (`take_screenshot`).
- **100% functional & feature parity**: Every control, panel, tooltip, hover
  highlight, pan/zoom/scroll interaction, keyboard shortcut, real-time update,
  and automated test continues to work identically.
- **Real pipeline optimizations only**: Improve _how_ the browser computes and
  composites the exact same output—never remove effects, disable or shorten
  animations, lower rendering resolution/DPR, or hide features to chase a
  number.

If the only remaining option would alter the final visual result or drop a
feature, **do not apply it**: halt, explain the trade-off, and ask the user via
`ask_question` (interactive click-to-choose options, never plain-text bullets).

## Prerequisites

- The full `chrome-devtools` MCP server verified reachable per
  [Priority #1](#priority-1-full-chrome-devtools-mcp-compatibility).
- A reachable target URL serving the **current** code (verified via the gate
  below—never measure a stale bundle or container).

### Fresh Build & Runtime Sync Gate (Before Iteration 1 & After Fixes)

Testing against an outdated `dist/` bundle, an un-rebuilt Docker image, or a
stale server process validates **old code** and hides regressions or produces
fake passes. Before opening the target URL for Iteration 1 (and again after
Step 5 edits whenever served assets, backend code, or runtime config changed):

1. **Compiled source build**: If the target serves compiled output (`dist/`,
   `build/`, `.output/`) rather than live HMR, run the project's build command
   (e.g., `npm run build` or the documented frontend/server build script).
2. **Docker / Compose services**: If the target URL is served by Docker Compose
   or a local container, rebuild and recreate the affected service(s) (e.g.,
   `docker compose up -d --build <service>` or the project's documented stack
   command) and wait until `docker compose ps` / the healthcheck reports ready.
3. **Local server process**: Restart non-HMR backend or preview processes so
   the listening port serves the freshly built artifacts (never attach to an
   orphaned stale server).
4. **Record freshness**: Log the action in the report header (`Build/Runtime:
   <rebuilt command | fresh HMR | no runtime change>`). If a required rebuild
   fails or the updated service refuses to become healthy, emit `HALT` and
   report the failure instead of testing old code.

### Isolated Context & Authentication Gate

1. Open the target URL in a dedicated `isolatedContext` (e.g., `isolatedContext: "app-verify"`) via `new_page` and reuse that exact `pageId` and `isolatedContext` across Track A (`reload: true`), Track B (`reload: false`), and `close_page` so auth cookies survive reloads.
2. Immediately after `new_page` / `navigate_page` and **before** Track A, run `take_snapshot` + `take_screenshot`—never validate UI using `list_console_messages` alone (in an SPA, the login screen or an unmounted route returns `200 OK` and zero console errors precisely because the app has not loaded authenticated data or views yet).
3. If redirected to a login screen, authenticate automatically with `fill`/`fill_form` + `click`/`press_key` using local dev/test credentials in `.env` (or the project's documented local test flow) and confirm the real UI loaded via `take_snapshot` + `take_screenshot`. If `.env` lacks credentials or login fails, call `close_page`, emit `HALT` (never approve a login screen or mark `[x]`), and ask the user via `ask_question` (never plain-text bullets).
4. Always close the temporary tab via `close_page` on both `STOP` and `HALT`.

## Core Loop Workflow

Maintain an iteration counter `N` (starting at `1`) and a persistent Attempt
Ledger (format from [`/performance-optimization`](../performance-optimization/SKILL.md)).

### Step 1: Pin Target, Conditions & Interactive Scenarios

Lock identical conditions for every iteration so deltas reflect code changes,
not environment noise:

- **Target URL & Emulation**: Exact route, pinned `emulate` settings
  (`viewport`, `networkConditions`, `cpuThrottlingRate`, `colorScheme`), and
  cache state.
- **Interactive Scenario Matrix (`reload: false`)**: Deterministic gestures
  repeated identically each iteration (e.g., pan/zoom sweep, continuous scroll,
  dense hover, panel/modal toggle, active animation playback) using fixed
  targets, coordinates, distances, and step counts.
- **Budgets**:
  - **Track A (Load / CWV)**: Use the thresholds defined in
    [`/performance-optimization`](../performance-optimization/SKILL.md) and
    `/debug-optimize-lcp`.
  - **Track B (Interactive / Graphics)**: Smooth frame pacing matched to the
    detected display refresh rate (`p95FrameMs <= targetFrameMs`, e.g.,
    `<= 16.67ms` at 60 Hz or `<= 8.33ms` at 120 Hz; `jankFrames (> 50ms) = 0`),
    zero `ForcedReflow` insights inside load or continuous gestures, bounded
    paint/GPU layers, zero flicker, zero browser console issues, and 100%
    visual/feature parity against Iteration 1 baseline screenshots.

### Step 2: Generate Dual-Track Performance Report (Iteration N)

Actively execute `/chrome-devtools` native tools on every iteration—never guess
metrics. Measure **both** tracks because a page can score 100/100 on initial
load and still stutter during live interaction.

#### Track A — Initial Load & CWV (`reload: true`, Full `/debug-optimize-lcp`)

Invoke and execute **all 5 phases of `/debug-optimize-lcp`** end to end using
native `/chrome-devtools` tools:

1. **Reload trace**: `navigate_page` + pinned `emulate` +
   `performance_start_trace` (`pageId`, `reload: true`, `autoStop: true`).
2. **Analyze every insight**: Call `performance_analyze_insight` (`pageId`,
   `insightSetId`, `insightName`) for **all** returned insights
   (`LCPBreakdown`, `DocumentLatency`, `RenderBlocking`, `LCPDiscovery`,
   `ForcedReflow`, `NetworkDependencyTree`, etc.).
3. **Official LCP element & HTML audit snippets**: Run **both** snippets from
   `/debug-optimize-lcp` (`references/lcp-snippets.md` — _"Identify LCP
   Element"_ and _"Audit Common Issues"_) via `evaluate_script` (`pageId`).
4. **Network waterfall, console & Lighthouse**: Call `list_network_requests` +
   `get_network_request` on the LCP resource and critical assets,
   `list_console_messages` (including browser Issues), and `lighthouse_audit`.
5. **Constrained emulation check**: When desktop traces mask network or CPU
   bottlenecks, also verify under `/debug-optimize-lcp`'s constrained `emulate`
   profile (`networkConditions: "Fast 3G"`, `cpuThrottlingRate: 4`).

#### Track B — Interactive & Graphics Rendering (`reload: false`)

Execute via native `/chrome-devtools` tools, keeping **trace recording** and
**pure frame-timing** separate so profiler overhead and MCP round-trips do not
distort FPS:

1. **Screenshots**: Call `take_screenshot` (`pageId`) for the initial view and
   each key interactive state. Iteration 1 is the immutable visual baseline;
   Iteration `N >= 2` is compared directly against it.
2. **Native DevTools interaction trace (`reload: false`)**: For each scenario:
   - Call `performance_start_trace` (`pageId`, `reload: false`,
     `autoStop: false`).
   - Execute the deterministic gesture with native input tools (`click`,
     `hover`, `drag`, `press_key`; use `evaluate_script` only for gestures like
     `wheel` zoom or continuous pixel pan).
   - Call `performance_stop_trace` (`pageId`).
   - Call `performance_analyze_insight` (`pageId`, `insightSetId`,
     `insightName`) on every returned insight (`INPBreakdown`, `ForcedReflow`,
     `CLSCulprits`, `LongTasks`, etc.) and `performance_analyze_custom_track`
     if custom tracks appear.
3. **Pure untraced gesture frame sample**: With **no active trace running**,
   run the start snippet from
   [references/frame-sampler-snippet.md](references/frame-sampler-snippet.md)
   via `evaluate_script` (`waitForStableDom: false`), execute the tight
   deterministic gesture, and run the stop snippet to capture clean
   `estimatedRefreshHz`, `targetFrameMs`, `avgFps`, `p95FrameMs`, `maxFrameMs`,
   `droppedFramesNative`, `droppedFrames60Hz`, `jankFrames`, and
   `longAnimationFrames` without profiler distortion. (Set `knownRefreshHz` in
   the snippet when testing under sustained severe jank.)
4. **CSS & compositor layer inspection**: Call `take_snapshot` to obtain the
   element `uid`, then call `get_css_styles` (`pageId`, `uid`,
   `computedProperties` for `transform`, `opacity`, `will-change`, `contain`,
   `content-visibility`, `filter`, `backdrop-filter`, `isolation`, `position`)
   on hot/janky elements.
5. **Post-interaction console & browser Issues check**: Re-run
   `list_console_messages` after exercising interactive panels, modals, or
   forms to catch errors, warnings, and browser Issues that only fire when
   interactive UI mounts (e.g., missing form labels or field `id`/`name`).

Record raw metrics, deltas vs. Iteration `N - 1` (and vs. Baseline `1`), and
visual parity status in the report. Repeat a measurement if results look noisy.

### Step 3: Evaluate Exit Condition

Apply the keep/stop criteria from
[`/performance-optimization`](../performance-optimization/SKILL.md) across
**both** tracks plus the fidelity invariant:

- **STOP — Budgets clean**: Track A and Track B meet their budgets, visual and
  feature parity pass, and no actionable insights, forced reflows, console
  issues, or bottlenecks remain.
- **STOP — Plateau**: For `N >= 2`, neither track shows measurable gain beyond
  run-to-run noise vs. Iteration `N - 1`, and no untested high-confidence
  bottleneck remains. Revert neutral/regressive edits from Iteration `N - 1`.
- **HALT — Blocker or fidelity conflict**: URL unreachable, full
  `chrome-devtools` MCP unavailable, or the only remaining fix would alter
  visual output or drop a feature. Report clearly to the user.
- **CONTINUE**: Actionable, fidelity-preserving improvements remain. Go to
  Step 4.

In standalone invocations (outside `/implementation-loop`), on either `STOP`
exit (`STOP — Budgets clean` or `STOP — Plateau`), end the final summary with a
clear **Next Step** recommendation advising the user to run
[`/safe-commit-loop`](../safe-commit-loop/SKILL.md) to complete full verification, build,
documentation alignment, certified commit, and remote push—without running
`git commit` or `git push` automatically.

### Step 4: Delegate Optimization Planning to Specialist Skills

Before modifying any code:

1. Actively invoke `/modern-web-guidance` (`search` + `retrieve`) for every
   HTML, CSS, or client-JS capability touched by the findings.
2. Follow the strict subpart priority order of `/debug-optimize-lcp` for Track
   A (eliminate Resource Load Delay and Element Render Delay before shrinking
   Resource Load Duration or TTFB), [`/performance-optimization`](../performance-optimization/SKILL.md)
   (bottleneck ranking, attribution, ledger discipline), every triggered
   **Conditional Specialist Skill**, and every applicable skill in
   `Dynamic Plan & Scope Skills` (passing them to any subagent delegated for
   planning).
3. Build a prioritized Optimization Plan listing each target file, the owning
   skill guiding the fix, the expected metric delta, and confirmation that
   visual and functional output stays 100% identical. Skip ideas already marked
   `reverted` in the Attempt Ledger unless new evidence justifies retrying them.

### Step 5: Execute Fixes & Verify

1. Apply the Iteration `N` plan strictly scoped to the measured bottlenecks,
   honoring every rule and fallback from the invoked core, specialist, and
   `Dynamic Plan & Scope Skills` (passing them to any subagent delegated for
   fixes).
2. Run relevant tests, lint, and build checks; confirm all affected features
   still behave identically; re-run the
   [Fresh Build & Runtime Sync Gate](#fresh-build--runtime-sync-gate-before-iteration-1--after-fixes)
   (source build, server restart, and/or Docker rebuild when applicable) so the
   next iteration measures the updated code.
3. Log every applied change in the Attempt Ledger.

### Step 6: Loop Back to Step 2

Increment `N` and re-run **both Track A and Track B** (including
`take_screenshot` comparison vs. Iteration 1 baseline) under the exact same
Step 1 conditions.

- **Keep** changes with measurable gains beyond noise, green tests, and
  100% visual/feature parity.
- **Revert** any change that is neutral, regressive, breaks tests, introduces
  flicker, or changes visual/feature output, recording numbers and reason in
  the Attempt Ledger.

Repeat until a Step 3 exit condition is met.

## Report Structure

```markdown
## Performance Report — Iteration <N>

**Target**: `<url>` | **Conditions**: `<emulation / viewport / cache>` | **Build/Runtime**: `<rebuilt command | fresh HMR | no runtime change>`
**Skills Invoked**: `<core + triggered specialist + dynamic plan/scope skills>`

### Track A — Initial Load & CWV (`reload: true`)

| Metric                  | Baseline (Iter 1) | Previous (Iter N-1) | Current (Iter N) | Delta vs Prev | Status                   |
| ----------------------- | ----------------- | ------------------- | ---------------- | ------------- | ------------------------ |
| LCP                     | ...               | ...                 | ...              | ...           | Good / Needs Imp. / Poor |
| INP                     | ...               | ...                 | ...              | ...           | ...                      |
| CLS                     | ...               | ...                 | ...              | ...           | ...                      |
| ForcedReflow            | ...               | ...                 | ...              | ...           | ...                      |
| Console Errors / Issues | ...               | ...                 | ...              | ...           | ...                      |

### Track B — Interactive & Graphics Rendering (`reload: false`)

| Scenario    | Target (Hz / ms)  | Avg FPS (pure) | p95 Frame (ms) | Max Frame (pure) | Dropped (native / 60Hz) | Jank (>50ms) | Native Insights | Visual Parity vs Baseline |
| ----------- | ----------------- | -------------- | -------------- | ---------------- | ----------------------- | ------------ | --------------- | ------------------------- |
| `<gesture>` | `... Hz / ... ms` | ...            | ...            | ...              | `... / ...`             | ...          | ...             | Pass / Fail               |

### Findings & Bottlenecks

1. ...

### Optimization Plan

1. `[file]` — fix summary (guided by `<skill>`, visual/feature impact: none)

### Attempt Ledger

| Iter | Change | Before → After | Visual / Feature Parity | Verdict         | Why |
| ---- | ------ | -------------- | ----------------------- | --------------- | --- |
| ...  | ...    | ...            | Pass / Fail             | kept / reverted | ... |

### Gate Decision

`CONTINUE`, `STOP`, or `HALT` — one-sentence justification.

**Exit Evidence**: _(on `STOP`)_ include the line defined in [Exit Evidence Contract](#exit-evidence-contract).

### Next Step _(on standalone `STOP`)_

Recommend running [`/safe-commit-loop`](../safe-commit-loop/SKILL.md) for full verification, build, documentation alignment, certified commit, and remote push.
```

## Exit Evidence Contract

On `STOP` (and when `<artifactDir>/run_checklist.md` exists), mark Stage 2c `[x]` with ``skill=read | isolatedContext=`<ctx>` | final_url=`<target non-login URL>` | screenshots=`<baseline + final inspected>` | traces=`<Track A/B>` | metrics=`<Track A/B summary>` | console_issues=`<n>` | close_page=OK`` (on `STOP — Plateau`, report the actual remaining `console_issues=<n>` count). On `HALT`, call `close_page`, leave Stage 2c `- [ ]` with `HALT` and the blocker reason, and report the blocker truthfully.

## Rules

- **Priority #1 — 100% full `chrome-devtools` MCP always**: Never downgrade to
  a trimmed `browser` subagent or non-MCP substitute; invoke native MCP tools
  first before `evaluate_script`.
- **Authenticated non-login verification & cleanup**: Always verify the real UI
  with `take_snapshot` + `take_screenshot` (never `list_console_messages` alone
  or a login screen), auto-authenticate via `.env` when needed, and call
  `close_page` on both `STOP` and `HALT`.
- **Orchestrate—never duplicate**: Actively read and invoke the core (including
  all 5 phases of `/debug-optimize-lcp`), triggered specialist, and dynamic
  plan/scope skills instead of inventing or copying their rules here.
- **Separate trace from pure frame sampling**: Never wrap `rAF` sampling across
  `performance_start_trace`/`stop_trace` round-trips as your primary FPS
  reading; measure FPS in a tight untraced window alongside the DevTools trace.
- **Measure both load (`reload: true`) and interaction (`reload: false`)**:
  Never declare an app fast from initial-load metrics alone, and always re-run
  fresh traces each iteration.
- **Real optimizations only**: Zero feature loss, zero animation stripping,
  zero visual-quality degradation, zero resolution downgrades.
- **Verify visual parity via `take_screenshot`**: Compare every interactive
  state against Iteration 1 baseline screenshots; revert any flicker, clipping,
  or style drift immediately.
- **Neutral or parity-breaking is a revert**: Keep only proven, green,
  fidelity-preserving wins and log every reverted attempt in the ledger.
- **Stop honestly**: When budgets pass or metrics plateau, present the final
  Baseline → Final summary across both tracks and the full Attempt Ledger.
- **Recommend `/safe-commit-loop` on standalone `STOP`**: When exiting cleanly outside
  `/implementation-loop`, always close the final summary by recommending
  `/safe-commit-loop` without running `git commit` or `git push` automatically.
