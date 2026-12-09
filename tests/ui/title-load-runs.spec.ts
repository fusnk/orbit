/**
 * A title page's details load again on Try again, and by themselves once the connection comes back. Only the newest
 * load counts: an auto-retry left over from an earlier failure must not load the page again after it has loaded.
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 800 } });

async function failedPage(page: Page): Promise<void> {
  await page.goto('/tests/ui/app.html?offline&room=library');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.outlet .card', { hasText: 'Blackwater County' }).filter({ visible: true }).first().click();
  await expect(page.locator('.outlet .detail-failure').filter({ visible: true })).toBeVisible();
}

test('after Retry loads the page, the auto-retry left from its failure does nothing', async ({ page }) => {
  await failedPage(page);
  // The connection comes back without the page hearing it yet, so the person's own Retry is what loads it.
  await page.evaluate(async () => {
    const dispatch = window.dispatchEvent.bind(window);
    window.dispatchEvent = (event) => event.type === 'online' || dispatch(event);
    await window.orbitTest.reconnect();
    window.dispatchEvent = dispatch;
  });
  await page.locator('.outlet .detail-failure button', { hasText: 'Try again' }).filter({ visible: true }).click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(page.locator('.outlet .detail-failure').filter({ visible: true })).toHaveCount(0);
  await expect(page.locator('.outlet .view-shown .episode-row').first()).toBeVisible();
  // Now the page hears it: the auto-retry registered when the details failed must not load them again
  // (the page went back to its skeletons, and focus on an episode was lost).
  const reloaded = await page.evaluate(async () => {
    const view = document.querySelector('.outlet > .view-shown')!;
    let skeletons = false;
    const watch = new MutationObserver(() => (skeletons ||= !!view.querySelector('.skeleton')));
    watch.observe(view, { childList: true, subtree: true });
    window.dispatchEvent(new Event('online'));
    await window.orbitTest.settled();
    watch.disconnect();
    return skeletons;
  });
  expect(reloaded, 'the loaded page stays as it is').toBe(false);
  await expect(page.locator('.outlet .view-shown .episode-row').first()).toBeVisible();
});
