// Injected into the page (fixture or real app): records every frame, long animation frame and slow input
// event between start() and stop(). Plain JS so it can be evaluated over CDP in the real app too.
(() => {
  if (window.__perf) return;
  let frames = [];
  let loafs = [];
  let events = [];
  let on = false;
  let last = 0;
  // Each start() runs its own frame loop: one still waiting for its frame when stop() and start() come close
  // together would otherwise run on beside the new one, and every frame would count twice (half the times).
  let run = 0;
  const loop = (mine) => {
    const tick = (t) => {
      if (!on || mine !== run) return;
      if (last) frames.push(t - last);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const loafObs = new PerformanceObserver((list) => {
    if (!on) return;
    for (const e of list.getEntries()) {
      loafs.push({
        start: e.startTime,
        duration: e.duration,
        blocking: e.blockingDuration,
        render: e.renderStart ? e.startTime + e.duration - e.renderStart : 0,
        styleLayout: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0,
        scripts: e.scripts.map((s) => ({ invoker: s.invoker, fn: s.sourceFunctionName, url: (s.sourceURL || '').replace(/^.*\/src\//, 'src/').replace(/\?.*$/, ''), char: s.sourceCharPosition, duration: Math.round(s.duration), forced: Math.round(s.forcedStyleAndLayoutDuration) })),
      });
    }
  });
  try { loafObs.observe({ type: 'long-animation-frame', buffered: false }); } catch { /* not in this browser */ }
  const evObs = new PerformanceObserver((list) => {
    if (!on) return;
    for (const e of list.getEntries()) if (['click', 'pointerdown', 'pointerup', 'keydown', 'wheel'].includes(e.name)) events.push({ name: e.name, duration: e.duration, delay: e.processingStart - e.startTime, processing: e.processingEnd - e.processingStart, target: e.target ? (e.target.className || e.target.tagName) + '' : '' });
  });
  try { evObs.observe({ type: 'event', durationThreshold: 16, buffered: false }); } catch { /* not in this browser */ }
  window.__perf = {
    start() {
      frames = [];
      loafs = [];
      events = [];
      last = 0;
      on = true;
      loop(++run);
    },
    stop() {
      on = false;
      const sorted = [...frames].sort((a, b) => a - b);
      const q = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] : 0);
      return {
        frames: frames.length,
        p50: q(0.5), p95: q(0.95), p99: q(0.99), max: sorted.at(-1) ?? 0,
        over33: frames.filter((f) => f > 33.4).length,
        over50: frames.filter((f) => f > 50).length,
        loafs: loafs.sort((a, b) => b.duration - a.duration).slice(0, 8),
        loafTotal: loafs.reduce((s, l) => s + l.duration, 0),
        blockingTotal: loafs.reduce((s, l) => s + l.blocking, 0),
        events,
        nodes: document.getElementsByTagName('*').length,
        cards: document.querySelectorAll('.discover .title-grid > .card').length,
        imgs: document.images.length,
        heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null,
      };
    },
  };
})();
