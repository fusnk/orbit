/**
 * Scrollbars as WebView2 draws them: headless Chromium hides them unless told not to.
 */
import { expect, test } from '@playwright/test';

test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

// Where a box's two scrollbars meet, Chromium paints its own corner: a white square in a dark app (Live TV's guide).
test("the guide's scrollbars meet without a white corner", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=live&tv-many&set.live.view="guide"');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const scroller = page.locator('.guide-scroller');
  await expect(page.locator('.guide-row').first()).toBeVisible();
  const corner = await scroller.evaluate((el: HTMLElement) => {
    const box = el.getBoundingClientRect();
    return {
      both: el.scrollWidth > el.clientWidth && el.scrollHeight > el.clientHeight,
      x: box.left + el.clientLeft + el.clientWidth,
      y: box.top + el.clientTop + el.clientHeight,
      width: el.offsetWidth - el.clientWidth - el.clientLeft,
      height: el.offsetHeight - el.clientHeight - el.clientTop,
    };
  });
  expect(corner.both, 'the guide scrolls both ways at this size').toBe(true);
  expect(corner.width, 'scrollbars are drawn').toBeGreaterThan(2);
  const png = await page.screenshot({ clip: { x: corner.x, y: corner.y, width: corner.width - 1, height: corner.height - 1 } });
  const brightest = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let max = 0;
    for (let i = 0; i < pixels.length; i += 4) max = Math.max(max, pixels[i]!, pixels[i + 1]!, pixels[i + 2]!);
    return max;
  }, png.toString('base64'));
  expect(brightest).toBeLessThan(128);
});
