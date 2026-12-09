/**
 * The Bar player (Settings → Player → Bar): a full-width timeline with the time left at its end; under it play,
 * jump back and ahead and the volume, the title in the middle, and Next, Episodes, Subtitles, Speed, ⋯ and full
 * screen. Back and picture in picture at the top. Audio and subtitles open as one panel, side by side.
 */
import { expect, test } from '@playwright/test';
import { box, openStyle, overlaps, tabStops } from './player-styles';

test.describe('Bar', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('places each part where it belongs, at 900×600, and nothing overlaps', async ({ page }) => {
    await openStyle(page, 'bar');
    const { width, height } = page.viewportSize()!;
    const back = await box(page, '.player-top > .player-button');
    expect(back.x, 'Back at the top start').toBeLessThan(width / 6);
    const pip = await box(page, '.player-top-end > .layout-secondary');
    expect(pip.x, 'picture in picture at the top end').toBeGreaterThan(width * 0.8);
    const seek = await box(page, '.seek');
    const time = await box(page, '.player-time');
    expect(time.x, 'the time left at the timeline’s end').toBeGreaterThan(seek.x + seek.width);
    const play = await box(page, '.player-bar-start > .large');
    expect(play.y, 'the buttons under the timeline').toBeGreaterThan(seek.y);
    expect(play.x, 'play first').toBeLessThan(width / 10);
    const name = await box(page, '.player-bar .player-name');
    expect(name.x, 'the title after the start buttons').toBeGreaterThan(play.x + play.width);
    const full = await box(page, '.player-bar-end > :last-child');
    expect(full.x + full.width, 'full screen last').toBeGreaterThan(width * 0.9);
    expect(full.y + full.height).toBeLessThanOrEqual(height);
    for (const paused of [false, true]) {
      await page.evaluate((p) => window.orbitTest.status({ paused: p }), paused);
      expect(await overlaps(page), paused ? 'paused' : 'playing').toEqual([]);
    }
  });

  test('Tab goes as the controls are seen', async ({ page }) => {
    await openStyle(page, 'bar');
    expect(await tabStops(page)).toEqual(['Back (Esc)', 'Picture in picture', 'seek', '-50:00', 'Pause', 'Back 10 seconds', 'Forward 10 seconds', 'Mute', 'Favourite S4 · E3', 'Next episode', 'Episodes', 'Audio & subtitles', 'Speed', 'Settings', 'Full screen']);
  });

  test('Subtitles opens Audio and Subtitles side by side, above the buttons', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openStyle(page, 'bar');
    const subtitles = page.locator('.player-bar-end .cinema-icon').first();
    await expect(subtitles, 'named for what it opens').toHaveAttribute('aria-label', 'Audio & subtitles');
    await subtitles.click();
    const panel = page.locator('.player-panel');
    await expect(panel.locator('.languages-column')).toHaveCount(2);
    await expect(subtitles, 'pressed while its panel shows').toHaveAttribute('aria-expanded', 'true');
    await expect(subtitles).toHaveClass(/\bopen\b/);
    const [audio, subs] = await panel.locator('.languages-column').evaluateAll((cols) => cols.map((c) => c.getBoundingClientRect().x));
    expect(audio!, 'Audio first').toBeLessThan(subs!);
    const menu = (await panel.boundingBox())!;
    const seek = await box(page, '.seek');
    expect(menu.y + menu.height, 'above the timeline').toBeLessThanOrEqual(seek.y);
  });

  test('Episodes opens the playing one out, with its description', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openStyle(page, 'bar');
    await page.locator('.player-bar-end > .cinema-extra', { hasText: '' }).first().click();
    await expect(page.locator('.player-panel .episode-row.selected .episode-overview')).toBeVisible();
    await expect(page.locator('.player-panel .episode-row:not(.selected) .episode-thumb').first()).toBeHidden();
  });

  test('leaving Bar with Audio & subtitles open closes it, and Subtitles gets its own name back', async ({ page }) => {
    await openStyle(page, 'bar');
    const subtitles = page.locator('.player-ui .cinema-icon').first();
    await subtitles.click();
    await expect(page.locator('.player-panel .languages-panel')).toBeVisible();
    await page.evaluate(async () => {
      const { layoutChanged, choosePreset, DEFAULT_LAYOUT } = (await import('/src/rooms/player/layout.ts' as string)) as typeof import('../../src/rooms/player/layout');
      layoutChanged(choosePreset(DEFAULT_LAYOUT, 'stage'));
    });
    await expect(page.locator('.player[data-layout="stage"]')).toBeVisible();
    await expect(page.locator('.player-panel .languages-panel')).toHaveCount(0);
    await expect(subtitles).toHaveAttribute('aria-label', 'Subtitles');
    await expect(subtitles, "Stage's button as it was: no pressed state").not.toHaveAttribute('aria-expanded');
    await expect(subtitles).not.toHaveClass(/\bopen\b/);
  });
});
