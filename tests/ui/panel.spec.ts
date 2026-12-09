/**
 * The Panel title page (the Crimson Look's own, app-fixture.ts) and the Crimson theme's hover
 * preview: the page is one sheet with Resume, the facts and an episode list; resting the mouse on a
 * card grows it into a preview whose open button reaches that same page.
 */
import { expect, test } from '@playwright/test';

test.use({ viewport: { width: 1600, height: 1000 } });

test('a show part-way through opens as a panel: Resume, the episode up next, a numbered list', async ({ page }) => {
  await page.goto(`/tests/ui/app.html?room=home&look=crimson&title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const detail = page.locator('.detail.panel').filter({ visible: true });
  await expect(detail).toHaveCount(1);
  await expect(detail.locator('.pn-play')).toHaveText('Resume');
  await expect(detail.locator('.pn-progress')).toBeVisible();
  // The episode Play starts, named, beside the facts; cast and genres in the other column.
  await expect(detail.locator('.pn-episode-code')).toHaveText('S4 · E3');
  await expect(detail.locator('.pn-about-end dt').first()).toHaveText('Cast');
  // Numbered rows, each with only its length beside the name.
  const rows = detail.locator('.pn-episode-list .episode-row');
  await expect(rows.first().locator('.pn-ep-index')).toHaveText('1');
  await expect(rows.first().locator('.episode-number')).toHaveText('52 min');
  // The sheet keeps inside the window: nothing runs past its edges.
  const sheet = (await detail.boundingBox())!;
  const stage = (await detail.locator('.pn-stage').boundingBox())!;
  expect(Math.round(stage.width)).toBe(Math.round(sheet.width));
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(1600);
});

test('resting on a card grows a preview; its open button opens the panel', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=home&look=crimson');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.outlet').evaluate((el) => (el.scrollTop = 1500));
  const card = page.locator('.landscape-card').filter({ visible: true }).nth(2);
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3, { steps: 4 });
  const preview = page.locator('.hover-preview');
  await expect(preview).toBeVisible();
  // Moving onto the preview (it covers the card) keeps it open.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3 + 6);
  await preview.locator('.hp-open').click();
  await expect(preview).toHaveCount(0);
  await expect(page.locator('.detail.panel').filter({ visible: true })).toHaveCount(1);
});

test('a poster grows into a poster-shaped preview, taller than it is wide', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=home&look=crimson');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.outlet').evaluate((el) => (el.scrollTop = 500));
  const card = page.locator('.card:has(.poster-frame)').filter({ visible: true }).nth(2);
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3, { steps: 4 });
  const preview = page.locator('.hover-preview');
  await expect(preview).toHaveClass(/tall/);
  const stage = (await preview.locator('.hp-stage').boundingBox())!;
  expect(stage.height).toBeGreaterThan(stage.width);
  // The poster carries its own name: none is written over it.
  await expect(preview.locator('.hp-mark')).toBeHidden();
});
