/**
 * A finished Discover grid ends on a quiet count of what it showed, so "that's everything" doesn't look like a grid
 * that stopped loading (12-07: the end looked broken).
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

for (const look of LOOKS) {
  test(`${look}: a finished Discover grid ends on its count, the same as the heading's`, async ({ page }) => {
    await open(page, `look=${look}&room=movies`);
    const view = page.locator('.outlet .discover').filter({ visible: true }).first();
    const heading = view.locator('.discover-title .count');
    await expect(heading).toHaveText(/^\d+ titles?$/);
    const end = view.locator('.grid-status .grid-end');
    await end.scrollIntoViewIfNeeded();
    await expect(end).toBeVisible();
    await expect(end).toHaveText((await heading.textContent())!);
    // Under the last card, not beside or over it.
    const cards = view.locator('.title-grid').first().locator(':scope > *');
    const last = await cards.nth((await cards.count()) - 1).boundingBox();
    const line = (await end.boundingBox())!;
    expect(line.y).toBeGreaterThanOrEqual(last!.y + last!.height);
  });
}

test('a grid still loading its next page shows no end line', async ({ page }) => {
  await open(page, 'look=arc&room=movies&perf-catalog');
  const view = page.locator('.outlet .discover').filter({ visible: true }).first();
  await expect(view.locator('.title-grid').first().locator(':scope > *').nth(20)).toBeVisible();
  await expect(view.locator('.grid-end')).toHaveCount(0);
});
