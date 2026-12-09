/**
 * The next screen's card pictures are asked for before it's scrolled to (components/cards.ts `loadAhead`): the
 * browser's own lazy loading watches the window, which the outlet clips, so a Home scrolled a screen down showed
 * cards still blank and fading in. Pictures here arrive 300 ms after they're asked for.
 */
import { expect, test } from '@playwright/test';

for (const look of ['arc', 'glass'])
  test(`${look}: Home's cards a screen below are already loaded when scrolled to`, async ({ page }) => {
    await page.goto(`/tests/ui/app.html?room=home&look=${look}&slow-cards=300`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    await page.evaluate(() => window.orbitTest.settled(15000));
    await page.waitForTimeout(1200);
    const blank = await page.evaluate(() => {
      const outlet = document.querySelector('.outlet')!;
      outlet.scrollBy({ top: outlet.clientHeight * 0.8, behavior: 'instant' });
      const box = outlet.getBoundingClientRect();
      const shown = [...document.querySelectorAll<HTMLImageElement>('.outlet > .view-shown .card img')].filter((img) => {
        const b = img.getBoundingClientRect();
        return b.width > 0 && b.bottom > box.top + 40 && b.top < box.bottom && b.right > 0 && b.left < innerWidth;
      });
      return { shown: shown.length, blank: shown.filter((img) => !(img.complete && img.naturalWidth)).length };
    });
    expect(blank.shown).toBeGreaterThan(10);
    expect(blank.blank, 'cards still blank the moment they scroll into view').toBe(0);
  });
