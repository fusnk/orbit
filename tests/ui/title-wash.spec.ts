/**
 * The art's colour washed over a title page (Settings → Appearance → Title page background: Colour):
 * it was painted on the page under the title bar, so the bar stayed the plain background
 * and a hard line ran across the window where the page began, plainest in November when the
 * seasonal glow warms the bar's corners amber over a blue wash.
 */
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(90_000);

async function openTitle(page: Page, query: string): Promise<void> {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/tests/ui/app.html?room=home&title=The Last Harbor&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await expect(page.locator('.outlet > .detail.view-shown .detail-art.loaded')).toBeVisible();
  // The hue is read from the art after it loads, and the wash eases to it.
  await page.waitForTimeout(1500);
}

/** The biggest jump in any colour channel from one pixel to the next, down the left gutter (beside the banner) across the title bar's lower edge. */
async function stepAcrossBarEdge(page: Page): Promise<number> {
  const bar = await page.locator('.titlebar').evaluate((el) => el.getBoundingClientRect().bottom);
  const png = await page.screenshot({ clip: { x: 12, y: Math.round(bar) - 24, width: 1, height: 48 } });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let step = 0;
    for (let i = 4; i < pixels.length; i += 4) for (let c = 0; c < 3; c++) step = Math.max(step, Math.abs(pixels[i + c]! - pixels[i - 4 + c]!));
    return step;
  }, png.toString('base64'));
}

for (const [name, date] of [
  ['in November, with the seasonal glow', '2026-11-07T12:00:00'],
  ['outside the holidays', '2026-09-10T12:00:00'],
] as const) {
  test(`colour background: the title page's colour wash runs up behind the title bar, with no line where the page starts (${name})`, async ({ page }) => {
    await page.clock.install({ time: new Date(date) });
    await openTitle(page, 'look=arc&set.appearance={"effects":"full","detailBackground":"color","tint":true}');
    expect(await stepAcrossBarEdge(page)).toBeLessThanOrEqual(6);
  });
}

test('Reduce visual effects: Blurred falls back to the same wash, also behind the title bar', async ({ page }) => {
  await openTitle(page, 'look=arc&set.appearance={"effects":"reduced","detailBackground":"blur"}');
  expect(await stepAcrossBarEdge(page)).toBeLessThanOrEqual(6);
});

test('a light theme: the pale wash runs behind the title bar too', async ({ page }) => {
  await openTitle(page, 'look=arc&theme=light&set.appearance={"effects":"full","detailBackground":"color","tint":true}');
  expect(await stepAcrossBarEdge(page)).toBeLessThanOrEqual(6);
});
