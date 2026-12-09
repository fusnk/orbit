/**
 * The Reel player (Settings → Player → Reel): Close and the title at the top; play in the accent, the timeline
 * and "elapsed / length" on one line; under it "Up next" and the season, and the volume, ⚙, picture in picture
 * and full screen; the season's episodes peek in along the foot and rise on hover or focus. A film has no row.
 */
import { expect, test } from '@playwright/test';
import { box, openStyle, overlaps, tabStops } from './player-styles';

test.describe('Reel', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('places each part where it belongs, at 900×600, and nothing overlaps', async ({ page }) => {
    await openStyle(page, 'reel');
    const { width, height } = page.viewportSize()!;
    const close = await box(page, '.player-top > .cinema-close');
    const title = await box(page, '.player-top .player-title');
    expect(close.x, 'Close at the top start').toBeLessThan(width / 10);
    expect(title.x, 'the title after it').toBeGreaterThan(close.x + close.width);
    const play = await box(page, '.reel-line > .large');
    const seek = await box(page, '.reel-line .seek');
    const duration = await box(page, '.reel-line > .style-duration');
    expect(seek.x, 'play, then the timeline').toBeGreaterThan(play.x + play.width);
    expect(duration.x, 'then the time').toBeGreaterThan(seek.x + seek.width);
    const season = await box(page, '.reel-season');
    expect(season.y, '"Up next" under the line').toBeGreaterThan(seek.y);
    await expect(page.locator('.reel-season')).toContainText('Season 4');
    const current = await box(page, '.reel-card[aria-current="true"]');
    expect(current.y, 'the episodes peek in at the foot').toBeLessThan(height);
    expect(current.y + current.height, 'cut by the window’s edge').toBeGreaterThan(height);
    for (const paused of [false, true]) {
      await page.evaluate((p) => window.orbitTest.status({ paused: p }), paused);
      expect(await overlaps(page), paused ? 'paused' : 'playing').toEqual([]);
    }
  });

  test('focus lifts the episodes into view, and one plays on click', async ({ page }) => {
    await openStyle(page, 'reel');
    await page.locator('.reel-card').first().focus();
    const { height } = page.viewportSize()!;
    const first = await box(page, '.reel-card');
    expect(first.y + first.height, 'in full').toBeLessThanOrEqual(height);
    expect(await overlaps(page)).toEqual([]);
    await page.locator('.reel-card', { hasText: 'E4' }).click();
    await expect(page.locator('.player-episode-full')).toContainText('E4');
  });

  test('Tab goes as the controls are seen', async ({ page }) => {
    await openStyle(page, 'reel');
    const stops = await tabStops(page);
    expect(stops.slice(0, 10)).toEqual(['Close', 'Favourite S4 · E3', 'Pause', 'seek', 'Up next Season 4 · Episodes', 'Next episode', 'Mute', 'Settings', 'Picture in picture', 'Full screen']);
    expect(stops.slice(10)).toHaveLength(6);
  });

  test('the menu pops up above the time, never over it', async ({ page }) => {
    await openStyle(page, 'reel');
    await page.locator('.reel-end .stage-more').click();
    const menu = (await page.locator('.player-panel').boundingBox())!;
    const time = await box(page, '.reel-line > .style-duration');
    expect(menu.y + menu.height).toBeLessThanOrEqual(time.y);
  });

  test('a film has no row of episodes and no "Up next"', async ({ page }) => {
    await openStyle(page, 'reel', { title: 'The Last Harbor' });
    await expect(page.locator('.reel-card')).toHaveCount(0);
    await expect(page.locator('.reel-season')).toBeHidden();
  });

  test('switching back to Stage leaves Stage exactly as it was', async ({ page }) => {
    const stageMarkup = () =>
      page.locator('.player-ui').evaluate((ui) => new XMLSerializer().serializeToString(ui).replace(/ style="[^"]*"/g, '').replace(/<!---->/g, ''));
    await page.goto('/tests/ui/app.html?look=arc');
    await page.waitForFunction(() => 'orbitTest' in window);
    await page.evaluate(() => window.orbitTest.ready);
    await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
    await expect(page.locator('.player.started[data-layout="stage"]')).toBeVisible();
    const before = await stageMarkup();
    for (const preset of ['bar', 'pills', 'reel', 'stage'] as const) {
      await page.evaluate(async (name) => {
        const { layoutChanged, choosePreset, DEFAULT_LAYOUT } = (await import('/src/rooms/player/layout.ts' as string)) as typeof import('../../src/rooms/player/layout');
        layoutChanged(choosePreset(DEFAULT_LAYOUT, name));
      }, preset);
      await expect(page.locator(`.player[data-layout="${preset}"]`)).toBeVisible();
    }
    expect(await stageMarkup()).toBe(before);
  });

  test('the row starts at the card before the one playing', async ({ page }) => {
    await openStyle(page, 'reel');
    const row = page.locator('.reel-cards');
    const start = await row.evaluate((el) => el.getBoundingClientRect().left + parseFloat(getComputedStyle(el).paddingLeft));
    const before = await box(page, '.reel-card:nth-child(2)');
    expect(Math.abs(before.x - start), 'E2 at the row’s start').toBeLessThanOrEqual(1);
    // Switched to again (Stage, then Reel): the same, and the cards are drawn once.
    await page.evaluate(async () => {
      const { layoutChanged, choosePreset, DEFAULT_LAYOUT } = (await import('/src/rooms/player/layout.ts' as string)) as typeof import('../../src/rooms/player/layout');
      layoutChanged(choosePreset(DEFAULT_LAYOUT, 'stage'));
      layoutChanged(choosePreset(DEFAULT_LAYOUT, 'reel'));
    });
    await expect(page.locator('.reel-card')).toHaveCount(6);
    expect(Math.abs((await box(page, '.reel-card:nth-child(2)')).x - start)).toBeLessThanOrEqual(1);
  });
});

