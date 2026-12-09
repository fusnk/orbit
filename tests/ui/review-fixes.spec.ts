/**
 * Fixes from the 11-24 review of the hunt fixes (orbit ui/review-11-24/hunt-fixes-review.md).
 * Each test failed before its fix.
 */
import { expect, test, type Page } from '@playwright/test';

// `appImport(path)`: one of the app's own modules, the instance the app uses (Vite gives a module edited while it
// runs a `?t=` address; a plain import of the path would load a second copy, with its own state).
test.beforeEach(({ page }) =>
  page.addInitScript(() => {
    (window as unknown as { appImport(path: string): Promise<unknown> }).appImport = (path) =>
      import(performance.getEntriesByType('resource').map((entry) => entry.name).find((name) => new URL(name).pathname === path) ?? path);
  }),
);

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

// N8 + N9: "New episode" stayed on a show's Home card after its episode was watched. The alerts only change when
// an unread one is watched, so an alert read in the bell first never cleared the card; and the card looked the
// episode up under the alert's show id, so history kept under another id (a TMDB addon's) read as unwatched.
for (const [name, historyId] of [
  ['read in the bell, then watched', null],
  ['watched under another id for the show', 'tmdb:424242'],
] as const)
  test(`"New episode" leaves a Home card once its episode is watched (${name})`, async ({ page }) => {
    await open(page, 'room=home');
    const id = await page.locator('.outlet .view-shown [data-tags-for]').first().getAttribute('data-tags-for');
    expect(id, 'a show card on Home').toBeTruthy();
    const show = await page.evaluate((id) => {
      const video = window.orbitTest.data.byId.get(id!)!.videos!.filter((v) => v.season > 0 && Date.parse(v.released) < Date.now()).at(-1)!;
      return { name: window.orbitTest.data.byId.get(id!)!.name, season: video.season, episode: { id: video.id, number: video.episode, title: video.title } };
    }, id);
    const item = { videoId: show.episode.id, titleId: id, show: show.name, season: show.season, episode: show.episode.number, title: show.episode.title, airedAt: Date.now() - 3_600_000, read: true };
    const seen = { checkedAt: Date.now(), items: [item], follows: {} };
    await open(page, `room=home&set.alerts.seen.main=${encodeURIComponent(JSON.stringify(seen))}`);
    const tag = page.locator(`.outlet .view-shown [data-tags-for="${id}"] .card-tag`).first();
    await expect(tag).toBeVisible();
    await page.evaluate(
      async ({ id, historyId, show }) => {
        const { setEpisodesWatched } = (await (window as unknown as { appImport(path: string): Promise<unknown> }).appImport('/src/library/watch.ts')) as { setEpisodesWatched(title: unknown, refs: unknown[], on: boolean): void };
        const { loadMeta } = (await (window as unknown as { appImport(path: string): Promise<unknown> }).appImport('/src/catalog/service.ts')) as { loadMeta(type: string, id: string): Promise<{ id: string }> };
        const title = await loadMeta('series', id!);
        setEpisodesWatched(historyId ? { ...title, id: historyId } : title, [{ season: show.season, episode: show.episode }], true);
      },
      { id, historyId, show },
    );
    await expect(tag).toHaveCount(0);
  });

// N3: a show's page held its episodes, cast and Play back for up to 0.7 s on its first opening, waiting for TVmaze's
// streaming days. It now shows at once and the days follow.
test("a show's episodes don't wait for TVmaze's streaming days", async ({ page }) => {
  await open(page, 'room=home&set.alerts.air-times=true&fail.tvmaze_air_times=hang');
  await page.evaluate(() => {
    const w = window as unknown as { episodesAfter?: number };
    document.addEventListener(
      'click',
      () => {
        const start = performance.now();
        const frame = () => {
          if (document.querySelector('.outlet > .view-shown.detail .episodes .episode-row')) w.episodesAfter = performance.now() - start;
          else if (performance.now() - start < 4000) requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      },
      { once: true, capture: true },
    );
  });
  await page.locator('.outlet .view-shown [data-tags-for]').first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { episodesAfter?: number }).episodesAfter), { timeout: 5000 }).toBeDefined();
  expect(await page.evaluate(() => (window as unknown as { episodesAfter: number }).episodesAfter)).toBeLessThan(550);
});

// P5: streaming days that came while the show's page was off screen (another title opened over it) were dropped,
// so Back showed the TV airing's dates for good.
test("streaming days that come while a show's page is covered are there on coming Back", async ({ page }) => {
  await open(page, 'room=home&streams-early=6&fail.tvmaze_air_times=slow:1500');
  await page.evaluate(() => void window.orbitTest.openTitle('Blackwater County'));
  await expect(page.locator('.outlet > .view-shown.detail .episodes .episode-row').first()).toBeVisible();
  // Covered before TVmaze answers.
  await page.evaluate(() => void window.orbitTest.openTitle('The Last Harbor'));
  await expect(page.locator('.outlet > .view-shown.detail[data-title-id] .detail-title')).toBeVisible();
  await page.waitForTimeout(2500);
  await page.locator('.titlebar :is(.back-button, .ab-back, [data-action="back"])').first().click();
  const episodes = page.locator('.outlet > .view-shown.detail .episodes');
  await expect(episodes.locator('[data-focus-id$="-5"]').first()).not.toHaveClass(/\bunaired\b/);
  await expect(episodes.locator('.episode-row.unaired')).toHaveCount(1);
});

// N6: the player's loading screen kept the logo's room only for a logo the title carried, so a looked-up logo
// (Continue Watching's titles often carry none) still pushed everything down; and a carried logo that failed left
// the name at the foot of a tall empty box.
test("the player's loading screen keeps room for a logo it looks up, and gives it back when none comes", async ({ page }) => {
  await open(page, 'room=home');
  const classes = await page.evaluate(async () => {
    const { titleHeading } = (await (window as unknown as { appImport(path: string): Promise<unknown> }).appImport('/src/components/title-logo.ts')) as { titleHeading(tag: string, className: string, title: object, options: object): HTMLElement };
    const film = window.orbitTest.data.byName('The Last Harbor')!;
    const lookedUp = titleHeading('span', 'probe', { id: film.id, type: 'movie', name: film.name, genres: [], origins: [] }, { room: 'logo-room' });
    const none = titleHeading('span', 'probe', { id: 'local:home-video', type: 'movie', name: 'Home video', genres: [], origins: [] }, { room: 'logo-room' });
    document.body.append(lookedUp, none);
    const first = [lookedUp.className, none.className];
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return { first, later: lookedUp.className };
  });
  expect(classes.first[0], 'room while its logo is looked up').toContain('logo-room');
  expect(classes.first[1], 'no room for a title with no logo to find').not.toContain('logo-room');
  expect(classes.later, 'the looked-up logo took the room').toContain('has-logo');
});

test("the player's loading screen gives the name back its own height when the title's logo fails", async ({ page }) => {
  await open(page, 'room=home&no-art');
  await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor', false));
  const name = page.locator('.player-loading .player-loading-title');
  await expect(name).toBeVisible();
  await expect.poll(() => name.evaluate((el) => el.getBoundingClientRect().height), { timeout: 5000 }).toBeLessThan(60);
});

/** Search for `query` from an empty Search page; `slow-art` holds backdrops back so the best match waits for its picture. */
// A title whose backdrop Home doesn't draw: Arc's Home has The Last Harbor's, so that one is to hand already.
async function searchSlowArt(page: Page, query: string, before?: () => Promise<void>): Promise<void> {
  await open(page, 'room=search&slow-art=2500');
  await before?.();
  const input = page.locator('.outlet .search-box input');
  await input.fill(query);
  await input.press('Enter');
  await expect(page.locator('.outlet .search-top')).toBeAttached({ timeout: 10_000 });
}

// P1: while the best match waited for its picture it was unseen but still took clicks and Tab, and the loading
// placeholder before it gave way to a blank gap.
test('the best match waiting for its picture takes no clicks or Tab, and holds the placeholder tint', async ({ page }) => {
  await searchSlowArt(page, 'calder');
  const top = page.locator('.outlet .search-top');
  await expect(top).toHaveClass(/art-waiting/);
  const state = await top.evaluate((card) => ({
    pointer: getComputedStyle(card).pointerEvents,
    buttonShown: card.querySelector<HTMLElement>('.hero-actions button')!.checkVisibility({ visibilityProperty: true }),
    tint: getComputedStyle(card).backgroundColor,
    skeleton: (() => {
      const probe = document.createElement('div');
      probe.className = 'skeleton';
      document.body.append(probe);
      const colour = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return colour;
    })(),
  }));
  expect(state.pointer, 'clicks pass it by').toBe('none');
  expect(state.buttonShown, 'Play and Details out of reach').toBe(false);
  expect(state.tint, 'the placeholder it replaced').toBe(state.skeleton);
  await expect(top).not.toHaveClass(/art-waiting/, { timeout: 4000 });
  await expect(top.locator('.hero-actions button').first()).toBeVisible();
});

// P9: a backdrop shown before this session is marked loaded up front, even when the browser no longer has it to hand,
// so the best match skipped its wait and the black slab came back. (Its address is noted as shown while its picture
// is still on its way, as when the browser has let go of one shown earlier.)
test('the best match waits for a picture shown before but not to hand now', async ({ page }) => {
  await searchSlowArt(page, 'calder', () =>
    page.evaluate(async () => {
      const { artImage } = (await (window as unknown as { appImport(path: string): Promise<unknown> }).appImport('/src/components/cards.ts')) as { artImage(src: string, className: string, eager?: boolean): HTMLImageElement };
      const backdrop = window.orbitTest.data.byName('Dust Over Calder')!.background;
      const other = window.orbitTest.data.byName('Blackwater County')!.poster;
      // Its load is heard as the backdrop's (`rememberShown` reads the address on load).
      const img = artImage(other, 'probe', true);
      document.addEventListener('load', (e) => e.target === img && img.setAttribute('src', backdrop), { capture: true, once: true });
      document.body.append(img);
      await new Promise((resolve) => img.addEventListener('load', resolve, { once: true }));
      img.remove();
    }),
  );
  await expect(page.locator('.outlet .search-top')).toHaveClass(/art-waiting/);
});

// P7: drawn again at another size (a card's srcset picking a picture not yet to hand), a picture shown once was
// drawn "loaded" while still blank and popped in instead of fading.
test('a picture shown once but not to hand at its new size fades in rather than popping', async ({ page }) => {
  await open(page, 'room=home&slow-art=1500');
  const classes = await page.evaluate(async () => {
    const { artImage } = (await (window as unknown as { appImport(path: string): Promise<unknown> }).appImport('/src/components/cards.ts')) as { artImage(src: string, className: string, eager?: boolean): HTMLImageElement };
    const shown = window.orbitTest.data.byName('Blackwater County')!.poster;
    const first = artImage(shown, 'probe', true);
    document.body.append(first);
    await new Promise((resolve) => first.addEventListener('load', resolve, { once: true }));
    // The same address again, now with a size to choose (as sizedBackdrop gives a card) that isn't loaded yet.
    const again = artImage(shown, 'probe', true);
    again.srcset = `${window.orbitTest.data.byName('Dust Over Calder')!.background} 2000w`;
    again.sizes = '2000px';
    document.body.append(again);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const meanwhile = again.className;
    await new Promise((resolve) => again.addEventListener('load', resolve, { once: true }));
    return { meanwhile, after: again.className };
  });
  expect(classes.meanwhile, 'not "loaded" while still blank').not.toContain('loaded');
  expect(classes.after, 'loaded once it came').toContain('loaded');
});

// P2: "Searching N addons" was taken away (display: none) when no search was out; where it sat on a line of its own
// (a narrow window, a long translation) everything under it moved on every search.
test('"Searching N addons" keeps its room when quiet, so nothing under it moves', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await open(page, 'room=search&lang=de&fail.addon_request:search=slow:1500');
  const note = page.locator('.outlet .search-note');
  await expect(note).toBeHidden();
  const bottom = () => page.locator('.outlet .search-options').evaluate((el) => Math.round(el.getBoundingClientRect().bottom));
  const idle = await bottom();
  expect(await note.evaluate((el) => el.getBoundingClientRect().height), 'quiet, it still has its box').toBeGreaterThan(0);
  const input = page.locator('.outlet .search-box input');
  await input.fill('harbor');
  await input.press('Enter');
  await expect(note).toBeVisible();
  expect(await bottom(), 'searching').toBe(idle);
  await expect(note).toBeHidden({ timeout: 5000 });
  expect(await bottom(), 'results in').toBe(idle);
});

// P3: with no genres the tags line is empty until something fills it, and it showed when the where-to-watch logos
// or a movie's quality badges came, a moment after the banner had shown, moving the name above it up. The banner now
// waits for the logos, and the line keeps its room while the quality badges are looked up.
for (const [name, query] of [
  ['logos slow', 'fail.tmdb_title_topics=slow:1500'],
  ['quality badges slow', 'fail.addon_request:stream=slow:1500'],
] as const)
  for (const width of [900, 1920])
    test(`a title page's banner name doesn't move when its tags line fills (${name}, no genres, ${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 900 ? 600 : 1080 });
      await open(page, `room=home&no-genres&${query}`);
      const tops = await page.evaluate(async () => {
        const tops: number[] = [];
        const start = performance.now();
        void window.orbitTest.openTitle('The Last Harbor');
        await new Promise<void>((resolve) => {
          const frame = () => {
            const view = document.querySelector<HTMLElement>('.outlet > .view-shown.detail');
            const hero = view?.querySelector<HTMLElement>('.detail-hero');
            const text = hero?.querySelector<HTMLElement>(':is(.detail-content, .pn-stage-body)');
            const name = hero?.querySelector<HTMLElement>('.detail-title');
            // Measured against the banner itself: the page rises 8 px as it comes in (styles.css `page-in`).
            if (name && text?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) tops.push(Math.round(name.getBoundingClientRect().top - hero!.getBoundingClientRect().top));
            if (performance.now() - start < 3500) requestAnimationFrame(frame);
            else resolve();
          };
          requestAnimationFrame(frame);
        });
        return tops;
      });
      await expect(page.locator('.outlet > .view-shown.detail .hero-tags :is(.watch-badge, .quality-badge)').first()).toBeAttached();
      expect(tops.length, 'the hero showed').toBeGreaterThan(5);
      expect([...new Set(tops)], 'one place from the moment it shows').toHaveLength(1);
    });

// P4: an addon that is TMDB's own made the Details footer read "Details from TMDB and TMDB".
test('the Details footer names TMDB once when the addon is TMDB itself', async ({ page }) => {
  await open(page, 'room=home');
  const cinemeta = await page.evaluate(() => window.orbitTest.data.addons.find((a) => a.key === 'cinemeta')!);
  const renamed = encodeURIComponent(JSON.stringify({ manifest: { ...(cinemeta.manifest as object), name: 'TMDB' } }));
  await open(page, `title=${encodeURIComponent('The Last Harbor')}&addon.cinemeta=${renamed}`);
  const footer = page.locator('.outlet > .view-shown.detail .facts-source');
  await expect(footer).toContainText('TMDB');
  expect((await footer.textContent())!.match(/TMDB/g)).toHaveLength(1);
  // An addon by another name still has TMDB named beside it.
  await open(page, `title=${encodeURIComponent('The Last Harbor')}`);
  await expect(page.locator('.outlet > .view-shown.detail .facts-source')).toContainText(/Cinemeta.+TMDB/);
});

// N2 + N7: TMDB's tagline, genres (and in another language its name and overview) came a moment after the
// banner had shown and changed its text under the person's eyes. The banner now waits for them too.
for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow'])
  test(`${look}: a title page's banner text never changes once shown, with TMDB slower than the details`, async ({ page }) => {
    await open(page, `room=home&look=${look}&fail.tmdb_extras=slow:2000&fail.addon_request:meta=slow:300`);
    await page.evaluate(() => {
      const frames: string[] = [];
      (window as unknown as { heroText: string[] }).heroText = frames;
      const start = performance.now();
      const frame = () => {
        const view = document.querySelector<HTMLElement>('.outlet > .view-shown.detail');
        const text = view?.querySelector<HTMLElement>('.detail-hero :is(.detail-content, .pn-stage-body)');
        if (text?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
          const read = (selector: string) => view!.querySelector<HTMLElement>(`.detail-hero ${selector}`)?.textContent ?? '';
          frames.push([read('.detail-tagline'), read('.detail-desc'), read('.detail-genres')].join(' | '));
        }
        if (performance.now() - start < 3500) requestAnimationFrame(frame);
      };
      document.addEventListener('click', () => requestAnimationFrame(frame), { once: true, capture: true });
    });
    await page.locator('.outlet .landscape-card:visible, .outlet .poster-card:visible').nth(2).click();
    await page.waitForTimeout(3700);
    const frames = await page.evaluate(() => (window as unknown as { heroText: string[] }).heroText);
    expect(frames.length, 'the hero showed').toBeGreaterThan(5);
    expect([...new Set(frames)], 'one text, from the moment it shows').toHaveLength(1);
  });

/** Crimson's Movies page with the mouse resting on a card until its preview shows; the card is returned. */
async function overPreview(page: Page, room = 'movies', cards = '.outlet .card'): Promise<{ x: number; y: number }> {
  await open(page, `look=crimson&room=${room}`);
  if (room === 'home') {
    // A row of cards in view (Home opens on its banner, mood chips and Continue Watching).
    await page.locator('.outlet').evaluate((el) => (el.scrollTop = 1000));
    await page.waitForTimeout(500);
  }
  // The second card wholly on screen.
  const index = await page.locator(cards).evaluateAll((all) => all.map((card) => card.getBoundingClientRect()).map((r, i) => (r.width && r.top > 60 && r.bottom < innerHeight && r.left >= 0 && r.right <= innerWidth ? i : -1)).filter((i) => i >= 0)[1]!);
  const box = (await page.locator(cards).nth(index).boundingBox())!;
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await expect(page.locator('.hover-preview')).toBeVisible();
  return at;
}
const outletTop = (page: Page) => page.locator('.outlet').evaluate((el) => el.scrollTop);

// P10: any wheel over Crimson's preview became a plain vertical scroll: Ctrl+wheel (zoom) scrolled the page, and
// Shift+wheel scrolled it down instead of moving the row sideways. (The wheel is sent as the page's own event here:
// headless Chromium scrolls on Ctrl+wheel itself, where Orbit's window does nothing.)
const wheelOverPreview = (page: Page, init: { deltaY: number; ctrlKey?: boolean; shiftKey?: boolean }) =>
  page.evaluate((init) => {
    const preview = document.querySelector('.hover-preview')!;
    const box = preview.getBoundingClientRect();
    preview.dispatchEvent(new WheelEvent('wheel', { ...init, bubbles: true, cancelable: true, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }));
  }, init);

test('Ctrl+wheel over a Crimson preview leaves the page where it is', async ({ page }) => {
  await overPreview(page);
  const before = await outletTop(page);
  await wheelOverPreview(page, { deltaY: 300, ctrlKey: true });
  await page.waitForTimeout(600);
  expect(await outletTop(page)).toBe(before);
});

test('Shift+wheel over a Crimson preview moves the row sideways, not the page down', async ({ page }) => {
  const at = await overPreview(page, 'home', '.outlet .view-shown :is(.holiday-slot, .for-you-slot, .home-rails) .card');
  const rowLeft = () =>
    page.evaluate(({ x, y }) => {
      const card = [...document.querySelectorAll('.outlet .card')].find((c) => {
        const r = c.getBoundingClientRect();
        return x > r.left && x < r.right && y > r.top && y < r.bottom;
      })!;
      for (let el = card.parentElement; el; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return el.scrollLeft;
      return -1;
    }, at);
  const before = { top: await outletTop(page), left: await rowLeft() };
  expect(before.left, 'the card sits in a row that scrolls sideways').toBeGreaterThanOrEqual(0);
  await wheelOverPreview(page, { deltaY: 200, shiftKey: true });
  await page.waitForTimeout(600);
  expect(await outletTop(page), 'the page stays').toBe(before.top);
  expect(await rowLeft(), 'the row moves along').toBeGreaterThan(before.left);
});

// P6: the scroll it stood in for was instant, a jump where the wheel glides.
test('the wheel over a Crimson preview glides the page, as the wheel does', async ({ page }) => {
  await overPreview(page);
  const before = await outletTop(page);
  await page.mouse.wheel(0, 300);
  const next = await page.evaluate(() => new Promise<number>((resolve) => requestAnimationFrame(() => resolve(document.querySelector('.outlet')!.scrollTop))));
  expect(next - before, 'on its way, not there at once').toBeLessThan(300);
  await expect.poll(() => outletTop(page)).toBeGreaterThanOrEqual(before + 290);
});

// N1: the browser ties a whole turn of the wheel to what it scrolled at the first notch: over the preview, nothing.
// The rest of a fast spin scrolled nothing (one notch, then the page stopped until the wheel rested). That tie is
// Windows' and a real mouse's; here the rest of the turn is sent as the page's own events, which the browser never
// scrolls for either, so only Orbit can move the page for them.
test('a fast spin of the wheel begun over a Crimson preview scrolls every notch, not just the first', async ({ page }) => {
  const at = await overPreview(page);
  const before = await outletTop(page);
  await page.mouse.wheel(0, 100);
  await expect(page.locator('.hover-preview')).toHaveCount(0);
  for (let notch = 0; notch < 4; notch++) {
    await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)!.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: x, clientY: y, bubbles: true, cancelable: true })), at);
    await page.waitForTimeout(40);
  }
  await expect.poll(() => outletTop(page)).toBeGreaterThanOrEqual(before + 490);
  // Once the wheel has rested, a turn is the browser's again.
  await page.waitForTimeout(700);
  const rested = await outletTop(page);
  await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)!.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, clientX: x, clientY: y, bubbles: true, cancelable: true })), at);
  await page.waitForTimeout(400);
  expect(await outletTop(page)).toBe(rested);
});

// Found in the eye-check: Premiere and Afterglow give a movie's quality badges (4K · HDR10 · Atmos) a line of their
// own under the ratings, and it appeared once the sources were in, after the banner had shown, pushing the
// overview and Play down a line. The line now keeps its room while the badges are looked up.
for (const look of ['premiere', 'afterglow'])
  for (const width of [900, 1920])
    test(`${look}: a movie's Play doesn't move when its quality badges come (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: width === 900 ? 600 : 1080 });
      await open(page, `look=${look}&room=home&fail.addon_request:stream=slow:1500`);
      const tops = await page.evaluate(async () => {
        const tops: number[] = [];
        const start = performance.now();
        void window.orbitTest.openTitle('The Last Harbor');
        await new Promise<void>((resolve) => {
          const frame = () => {
            const hero = document.querySelector<HTMLElement>('.outlet > .view-shown.detail .detail-hero');
            const play = hero?.querySelector<HTMLElement>('[data-autofocus]');
            const name = hero?.querySelector<HTMLElement>('.sc-meta');
            // The ratings line above the badges' line and Play under it: one moves where the text sits at the banner's foot.
            if (name && play?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) tops.push(play.getBoundingClientRect().top - name.getBoundingClientRect().top);
            if (performance.now() - start < 3500) requestAnimationFrame(frame);
            else resolve();
          };
          requestAnimationFrame(frame);
        });
        return tops;
      });
      await expect(page.locator('.outlet > .view-shown.detail .detail-hero .quality-badge:not(.quality-pending *)').first()).toBeVisible();
      expect(tops.length, 'the hero showed').toBeGreaterThan(5);
      // (A pixel's slack for rounding as the page rises in.)
      expect(Math.max(...tops) - Math.min(...tops), 'the same gap from the moment it shows').toBeLessThanOrEqual(1);
    });
