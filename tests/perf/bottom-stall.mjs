// Discover Movies, fast steady wheel for N seconds with a slow addon: how long does the page sit at the bottom?
import { chromium } from '@playwright/test';
const [look = 'arc', ms = '1500', secs = '12'] = process.argv.slice(2);
const sleep = (t) => new Promise((r) => setTimeout(r, t));
const browser = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome' });
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
await page.goto(`http://127.0.0.1:1421/tests/ui/app.html?room=home&look=${look}&perf-catalog&slow-catalog=${ms}`);
await page.waitForFunction(() => 'orbitTest' in window);
await page.evaluate(() => window.orbitTest.ready);
await page.locator('.titlebar [data-room="movies"]').filter({ visible: true }).first().click();
await page.waitForFunction(() => document.querySelectorAll('.discover.view-shown .title-grid > .card').length >= 100);
await sleep(1000);
const outlet = page.locator('.outlet');
const box = await outlet.boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
let atBottom = 0, n = 0;
const end = Date.now() + Number(secs) * 1000;
while (Date.now() < end) {
  await page.mouse.wheel(0, 100);
  await sleep(50);
  const { top, max } = await outlet.evaluate((el) => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));
  n++;
  if (top >= max - 2) atBottom++;
}
const cards = await page.evaluate(() => document.querySelectorAll('.discover.view-shown .title-grid > .card').length);
console.log(`${look} slow=${ms}ms: at the bottom (wheel dead) ${Math.round((100 * atBottom) / n)}% of ${n} samples, ${cards} cards`);
await browser.close();
