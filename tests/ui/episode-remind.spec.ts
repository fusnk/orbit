/**
 * "Remind me" on a title page's upcoming episodes (app-fixture.ts): the reminder is the show's, so every bell says so.
 */
import { expect, test } from '@playwright/test';

test('a reminder set from one upcoming episode lights the other episodes’ bells', async ({ page }) => {
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const bells = page.locator('.episodes .episode-remind');
  await expect(bells).toHaveCount(2);
  await expect(bells.nth(1)).not.toHaveClass(/\bon\b/);
  await bells.first().click();
  await page.locator('.menu .menu-item').first().click();
  await expect(bells.first()).toHaveClass(/\bon\b/);
  await expect(bells.nth(1)).toHaveClass(/\bon\b/);
});

// A streaming service can put an episode up before the air date the catalog lists (Paramount+ on Friday, the TV
// broadcast on Sunday): one still to come opens its sources like any other.
test('an upcoming episode can still be played', async ({ page }) => {
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}&set.playback.play="choose"`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.episodes .episode-row.unaired').first().click();
  await expect(page.locator('.picker')).toBeVisible();
});
