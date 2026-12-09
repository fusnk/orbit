/**
 * An episode a service put up before its listed air date: once watched in the player, the player's
 * episode lists show it watched, with the check to unmark it, not "Airs …".
 */
import { expect, test } from '@playwright/test';

test("the player's episode list shows an episode watched before its air date as watched", async ({ page }) => {
  await page.goto('/tests/ui/app.html');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });

  // Blackwater County's last episode is still to come. Play it from the player's list, to the end.
  await page.locator('.player-button[aria-label="Episodes"]').click();
  const list = page.locator('.player-panel:not([hidden]), .episode-dock:not([hidden])').first();
  const last = list.locator('button[data-focus-id$="-4-6"]');
  const id = await last.getAttribute('data-focus-id');
  await expect(last).toContainText('Airs');
  await last.click();
  await page.waitForFunction(() => window.orbitTest.calls.filter(([c]) => c === 'player_open').length >= 2);
  await page.evaluate(() => window.orbitTest.start());
  // Paused at the end, which saves progress there.
  await page.evaluate(() => window.orbitTest.status({ timePos: 3598, duration: 3600, paused: true }));
  await page.waitForFunction(() => window.orbitTest.calls.some(([c, a]) => c === 'watch_put_progress' && (a as { rows: { watched: boolean }[] }).rows.some((r) => r.watched)));

  await page.locator('.player-button[aria-label="Episodes"]').click();
  const row = page.locator(`button[data-focus-id="${id}"]`);
  await expect(row).toBeVisible();
  const n = id!.split('-').at(-1);
  await expect(page.locator(`[data-focus-id$="watched-4-${n}"]`)).toBeVisible();
});
