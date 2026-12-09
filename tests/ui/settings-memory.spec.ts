/**
 * Settings is kept all session, and picking a Look draws several of its pages again (General, Accounts…). The
 * copies they replace must go: sections that waited for a change that never came (Connect off, AniList or
 * Simkl not signed in, nothing blocked) kept every old copy, a couple of thousand elements each time.
 */
import { expect, test, type Page } from '@playwright/test';

/** Elements alive in the page, attached or not, after collecting garbage. */
async function elementsAlive(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.collectGarbage');
  await page.waitForTimeout(200);
  await cdp.send('HeapProfiler.collectGarbage');
  const { metrics } = await cdp.send('Performance.getMetrics');
  await cdp.detach();
  return metrics.find((m) => m.name === 'Nodes')!.value;
}

/** Shows each of these Settings categories, so each is drawn (again, if a Look changed it). */
async function visit(page: Page, categories: readonly string[]): Promise<void> {
  await page.evaluate(() => window.orbitTest.go('settings'));
  for (const category of categories) {
    await page.locator(`.settings-nav-item[data-category="${category}"]`).click();
    await page.evaluate(() => window.orbitTest.settled(3000));
  }
}

async function pickLook(page: Page, look: string): Promise<void> {
  await page.evaluate(() => window.orbitTest.go('home'));
  await page.locator('[data-bar="settings"]').click();
  await page.locator(`.quick-look[data-look="${look}"]`).click();
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.orbitTest.settled(4000));
}

test("Looks picked over and over don't pile up old copies of Settings' pages", async ({ page }) => {
  test.slow();
  await page.goto('/tests/ui/app.html?room=home&look=glass');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const pages = ['general', 'accounts', 'home-library'];
  const round = async () => {
    await pickLook(page, 'crimson');
    await pickLook(page, 'glass');
    await visit(page, pages);
    await page.evaluate(() => window.orbitTest.go('home'));
  };
  await visit(page, pages);
  await round();
  const before = await elementsAlive(page);
  for (let i = 0; i < 4; i++) await round();
  // Four more rounds: each drew these pages again twice. Kept, they added well over a thousand elements a round.
  expect(await elementsAlive(page)).toBeLessThan(before + 800);
});
