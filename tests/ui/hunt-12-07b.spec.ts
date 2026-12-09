/**
 * Logic hunt 4 (12-07): fixes that only show in the real page.
 */
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(90_000);

async function open(page: Page, look: string) {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/tests/ui/app.html?look=${look}&room=home&perf-catalog`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

for (const look of ['arc', 'crimson'] as const) {
  test(`${look}: Discover asks for its next page before the end of the grid is on screen`, async ({ page }) => {
    await open(page, look);
    await page.locator('.titlebar [data-room="movies"]').filter({ visible: true }).first().click();
    const cards = page.locator('.outlet > .discover.view-shown .title-grid > .card');
    await expect(cards).toHaveCount(100);
    // The end of the grid 300 px below the bottom of the window: within the pager's two screens, but not in view.
    // Before, the observer watched the window and was clipped by the page's own scroller (the outlet), so the
    // next page was only asked for once the very end was on screen: the wheel hit the bottom and stopped dead
    // there until it came.
    const off = await page.evaluate(() => {
      const outlet = document.querySelector<HTMLElement>('.outlet')!;
      const sentinel = document.querySelector<HTMLElement>('.discover.view-shown .grid-sentinel')!;
      const top = sentinel.getBoundingClientRect().top - outlet.getBoundingClientRect().top + outlet.scrollTop;
      outlet.scrollTop = top - outlet.clientHeight - 300;
      return sentinel.getBoundingClientRect().top - outlet.getBoundingClientRect().bottom;
    });
    expect(off, 'the end of the grid is below the window').toBeGreaterThan(200);
    await expect(cards).toHaveCount(200, { timeout: 5000 });
  });
}

// Resume set to Start over: Play starts at 0:00, so the hero doesn't offer what's left of where it stopped. The Panel
// hero already dropped its progress line (and Ends at counts the whole film); the classic hero still said "52 min left".
test('title page with Resume on Start over: no "min left" progress line under the title', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/tests/ui/app.html?look=arc&title=${encodeURIComponent('Neon Meridian')}&set.playback.resume=%22start-over%22`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await expect(page.locator('.detail .hero-actions [data-focus-id="play"]').filter({ visible: true }).first()).toBeVisible();
  await expect(page.locator('.detail .detail-progress').filter({ visible: true })).toHaveCount(0);
  // Without the setting, the line is there.
  await page.goto(`/tests/ui/app.html?look=arc&title=${encodeURIComponent('Neon Meridian')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await expect(page.locator('.detail .detail-progress').filter({ visible: true })).toHaveCount(1);
});
