// Trace one nav switch (big Discover grid ↔ Home) and print the main thread's long events with their args.
import { chromium } from '@playwright/test';
const [look = 'arc', grow = '500', which = 'nav'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 }));
await page.goto(`http://127.0.0.1:1421/tests/ui/app.html?room=home&look=${look}&perf-catalog${process.env.PERF_QUERY ?? ''}`);
await page.waitForFunction(() => 'orbitTest' in window);
await page.evaluate(() => window.orbitTest.ready);
const cdp = await page.context().newCDPSession(page);
const nav = (room) => page.locator(`.titlebar [data-room="${room}"]`).filter({ visible: true }).first().click();
const cards = () => page.evaluate(() => document.querySelectorAll('.discover .title-grid .card').length);
await nav('movies');
await page.waitForFunction(() => document.querySelectorAll('.discover .title-grid .card').length > 0);
await sleep(1000);
const box = await page.locator('.outlet').filter({ visible: true }).first().boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
while ((await cards()) < Number(grow)) { await page.mouse.wheel(0, 2000); await sleep(150); }
await sleep(1500);
console.log('nodes', await page.evaluate(() => document.getElementsByTagName('*').length));
async function trace(name, action) {
  await cdp.send('Tracing.start', { traceConfig: { includedCategories: ['devtools.timeline', 'v8', 'disabled-by-default-v8.gc', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.stack', 'blink', ...(process.env.INV || process.env.NEST ? ['blink.invalidation', 'blink_style', 'disabled-by-default-blink.debug', 'disabled-by-default-devtools.timeline.invalidationTracking'] : [])] }, transferMode: 'ReturnAsStream' });
  await action();
  await sleep(1200);
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  const { stream } = await done;
  let data = '';
  for (;;) { const c = await cdp.send('IO.read', { handle: stream }); data += c.data; if (c.eof) break; }
  const ev = JSON.parse(data).traceEvents;
  const rm = ev.find((e) => e.name === 'thread_name' && e.args?.name === 'CrRendererMain');
  const main = ev.filter((e) => e.pid === rm.pid && e.tid === rm.tid && e.ph === "X" && e.dur > Number(process.env.MIN ?? 8000));
  console.log(`\n== ${name}`);
  const t0 = main[0]?.ts ?? 0;
  for (const e of main.filter((e) => ['RunTask', 'UpdateLayoutTree', 'Layout', 'Paint', 'PrePaint', 'Layerize', 'FunctionCall', 'EventDispatch', 'MajorGC', 'MinorGC', 'HitTest', 'IntersectionObserverController::computeIntersections'].includes(e.name)))
    console.log(`${((e.ts - t0) / 1000).toFixed(1).padStart(7)} ${e.name.padEnd(28)} ${(e.dur / 1000).toFixed(1).padStart(6)}ms ${JSON.stringify(e.args?.elementCount ?? e.args?.beginData ?? e.args?.data ?? '').slice(0, 160)}`);
  for (const e of main.filter((e) => (e.name === 'UpdateLayoutTree' || e.name === 'Layout') && (e.args?.beginData?.stackTrace ?? e.args?.data?.stackTrace)))
    console.log(`   forced ${e.name} ${(e.dur / 1000).toFixed(1)}ms at`, (e.args.beginData?.stackTrace ?? e.args.data.stackTrace).slice(0, 4).map((f) => `${f.functionName}@${f.url.replace(/^.*\/src\//, '')}:${f.lineNumber + 1}`).join(' < '));
  if (process.env.NEST) {
    const all = ev.filter((e) => e.pid === rm.pid && e.tid === rm.tid && e.ph === 'X');
    for (const big of main.filter((e) => ['UpdateLayoutTree', 'Layout'].includes(e.name) && e.dur > 20000)) {
      const inner = all.filter((e) => e !== big && e.ts >= big.ts && e.ts + e.dur <= big.ts + big.dur && e.dur > 500);
      const by = {};
      for (const e of inner) {
        by[e.name] ??= [0, 0];
        by[e.name][0] += e.dur / 1000;
        by[e.name][1]++;
      }
      console.log(`  inside ${big.name} ${(big.dur / 1000).toFixed(0)}ms:`, Object.entries(by).sort((a, b) => b[1][0] - a[1][0]).slice(0, 12).map(([k, v]) => `${k} ${v[0].toFixed(1)}ms x${v[1]}`).join(' | '));
      console.log('   args', JSON.stringify(big.args).slice(0, 300));
    }
  }
  if (process.env.INV) {
    const inv = ev.filter((e) => /InvalidationTracking/.test(e.name));
    const reasons = {};
    for (const e of inv) {
      const d = e.args?.data ?? {};
      const k = `${e.name} | ${d.reason ?? ''} | ${(d.invalidationList ?? []).map((i) => JSON.stringify(i)).join(';').slice(0, 120)} | ${d.selectors ? JSON.stringify(d.selectors).slice(0, 200) : ''}`;
      reasons[k] = (reasons[k] ?? 0) + 1;
    }
    for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, Number(process.env.INV_N ?? 40))) console.log(String(v).padStart(6), k);
    const nodes = {};
    for (const e of inv.filter((e) => e.name === 'StyleRecalcInvalidationTracking')) {
      const d = e.args?.data ?? {};
      const k = `${d.reason} ${d.nodeName} ${d.extraData ?? ''}`.slice(0, 160);
      nodes[k] = (nodes[k] ?? 0) + 1;
    }
    for (const [k, v] of Object.entries(nodes).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log('  recalc', String(v).padStart(5), k);
  }
}
if (which === 'nav') {
  await trace('movies -> home', () => nav('home'));
  await sleep(800);
  await trace('home -> movies', () => nav('movies'));
} else if (which === 'genre') {
  await page.locator('.discover.view-shown .genre-picker button').first().click();
  await sleep(800);
  await trace('pick a genre', () => page.locator('.genre-panel .genre-option').nth(2).click());
} else {
  await trace('catalog tab', () => page.locator('.discover').filter({ visible: true }).locator('.discover-bar .segments:not([hidden]) .segment').nth(1).click());
}
await browser.close();
