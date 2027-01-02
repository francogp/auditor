# Frame-Timing & LoAF Sampler Snippets

Measurement-only snippets for **Track B (`reload: false`)** in [`SKILL.md`](../SKILL.md), executed via `/chrome-devtools` `evaluate_script` with `waitForStableDom: false`. These snippets collect runtime frame pacing data without modifying page behavior or visuals.

> Run this sampler in a **pure untraced gesture window** (no active `performance_start_trace` running). Wrapping the sampler around `performance_start_trace` / `performance_stop_trace` MCP round-trips inflates total duration and adds profiler overhead spikes.

## Start Sampler

Run immediately before the tight deterministic gesture (optionally replace
`knownRefreshHz = null` with a known panel rate, e.g., `120`, when measuring
under sustained severe jank):

```js
(knownRefreshHz = null) => {
  window.__perfLoopSampler?.stop?.();
  const state = {
    active: true,
    rafId: 0,
    lastTs: 0,
    deltas: [],
    loafs: [],
    observer: null
  };

  if (typeof PerformanceObserver === 'function') {
    const supported = PerformanceObserver.supportedEntryTypes ?? [];
    if (supported.includes('long-animation-frame')) {
      state.observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          state.loafs.push({
            startTime: Math.round(entry.startTime),
            duration: Math.round(entry.duration),
            blockingDuration: Math.round(entry.blockingDuration ?? 0),
            scripts: (entry.scripts ?? []).slice(0, 3).map((s) => ({
              invoker: s.invoker,
              duration: Math.round(s.duration),
              sourceURL: s.sourceURL
            }))
          });
        }
      });
      state.observer.observe({ type: 'long-animation-frame', buffered: false });
    }
  }

  const tick = (ts) => {
    if (!state.active) return;
    if (state.lastTs > 0) state.deltas.push(ts - state.lastTs);
    state.lastTs = ts;
    state.rafId = requestAnimationFrame(tick);
  };
  state.rafId = requestAnimationFrame(tick);

  state.stop = () => {
    state.active = false;
    cancelAnimationFrame(state.rafId);
    state.observer?.disconnect();
    const sorted = [...state.deltas].sort((a, b) => a - b);
    const totalMs = sorted.reduce((acc, d) => acc + d, 0);
    const p10Idx = Math.floor(sorted.length * 0.1);
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    const hasKnownHz =
      typeof knownRefreshHz === 'number' && Number.isFinite(knownRefreshHz) && knownRefreshHz > 0;
    // Use p10 (fastest steady frames) snapped to standard refresh rates so sustained
    // 30 fps jank on a 60 Hz display is not misclassified as a 30 Hz panel.
    const refFrameMs = sorted.length > 0 ? sorted[p10Idx] : 16.67;
    const rawHz = refFrameMs > 0 ? 1000 / refFrameMs : 60;
    const standardRates = [60, 75, 90, 120, 144, 165, 240];
    const snapped = standardRates.find((r) => Math.abs(rawHz - r) / r <= 0.12);
    const estimatedRefreshHz = hasKnownHz
      ? Math.round(knownRefreshHz)
      : (snapped ?? Math.max(60, Math.round(rawHz)));
    const targetFrameMs = Number((1000 / estimatedRefreshHz).toFixed(2));
    return {
      frames: sorted.length,
      totalMs: Math.round(totalMs),
      estimatedRefreshHz,
      targetFrameMs,
      avgFps: totalMs > 0 ? Number(((sorted.length * 1000) / totalMs).toFixed(1)) : 0,
      p95FrameMs: sorted.length > 0 ? Number(sorted[p95Idx].toFixed(2)) : 0,
      maxFrameMs: sorted.length > 0 ? Number(sorted[sorted.length - 1].toFixed(2)) : 0,
      // Native drop uses 1.5x vsync interval (standard missed-vsync margin); 60Hz keeps >20ms baseline.
      droppedFramesNative: sorted.filter((d) => d > targetFrameMs * 1.5).length,
      droppedFrames60Hz: sorted.filter((d) => d > 20).length,
      jankFrames: sorted.filter((d) => d > 50).length,
      longAnimationFrames: state.loafs
    };
  };

  window.__perfLoopSampler = state;
  return { started: true };
};
```

## Stop Sampler & Read Summary

Run immediately after the gesture completes:

```js
() => {
  const result = window.__perfLoopSampler?.stop?.() ?? null;
  delete window.__perfLoopSampler;
  return result;
};
```
