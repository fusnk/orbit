/**
 * An addon whose catalog never answers (a server that's down but still accepts the connection): after the page's
 * time limit Movies said "Couldn't load", which moved the end of the grid into view, and the grid's "load the next
 * page" watcher then asked again by itself. Skeletons came back, and so on every 45 seconds: the error and its
 * Try again never stayed on screen. Now the message stays until Try again, or its own retry after a while.
 */
import { expect, test } from '@playwright/test';

test('a catalog that never answers ends in "Couldn’t load" with Try again, and it stays on screen', async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/ui/app.html?look=arc&room=movies&fail.addon_request:movie/top=hang&set.ambient.after=0');
  await page.waitForFunction(() => 'orbitTest' in window);
  const asked = () => page.evaluate(() => window.orbitTest.calls.filter((c) => JSON.stringify(c).includes('movie/top')).length);
  const message = page.locator('.state-message').filter({ visible: true, hasText: 'Couldn’t load' });
  await page.clock.runFor(50_000);
  await expect(message).toBeVisible();
  const before = await asked();
  // It stays: nothing asks again at once by itself (the message's own retry comes 15 s after it, with backoff).
  await page.clock.runFor(8_000);
  await expect(message).toBeVisible();
  expect(await asked()).toBe(before);
  // Try again does ask again.
  await message.getByRole('button').first().click();
  await expect.poll(asked).toBe(before + 1);
});
