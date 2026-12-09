/**
 * The command palette, typed in: while addons search, "Search all results" is the only row and so the highlighted one.
 * When the titles arrive, the first of them is highlighted (what Enter opens), not "Search all results", which is now
 * the last row of the titles and below the box's fold. Only a row the person chose themselves (arrows, mouse) stays.
 */
import { expect, test } from '@playwright/test';

test('typed in the palette, the first title found is highlighted once titles arrive, not Search all results', async ({ page }) => {
  await page.goto('/tests/ui/app.html?look=arc&room=home&empty-profile&fail.addon_request=slow:400');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog');
  await palette.locator('input').first().pressSequentially('Dust Over', { delay: 30 });
  const titleRow = palette.locator('.palette-item').filter({ hasText: 'Dust Over Calder' });
  await expect(titleRow).toBeVisible();
  await page.waitForTimeout(300);
  await expect(palette.locator('.palette-item.active')).not.toContainText('Search all results');
  await expect(titleRow.first()).toHaveClass(/(^|\s)active(\s|$)/);

  // A row chosen with the arrows stays chosen as more results come in.
  await palette.locator('input').first().press('ArrowDown');
  const chosen = await palette.locator('.palette-item.active').innerText();
  await page.waitForTimeout(600);
  expect(await palette.locator('.palette-item.active').innerText()).toBe(chosen);
});
