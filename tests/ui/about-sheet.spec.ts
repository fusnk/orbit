/**
 * "About this title" over the playing video (player/about-sheet.ts): A or a click on the title opens it
 * with the plot, director, cast and More like this; Esc closes it and gives focus back. It fits the
 * window in every Look, from 900×600 up, and is opaque over the bars.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'] as const;

async function playIn(page: Page, look: string, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?room=home&look=${look}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor'));
  await expect(page.locator('.player.started')).toBeAttached();
  await page.mouse.move(size.width / 2, size.height / 2);
}

test('A opens the About sheet with the plot, director, cast and More like this; Esc closes it', async ({ page }) => {
  await playIn(page, 'arc', { width: 1440, height: 900 });
  const sheet = page.locator('.title-sheet');
  await expect(sheet).toBeHidden();
  await page.locator('.player-ui').focus().catch(() => {});
  await page.keyboard.press('a');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.title-sheet-name')).toHaveText('The Last Harbor');
  await expect(sheet.locator('.title-sheet-plot')).toContainText('retired harbor pilot');
  await expect(sheet.locator('.title-sheet-credits')).toContainText('Ava Okafor');
  await expect(sheet.locator('.title-sheet-cast .cast-member').first()).toBeVisible();
  await expect(sheet.locator('.title-sheet-similar .card').first()).toBeAttached();
  // Genres show once, as chips (not again in the meta line).
  await expect(sheet.locator('.title-sheet-meta')).not.toContainText('Drama');
  await expect(sheet.locator('.title-sheet-genre').first()).toHaveText('Drama');
  // Focus starts on Details, never on From the beginning (Enter there would lose the place).
  await expect(sheet.locator('.title-sheet-details')).toBeFocused();
  // The arrows move inside it: across the actions, then down to the cast.
  await page.keyboard.press('ArrowRight');
  await expect(sheet.locator('.title-sheet-library')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(sheet.locator('.title-sheet-cast .cast-member').first()).toBeAttached();
  expect(await sheet.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  // Esc closed the sheet, not the player, and focus lands on play/pause (not lost on the page).
  await expect(page.locator('.player')).toBeAttached();
  await expect(page.locator('.player-bottom .player-button.large').first()).toBeFocused();
  // A works from inside the sheet too (there the player's keys work its buttons).
  await page.keyboard.press('a');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('.title-sheet-details')).toBeFocused();
  await page.keyboard.press('a');
  await expect(sheet).toBeHidden();
});

test('clicking the title in the bar opens the sheet; ✕ and a click outside close it', async ({ page }) => {
  await playIn(page, 'arc', { width: 1440, height: 900 });
  const sheet = page.locator('.title-sheet');
  await page.locator('.player-name .player-title').click();
  await expect(sheet).toBeVisible();
  await sheet.locator('.title-sheet-close').click();
  await expect(sheet).toBeHidden();
  await page.locator('.player-name .player-title').click();
  await expect(sheet).toBeVisible();
  await page.mouse.click(8, 450);
  await expect(sheet).toBeHidden();
});

for (const look of LOOKS) {
  for (const size of [
    { width: 900, height: 600 },
    { width: 2560, height: 1440 },
  ]) {
    test(`${look} ${size.width}: the sheet fits the window, opaque, with nothing spilling out`, async ({ page }) => {
      await playIn(page, look, size);
      await page.keyboard.press('a');
      const card = page.locator('.title-sheet-card');
      await expect(card).toBeVisible();
      await expect(page.locator('.title-sheet-cast .cast-member').first()).toBeVisible();
      const geo = await card.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const kids = [...el.querySelectorAll<HTMLElement>('.title-sheet-hero, .title-sheet-head, .title-sheet-body, .title-sheet-poster .art')].map((k) => k.getBoundingClientRect());
        const poster = el.querySelector('.title-sheet-poster')!.getBoundingClientRect();
        const posterArt = el.querySelector('.title-sheet-poster .art')?.getBoundingClientRect();
        return {
          card: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
          spill: kids.some((k) => k.left < r.left - 1 || k.right > r.right + 1),
          // The poster's art stays inside the poster (it once filled the whole top).
          posterArt: posterArt ? posterArt.width <= poster.width + 1 && posterArt.height <= poster.height + 1 : true,
          bg: getComputedStyle(el).backgroundColor,
        };
      });
      expect(geo.card.left).toBeGreaterThanOrEqual(0);
      expect(geo.card.top).toBeGreaterThanOrEqual(0);
      expect(geo.card.right).toBeLessThanOrEqual(size.width);
      expect(geo.card.bottom).toBeLessThanOrEqual(size.height);
      expect(geo.spill, 'parts stay inside the card').toBe(false);
      expect(geo.posterArt, 'the poster art stays in its frame').toBe(true);
      // Opaque: the bars under it don't show through (Glass's plate did at 900×600).
      expect(geo.bg).toMatch(/^rgb\(/);
    });
  }
}
