/**
 * The 12-08 PC audit's leftovers: what each fix keeps true.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
const FULL = `set.appearance=${encodeURIComponent(JSON.stringify({ effects: 'full' }))}`;

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

async function search(page: Page, query: string): Promise<void> {
  const input = page.locator('.outlet .search-box input');
  await input.fill(query);
  await input.press('Enter');
  await page.evaluate(() => window.orbitTest.settled());
}

for (const look of LOOKS) {
  // At 2560 the best match's art (never wider than 2.2:1) covered 60% of the card; the words' side was flat black.
  test(`${look}: the best match's words' side carries its art's colours at 2560`, async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1440 });
    await open(page, `look=${look}&room=search&${FULL}`);
    await search(page, 'Blackwater');
    const card = page.locator('.outlet .search-top').filter({ visible: true }).first();
    await expect(card).not.toHaveClass(/art-waiting/);
    const ambient = await card.evaluate((el) => {
      const s = getComputedStyle(el, '::before');
      return { display: s.display, image: s.backgroundImage };
    });
    expect(ambient.display).not.toBe('none');
    expect(ambient.image).toContain('blackwater-county');
  });
}

for (const look of LOOKS) {
  // Resting on a card showed its details (or Crimson's preview) and the plain name bubble on top of them at once.
  test(`${look}: a card's hover details come without its name bubble over them`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await open(page, `look=${look}&room=movies`);
    const card = page.locator('.outlet .discover .title-grid > *').filter({ visible: true }).nth(1);
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
    await expect(page.locator('.hover-info, .hover-preview, [class*="hp-"]').filter({ visible: true }).first()).toBeVisible({ timeout: 3000 });
    await page.waitForTimeout(800);
    await expect(page.locator('.app-tip')).toBeHidden();
    // Windows' own tooltip stays away too: nothing under the mouse has a `title` left.
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 3 };
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[title]')?.getAttribute('title') ?? null, at)).toBeNull();
  });
}

test('with hover details off, a card still has its name bubble', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await open(page, 'look=arc&room=movies&set.browse.hover-info=false');
  const card = page.locator('.outlet .discover .title-grid > *').filter({ visible: true }).nth(1);
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3);
  await expect(page.locator('.app-tip')).toBeVisible({ timeout: 3000 });
});
