/**
 * The details shown while the mouse rests on a card (components/hover-info.ts).
 */
import { expect, test } from '@playwright/test';
import { BOTTOM_PILL } from './setups';

// A menu floating along the bottom: on a small window the details of a card low on the
// page sat over the end of the menu, hiding Search.
test("a card's details stay clear of a menu floating along the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 944, height: 591 });
  await page.goto(`/tests/ui/app.html?${BOTTOM_PILL}&room=movies`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const nav = (await page.locator('.nav').boundingBox())!;
  expect(nav.y, 'the menu is along the bottom').toBeGreaterThan(591 / 2);
  // A card whose top sits a little above the menu, so its details would reach down over it.
  const card = page.locator('.outlet > .view-shown .card').filter({ visible: true }).first();
  await card.evaluate((el, y) => {
    const outlet = el.closest('.outlet')!;
    outlet.scrollTop += el.getBoundingClientRect().top - y;
  }, nav.y - 120);
  // Scrolling takes the details away: hover once the page is still.
  await page.waitForTimeout(300);
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, Math.min(box.y + box.height / 2, nav.y - 10));
  const info = page.locator('.hover-info');
  await expect(info).toBeVisible();
  const panel = (await info.boundingBox())!;
  const overlapsAcross = panel.x < nav.x + nav.width && panel.x + panel.width > nav.x;
  if (overlapsAcross) expect(panel.y + panel.height, 'ends above the menu').toBeLessThanOrEqual(nav.y);
});

// Crimson's preview sits over the page: a wheel turned over it scrolled nothing, so Home stopped
// dead under a resting mouse until the mouse moved off the preview.
test('the wheel over a Crimson preview still scrolls the page', async ({ page }) => {
  await page.goto('/tests/ui/app.html?look=crimson&room=movies');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const card = page.locator('.outlet .card').filter({ visible: true }).nth(1);
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  const preview = page.locator('.hover-preview');
  await expect(preview).toBeVisible();
  const outlet = page.locator('.outlet');
  const before = await outlet.evaluate((el) => el.scrollTop);
  await page.mouse.wheel(0, 400);
  await expect.poll(() => outlet.evaluate((el) => el.scrollTop)).toBeGreaterThan(before + 100);
  await expect(preview).toHaveCount(0);
});

// One highlight at a time: the keys had a card ringed while the mouse lit another. Pointing at a card
// now takes focus over to it, without a ring, and the next arrow press carries on from it.
test("pointing at a card takes the keys' ring off the card they were on", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=movies');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const cards = page.locator('.outlet > .view-shown .card').filter({ visible: true });
  await cards.first().focus();
  await page.keyboard.press('ArrowRight');
  const keyed = await page.evaluateHandle(() => document.activeElement as HTMLElement);
  expect(await keyed.evaluate((el) => el.classList.contains('card') && el.matches(':focus-visible'))).toBe(true);
  // Two cards along: the card after the keyed one's neighbour.
  const pointed = await keyed.evaluateHandle((el) => {
    const all = [...document.querySelectorAll<HTMLElement>('.outlet > .view-shown .card')].filter((c) => c.getBoundingClientRect().width);
    return all[all.indexOf(el) + 2]!;
  });
  const box = (await pointed.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await expect.poll(() => pointed.evaluate((el) => document.activeElement === el)).toBe(true);
  expect(await pointed.evaluate((el) => el.matches(':focus-visible')), 'no ring on the pointed card').toBe(false);
  expect(await page.locator('.outlet .card:focus-visible').count(), 'no ring left behind').toBe(0);
  await page.keyboard.press('ArrowRight');
  expect(await pointed.evaluate((el) => document.activeElement !== el && document.activeElement!.matches(':focus-visible'))).toBe(true);
});