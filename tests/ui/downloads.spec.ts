/**
 * Downloads (app-fixture.ts sample downloads): a saved film is one row with its name once.
 */
import { expect, test } from '@playwright/test';
import { LARGEST } from './setups';

test("a saved film is one row, as a download in progress is: its name once, then its quality and size", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=downloads');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const group = page.locator('.outlet .download-group', { hasText: 'The Archivist' });
  await expect(group.getByText('The Archivist', { exact: true })).toHaveCount(1);
  await expect(group.locator('.download-saved')).toHaveCount(1);
  await expect(group.locator('.download-saved .download-sub')).toHaveText('1080p · x265 · 3.9 GB');
  // Its poster is the small one an active download has, not a series' large one over a head and a rule.
  expect(await group.locator('.download-poster').evaluate((el) => el.getBoundingClientRect().width)).toBe(64);
});

// The label kept when it was queued names the addon's size; the row adds the file's own: one size, not two.
test("a saved download's row names its size once", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=downloads');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const sub = page.locator('.outlet .download-group', { hasText: 'The Archivist' }).locator('.download-saved .download-sub');
  await expect(sub).toContainText('1080p · x265');
  expect((await sub.innerText()).match(/\d+(?:[.,]\d+)?\s*[KMGT]B/g), await sub.innerText()).toHaveLength(1);
});

// Two copies of one film (another quality): the group's head names the total, and each copy its own size.
test('a film saved twice shows each copy with its own size', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=downloads&downloads=two-copies');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const copies = page.locator('.outlet .download-group', { hasText: 'The Archivist' }).locator('.download-saved .download-sub');
  await expect(copies).toHaveCount(2);
  for (const sub of await copies.all()) expect((await sub.innerText()).match(/\d+(?:[.,]\d+)?\s*[KMGT]B/g), await sub.innerText()).toHaveLength(1);
});

// Offline, Downloads has its own note ("You're offline. Your downloads still play."): the app's offline banner above
// it said "You're offline" too, one notice stacked on the other. Only one says it now; elsewhere the banner stays.
test('offline, Downloads says "You\'re offline" once', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=downloads&offline');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await expect(page.locator('.downloads-offline')).toBeVisible();
  const shown = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => el.checkVisibility({ visibilityProperty: true }) && /You.re offline/.test([...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('') || (el.children.length === 0 ? el.textContent ?? '' : ''))).length);
  expect(shown).toBe(1);
  await page.evaluate(() => window.orbitTest.go('library'));
  await expect(page.locator('#app > .offline-banner:not(.update-banner)')).toBeVisible();
});

// A narrow window (the side menu and large type at 900px): the buttons kept their line and squeezed the name to "The Arc…" and the
// size to "1080p · x2…". They drop under the name instead, and the names read whole.
test('in a narrow window a download names its title whole, its buttons under it', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto(`/tests/ui/app.html?room=downloads&${LARGEST}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const clipped = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.outlet .download-name, .outlet .download-sub, .outlet .download-status, .outlet .downloads-storage')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getClientRects().length > 1 || el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) * 1.5)
      .map((el) => el.textContent),
  );
  expect(clipped).toEqual([]);
});

// Cancel (a download still running) carried Delete's bin, so "stop this" read as "throw the file away": it has the
// ×, and Delete on a finished download keeps the bin.
test('Cancel shows a cross, Delete keeps the bin', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=downloads');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const glyph = (name: string) => page.locator('.outlet .downloads button').filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).first().locator('svg path').first().getAttribute('d');
  expect(await glyph('Cancel'), 'Cancel').toBe('M6 6l12 12M18 6 6 18');
  expect(await glyph('Delete'), 'Delete').not.toBe('M6 6l12 12M18 6 6 18');
});
