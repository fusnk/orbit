/**
 * The Ember bar (Afterglow) and the Marquee bar (Premiere): the Arc bar redrawn (app/bar-looks.css). Its parts never
 * overlap, in long names (German) and right to left (Arabic), from the narrowest window up; the window's buttons sit
 * inside the capsule; the current page is marked; and a keyboard focus ring isn't cut off.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string, width = 1920): Promise<void> {
  await page.setViewportSize({ width, height: width < 1100 ? 600 : 1080 });
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

for (const look of ['afterglow', 'premiere']) {
  test(`${look}: its bar is the redrawn Arc bar, the window's buttons inside the capsule`, async ({ page }) => {
    await open(page, `look=${look}&room=movies`);
    await expect(page.locator('#app > .titlebar.arc-bar')).toBeVisible();
    await expect(page.locator('#app > .titlebar.arc-bar .ab-tab.active')).toHaveAttribute('data-room', 'movies');
    const inside = await page.evaluate(() => {
      const capsule = document.querySelector('#app > .titlebar .ab-capsule')!.getBoundingClientRect();
      return [...document.querySelectorAll('#app > .titlebar .ab-capsule .caption-button')].map((el) => {
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.top >= capsule.top && b.bottom <= capsule.bottom && b.right <= capsule.right;
      });
    });
    expect(inside).toEqual([true, true, true]);
    // The empty middle, between the pages and the buttons, drags the window.
    const middle = await page.evaluate(() => {
      const bar = document.querySelector('#app > .titlebar')!;
      const right = Math.max(...[...bar.querySelectorAll('.ab-tab')].map((t) => t.getBoundingClientRect().right));
      const left = bar.querySelector('.ab-actions')!.getBoundingClientRect().left;
      const y = bar.querySelector('.ab-tab')!.getBoundingClientRect();
      return document.elementFromPoint((right + left) / 2, y.top + y.height / 2)?.hasAttribute('data-tauri-drag-region');
    });
    expect(middle, 'the empty middle drags the window').toBe(true);
  });

  test(`${look}: the bar's parts never overlap`, async ({ page }) => {
    const found: string[] = [];
    for (const lang of ['en', 'de', 'ar']) {
      await open(page, `look=${look}&lang=${lang}&room=movies`);
      for (const width of [960, 1100, 1280, 1920, 2560]) {
        await page.setViewportSize({ width, height: 720 });
        await frames(page);
        const hits = await page.evaluate(() => {
          const bar = document.querySelector('#app > .titlebar .ab-capsule')!;
          const shown = (el: Element) => (el as HTMLElement).offsetWidth > 0 && getComputedStyle(el).visibility !== 'hidden';
          // The brand, the pages' strip (they scroll inside it), each action and each window button.
          const parts = [bar.querySelector('.ab-brand')!, bar.querySelector('.ab-links')!, ...bar.querySelectorAll('.ab-actions > *, .caption-button')].filter(shown);
          const out: string[] = [];
          const box = bar.getBoundingClientRect();
          parts.forEach((a, i) => {
            const r = a.getBoundingClientRect();
            if (r.left < box.left - 0.5 || r.right > box.right + 0.5) out.push(`${a.className} outside the capsule`);
            for (const b of parts.slice(i + 1)) {
              const s = b.getBoundingClientRect();
              if (Math.min(r.right, s.right) - Math.max(r.left, s.left) > 0.5) out.push(`${a.className} / ${b.className}`);
            }
          });
          return out;
        });
        for (const hit of hits) found.push(`${lang} ${width}px: ${hit}`);
      }
    }
    expect(found).toEqual([]);
  });

  test(`${look}: a page's keyboard focus ring isn't cut off when the pages scroll`, async ({ page }) => {
    // German at the narrowest window: the pages scroll inside the capsule, which clips what's outside them.
    await open(page, `look=${look}&lang=de&room=movies`, 960);
    await expect(page.locator('#app > .titlebar.arc-bar')).toHaveAttribute('data-fit', 'scroll');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // The brand, then the current page (the pages are one stop).
    for (let i = 0; i < 6 && !(await page.evaluate(() => document.activeElement?.matches('.ab-tab.active'))); i++) await page.keyboard.press('Tab');
    await expect(page.locator('#app > .titlebar .ab-tab.active')).toBeFocused();
    const cut = await page.evaluate(() => {
      const item = document.activeElement!;
      const style = getComputedStyle(item);
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const b = item.getBoundingClientRect();
      const strip = item.closest('.ab-links')!.getBoundingClientRect();
      return Math.max(strip.left - (b.left - reach), b.right + reach - strip.right, strip.top - (b.top - reach), b.bottom + reach - strip.bottom);
    });
    expect(cut, 'px of the ring outside the pages strip').toBeLessThanOrEqual(0);
  });
}
