/**
 * The "first 10 minutes" hunt of 2026-11-24: what each fix keeps true.
 */
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 800 } });

// The loading screen drew the name, then swapped in the logo once it came, moving the spinner and the rest down.
test("the player's loading screen keeps what's under the name still when the title's logo arrives", async ({ page }) => {
  await page.goto('/tests/ui/app.html');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  // Where the spinner sits the moment the loading screen is drawn, before the logo can have come.
  await page.evaluate(() => {
    const w = window as unknown as { spinnerAt?: number };
    new MutationObserver(() => {
      const spinner = document.querySelector('.player-loading .player-loading-note');
      if (spinner && w.spinnerAt === undefined) w.spinnerAt = spinner.getBoundingClientRect().y;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor', false));
  await expect(page.locator('.player-loading .title-logo-heading.has-logo')).toBeAttached({ timeout: 10_000 });
  await page.waitForTimeout(300);
  const first = await page.evaluate(() => (window as unknown as { spinnerAt?: number }).spinnerAt!);
  const now = (await page.locator('.player-loading .player-loading-note').boundingBox())!.y;
  expect(Math.abs(now - first), 'the lines under the name stay where they were').toBeLessThan(4);
});
