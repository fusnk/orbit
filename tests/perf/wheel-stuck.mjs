// Repro for 48a6f55a: a title's Details from a Home row, then the Movies tab, then the wheel: does it stop partway?
import { chromium } from '@playwright/test';
const [look = 'arc', runs = '3'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome', headless: process.env.HEADED ? false : true });
let stuckRuns = 0;
for (let run = 0; run < Number(runs); run++) {
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 }));
  await page.goto(`http://127.0.0.1:1421/tests/ui/app.html?room=home&look=${look}&perf-catalog`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const outlet = page.locator('.outlet');
  const box = await outlet.boundingBox();
  // Home: wheel down a little, so the Details card is in a row partway down.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 4 + run; i++) { await page.mouse.wheel(0, 300); await sleep(120); }
  await sleep(800);
  await page.evaluate((n) => window.orbitTest.openTitle(n), ['The Last Harbor', 'Blackwater County', 'Neon Meridian', 'The Last Harbor'][run % 4]);
  console.log('  opened', await page.evaluate(() => document.querySelector('.outlet > .view-shown')?.className));
  await sleep(1500);
  await page.locator('.titlebar [data-room="movies"]').filter({ visible: true }).first().click();
  await page.waitForFunction(() => document.querySelectorAll('.discover.view-shown .title-grid > .card').length > 0);
  await sleep(1500);
  await page.mouse.move(box.x + box.width * (0.3 + 0.1 * run), box.y + box.height * 0.6);
  let last = -1, still = 0, stuckAt = null;
  for (let i = 0; i < 120; i++) {
    await page.mouse.wheel(0, 120);
    await sleep(60);
    const { top, max } = await outlet.evaluate((el) => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));
    if (top === last && top < max - 5) { still++; if (still >= 8) { stuckAt = top; break; } } else still = 0;
    last = top;
  }
  console.log(`run ${run}: ${stuckAt === null ? 'scrolled fine to ' + last : 'STUCK at ' + stuckAt}`);
  if (stuckAt !== null) stuckRuns++;
  await page.context().close();
}
console.log(`stuck ${stuckRuns}/${runs}`);
await browser.close();
