/**
 * A title's ⋯ menu (app-fixture.ts). It was one flat column of thirteen same-looking lines;
 * now it reads by section (watch, queue, save, download, open elsewhere, block), each line with an icon.
 */
import { expect, test } from '@playwright/test';

test("a title's ⋯ menu is split into sections, every line with an icon", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=home&title=The Last Harbor');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.getByRole('button', { name: 'More actions' }).filter({ visible: true }).first().click();
  const items = await page.locator('.menu .menu-item').evaluateAll((all) =>
    all.map((item) => ({ label: item.textContent!.trim(), icon: !!item.querySelector('.menu-icon svg'), starts: item.classList.contains('divided') })),
  );
  expect(items.filter((item) => !item.icon)).toEqual([]);
  // Where each section starts.
  expect(items.filter((item) => item.starts).map((item) => item.label)).toEqual(['Play next', 'Add to My Library', 'Download', 'Open on…', 'Block']);
  // The first line keeps its place: no rule above it.
  const first = await page.locator('.menu .menu-item').first().evaluate((el) => getComputedStyle(el, '::before').content);
  expect(first).toBe('none');
});
