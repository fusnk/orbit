/**
 * The Stage player (Settings → Player → Stage, the Looks' own player): volume at the top start, the window's
 * buttons at the top end, the transport in the middle of the picture, and inset at the bottom the title and
 * its buttons, the timeline with the times under its ends and the pills under them. Nothing may overlap, at
 * the smallest window Orbit opens to; menus pop up over the button that opened them.
 */
import { expect, test, type Page } from '@playwright/test';

async function openStage(page: Page, title = 'Blackwater County', look = 'arc'): Promise<void> {
  await page.goto(`/tests/ui/app.html?look=${look}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await page.evaluate((name) => window.orbitTest.openPlayer(name), title);
  await expect(page.locator('.player.started[data-layout="stage"]')).toBeVisible();
}

type Box = { x: number; y: number; width: number; height: number };
const box = async (page: Page, selector: string): Promise<Box> => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} isn't laid out`);
  return found;
};

test.describe('Stage', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('places each part where it belongs, at 900×600', async ({ page }) => {
    await openStage(page);
    const { width, height } = page.viewportSize()!;
    const volume = await box(page, '.player-top .player-volume');
    expect(volume.x, 'volume at the top start').toBeLessThan(width / 4);
    expect(volume.y + volume.height).toBeLessThan(height / 6);
    const close = await box(page, '.player-top .cinema-close');
    expect(close.x, 'Close at the top end').toBeGreaterThan(width * 0.85);
    expect(close.y + close.height).toBeLessThan(height / 6);
    const play = await box(page, '.player-bar-start > .large');
    expect(Math.abs(play.x + play.width / 2 - width / 2), 'play in the middle').toBeLessThan(2);
    expect(Math.abs(play.y + play.height / 2 - height / 2)).toBeLessThan(2);
    const back = await box(page, '.player-bar-start > .skip-back');
    const ahead = await box(page, '.player-bar-start > .skip-ahead');
    expect(back.x + back.width, 'jump back before play').toBeLessThanOrEqual(play.x);
    expect(ahead.x, 'jump ahead after play').toBeGreaterThanOrEqual(play.x + play.width);

    const seek = await box(page, '.seek');
    const name = await box(page, '.player-name');
    const icons = await box(page, '.player-bar-end');
    expect(Math.abs(seek.x - name.x), 'the timeline starts under the title').toBeLessThan(1);
    expect(Math.abs(seek.x + seek.width - (icons.x + icons.width)), 'and ends under the last button').toBeLessThan(1);
    expect(seek.x, 'inset from the sides').toBeGreaterThanOrEqual(24);
    expect(width - seek.x - seek.width).toBeGreaterThanOrEqual(24);
    expect(name.y + name.height, 'the title above the timeline').toBeLessThanOrEqual(seek.y);

    const elapsed = await box(page, '.cinema-elapsed');
    const left = await box(page, '.player-time');
    expect(elapsed.y, 'the times under the timeline').toBeGreaterThanOrEqual(seek.y + seek.height - 1);
    expect(Math.abs(elapsed.x - seek.x), 'elapsed at its start').toBeLessThan(1);
    expect(Math.abs(left.x + left.width - (seek.x + seek.width)), 'left at its end').toBeLessThan(1);
    const pills = await box(page, '.stage-pills');
    expect(pills.y, 'the pills under the times').toBeGreaterThanOrEqual(Math.max(elapsed.y + elapsed.height, left.y + left.height));
    expect(pills.y + pills.height).toBeLessThanOrEqual(height);
    await expect(page.locator('.stage-pills > *').filter({ visible: true })).toHaveText([/Next episode/, 'Episodes', /Source/, 'Info']);
  });

  test('nothing overlaps, playing or paused', async ({ page }) => {
    await openStage(page);
    for (const paused of [false, true]) {
      await page.evaluate((p) => window.orbitTest.status({ paused: p }), paused);
      const overlaps = await page.locator('.player-ui').evaluate((ui) => {
        const parts = [...ui.querySelectorAll<HTMLElement>('.player-top button, .player-top .volume-slider, .player-bottom button, .seek, .player-time, .cinema-elapsed, .player-title, .player-episode-full')].filter(
          (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0 && !el.closest('.cinema-panel, .cinema-tabs'),
        );
        const name = (el: HTMLElement) => el.getAttribute('aria-label') || el.className;
        const found: string[] = [];
        for (const [i, a] of parts.entries())
          for (const b of parts.slice(i + 1)) {
            if (a.contains(b) || b.contains(a)) continue;
            const r = a.getBoundingClientRect();
            const s = b.getBoundingClientRect();
            if (r.left < s.right - 0.5 && s.left < r.right - 0.5 && r.top < s.bottom - 0.5 && s.top < r.bottom - 0.5) found.push(`${name(a)} × ${name(b)}`);
          }
        return found;
      });
      expect(overlaps, paused ? 'paused' : 'playing').toEqual([]);
    }
  });

  test('a menu pops up over the button that opened it', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openStage(page);
    const subtitles = page.locator('.player-bar-end .cinema-icon').first();
    await subtitles.click();
    const panel = page.locator('.player-panel');
    await expect(panel).toBeVisible();
    const button = (await subtitles.boundingBox())!;
    const menu = (await panel.boundingBox())!;
    expect(menu.y + menu.height, 'above it').toBeLessThanOrEqual(button.y);
    expect(Math.abs(menu.x + menu.width - (button.x + button.width)), 'its end at the button’s end').toBeLessThan(1);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();

    const source = page.locator('.stage-pills .source-chip');
    await source.click();
    await expect(panel).toBeVisible();
    const pill = (await source.boundingBox())!;
    const sourceMenu = (await panel.boundingBox())!;
    expect(sourceMenu.y + sourceMenu.height).toBeLessThanOrEqual(pill.y);
    expect(Math.abs(sourceMenu.x - pill.x), 'its start at the pill’s start').toBeLessThan(1);
  });

  test('in a short window a menu rises from the foot, its rows in sight', async ({ page }) => {
    await openStage(page);
    await page.locator('.stage-more').click();
    const body = page.locator('.player-panel:not([hidden]) .player-panel-body');
    const shown = await body.evaluate((el) => [...el.querySelectorAll('.hub-row')].filter((row) => row.getBoundingClientRect().bottom <= el.getBoundingClientRect().bottom).length);
    expect(shown).toBeGreaterThanOrEqual(5);
    const menu = (await page.locator('.player-panel').boundingBox())!;
    const close = await box(page, '.player-top .cinema-close');
    expect(menu.y, 'under the top buttons').toBeGreaterThanOrEqual(close.y + close.height);
  });

  test('the ⋯ menu holds what the bar leaves out, and Tab goes top to bottom', async ({ page }) => {
    await openStage(page);
    await page.locator('.stage-more').click();
    await expect(page.locator('.player-panel [data-focus-id="hub-lock"]')).toBeVisible();
    await page.keyboard.press('Escape');

    // The order focus takes, as they're seen from the top down: the top, the transport, the title's buttons, the timeline and its time, the pills.
    const order = await page.locator('.player-ui').evaluate((ui) =>
      [...ui.querySelectorAll<HTMLElement>('.player-top button, .player-top input, .player-bottom button, .player-bottom .seek')]
        .filter((el) => el.checkVisibility() && el.tabIndex >= 0)
        .map((el) => (el.closest('.player-top') ? 'top' : el.closest('.stage-pills') ? 'pills' : el.closest('.player-bar-start') ? 'transport' : el.closest('.player-seek-row') ? 'seek' : 'bottom')),
    );
    const firsts = order.filter((part, i) => part !== order[i - 1]);
    expect(firsts).toEqual(['top', 'transport', 'bottom', 'seek', 'pills']);
  });

  test('right to left the title and pills mirror, the timeline stays left to right', async ({ page }) => {
    await page.goto('/tests/ui/app.html?look=arc&lang=ar');
    await page.waitForFunction(() => 'orbitTest' in window);
    await page.evaluate(() => window.orbitTest.ready);
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
    await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
    await expect(page.locator('.player.started[data-layout="stage"]')).toBeVisible();
    const name = await box(page, '.player-name');
    const icons = await box(page, '.player-bar-end');
    expect(icons.x + icons.width, 'the buttons before the title').toBeLessThanOrEqual(name.x);
    const next = await box(page, '.stage-pills > .layout-next-button');
    const info = await box(page, '.stage-pills > :last-child');
    expect(next.x, 'Next episode first, at the right').toBeGreaterThan(info.x);
    const elapsed = await box(page, '.cinema-elapsed');
    const left = await box(page, '.player-time');
    expect(elapsed.x, 'elapsed still at the left').toBeLessThan(left.x);
  });

  test('another layout puts the moved buttons back in its bars', async ({ page }) => {
    await openStage(page);
    await page.evaluate(async () => {
      const { layoutChanged, choosePreset, DEFAULT_LAYOUT } = (await import('/src/rooms/player/layout.ts' as string)) as typeof import('../../src/rooms/player/layout');
      layoutChanged(choosePreset(DEFAULT_LAYOUT, 'orbit'));
    });
    await expect(page.locator('.player[data-layout="orbit"]')).toBeVisible();
    await expect(page.locator('.player-bar-start > .player-volume')).toHaveCount(1);
    await expect(page.locator('.source-group > .source-chip')).toHaveCount(1);
    await expect(page.locator('.player-bar-end > .layout-next-button')).toHaveCount(1);
    await expect(page.locator('.stage-pills > *')).toHaveCount(0);
  });
});

// 12-08: Stage is what the update brings, so someone updating with a player they picked by hand (Cinema
// here, with Next turned on) opens Stage after the update, with their own switch kept.
test('updating moves a player picked by hand to Stage, keeping what was changed on it', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto(
    '/tests/ui/app.html?set.player.stage-switch=false&set.player.layout={"preset":"cinema","size":"standard","background":"gradient","timeline":"line","title":true,"badges":true,"next":true,"chapters":true,"clock":true}',
  );
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  const player = page.locator('.player.started');
  await expect(player).toHaveAttribute('data-layout', 'stage');
  await expect(player).toHaveAttribute('data-clock', 'on');
});
