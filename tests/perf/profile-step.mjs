// CPU profile (sampling, 100µs) of single Discover actions in the fixture, printed bottom-up by function.
// node tests/perf/profile-step.mjs <look> [cards-before]
import { chromium } from '@playwright/test';
const [look = 'arc', grow = '500'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', headless: true });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 }));
await page.goto(`http://127.0.0.1:1421/tests/ui/app.html?room=home&look=${look}&perf-catalog${process.env.PERF_QUERY ?? ''}`);
await page.waitForFunction(() => 'orbitTest' in window);
await page.evaluate(() => window.orbitTest.ready);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
const nav = (room) => page.locator(`.titlebar [data-room="${room}"]`).filter({ visible: true }).first().click();
const cards = () => page.evaluate(() => [...document.querySelectorAll('.discover')].filter((d) => d.offsetParent).reduce((n, d) => n + d.querySelectorAll('.title-grid > .card').length, 0));
async function profile(name, action) {
  await cdp.send('Profiler.start');
  await action();
  await sleep(1500);
  const { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  profile.samples.forEach((id, i) => {
    const n = byId.get(id);
    const f = n.callFrame;
    const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`;
    self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
  });
  // Inclusive time per function too: walk parents.
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const incl = new Map();
  profile.samples.forEach((id, i) => {
    const seen = new Set();
    for (let cur = id; cur !== undefined; cur = parent.get(cur)) {
      const f = byId.get(cur).callFrame;
      if (!f.url) continue;
      const key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*\/src\//, 'src/').replace(/\?.*$/, '')}:${f.lineNumber + 1}`;
      if (seen.has(key)) continue;
      seen.add(key);
      incl.set(key, (incl.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
    }
  });
  const fmt = (m, n) => [...m].filter(([k]) => !k.startsWith('(idle)') && !k.startsWith('(program)')).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `   ${v.toFixed(1).padStart(7)}ms  ${k}`).join('\n');
  console.log(`\n== ${name} (cards on page ${await cards()})\n self:\n${fmt(self, 14)}\n inclusive (app code):\n${fmt(incl, 22)}`);
}
await nav('movies');
await page.waitForFunction(() => document.querySelectorAll('.discover .title-grid > .card').length > 0);
await sleep(1500);
// Grow the grid as a long session would.
const box = await page.locator('.outlet').filter({ visible: true }).first().boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
while ((await cards()) < Number(grow)) {
  await page.mouse.wheel(0, 2000);
  await sleep(150);
}
await sleep(1500);
await profile('catalog tab click', () => page.locator('.discover').filter({ visible: true }).locator('.discover-bar .segments:not([hidden]) .segment').nth(1).click());
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
while ((await cards()) < Number(grow)) {
  await page.mouse.wheel(0, 2000);
  await sleep(150);
}
await sleep(1500);
await profile('nav to home (from big grid)', () => nav('home'));
await profile('nav back to movies', () => nav('movies'));
await browser.close();
