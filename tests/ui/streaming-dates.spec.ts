/**
 * A show that streams before its TV airing (app-fixture.ts `streams-early`): TVmaze has the episode out
 * days before the addon's date, so the title page lets it play and dates it the day it streams.
 */
import { expect, test } from '@playwright/test';

test('an episode out to stream before its TV airing can be played', async ({ page }) => {
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}&streams-early=6`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const fifth = page.locator('.episodes [data-focus-id$="-5"]').first();
  await expect(fifth).not.toHaveClass(/\bunaired\b/);
  await expect(fifth.locator('.episode-meta')).not.toContainText('Airs');
  await expect(page.locator('.episodes .episode-row.unaired')).toHaveCount(1);
});

test('without the lookup the TV airing date stands', async ({ page }) => {
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}&set.alerts.air-times=false`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await expect(page.locator('.episodes .episode-row.unaired')).toHaveCount(2);
});
