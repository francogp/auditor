---
name: debug-optimize-loop
description: >-
  Run an active, iterative web performance debugging and optimization loop using
  Chrome DevTools MCP. Orchestrates /chrome-devtools, /debug-optimize-lcp,
  /performance-optimization, and /modern-web-guidance (plus specialist skills
  for GSAP, SCSS, memory, or a11y) to measure both initial load (reload: true,
  CWV, LCP, CLS, INP, Lighthouse, network waterfall) and live interactive
  graphics (reload: false traces, FPS, dropped frames, jank, stutter,
  pan/zoom/scroll, SVG/Canvas/DOM animations, Layout, Paint, Composite, GPU
  layers, flicker). Enforces strict visual and functional parity—only real
  optimizations with zero lost features or visual drift—until budgets pass or
  plateau. Use when invoking /debug-optimize-loop or optimizing load or runtime
  smoothness in a measure-fix-remeasure cycle.
---

# Debug & Optimize Loop

Thin **orchestrator** for an evidence-based, iterative performance optimization
loop powered by **Chrome DevTools** MCP. This skill **does not duplicate**
other skills' rules, tables, or optimization recipes—instead, it **actively
reads and invokes** the authoritative skills below and coordinates them across
every iteration.

## Skill Orchestration (Mandatory Active Invocation)

Before measuring or editing code, **actively read and follow** every core
skill, plus any conditional specialist skill triggered by the trace findings.
Never improvise rules that belong to these skills.

### Core Skills (Invoke in Every Session)

| Skill | Role in the Loop |
| --- | --- |
| `/chrome-devtools` | Live browser control, `reload: true` / `reload: false` traces, `performance_analyze_insight`, `performance_analyze_custom_track`, `take_screenshot`, `get_css_styles`, `evaluate_script`, `emulate`, `lighthouse_audit`, network, and console. |
| `/debug-optimize-lcp` | Track A (initial load) workflow: LCP subparts breakdown, insights, element/HTML audit snippets, waterfall checks, and load-optimization strategy order. |
| [`/performance-optimization`](../performance-optimization/SKILL.md) | CWV budgets, bottleneck triage, strict `Measure -> Identify -> Fix -> Verify` discipline, noise/revert rule ("neutral is a revert"), and the Attempt Ledger. |
| `/modern-web-guidance` | Mandatory consultation (`search` + `retrieve`) before editing any HTML, CSS, or client-side JS (containment, `content-visibility`, images, fonts, animations, Baseline fallbacks). |

### Conditional Specialist Skills (Invoke When Trace Findings Match)

| Symptom / Domain in Trace | Skill to Invoke Actively |
| --- | --- |
| GSAP tweens, timelines, `ScrollTrigger`, SVG/DOM motion jank | [`/gsap-performance`](../gsap-performance/SKILL.md) |
| SCSS/CSS rules, GPU layer promotion, `will-change`, transition vs. animation conflicts | [`/scss-best-practices`](../scss-best-practices/SKILL.md) |
| GC pauses, growing heap, detached DOM nodes hurting FPS | `/memory-leak-debugging` |
| Focus, ARIA, contrast, or `prefers-reduced-motion` impacted by a fix | `/a11y-debugging` |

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
- **Real pipeline optimizations only**: Improve *how* the browser computes and
  composites the exact same output—never remove effects, disable or shorten
  animations, lower rendering resolution/DPR, or hide features to chase a
  number.

If the only remaining option would alter the final visual result or drop a
feature, **do not apply it**: halt, explain the trade-off, and ask the user.

## Prerequisites

- The **Chrome DevTools** MCP server (`/chrome-devtools`) is connected and its
  tools are available. If missing or broken, stop and notify the user.
- A reachable target URL. Rebuild and restart the local server whenever fixes
  change served assets so the next iteration measures the updated bundle.

## Core Loop Workflow

Maintain an iteration counter `N` (starting at `1`) and a persistent Attempt
Ledger (format from [`/performance-optimization`](../performance-optimization/SKILL.md)).

### Step 1: Pin Target, Conditions & Interactive Scenarios

Lock identical conditions for every iteration so deltas reflect code changes,
not environment noise:

- **Target URL & Emulation**: Exact route, `emulate` settings (`viewport`,
  `networkConditions`, `cpuThrottlingRate`, `colorScheme`), and cache state.
- **Interactive Scenario Matrix (`reload: false`)**: Deterministic gestures
  repeated identically each iteration (e.g., pan/zoom sweep, continuous scroll,
  dense hover, panel/modal toggle, active animation playback) using fixed
  coordinates, distances, and step counts.
- **Budgets**:
  - **Track A (Load / CWV)**: Use the thresholds defined in
    [`/performance-optimization`](../performance-optimization/SKILL.md) and
    `/debug-optimize-lcp`.
  - **Track B (Interactive / Graphics)**: Smooth frame pacing for the target
    refresh rate (e.g., `avgFps >= 60`, `p95FrameMs <= 16.67ms`,
    `jankFrames (> 50ms) = 0`), zero forced synchronous layouts inside
    continuous gestures, bounded paint/GPU layers, zero flicker, and 100%
    visual/feature parity against Iteration 1 baseline screenshots.

### Step 2: Generate Dual-Track Performance Report (Iteration N)

Actively execute `/chrome-devtools` on every iteration—never guess metrics.
Measure **both** tracks because a page can score 100/100 on initial load and
still stutter during live interaction.

#### Track A — Initial Load & CWV (`reload: true`)

Invoke and execute the `/debug-optimize-lcp` workflow end to end using
`/chrome-devtools` (`navigate_page`, pinned `emulate`, `performance_start_trace`
with `reload: true`, `performance_analyze_insight`, `/debug-optimize-lcp`
`evaluate_script` snippets, `list_network_requests` / `get_network_request`,
`list_console_messages`, and `lighthouse_audit` when helpful).

#### Track B — Interactive & Graphics Rendering (`reload: false`)

Execute via `/chrome-devtools`:

1. **Screenshots**: Call `take_screenshot` (`pageId`, `filePath`) for the
   initial view and each key interactive state. Iteration 1 is the immutable
   visual baseline; Iteration `N >= 2` is compared directly against it.
2. **Gesture trace + frame timing**: For each scenario in the pinned matrix:
   - Install the start snippet from
     [references/frame-sampler-snippet.md](references/frame-sampler-snippet.md)
     via `evaluate_script` (`waitForStableDom: false`).
   - Call `performance_start_trace` (`pageId`, `reload: false`,
     `autoStop: false`, `filePath`).
   - Execute the deterministic gesture (`drag`, `hover`, `click`, `press_key`,
     or repeatable `evaluate_script`).
   - Call `performance_stop_trace` (`pageId`, `filePath`), then run the stop
     snippet from
     [references/frame-sampler-snippet.md](references/frame-sampler-snippet.md).
3. **Pipeline & CSS layer inspection**:
   - Run `performance_analyze_insight` on any interactive insights returned
     (`INPBreakdown`, `ForcedReflow`, `CLSCulprits`, `LongTasks`).
   - Run `performance_analyze_custom_track` if custom tracks appear.
   - Aggregate `RecalculateStyle` / `UpdateLayoutTree`, `Layout`,
     `UpdateLayerTree`, `Paint`, `CompositeLayers`, and `RasterTask` durations
     from the saved trace JSON.
   - Call `take_snapshot` to obtain the element `uid`, then call
     `get_css_styles` (`pageId`, `uid`, `computedProperties` for `transform`,
     `opacity`, `will-change`, `contain`, `content-visibility`, `filter`,
     `backdrop-filter`, `isolation`, `position`) on hot/janky elements.

Record raw metrics, deltas vs. Iteration `N - 1` (and vs. Baseline `1`), and
visual parity status in the report. Repeat a trace if results look noisy.

### Step 3: Evaluate Exit Condition

Apply the keep/stop criteria from
[`/performance-optimization`](../performance-optimization/SKILL.md) across
**both** tracks plus the fidelity invariant:

- **STOP — Budgets clean**: Track A and Track B meet their budgets, visual and
  feature parity pass, and no actionable bottlenecks or console errors remain.
- **STOP — Plateau**: For `N >= 2`, neither track shows measurable gain beyond
  run-to-run noise vs. Iteration `N - 1`, and no untested high-confidence
  bottleneck remains. Revert neutral/regressive edits from Iteration `N - 1`.
- **HALT — Blocker or fidelity conflict**: URL unreachable, Chrome DevTools
  MCP unavailable, or the only remaining fix would alter visual output or drop
  a feature. Report clearly to the user.
- **CONTINUE**: Actionable, fidelity-preserving improvements remain. Go to
  Step 4.

### Step 4: Delegate Optimization Planning to Specialist Skills

Before modifying any code:

1. Actively invoke `/modern-web-guidance` (`search` + `retrieve`) for every
   HTML, CSS, or client-JS capability touched by the findings.
2. Follow the optimization guidance of `/debug-optimize-lcp` (Track A),
   [`/performance-optimization`](../performance-optimization/SKILL.md)
   (bottleneck ranking, one isolated attribution at a time when needed, ledger
   discipline), and every triggered **Conditional Specialist Skill** from the
   orchestration table above.
3. Build a prioritized Optimization Plan listing each target file, the owning
   skill guiding the fix, the expected metric delta, and confirmation that
   visual and functional output stays 100% identical. Skip ideas already marked
   `reverted` in the Attempt Ledger unless new evidence justifies retrying them.

### Step 5: Execute Fixes & Verify

1. Apply the Iteration `N` plan strictly scoped to the measured bottlenecks,
   honoring every rule and fallback from the invoked skills.
2. Run relevant tests, lint, and build checks; confirm all affected features
   still behave identically; rebuild/restart the server if served assets changed.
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

**Target**: `<url>` | **Conditions**: `<emulation / viewport / cache>`
**Skills Invoked**: `<core + triggered specialist skills>`

### Track A — Initial Load & CWV (`reload: true`)

| Metric | Baseline (Iter 1) | Previous (Iter N-1) | Current (Iter N) | Delta vs Prev | Status |
| --- | --- | --- | --- | --- | --- |
| LCP | ... | ... | ... | ... | Good / Needs Imp. / Poor |
| INP | ... | ... | ... | ... | ... |
| CLS | ... | ... | ... | ... | ... |
| Long Tasks | ... | ... | ... | ... | ... |
| Console Errors | ... | ... | ... | ... | ... |

### Track B — Interactive & Graphics Rendering (`reload: false`)

| Scenario | Avg FPS | p95 Frame (ms) | Dropped (>20ms) | Jank (>50ms) | Style / Layout / Paint / Composite (ms) | Visual Parity vs Baseline |
| --- | --- | --- | --- | --- | --- | --- |
| `<gesture>` | ... | ... | ... | ... | `... / ... / ... / ...` | Pass / Fail (`<file>`) |

### Findings & Bottlenecks

1. ...

### Optimization Plan

1. `[file]` — fix summary (guided by `<skill>`, visual/feature impact: none)

### Attempt Ledger

| Iter | Change | Before → After | Visual / Feature Parity | Verdict | Why |
| --- | --- | --- | --- | --- | --- |
| ... | ... | ... | Pass / Fail | kept / reverted | ... |

### Gate Decision

`CONTINUE` or `STOP` — one-sentence justification.
```

## Rules

- **Orchestrate—never duplicate**: Actively read and invoke the core and
  triggered specialist skills instead of inventing or copying their rules here.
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
