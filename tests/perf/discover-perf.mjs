// Discover performance run: frame times, long animation frames (with the scripts in them), input latency and a
// Chrome trace per step. Two modes:
//   fixture: node tests/perf/discover-perf.mjs fixture <look> [outDir]   (vite on 1421, made-up endless catalog)
//   cdp:     node tests/perf/discover-perf.mjs cdp <port> [outDir]       (a running Orbit with remote debugging)
// Every step uses real input (mouse wheel, clicks, keys) sent through the browser, not DOM calls.
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const recorder = readFileSync(join(here, 'recorder.js'), 'utf8');
const [mode = 'fixture', arg = 'arc', outArg] = process.argv.slice(2);
const out = outArg ?? join(here, 'out', `${mode}-${arg}-${Date.now()}`);
mkdirSync(out, { recursive: true });
const TRACE = process.env.PERF_TRACE !== '0';
const SIZE = (process.env.PERF_SIZE ?? '1920x1080').split('x').map(Number);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let browser, page;
if (mode === 'cdp') {
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${arg}`);
  page = browser.contexts()[0].pages().find((p) => !p.url().startsWith('devtools')) ?? browser.contexts()[0].pages()[0];
} else {
  browser = await chromium.launch({
    executablePath: process.env.PERF_CHROME ?? '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome',
    headless: true,
    args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
  });
  const context = await browser.newContext({ viewport: { width: SIZE[0], height: SIZE[1] }, deviceScaleFactor: Number(process.env.PERF_DPR ?? 1) });
  page = await context.newPage();
  // Four cores here: Auto effects would drop to reduced (glass-perf-12-02). Measure the full effects his PC gets.
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 }));
  const extra = process.env.PERF_QUERY ?? '';
  await page.goto(`http://127.0.0.1:1421/tests/ui/app.html?room=home&look=${arg}&perf-catalog${extra}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}
// PERF_CSS: extra CSS laid over the app, to try a styling change without editing it.
if (process.env.PERF_CSS) await page.addStyleTag({ content: process.env.PERF_CSS });
await page.evaluate(recorder);
const cdp = await page.context().newCDPSession(page);

const results = [];
async function step(name, action, { settle = 1200 } = {}) {
  if (TRACE) {
    await cdp.send('Tracing.start', {
      traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink', 'cc', 'benchmark', 'loading', 'v8.execute'], recordMode: 'recordAsMuchAsPossible' },
      transferMode: 'ReturnAsStream',
    });
  }
  await page.evaluate(() => window.__perf.start());
  const t0 = Date.now();
  await action();
  const actionMs = Date.now() - t0;
  await sleep(settle);
  const stats = await page.evaluate(() => window.__perf.stop());
  let trace = null;
  if (TRACE) {
    const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
    await cdp.send('Tracing.end');
    const { stream } = await done;
    let data = '';
    for (;;) {
      const chunk = await cdp.send('IO.read', { handle: stream });
      data += chunk.data;
      if (chunk.eof) break;
    }
    await cdp.send('IO.close', { handle: stream });
    const file = join(out, `${results.length.toString().padStart(2, '0')}-${name}.json`);
    writeFileSync(file, data);
    trace = summarize(JSON.parse(data));
  }
  const row = { name, actionMs, ...stats, trace };
  results.push(row);
  const top = stats.loafs[0];
  console.log(
    `${name.padEnd(34)} frames ${String(stats.frames).padStart(4)}  p50 ${stats.p50.toFixed(1).padStart(5)}  p95 ${stats.p95.toFixed(1).padStart(6)}  max ${stats.max.toFixed(0).padStart(4)}  >33ms ${String(stats.over33).padStart(3)}  LoAF ${stats.loafTotal.toFixed(0).padStart(5)}ms` +
      (trace ? `  dropped ${trace.dropped}/${trace.reported}  main ${trace.mainBusy}ms [${trace.topMain}]` : '') +
      `  nodes ${stats.nodes} cards ${stats.cards}` +
      (stats.events.length ? `  input ${stats.events.map((e) => `${e.name}:${e.duration}`).join(',')}` : '') +
      (top ? `\n    worst LoAF ${top.duration.toFixed(0)}ms (render ${top.render.toFixed(0)}, style+layout ${top.styleLayout.toFixed(0)}): ${top.scripts.slice(0, 3).map((s) => `${s.invoker} ${s.fn || ''} ${s.url}:${s.char} ${s.duration}ms forced ${s.forced}`).join(' | ')}` : ''),
  );
  return row;
}

/** Main-thread totals by event type, and compositor frames dropped. */
function summarize(trace) {
  const events = trace.traceEvents ?? trace;
  const renderer = events.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
  const main = renderer ? events.filter((e) => e.pid === renderer.pid && e.tid === renderer.tid) : [];
  const by = {};
  for (const e of main) {
    if (e.ph !== 'X' || !e.dur) continue;
    if (!['FunctionCall', 'EvaluateScript', 'UpdateLayoutTree', 'Layout', 'Paint', 'PrePaint', 'Layerize', 'Commit', 'HitTest', 'ParseHTML', 'TimerFire', 'FireAnimationFrame', 'EventDispatch', 'GCEvent', 'MajorGC', 'MinorGC', 'V8.GC_SCAVENGER', 'IntersectionObserverController::computeIntersections', 'ResizeObserverController::BroadcastObservations', 'Decode Image', 'ImageDecodeTask', 'RunMicrotasks', 'ScrollLayer', 'UpdateLayer', 'RecalculateStyles', 'Document::updateStyleAndLayout'].includes(e.name)) continue;
    by[e.name] = (by[e.name] ?? 0) + e.dur / 1000;
  }
  const tasks = main.filter((e) => e.ph === 'X' && (e.name === 'RunTask' || e.name === 'ThreadControllerImpl::RunTask') && e.dur);
  const mainBusy = Math.round(tasks.reduce((s, e) => s + e.dur, 0) / 1000);
  const decodes = events.filter((e) => e.ph === 'X' && (e.name === 'ImageDecodeTask' || e.name === 'Decode Image') && e.dur);
  const raster = events.filter((e) => e.ph === 'X' && e.name === 'RasterTask' && e.dur);
  const reporters = events.filter((e) => e.name === 'PipelineReporter' && e.ph === 'b');
  const dropped = reporters.filter((e) => /DROPPED/.test(e.args?.chrome_frame_reporter?.state ?? '')).length;
  const top = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${v.toFixed(0)}`).join(', ');
  return { mainBusy, topMain: top, by, decodeMs: Math.round(decodes.reduce((s, e) => s + e.dur, 0) / 1000), decodes: decodes.length, rasterMs: Math.round(raster.reduce((s, e) => s + e.dur, 0) / 1000), reported: reporters.length, dropped, longTasks: tasks.filter((t) => t.dur > 50000).map((t) => Math.round(t.dur / 1000)) };
}

const outlet = () => page.locator('.outlet').filter({ visible: true }).first();
async function overOutlet() {
  const box = await outlet().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + Math.min(box.height * 0.6, box.height - 40));
}
/** A person flicking the wheel: notches of 100px, `rate` per second, for `seconds`. */
async function wheel(direction, seconds, rate = 20) {
  await overOutlet();
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    await page.mouse.wheel(0, 100 * direction);
    await sleep(1000 / rate);
  }
}
async function clickNav(room) {
  await page.locator(`.titlebar [data-room="${room}"]`).filter({ visible: true }).first().click();
}
const discover = () => page.locator('.discover').filter({ visible: true }).first();
async function waitGrid() {
  await page.waitForFunction(() => [...document.querySelectorAll('.discover')].some((d) => d.offsetParent && d.querySelectorAll('.title-grid > .card').length > 0), null, { timeout: 15000 });
}
async function clickSegment(i) {
  await discover().locator('.discover-bar .segments:not([hidden]) .segment').nth(i).click();
}
async function scrollTop() {
  await outlet().evaluate((el) => el.scrollTo({ top: 0 }));
  await sleep(300);
}

// 1. Fresh launch: Home → Movies the first time (catalog cold, nothing decoded).
await sleep(1500);
await step('enter-movies-cold', async () => {
  await clickNav('movies');
  await waitGrid();
}, { settle: 2500 });
// 2. The first wheel scroll on a page just opened.
await step('first-scroll-down', () => wheel(1, 3), { settle: 800 });
await step('scroll-up', () => wheel(-1, 3), { settle: 800 });
// 3. Away and back: the kept page shown again (warm).
await step('to-series-cold', async () => {
  await clickNav('series');
  await waitGrid();
}, { settle: 2500 });
await step('back-to-movies-warm', async () => {
  await clickNav('movies');
  await waitGrid();
}, { settle: 1500 });
// 4. Catalog tabs: Popular → New → Featured → Popular.
const tabs = await discover().locator('.discover-bar .segments:not([hidden]) .segment').count();
for (let i = 1; i <= Math.min(tabs, 3); i++) await step(`catalog-tab-${i % tabs}`, () => clickSegment(i % tabs), { settle: 1500 });
// 5. A long session: keep scrolling down (the grid keeps loading pages).
for (let round = 1; round <= Number(process.env.PERF_ROUNDS ?? 4); round++) await step(`long-scroll-${round}`, () => wheel(1, 6, 25), { settle: 600 });
// 6. After the long session: scroll on a big grid, then tabs and pages again.
await step('deep-scroll-up', () => wheel(-1, 3), { settle: 600 });
await step('deep-to-home', async () => clickNav('home'), { settle: 1500 });
await step('deep-back-to-movies', async () => {
  await clickNav('movies');
  await waitGrid();
}, { settle: 1500 });
await step('deep-scroll-again', () => wheel(1, 3), { settle: 600 });
await step('deep-catalog-tab', () => clickSegment(1), { settle: 1500 });
await scrollTop();
await step('after-switch-scroll', () => wheel(1, 3), { settle: 600 });

writeFileSync(join(out, 'results.json'), JSON.stringify(results, null, 1));
console.log(`\nWrote ${out}`);
await browser.close();
