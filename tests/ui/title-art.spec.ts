/**
 * A title page's banner art, once on screen, stays on screen. The page opens with the catalog's backdrop and
 * its full details often name the same picture by another address (`full-art`): the banner used to throw the
 * shown picture away for the new one, which faded in again from nothing, so the art vanished and came back slowly.
 */
import { expect, test } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
const CASES = [...LOOKS.map((look) => ({ look, layout: 'classic' })), { look: 'glass', layout: 'showcase' }];

for (const { look, layout } of CASES)
  test(`${look}, ${layout} title page: the banner art doesn't vanish when the full details arrive`, async ({ page }) => {
    const appearance = encodeURIComponent(JSON.stringify({ detailLayout: layout }));
    // The details come after the catalog's picture is on screen.
    await page.goto(`/tests/ui/app.html?room=home&look=${look}&full-art&fail.addon_request:meta=slow:1200&set.appearance=${appearance}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    // Each frame from the click: how much of the banner's art shows (its most opaque picture).
    await page.evaluate(() => {
      const shown: number[] = [];
      (window as unknown as { artShown: number[] }).artShown = shown;
      const start = performance.now();
      const frame = () => {
        const arts = [...document.querySelectorAll<HTMLImageElement>('.outlet > .view-shown .detail-art')].filter((img) => img.isConnected && img.complete && img.naturalWidth > 0);
        shown.push(Math.max(0, ...arts.map((img) => Number(getComputedStyle(img).opacity))));
        if (performance.now() - start < 3500) requestAnimationFrame(frame);
      };
      document.addEventListener('click', () => requestAnimationFrame(frame), { once: true, capture: true });
    });
    await page.locator('.outlet .landscape-card:visible, .outlet .poster-card:visible').nth(2).click();
    await page.waitForTimeout(3700);
    const shown = await page.evaluate(() => (window as unknown as { artShown: number[] }).artShown);
    const full = shown.findIndex((opacity) => opacity > 0.95);
    expect(full, 'the art shows').toBeGreaterThanOrEqual(0);
    // Once fully in, never less again.
    expect(Math.min(...shown.slice(full)), 'the art stays').toBeGreaterThan(0.95);
    // And it's the details' picture in the end.
    expect(await page.locator('.outlet > .view-shown .detail-art').evaluateAll((imgs) => imgs.map((img) => (img as HTMLImageElement).src))).toEqual([expect.stringContaining('full=1')]);
    // The page's blurred background shows the same picture as the banner, not the catalog's.
    expect(await page.locator('.outlet > .view-shown .detail-page-art').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--detail-art'))).toContain('full=1');
  });
