# Frame-Timing & LoAF Sampler Snippets

Measurement-only snippets for **Track B (`reload: false`)** in [`SKILL.md`](../SKILL.md), executed via `/chrome-devtools` `evaluate_script` with `waitForStableDom: false`. These snippets collect runtime frame pacing data without modifying page behavior or visuals.

## Start Sampler

Run immediately before `performance_start_trace` (`reload: false`, `autoStop: false`):

```js
() => {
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
    const p95Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return {
      frames: sorted.length,
      totalMs: Math.round(totalMs),
      avgFps: totalMs > 0 ? Number(((sorted.length * 1000) / totalMs).toFixed(1)) : 0,
      p95FrameMs: sorted.length > 0 ? Number(sorted[p95Idx].toFixed(2)) : 0,
      maxFrameMs: sorted.length > 0 ? Number(sorted[sorted.length - 1].toFixed(2)) : 0,
      droppedFrames: sorted.filter((d) => d > 20).length, // 60 Hz frame-drop baseline
      jankFrames: sorted.filter((d) => d > 50).length,
      longAnimationFrames: state.loafs
    };
  };

  window.__perfLoopSampler = state;
  return { started: true };
}
```

## Stop Sampler & Read Summary

Run immediately after `performance_stop_trace`:

```js
() => {
  const result = window.__perfLoopSampler?.stop?.() ?? null;
  delete window.__perfLoopSampler;
  return result;
}
```
