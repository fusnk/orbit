/**
 * Blocking a title (catalog/blocked.ts): it leaves every page at once, Search doesn't find it, and
 * Settings → Home & Library lists it to unblock.
 */
import { expect, test, type Page } from '@playwright/test';

/** The Last Harbor's id in the sample data (app-data.ts). */
const HARBOR = 'tt9100001';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

async function search(page: Page, text: string): Promise<void> {
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.fill(text);
  await input.press('Enter');
  await page.evaluate(() => window.orbitTest.settled());
}

/** Kept with the test's results, to look at each step. */
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) });

test('a title blocked from its menu leaves Home, Search and the palette, and comes back once unblocked', async ({ page }) => {
  await open(page, 'room=home');
  const harbor = page.locator('.outlet .card', { hasText: 'The Last Harbor' }).filter({ visible: true });
  await expect(harbor.first()).toBeVisible();
  await shot(page, '1-home-before');

  await harbor.first().click({ button: 'right' });
  await shot(page, '2-menu');
  await page.getByRole('menuitem', { name: 'Block' }).click();
  await expect(page.locator('.toast')).toContainText('“The Last Harbor” is blocked and won’t show up in Orbit again.');
  await expect(harbor).toHaveCount(0);
  await page.evaluate(() => window.orbitTest.settled());
  await shot(page, '3-home-after');

  await page.evaluate(() => window.orbitTest.go('search'));
  await search(page, 'harbor');
  await expect(page.locator('.outlet .search-body')).not.toContainText('The Last Harbor');
  await shot(page, '4-search');

  // The command palette's search box doesn't offer it either.
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog').locator('input').first();
  await palette.fill('Last Harbor');
  // Once the addons have answered (the sample addon does find it).
  await expect(page.getByRole('dialog')).not.toContainText('Searching your addons', { timeout: 15_000 });
  await shot(page, '4b-palette');
  await expect(page.getByRole('dialog')).not.toContainText('The Last Harbor');
  await page.keyboard.press('Escape');

  await page.evaluate(async () => {
    const { openSettingsTo } = (await import('/src/rooms/settings/index.ts' as string)) as { openSettingsTo(place: string): void };
    openSettingsTo('home-library');
    await window.orbitTest.go('settings');
  });
  const section = page.locator('.blocked-section');
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole('listitem')).toHaveCount(1);
  await expect(section.getByRole('listitem')).toContainText('The Last Harbor');
  await expect(section.getByRole('listitem')).toContainText(/\d{4} · Movie/);
  await shot(page, '5-settings');

  await section.getByRole('button', { name: 'Unblock The Last Harbor' }).click();
  await expect(section).toContainText('Nothing is blocked.');
  await expect(page.locator('.toast')).toContainText('“The Last Harbor” is unblocked.');
  await shot(page, '6-settings-empty');

  await page.evaluate(() => window.orbitTest.go('home'));
  await expect(harbor.first()).toBeVisible();
});

test('titles blocked before the start show nowhere: Continue Watching, rows, Discover', async ({ page }) => {
  const blocked = JSON.stringify([{ id: HARBOR, type: 'movie', name: 'The Last Harbor', year: '2024', at: 1 }]);
  await open(page, `room=home&set.titles.blocked.main=${encodeURIComponent(blocked)}`);
  // Blocked, so this test can't pass by blocking nothing.
  expect(await page.evaluate(async (id) => {
    const { isBlocked } = (await import('/src/catalog/blocked.ts' as string)) as { isBlocked(id: string): boolean };
    return isBlocked(id);
  }, HARBOR)).toBe(true);
  await expect(page.locator('.outlet .card', { hasText: 'The Last Harbor' }).filter({ visible: true })).toHaveCount(0);
  for (const room of ['movies', 'explore', 'library'] as const) {
    await page.evaluate((r) => window.orbitTest.go(r), room);
    await expect(page.locator('.outlet .card', { hasText: 'The Last Harbor' }).filter({ visible: true })).toHaveCount(0);
  }
});
