/**
 * The Pills player (Settings → Player → Pills): small dark pills over the picture. At the foot the timeline,
 * [jump back · play · jump ahead · Next] [volume · time] [chapter ›] and at the end [Episodes · Subtitles · ⚙ ·
 * full screen]; at the top a round Back with the title, and picture in picture and Close in a pill. ⚙ is one
 * menu of rows that open pages, and switches.
 */
import { expect, test } from '@playwright/test';
import { box, openStyle, overlaps, tabStops } from './player-styles';

const CHAPTERS = [
  { title: 'Opening', time: 0 },
  { title: 'The Long Night', time: 420 },
  { title: 'Credits', time: 3300 },
];

test.describe('Pills', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('places each part where it belongs, at 900×600, and nothing overlaps', async ({ page }) => {
    await openStyle(page, 'pills');
    const { width } = page.viewportSize()!;
    const seek = await box(page, '.seek');
    const transport = await box(page, '.style-group-transport');
    const end = await box(page, '.style-group-end');
    expect(transport.y, 'the pills under the timeline').toBeGreaterThan(seek.y + seek.height);
    expect(transport.x, 'the transport at the start').toBeLessThan(width / 10);
    expect(end.x + end.width, 'the menus at the end').toBeGreaterThan(width * 0.9);
    await expect(page.locator('.style-group-sound')).toContainText(/10:00\s*\/ 1:00:00/);
    const back = await box(page, '.player-top > .player-button');
    const title = await box(page, '.player-top .player-title');
    expect(title.x, 'the title beside Back').toBeGreaterThan(back.x + back.width);
    for (const paused of [false, true]) {
      await page.evaluate((p) => window.orbitTest.status({ paused: p }), paused);
      expect(await overlaps(page), paused ? 'paused' : 'playing').toEqual([]);
    }
  });

  test('Tab goes as the controls are seen', async ({ page }) => {
    await openStyle(page, 'pills');
    expect(await tabStops(page)).toEqual(['Back (Esc)', 'Favourite S4 · E3', 'Picture in picture', 'Close', 'seek', 'Back 10 seconds', 'Pause', 'Forward 10 seconds', 'Next episode', 'Mute', 'Episodes', 'Subtitles', 'Settings', 'Full screen']);
  });

  test('the chapter playing has a pill that opens Chapters', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openStyle(page, 'pills');
    await expect(page.locator('.style-chapter')).toBeHidden();
    await page.evaluate((chapters) => window.orbitTest.player({ kind: 'chapters', chapters }), CHAPTERS);
    await page.evaluate(() => window.orbitTest.status());
    await expect(page.locator('.style-chapter')).toHaveText('The Long Night');
    await page.locator('.style-chapter').click();
    await expect(page.locator('#player-panel-title')).toHaveText('Chapters');
  });

  test('⚙ is one menu of rows: a value opens its page, Back returns', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openStyle(page, 'pills');
    await page.locator('.style-group-end .stage-more').click();
    const panel = page.locator('.player-panel');
    const tiles = await panel.locator('.hub-tile').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
    expect(new Set(tiles).size, 'the four values are rows, one under another').toBe(1);
    await panel.locator('[data-focus-id="hub-speed"]').click();
    await expect(page.locator('#player-panel-title')).toHaveText('Speed');
    await page.locator('.player-panel-back').click();
    await expect(page.locator('#player-panel-title')).toHaveText('Settings');
    const menu = (await panel.boundingBox())!;
    const seek = await box(page, '.seek');
    expect(menu.y + menu.height, 'above the timeline').toBeLessThanOrEqual(seek.y);
  });
});
