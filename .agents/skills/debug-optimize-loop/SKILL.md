---
name: debug-optimize-loop
description: >-
  Run an active, iterative web performance debugging and optimization loop using
  the Chrome DevTools MCP plugin. Orchestrates /chrome-devtools,
  /debug-optimize-lcp, and /performance-optimization to capture real performance
  reports, build an optimization plan, execute every fix in the report while
  always complying with /modern-web-guidance, and re-run the full report loop
  until no actionable improvements remain or no measurable gain is observed
  relative to the previous iteration. Use whenever the user invokes
  /debug-optimize-loop, asks for an iterative performance optimization loop,
  wants repeated Chrome DevTools trace/LCP/CWV audits and fixes until maxed out,
  or mentions optimizing a web app in a measure-fix-remeasure cycle.
---

# Debug & Optimize Loop

Orchestrates an evidence-based, iterative performance optimization loop powered
by the **Chrome DevTools** MCP plugin. Every iteration coordinates:

- `/chrome-devtools` (live browser control, traces, network, console, CSS, DOM, emulation, Lighthouse)
- `/debug-optimize-lcp` (LCP subpart breakdown, insights, element identification, waterfall checks)
- [`/performance-optimization`](../performance-optimization/SKILL.md) (baseline discipline, bottleneck triage, keep-or-revert verification, attempt ledger)
- `/modern-web-guidance` (mandatory modern HTML/CSS/client-JS standards and Baseline fallbacks before editing UI code)

The loop **only stops** when there is nothing left to improve or when no
measurable performance improvement is observed compared to the previous loop
iteration.

## Prerequisites

- The **Chrome DevTools** MCP server (`/chrome-devtools`) is connected and its
  tools are available. If the plugin tools are missing or fail to initialize,
  stop and notify the user before proceeding.
- A reachable target URL (e.g., local dev/preview server or production/staging
  URL). If a local build or server must be started or restarted so fixes take
  effect, do so before recording the next iteration's trace.

## Core Loop Workflow

Keep a running iteration counter `N` (starting at `1`) and a persistent ledger
of every attempted optimization (both kept and reverted) so dead ideas are never
retried.

### Step 1: Pin Target & Measurement Conditions

Lock identical conditions for every iteration so deltas measure your code
changes, not environment noise:

- **Target URL**: Exact URL and route under test.
- **Emulation**: Optional but consistent (e.g., `emulate` with
  `networkConditions: "Fast 3G"` and `cpuThrottlingRate: 4` when testing
  constrained mobile performance, or unthrottled desktop if requested).
- **Navigation state**: Fresh reload (`reload: true`) and consistent cache/data
  state across all iterations.
- **Metric budgets** (from [`/performance-optimization`](../performance-optimization/SKILL.md)):
  - LCP: `<= 2.5s` (subparts: TTFB ~40%, resource load delay `<10%`, resource load duration ~40%, element render delay `<10%`)
  - INP: `<= 200ms`
  - CLS: `<= 0.1`
  - Long tasks (`> 50ms`), render-blocking assets, oversized payloads, and runtime console errors minimized or eliminated.

### Step 2: Generate Performance Report (Iteration N)

Actively execute the **Chrome DevTools** MCP tools for every iteration—never
guess metrics or skip re-measuring:

1. **Navigate & capture trace** (`/chrome-devtools` + `/debug-optimize-lcp`):
   - Call `list_pages` or `new_page` / `navigate_page` to target the page with `pageId`.
   - Apply the pinned `emulate` settings if used in Step 1.
   - Run `performance_start_trace` with `pageId`, `reload: true`, and `autoStop: true`.
   - Run `lighthouse_audit` when broad Core Web Vitals, SEO, or best-practice diagnostics help surface non-trace issues.
2. **Analyze insights** (`/debug-optimize-lcp`):
   - Call `performance_analyze_insight` for every relevant insight set returned by the trace:
     - `LCPBreakdown` (the 4 sequential LCP subparts)
     - `DocumentLatency` (TTFB / server latency)
     - `RenderBlocking` (blocking CSS/JS)
     - `LCPDiscovery` (early discoverability of the LCP resource)
     - Any additional high-impact insights reported by the trace (layout shifts, forced reflows, long tasks, image delivery, etc.).
3. **Inspect LCP element, waterfall & runtime**:
   - Call `evaluate_script` with `pageId` using the `/debug-optimize-lcp` snippets to identify the LCP element tag/URL/timing and audit common HTML issues (`loading="lazy"` on LCP, missing `fetchpriority="high"`, render-blocking scripts).
   - Call `list_network_requests` (filtered by relevant `resourceTypes` such as `image`, `font`, `stylesheet`, `script`, `fetch`/`xhr`) and `get_network_request` for the critical resources.
   - Call `list_console_messages` to verify no runtime errors or warnings degraded rendering.
   - When layout/CSS/jank issues appear, use `get_css_styles` to inspect computed rules and cascade rather than assuming.
4. **Produce the Iteration N Report** using the template in [Report Structure](#report-structure).
   - Record raw metrics, LCP subparts, and exact deltas vs Iteration `N - 1` (and vs Baseline `1`).
   - Separate real bottlenecks from noise (repeat a trace if a measurement looks flaky or borderline).

### Step 3: Evaluate Exit Condition

Evaluate strictly after comparing Iteration `N` against Iteration `N - 1`:

- **STOP — Nothing left to improve**:
  - All Core Web Vitals are within "Good" thresholds, no actionable insights,
    render-blocking bottlenecks, long tasks, wasted bytes, or console errors
    remain in the report.
- **STOP — No measurable improvement (plateau)**:
  - For `N >= 2`, the report shows **no measurable improvement** compared to
    Iteration `N - 1` (all key metrics stayed flat within run-to-run noise or
    regressed) and no remaining untested, high-confidence bottleneck exists.
  - Revert any neutral or regressive changes from Iteration `N - 1` before
    declaring the loop complete so the codebase keeps only proven wins.
- **HALT — External blocker or correctness conflict**:
  - Only stop early if the target URL is unreachable/blocked, Chrome DevTools
    MCP fails, or a required optimization conflicts with product behavior or
    tests and needs user input. Report the exact blocker.
- **CONTINUE**:
  - Actionable items remain in the Iteration `N` report and previous iterations
    are still yielding progress (or `N === 1`). Proceed to Step 4.

### Step 4: Consult `/modern-web-guidance` & Build Optimization Plan

Before modifying **any** HTML, CSS, or client-side JS:

1. Run the `/modern-web-guidance` workflow (`search` with 2–5 word action-oriented
   English queries for each web capability touched, then `retrieve` the matching
   guide IDs). Examples of relevant patterns include:
   - image optimization / fetch priority / responsive images
   - `content-visibility` / lazy rendering
   - font loading / `font-display` / layout shift prevention
   - animations / view transitions / scroll-driven effects
   - dialogs, popovers, tables, or accessibility fixes triggered by the report
2. Draft a prioritized **Optimization Plan** covering **every** actionable item
   in the Iteration `N` report:
   - Rank by measured impact on the dominant bottleneck first (e.g., eliminate
     LCP Resource Load Delay and Element Render Delay before shrinking bytes;
     fix long tasks before micro-optimizations).
   - Map each finding to the exact file(s), planned change, expected metric
     impact, and applicable `/modern-web-guidance` pattern/fallback.
   - Skip ideas already marked as failed/reverted in the attempt ledger unless
     new evidence justifies revisiting them.

### Step 5: Execute Fixes & Verify Correctness

1. Implement **all** items in the Iteration `N` optimization plan cleanly,
   keeping changes strictly scoped to the reported findings.
2. Honor every applicable `/modern-web-guidance` rule (including required
   fallbacks for non-Baseline Widely Available features unless the project
   defines a custom browser support policy).
3. Verify correctness before re-measuring:
   - Run the project's relevant tests, build, and lint checks so no optimization
     breaks behavior or introduces static-analysis regressions.
   - If the app serves built assets, rebuild (and restart the server if needed)
     so the browser loads the exact updated bundle.
4. Update the attempt ledger with every applied change.

### Step 6: Loop Back to Step 2

Increment `N` to `N + 1` and return to **Step 2** under the **exact same
measurement conditions** from Step 1.

- Compare Iteration `N + 1` against Iteration `N`.
- **Keep** changes whose measured gains beat run-to-run noise with green tests.
- **Revert** changes that are neutral (within noise), worse, or break tests,
  and log them as `reverted` with the measured numbers and reason in the ledger.
- Continue looping until the Step 3 exit condition is met.

## Report Structure

Present each iteration's report concisely with this structure:

```markdown
## Performance Report — Iteration <N>

**Target**: `<url>` | **Conditions**: `<emulation / cache / viewport>`

### Metrics Summary

| Metric | Baseline (Iter 1) | Previous (Iter N-1) | Current (Iter N) | Delta vs Prev | Status |
| --- | --- | --- | --- | --- | --- |
| LCP | ... | ... | ... | ... | Good / Needs Imp. / Poor |
| INP | ... | ... | ... | ... | ... |
| CLS | ... | ... | ... | ... | ... |
| Long Tasks | ... | ... | ... | ... | ... |
| Console Errors | ... | ... | ... | ... | ... |

### LCP Subparts Breakdown

| Subpart | Time (ms) | % of LCP | Target |
| --- | --- | --- | --- |
| TTFB | ... | ... | ~40% |
| Resource load delay | ... | ... | <10% |
| Resource load duration | ... | ... | ~40% |
| Element render delay | ... | ... | <10% |

### Findings & Bottlenecks

1. ...

### Optimization Plan (`/modern-web-guidance` Checked)

1. `[file]` — fix description (guided by `/modern-web-guidance` `<topic>`)

### Attempt Ledger

| Iter | Change | Before → After | Verdict | Why |
| --- | --- | --- | --- | --- |
| ... | ... | ... | kept / reverted | ... |

### Gate Decision

`CONTINUE` or `STOP` — one-sentence justification.
```

## Rules

- **Always measure via `/chrome-devtools` MCP**: Never claim a metric improved or
  declare the loop done without fresh trace/network data from the current
  iteration.
- **Never skip `/modern-web-guidance`**: Consult it before implementing any
  HTML, CSS, or client-side JS optimization, and apply required fallbacks.
- **Finish the full report before re-looping**: Address every actionable item
  in the Iteration `N` optimization plan, rebuild/verify correctness, then run
  Iteration `N + 1`.
- **Neutral is a revert**: Code kept for no measurable gain is maintenance debt.
  Revert neutral or regressive changes and record them in the ledger.
- **No shortcuts on quality**: Never silence linter/auditor rules, skip tests,
  drop required functionality, or degrade accessibility to chase a metric.
- **Stop honestly**: When metrics plateau or nothing actionable remains, stop
  and present the final Baseline → Final summary and the full attempt ledger.
