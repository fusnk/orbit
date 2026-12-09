/** Fixes from the 12-09 release review, player group (see each test). */
import { expect, test } from '@playwright/test';
import { openStyle } from './player-styles';

test.describe('Reel', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('the episode row stays where the person scrolled it when progress is saved', async ({ page }) => {
    await openStyle(page, 'reel');
    const row = page.locator('.reel-cards');
    await row.hover();
    const scrolled = await row.evaluate((el) => {
      if (el.scrollWidth <= el.clientWidth) throw new Error("the row doesn't scroll");
      el.scrollLeft = el.scrollWidth;
      return el.scrollLeft;
    });
    expect(scrolled).toBeGreaterThan(0);
    // What saving the playing episode's progress every 15 s does (or a title marked watched elsewhere).
    await page.evaluate(async () => {
      const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
      const film = window.orbitTest.data.byName('The Last Harbor')!;
      watch.recordProgress(film as unknown as Parameters<typeof watch.recordProgress>[0], undefined, 600, 3600);
    });
    await expect(row.locator('.reel-card')).not.toHaveCount(0);
    expect(await row.evaluate((el) => el.scrollLeft)).toBe(scrolled);
  });
});

test.describe('Next Up in the end credits', () => {
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 960, height: 600 },
  ])
    test(`a panel opened over the takeover leaves it showing, beside the panel (${viewport.width}×${viewport.height})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/tests/ui/player.html');
      await page.waitForFunction(() => 'orbitTest' in window);
      await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
      await page.evaluate(() => window.orbitTest.start());
      await expect(page.locator('.player.started')).toBeVisible();
      // The card as the end credits show it (next-up-controller.ts): the picture in the corner, the card beside it.
      await page.locator('.next-up').evaluate((card: HTMLElement) => {
        card.hidden = false;
        card.classList.add('takeover');
      });
      await page.locator('.player-button[aria-label="Settings"]:visible').first().click();
      const panel = page.locator('.player-panel:not([hidden])');
      await expect(panel).toBeVisible();
      await expect(page.locator('.next-up')).toBeVisible();
      const card = (await page.locator('.next-up').boundingBox())!;
      const open = (await panel.boundingBox())!;
      expect(card.x + card.width, 'the card ends before the panel').toBeLessThanOrEqual(open.x);
    });

  test('the corner card still gives way to a panel', async ({ page }) => {
    await page.goto('/tests/ui/player.html');
    await page.waitForFunction(() => 'orbitTest' in window);
    await page.evaluate(() => window.orbitTest.start());
    await page.locator('.next-up').evaluate((card: HTMLElement) => (card.hidden = false));
    await page.locator('.player-button[aria-label="Settings"]:visible').first().click();
    await expect(page.locator('.player-panel:not([hidden])')).toBeVisible();
    await expect(page.locator('.next-up')).toBeHidden();
  });
});

test.describe('Live TV channel list', () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  const PRESETS = ['orbit', 'minimal', 'streaming', 'theater', 'cinema', 'compact', 'floating', 'tv', 'arc', 'stage', 'bar', 'pills', 'reel'];
  for (const preset of PRESETS)
    for (const size of ['standard', 'large'])
      test(`${preset} (${size}): the list keeps clear of the top and bottom bars`, async ({ page }) => {
        const query = new URLSearchParams({ room: 'live', look: 'arc', 'set.player.layout': JSON.stringify({ preset, size }) });
        await page.goto(`/tests/ui/app.html?${query}`);
        await page.waitForFunction(() => 'orbitTest' in window);
        await page.evaluate(() => window.orbitTest.ready);
        await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
        await page.locator('.live-row').first().click();
        await expect(page.locator('.player.live')).toBeVisible({ timeout: 10_000 });
        await page.evaluate(() => window.orbitTest.start());
        await expect(page.locator('.player.live.started')).toBeVisible();
        // E, as the bar's button is where each player puts it.
        await page.mouse.move(640, 360);
        await page.keyboard.press('e');
        const list = page.locator('.surf-panel');
        await expect(list).toBeVisible();
        // The bars' controls: the top's above the middle, the bottom's below it (Streaming's centred transport
        // goes while a list is open; Cinema puts Mute and Full screen at the top).
        const edges = await page.locator('.player-ui').evaluate((ui) => {
          const shown = (el: HTMLElement) => el.getBoundingClientRect().width > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('.surf-panel');
          const parts = [...ui.querySelectorAll<HTMLElement>(':is(.player-top, .player-bottom) :is(button, .player-name, .layout-badges, .seek, .player-time, .live-strip)')].filter(shown).map((el) => el.getBoundingClientRect());
          return {
            top: Math.max(0, ...parts.filter((r) => r.bottom < innerHeight * 0.4).map((r) => r.bottom)),
            bottom: Math.min(innerHeight, ...parts.filter((r) => r.top > innerHeight * 0.6).map((r) => r.top)),
          };
        });
        const box = (await list.boundingBox())!;
        expect(box.y, 'below the top bar').toBeGreaterThanOrEqual(edges.top - 0.5);
        expect(box.y + box.height, 'above the bottom bar').toBeLessThanOrEqual(edges.bottom + 0.5);
      });
});

test.describe('Speed pill', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('it rises into place over the middle of the picture, without sliding in from the side', async ({ page }) => {
    await page.goto('/tests/ui/app.html');
    await page.waitForFunction(() => 'orbitTest' in window);
    await page.evaluate(() => window.orbitTest.ready);
    await page.evaluate(() => window.orbitTest.openPlayer());
    await expect(page.locator('.player.started')).toBeVisible();
    // A speed change shows the pill (as holding play/pause does), with its entrance.
    await page.evaluate(() => window.orbitTest.status({ speed: 1.5 }));
    const pill = page.locator('.speed-pill');
    await expect(pill).toBeVisible();
    // Its first frame, and halfway: centred on the player each time (only its height and opacity move).
    for (const at of [0, 80]) {
      const offset = await pill.evaluate((el: HTMLElement, time) => {
        // Shown again, so its entrance runs from the start (it lasts 160 ms).
        el.hidden = true;
        void el.offsetWidth;
        el.hidden = false;
        const [entrance] = el.getAnimations();
        if (!entrance) throw new Error('no entrance animation');
        entrance.pause();
        entrance.currentTime = time;
        const box = el.getBoundingClientRect();
        const player = el.closest('.player')!.getBoundingClientRect();
        return box.left + box.width / 2 - (player.left + player.width / 2);
      }, at);
      expect(Math.abs(offset), `${at} ms in`).toBeLessThan(1);
    }
  });
});
