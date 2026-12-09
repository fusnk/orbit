/**
 * Review 12-09, group `data`: fixes checked in the real pages (app-fixture.ts).
 */
import { expect, test } from '@playwright/test';

test('a built-in addon whose saved address became unreadable is installed again and works', async ({ page }) => {
  // The key store lost Orbit's data key (data restored on another PC): Cinemeta's saved address can't be opened.
  await page.goto(`/tests/ui/app.html?room=addons&addon.cinemeta=${encodeURIComponent(JSON.stringify({ urlReadable: false }))}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const cinemeta = page.locator('.addon-row').filter({ has: page.locator('strong', { hasText: /^Cinemeta$/ }) });
  await expect(cinemeta).toHaveCount(1);
  await expect(cinemeta).not.toContainText('Reinstall needed');
  await expect(cinemeta.getByRole('switch')).toBeEnabled();
  // In its old place, first, not moved to the end as a new install would be.
  await expect(page.locator('.addon-row strong').first()).toHaveText('Cinemeta');
});

test('the command palette shows the Movies page with its film icon, as the Titles filter has it', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=home');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.keyboard.press('Control+k');
  await page.locator('.palette-input').fill('movies');
  const movies = page.locator('.palette-item').filter({ has: page.locator('.palette-item-label', { hasText: /^Movies$/ }) });
  await expect(movies).toHaveCount(1);
  const film = await page.locator('.palette-filter', { hasText: 'Titles' }).locator('svg path').getAttribute('d');
  expect(film).toBeTruthy();
  await expect(movies.locator('svg path').first()).toHaveAttribute('d', film!);
});
