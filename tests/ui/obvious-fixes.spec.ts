/**
 * The audit's Obvious issues of 2026-11-21: what each fix keeps true.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

// trailer-cards.webm: 8 s of a green "rating card", 40 s of picture, 12 s of a closing card. Trailers start past
// their opening cards and fade back to the artwork before their closing ones, so neither lands behind the title.
const TRAILER = 'trailer=/tests/ui/trailer-cards.webm&set.video.hero-trailer=true';
test("a title page's trailer shows neither its opening card nor its closing one", async ({ page }) => {
  await open(page, `title=The Last Harbor&${TRAILER}`);
  const video = page.locator('video.detail-trailer');
  await expect(video).toHaveClass(/playing/, { timeout: 15_000 });
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime), 'shown only past the opening card').toBeGreaterThanOrEqual(8);
  await video.evaluate((v: HTMLVideoElement) => (v.currentTime = v.duration - 14));
  await expect(video, 'back to the artwork before the closing card').not.toHaveClass(/playing/, { timeout: 6_000 });
});

// Watched, and started again: Play resumed it ("Continue S4 · E2 at 0:45") while its row only said "Watched", and the
// Showcase and Panel pages said "Play S4 · E2 · Up next". The row says how much is left, and only it is marked current.
for (const look of ['arc', 'premiere', 'crimson']) {
  test(`${look}: an episode watched and being watched again shows where it is`, async ({ page }) => {
    await open(page, `look=${look}&title=Blackwater County`);
    await page.evaluate(async () => {
      const { loadMeta } = (await import('/src/catalog/service.ts' as string)) as typeof import('../../src/catalog/service');
      const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
      const title = (await loadMeta('series', window.orbitTest.data.byName('Blackwater County')!.id))!;
      const season = title.seasons!.find((s) => s.number === 4)!;
      watch.recordProgress(title, { season: 4, episode: season.episodes[1]! }, 45, 1768);
      await window.orbitTest.go('home');
      await window.orbitTest.openTitle('Blackwater County');
    });
    const row = page.locator('.episode-row').filter({ visible: true }).nth(1);
    await expect(row).toHaveAttribute('aria-label', /Low Tide, Watched · 29 min left/);
    await expect(page.locator('.episode-row.current').filter({ visible: true })).toHaveCount(1);
    await expect(row).toHaveClass(/current/);
    await expect(page.locator('.detail-hero [data-autofocus]')).not.toContainText('Up next');
  });
}

// At 900×600 the player's Settings panel showed its tiles and one row: the rest looked missing.
test('the player Settings panel shows several rows in a 900×600 window', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, 'room=home');
  await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor'));
  await page.mouse.move(450, 300);
  await page.locator('.player-button[aria-label="Settings"]').click();
  const shown = await page.locator('.player-panel:not([hidden]) .player-panel-body').evaluate((body) => {
    const bottom = body.getBoundingClientRect().bottom;
    return [...body.querySelectorAll('.hub-row')].filter((row) => row.getBoundingClientRect().bottom <= bottom).length;
  });
  expect(shown).toBeGreaterThanOrEqual(3);
});

// At 900×600 the welcome step's languages ran on under the foot: eight of twenty out of sight.
test('first-run setup shows every language above the foot in a 900×600 window', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, 'fresh');
  const hidden = await page.evaluate(() => {
    const foot = document.querySelector('.onboard-foot')!.getBoundingClientRect().top;
    return [...document.querySelectorAll('.onboard-language-option')].filter((b) => b.getBoundingClientRect().bottom > foot).length;
  });
  expect(hidden).toBe(0);
});

// A title with no artwork was a banner's full height of black: as tall as its text, on a wash instead.
for (const look of ['arc', 'crimson', 'afterglow']) {
  test(`${look}: a title page without artwork isn't a tall empty banner`, async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1440 });
    await open(page, `look=${look}&no-art&title=The Last Harbor`);
    const hero = await page.locator('.detail-hero').filter({ visible: true }).evaluate((el) => {
      const box = el.getBoundingClientRect();
      const play = el.querySelector('[data-autofocus]')!.getBoundingClientRect();
      return { height: box.height, gapAbove: play.top - box.top };
    });
    expect(hero.gapAbove, 'no tall empty space above the title').toBeLessThan(560);
  });
}

// On a display scaled to 125 or 150%, the card banner's and the classic title page's art showed a line of bare
// artwork along their foot, where the rounded edge falls part way through a pixel. The art stops a pixel inside.
for (const [where, query, banner, frame] of [
  ['Home', 'room=home', '.hero', '.hero-art-frame'],
  ['title page', 'title=The Last Harbor', '.detail-hero', '.detail-art-frame'],
] as const) {
  for (const look of ['arc', 'glass']) {
    test(`${look}: the ${where} banner's art stops a pixel inside its edge`, async ({ page }) => {
      await open(page, `look=${look}&${query}`);
      const gap = await page.evaluate(([banner, frame]) => {
        const b = [...document.querySelectorAll(banner)].find((e) => (e as HTMLElement).offsetParent)!.getBoundingClientRect();
        const f = [...document.querySelectorAll(frame)].find((e) => (e as HTMLElement).offsetParent)!.getBoundingClientRect();
        return [f.top - b.top, b.bottom - f.bottom, f.left - b.left, b.right - f.right].map(Math.round);
      }, [banner, frame] as [string, string]);
      expect(gap).toEqual([1, 1, 1, 1]);
    });
  }
}

// 2026-11-22 leftovers. A player tooltip sat on the title block's words (centre Pause) or the seek bar (a bar button).
test('a player tooltip covers neither the title block nor the seek bar', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, 'look=premiere&room=home');
  await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor'));
  for (const sel of ['.player-button[aria-label="Settings"]', '.player [data-tooltip-action="player.play-pause"]']) {
    await page.mouse.move(450, 250);
    await page.locator(sel).filter({ visible: true }).first().hover();
    await expect(page.locator('.player-tip')).toBeVisible();
    const hits = await page.evaluate(() => {
      const tip = document.querySelector('.player-tip')!.getBoundingClientRect();
      return [...document.querySelectorAll('.layout-info-title, .layout-info-meta, .layout-info-summary, .player-seek-row')]
        .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
        .filter((e) => { const r = e.getBoundingClientRect(); return tip.left < r.right && tip.right > r.left && tip.top < r.bottom && tip.bottom > r.top; })
        .map((e) => e.className);
    });
    expect(hits, sel).toEqual([]);
  }
});

// Library's views ran off the end at 900px ("Release Ra…").
test("Library's views all fit in a 900px window", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, 'room=library');
  const tabs = await page.locator('.library-tabs').evaluate((e) => [e.scrollWidth, e.clientWidth]);
  expect(tabs[0]).toBeLessThanOrEqual(tabs[1]!);
});

// Nothing named "Orbit" alone, which read as the removed Orbit Look.
test('no theme or player layout is named plain "Orbit"', async ({ page }) => {
  await open(page, 'room=home');
  const names = await page.evaluate(async () => {
    const { t } = (await import('/src/i18n/index.ts' as string)) as { t: (k: string) => string };
    return [t('settings.themes.name.dark'), t('playerlook.preset.orbit')];
  });
  expect(names).toEqual(['Orbit Arc', 'Standard']);
});

// Back on Home from another page (the player, a title), the banner's trailer had let go of its video but still
// showed it: the banner sat black for seconds until the video came back. The artwork shows until it plays again.
test("Home's banner shows its artwork, not a black video, until the trailer plays again", async ({ page }) => {
  await open(page, 'room=home&trailer=/tests/ui/trailer-cards.webm&set.video.banner-trailers=true');
  const video = page.locator('video.hero-trailer');
  await expect(video).toHaveClass(/playing/, { timeout: 20_000 });
  await page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'));
  await expect(video).not.toBeVisible();
  // The video takes its time to come back, as a real trailer does over the network.
  await page.route('**/trailer-cards.webm*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  await page.evaluate(() => window.orbitTest.go('home'));
  await page.waitForTimeout(800);
  const back = await video.evaluate((v: HTMLVideoElement) => ({ playing: v.classList.contains('playing'), frames: v.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA }));
  expect(back.playing && !back.frames, 'no empty video over the banner').toBe(false);
  await expect(video, 'the trailer plays on again').toHaveClass(/playing/, { timeout: 20_000 });
});

// Back from the player, Continue Watching redraws: its cards faded in from blank again though their pictures had
// just been on screen. A picture already shown is drawn at once.
test('a redrawn Continue Watching row shows its pictures at once', async ({ page }) => {
  await open(page, 'room=home');
  await expect.poll(() => page.locator('.outlet .continue-card .art.loaded').count()).toBeGreaterThan(0);
  const drawnAtOnce = await page.evaluate(async () => {
    const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
    const film = watch.continueWatching().find((entry) => entry.title.type === 'movie')!.title;
    // The class each new Continue Watching picture has the moment it's put in the page, before any load.
    const atInsert: boolean[] = [];
    const seen = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof Element) for (const img of node.matches('.continue-card .art') ? [node] : node.querySelectorAll('.continue-card .art')) atInsert.push(img.classList.contains('loaded'));
    });
    seen.observe(document.querySelector('.outlet')!, { childList: true, subtree: true });
    watch.recordProgress(film, undefined, 120, 1500);
    for (let i = 0; i < 30 && !atInsert.length; i++) await new Promise((r) => requestAnimationFrame(r));
    seen.disconnect();
    return atInsert.length > 0 && atInsert.every(Boolean);
  });
  expect(drawnAtOnce, 'the new card shows its picture without fading in again').toBe(true);
});
