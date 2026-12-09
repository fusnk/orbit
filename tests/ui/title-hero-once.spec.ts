/**
 * A title page's banner shows one picture and one name, once. It used to open on the catalog's picture and plain
 * name, then a second or two later swap both for the full details' backdrop (often another picture, `full-art`) and
 * the logo, so every page seemed to open on the wrong hero (11-23: "the old movie/show's hero shows for a
 * few seconds"). Now the banner stays dark until the details and their picture are in, then shows it all together.
 */
import { expect, test } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
const CASES = LOOKS.flatMap((look) => ['classic', 'showcase', 'panel'].map((layout) => ({ look, layout })));

for (const { look, layout } of CASES)
  test(`${look}, ${layout} title page from Home: the banner's art and name never change once shown`, async ({ page }) => {
    const appearance = encodeURIComponent(JSON.stringify({ detailLayout: layout, detailBackground: 'blur' }));
    // The details (naming another backdrop than the catalog) come after a moment, as on a real connection.
    await page.goto(`/tests/ui/app.html?room=home&look=${look}&full-art&fail.addon_request:meta=slow:1500&set.appearance=${appearance}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    // Each frame from the click: the banner pictures on show, the name as drawn, and the page's blurred background.
    await page.evaluate(() => {
      const frames: { art: string[]; loaded: number; name: string; page: string; content: number }[] = [];
      (window as unknown as { heroFrames: typeof frames }).heroFrames = frames;
      const start = performance.now();
      const frame = () => {
        const view = document.querySelector<HTMLElement>('.outlet > .view-shown.detail');
        if (view) {
          const art = [...view.querySelectorAll<HTMLImageElement>('.detail-art')]
            .filter((img) => img.complete && img.naturalWidth > 0 && Number(getComputedStyle(img).opacity) > 0.02)
            .map((img) => img.src);
          const heading = view.querySelector<HTMLElement>('.detail-title');
          const logo = heading?.querySelector<HTMLImageElement>('.detail-logo');
          const shown = heading?.checkVisibility({ visibilityProperty: true, opacityProperty: true });
          const name = !shown ? '' : logo ? (logo.complete && logo.naturalWidth ? `logo:${logo.src}` : '') : `text:${heading!.textContent}`;
          const text = view.querySelector<HTMLElement>('.detail-hero :is(.detail-content, .pn-stage-body)');
          const content = text?.checkVisibility({ visibilityProperty: true }) ? Number(getComputedStyle(text).opacity) : 0;
          const loaded = view.querySelectorAll<HTMLImageElement>('.detail-hero .detail-art').length && [...view.querySelectorAll<HTMLImageElement>('.detail-hero .detail-art')].every((img) => img.complete && img.naturalWidth > 0) ? 1 : 0;
          frames.push({ art, loaded, name, page: view.querySelector<HTMLElement>('.detail-page-art')?.style.getPropertyValue('--detail-art') ?? '', content });
        }
        if (performance.now() - start < 4500) requestAnimationFrame(frame);
      };
      document.addEventListener('click', () => requestAnimationFrame(frame), { once: true, capture: true });
    });
    await page.locator('.outlet .landscape-card:visible, .outlet .poster-card:visible').nth(2).click();
    await page.waitForTimeout(4700);
    const frames = await page.evaluate(() => (window as unknown as { heroFrames: { art: string[]; loaded: number; name: string; page: string; content: number }[] }).heroFrames);
    expect(frames.length, 'frames were recorded').toBeGreaterThan(20);
    const art = [...new Set(frames.flatMap((f) => f.art))];
    expect(art, 'one picture, the details\' one').toEqual([expect.stringContaining('full=1')]);
    const names = [...new Set(frames.map((f) => f.name).filter(Boolean))];
    expect(names, 'one name, drawn once').toHaveLength(1);
    // The name, facts and buttons show once the picture is in (it fades in behind them), not before it on a dark banner.
    expect(frames.filter((f) => f.content > 0 && !f.loaded), 'text over a banner whose picture is still loading').toEqual([]);
    const backgrounds = [...new Set(frames.map((f) => f.page).filter(Boolean))];
    expect(backgrounds, 'the blurred background never shows the catalog\'s picture').toEqual([expect.stringContaining('full=1')]);
  });
