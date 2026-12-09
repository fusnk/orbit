/**
 * Play's source search (rooms/player/source-search.ts) in the whole app (app-fixture.ts): every addon
 * shows at full strength in the person's order while they answer, and the screen's own classes don't
 * pick up the Search page's rules of the same name.
 */
import { expect, test, type Page } from '@playwright/test';

const ADDONS = ['Torrentio', 'MediaFusion | ElfHosted RD', 'Debridio - Scraper TB', 'AIOStreams | ElfHosted'];

/** Opens the search over Home, with `answered` addons (by index) having found sources. */
async function openSearch(page: Page, answered: number[]): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  // The Search page first, so its stylesheet is on the page too.
  await page.goto('/tests/ui/app.html?room=search');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate(
    async ({ names, answered }) => {
      const { showSourceSearch } = (await import('/src/rooms/player/source-search.ts' as string)) as typeof import('../../src/rooms/player/source-search');
      const search = showSourceSearch({ id: 'x-test', type: 'series', name: 'The Last Harbor', genres: [], origins: [] } as never, {
        season: 1,
        episode: { number: 3, title: 'Low Tide' },
      } as never);
      const origins = names.map((name, i) => ({ key: `k${i}`, name }));
      search.watch.addons(origins);
      for (const i of answered) search.watch.event({ type: 'partial', origin: origins[i]!, items: [{ item: {} as never, origins: [origins[i]!] }] });
    },
    { names: ADDONS, answered },
  );
}

test('every addon shows, at full strength and in the person’s order, while they answer', async ({ page }) => {
  await openSearch(page, [0, 1, 2]);
  const rows = page.locator('.source-search .find-row');
  await expect(rows).toHaveCount(4);
  await expect(rows.locator('.find-name')).toHaveText(ADDONS);
  await expect(rows.nth(3)).toHaveClass(/asking/);
  for (const row of await rows.all()) {
    await expect(row).toBeInViewport({ ratio: 1 });
    expect(await row.evaluate((el) => getComputedStyle(el).opacity)).toBe('1');
  }
  await expect(page.locator('.source-search .find-status')).toHaveText('3 of 4 addons answered · 3 sources so far');
  await expect(page.locator('.source-search .find-segment.found')).toHaveCount(3);
});

test('the heading is centred over the addons, whatever the Search page’s styles say', async ({ page }) => {
  await openSearch(page, []);
  const centre = async (selector: string) => {
    const box = (await page.locator(selector).boundingBox())!;
    return box.x + box.width / 2;
  };
  const middle = await centre('.source-search .find-panel');
  expect(await centre('.source-search .find-episode')).toBeCloseTo(middle, 0);
  expect(await centre('.source-search .find-title')).toBeCloseTo(middle, 0);
  await expect(page.locator('.source-search .find-cancel')).toBeFocused();
});

test('Tab keeps focus on Cancel instead of reaching the page behind', async ({ page }) => {
  await openSearch(page, []);
  const cancel = page.locator('.source-search .find-cancel');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(cancel).toBeFocused();
});

// The search covers the window, but arrow keys moved focus to the page behind it (Play, cards, "More like this"),
// where Enter acted unseen, and / or Ctrl+, changed the page under it. Nothing behind it can be reached now, and
// Cancel keeps focus.
test('arrow keys and app shortcuts stay off the page behind the search', async ({ page }) => {
  await openSearch(page, []);
  const cancel = page.locator('.source-search .find-cancel');
  await expect(cancel).toBeFocused();
  for (const key of ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']) {
    await page.keyboard.press(key);
    await expect(cancel, `after ${key}`).toBeFocused();
  }
  expect(await page.locator('#app').evaluate((app) => (app as HTMLElement).inert), 'the app behind is inert').toBe(true);
  const room = () => page.evaluate(() => document.querySelector('.outlet > .view-shown')?.className ?? '');
  const before = await room();
  await page.keyboard.press('Control+,');
  expect(await room(), 'Ctrl+, left the page behind alone').toBe(before);
  await cancel.click();
  expect(await page.locator('#app').evaluate((app) => (app as HTMLElement).inert), 'the app comes back after Cancel').toBe(false);
});
