/**
 * Home (app-fixture.ts), in every Look: its rows' layout invariants.
 */
import { expect, test, type Page } from '@playwright/test';
import { lookQuery } from './setups';

/** src/theme/looks.ts LOOK_IDS (importing it here would bring the app's CSS into Node). */
const LOOK_IDS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

async function openHome(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?room=home&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

// A Top 10 card shows its whole name on the poster (it wraps, never cut off): a native tooltip would only repeat it,
// drawn by Windows over the next card, as the cast cards' did.
test('Top 10 cards have no tooltip repeating the name they show', async ({ page }) => {
  await openHome(page, '');
  const cards = await page.locator('.outlet .ranked-card').evaluateAll((all) =>
    all.map((card) => {
      const name = card.querySelector<HTMLElement>('.ranked-title')!;
      const whole = name.scrollWidth <= name.clientWidth && name.scrollHeight <= name.clientHeight;
      return { name: name.textContent, repeats: whole && card.getAttribute('title') === name.textContent };
    }),
  );
  expect(cards.length).toBeGreaterThan(10);
  for (const card of cards) expect(card).toEqual({ name: card.name, repeats: false });
});

// A poster prints its own name: the Top 10 card's name laid over it read twice, one line on the other. It shows
// only on a card whose poster didn't load.
test('Top 10 cards name the title only where no poster carries it', async ({ page }) => {
  await openHome(page, '');
  await page.evaluate(() => window.orbitTest.settled());
  const shown = (q: string) =>
    page.locator('.outlet').evaluate((outlet, sel) => [...outlet.querySelectorAll(sel)].filter((el) => el.checkVisibility({ visibilityProperty: true })).length, q);
  expect(await page.locator('.outlet .ranked-frame:has(.art.loaded)').count()).toBeGreaterThan(5);
  expect(await shown('.ranked-frame:has(.art.loaded) .ranked-title')).toBe(0);
  // A new window: this one's posters are in the browser's memory now, and a picture from there never reaches the
  // fixture's dead CDN, so how many still showed their name raced how many had loaded above.
  const fresh = await page.context().browser()!.newPage();
  await openHome(fresh, 'no-art');
  await fresh.evaluate(() => window.orbitTest.settled());
  const shownFresh = (q: string) =>
    fresh.locator('.outlet').evaluate((outlet, sel) => [...outlet.querySelectorAll(sel)].filter((el) => el.checkVisibility({ visibilityProperty: true })).length, q);
  expect(await shownFresh('.ranked-frame .ranked-title')).toBeGreaterThan(5);
  await fresh.close();
});

// Crimson's wide cards put "TOP 10" in the art's top corner, where the score and the quick buttons sit: it hid the
// score's number (and, pointed at, the top button). They move beside it, as the watched check does.
test("Crimson: a Top 10 title's wide card keeps its score and buttons clear of the badge", async ({ page }) => {
  await openHome(page, 'look=crimson');
  await page.evaluate(() => window.orbitTest.settled());
  const card = page.locator('.outlet .landscape-card:has(.top-ten-badge)').first();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  const hits = await card.evaluate((el) => {
    const badge = el.querySelector('.top-ten-badge')!.getBoundingClientRect();
    return [...el.querySelectorAll('.poster-scores, .card-quick-actions, .watched-mark')]
      .filter((x) => x.checkVisibility({ opacityProperty: true }))
      .filter((x) => {
        const r = x.getBoundingClientRect();
        return r.left < badge.right - 1 && r.right > badge.left + 1 && r.top < badge.bottom - 1 && r.bottom > badge.top + 1;
      })
      .map((x) => x.className);
  });
  expect(hits).toEqual([]);
});

// The cinematic banner (Crimson, Afterglow) runs under the title bar, which floats over Home. With no banner
// (nothing watched, and the addons and TMDB unreachable) the page still started under the bar: "Still up, Sam?" and
// the first heading were drawn over the wordmark. The bar floats only over a banner now.
for (const look of ['crimson', 'afterglow']) {
  test(`${look}: with no banner, Home's greeting starts below the title bar, not under it`, async ({ page }) => {
    await openHome(page, `look=${look}&empty-profile&fail.addon_request=network&fail.tmdb_*=network`);
    await page.evaluate(() => window.orbitTest.settled());
    const [bar, greeting] = await page.evaluate(() => [document.querySelector('.titlebar')!.getBoundingClientRect().bottom, document.querySelector('.home-greeting')!.getBoundingClientRect().top]);
    expect(greeting).toBeGreaterThanOrEqual(bar!);
  });

  test(`${look}: over its banner, the title bar still floats`, async ({ page }) => {
    await openHome(page, `look=${look}`);
    const [bar, banner] = await page.evaluate(() => [document.querySelector('.titlebar')!.getBoundingClientRect().bottom, document.querySelector('.hero')!.getBoundingClientRect().top]);
    expect(banner).toBeLessThan(bar!);
  });
}

// The trailer's sound button shows only while a trailer plays, which the fixture never does, so it's shown by hand:
// in Carousel it sat on the Featured titles list's corner (its top-corner place outranked "below the list").
for (const look of LOOK_IDS) {
  for (const [room, width] of ['home', 'explore'].flatMap((r) => [[r, 1100], [r, 1920]] as const)) {
    test(`${look} ${room} ${width}px: the trailer's sound button is clear of the Featured titles list`, async ({ page }) => {
      await page.setViewportSize({ width, height: 1080 });
      await page.goto(`/tests/ui/app.html?room=${room}&look=${look}`);
      await page.waitForFunction(() => 'orbitTest' in window);
      expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
      const boxes = await page.evaluate(() => {
        const hero = [...document.querySelectorAll<HTMLElement>('.outlet .hero')].find((el) => el.checkVisibility({ visibilityProperty: true }));
        const sound = hero?.querySelector<HTMLElement>('.trailer-sound');
        const queue = hero?.querySelector<HTMLElement>('.hero-queue');
        if (!sound || !queue) return null;
        sound.hidden = false;
        const box = (el: HTMLElement) => (el.checkVisibility({ visibilityProperty: true }) ? el.getBoundingClientRect().toJSON() : null);
        return { sound: box(sound), queue: box(queue) };
      });
      test.skip(!boxes?.sound || !boxes.queue, 'no Featured titles list beside the sound button here');
      const { sound, queue } = boxes!;
      const apart = sound!.right <= queue!.left || sound!.left >= queue!.right || sound!.bottom <= queue!.top || sound!.top >= queue!.bottom;
      expect(apart, `sound ${JSON.stringify(sound)} vs list ${JSON.stringify(queue)}`).toBe(true);
    });
  }
}

for (const query of [...LOOK_IDS.map((look) => `look=${look}`), 'theme=light']) {
  // The tile is a button: only its frame is drawn, never the browser's grey button face and border around it.
  test(`${query}: "See all" tiles draw only their frame`, async ({ page }) => {
    await openHome(page, query);
    const tiles = await page.locator('.outlet .see-all-tile').evaluateAll((all) =>
      all.map((tile) => {
        const style = getComputedStyle(tile);
        return { background: style.backgroundColor, border: style.borderTopWidth, padding: style.paddingTop };
      }),
    );
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) expect(tile).toEqual({ background: 'rgba(0, 0, 0, 0)', border: '0px', padding: '0px' });
  });
}

// An addon that lists a title twice in a catalog: each row still shows it once.
test('a catalog that lists a title twice shows it once in its row', async ({ page }) => {
  await openHome(page, 'fail.addon_request:cinemeta=repeat');
  const rows = await page.locator('.outlet section.rail').evaluateAll((all) =>
    all.map((row) => {
      const ids = [...row.querySelectorAll('[data-focus-id^="poster:"]')].map((card) => card.getAttribute('data-focus-id'));
      return { row: row.querySelector('.rail-heading')?.textContent, cards: ids.length, unique: new Set(ids).size };
    }),
  );
  const popular = rows.find((row) => row.row === 'Popular Movies');
  expect(popular?.cards).toBeGreaterThan(10);
  for (const row of rows) expect(row).toEqual({ ...row, cards: row.unique });
});

// A genre tile's page comes from an addon's catalog: an addon refusing it points to the addon, never to TMDB's key.
test('a genre page an addon refuses says so, not that TMDB’s key expired', async ({ page }) => {
  await openHome(page, 'fail.addon_request:genre=http:401');
  const tile = page.locator('.outlet .genre-tile').filter({ hasText: 'Drama' }).filter({ visible: true }).first();
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  await page.evaluate(() => window.orbitTest.settled());
  const message = page.locator('.outlet .explore-grid .grid-message').filter({ visible: true });
  await expect(message).toContainText('The addon refused the request');
  await expect(message).not.toContainText('TMDB');
});

// A mood chip whose catalogs have nothing that fits: its row says so under the lit chip, rather than nothing appearing.
test('a mood chip with nothing to show says so', async ({ page }) => {
  await openHome(page, 'fail.tmdb_token_saved=null&fail.addon_request=empty');
  await page.locator('.outlet .mood-chip').filter({ visible: true }).first().click();
  await page.evaluate(() => window.orbitTest.settled());
  const row = page.locator('.outlet .mood-chips-results section.rail');
  await expect(row).toBeVisible();
  await expect(row.locator('.rail-empty')).toContainText('Nothing fits this mood right now');
});

// The card banner's strip of picks: with no artwork (none, or a dead CDN) each frame names its title, rather than
// five blank boxes; with artwork the picture alone shows.
test('the banner strip names its picks when their artwork is missing', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const named = () => page.locator('.outlet .hero-queue-thumb-name').evaluateAll((all) => all.filter((el) => el.checkVisibility({ visibilityProperty: true })).map((el) => el.textContent));
  // The top bar: Orbit Arc's banner has its ring timer, not the strip.
  await openHome(page, `no-art&${lookQuery('top-bar')}`);
  const names = await named();
  expect(names).toHaveLength(5);
  expect(names.every(Boolean)).toBe(true);
  await openHome(page, lookQuery('top-bar'));
  expect(await named()).toEqual([]);
});

// "Your services" tiles take the Look's corners like the posters beside them: sharp corners left them
// rounded (a fixed --radius-lg), the one row that didn't change with the Look.
for (const look of LOOK_IDS) {
  test(`${look}: Your services tiles have the same corners as the posters`, async ({ page }) => {
    await openHome(page, `look=${look}&set.streaming.services=["netflix","prime","disney"]`);
    const rail = page.locator('.outlet .rail', { hasText: 'Your services' }).first();
    await expect(rail.locator('.service-card')).toHaveCount(3);
    const radii = await page.evaluate(() => {
      const rail = [...document.querySelectorAll('.outlet .rail')].find((r) => r.textContent?.includes('Your services'))!;
      const tile = getComputedStyle(rail.querySelector('.service-card')!).borderTopLeftRadius;
      return { tile, card: getComputedStyle(document.documentElement).getPropertyValue('--radius-card').trim() };
    });
    expect(radii.tile).toBe(radii.card);
  });
}

// Switching Look froze Home for ~250 ms: every row measured itself for its edge fades and changed them at once, so
// each row's measurement laid the whole restyled page out again. Rows now measure together, then fade together.
test('after a Look switch, Home measures its rows before changing any edge fade', async ({ page }) => {
  await openHome(page, 'look=arc');
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { fadeLog: string[] }).fadeLog = log;
    const width = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth')!;
    Object.defineProperty(Element.prototype, 'clientWidth', {
      configurable: true,
      get(this: Element) {
        if (this.classList.contains('scroll-fade')) log.push('measure');
        return width.get!.call(this);
      },
    });
    const toggle = DOMTokenList.prototype.toggle;
    DOMTokenList.prototype.toggle = function (this: DOMTokenList, name: string, force?: boolean) {
      const was = this.contains(name);
      const now = toggle.call(this, name, force);
      if (now !== was && name.startsWith('more-')) log.push('fade');
      return now;
    };
    // A frame's start: measuring again after it is no extra layout.
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (run) => frame((time) => (log.push('frame'), run(time)));
  });
  await page.evaluate(async () => {
    const { applyLook } = (await import('/src/theme/looks.ts' as string)) as typeof import('../../src/theme/looks');
    await applyLook('crimson');
  });
  expect(await page.evaluate(() => window.orbitTest.settled()), 'the page settles').toBe(true);
  const log = await page.evaluate(() => (window as unknown as { fadeLog: string[] }).fadeLog);
  expect(log.filter((step) => step === 'fade').length, 'the new Look changes some fades').toBeGreaterThan(0);
  const remeasured = log.findIndex((step, i) => step === 'measure' && log.lastIndexOf('fade', i) > log.lastIndexOf('frame', i));
  expect(remeasured, 'no row is measured after a fade changed in the same frame').toBe(-1);
});

// A next episode not started yet had no track along its foot, so beside cards with one it read as sticking out.
for (const look of LOOK_IDS) {
  test(`${look}: every Continue Watching card has the progress track along its foot, a next episode's empty`, async ({ page }) => {
    await openHome(page, `look=${look}`);
    const cards = await page.locator('.outlet .continue-card').evaluateAll((all) =>
      all.map((card) => {
        const frame = card.querySelector('.still-frame')!.getBoundingClientRect();
        const track = card.querySelector('.still-progress')?.getBoundingClientRect();
        return { badge: !!card.querySelector('.still-badge'), track: !!track && Math.round(track.bottom) === Math.round(frame.bottom) };
      }),
    );
    expect(cards.some((card) => card.badge), 'a next episode is in the row').toBe(true);
    for (const card of cards) expect(card.track).toBe(true);
  });
}

// The Card banner reads calmly: its facts then a thin rule then the genres, the rank an outlined label rather than a
// block of the accent, and the strip of picks marks the one shown in white (the accent stays on the page's controls).
// Orbit Arc's banner has its ring timer instead (home.css), so these use the top bar.
for (const look of ['top-bar', 'glass', 'largest']) {
  test(`${look}: the Card banner's meta, rank label and picks strip`, async ({ page }) => {
    await openHome(page, lookQuery(look));
    const found = await page.evaluate(() => {
      const hero = [...document.querySelectorAll<HTMLElement>('.outlet .hero')].find((el) => el.checkVisibility({ visibilityProperty: true }))!;
      const meta = hero.querySelector<HTMLElement>('.hero-meta:not(.hero-facts)')!;
      const kids = [...meta.children].filter((el) => (el as HTMLElement).checkVisibility({ visibilityProperty: true }));
      const rule = kids.findIndex((el) => el.classList.contains('hero-meta-rule'));
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent-strong').trim();
      const badge = getComputedStyle(hero.querySelector('.hero-badge')!);
      const current = hero.querySelector('.hero-queue-item[aria-current="true"] .hero-queue-thumb');
      return {
        ruleThenGenres: rule > 0 && kids[rule + 1]?.classList.contains('hero-genres'),
        genresText: kids[rule + 1]?.textContent,
        badgeFill: badge.backgroundColor,
        accent,
        outline: current ? getComputedStyle(current).outlineColor : null,
      };
    });
    expect(found.ruleThenGenres).toBe(true);
    expect(found.genresText).toBeTruthy();
    expect(found.badgeFill).not.toBe(found.accent);
    expect(found.outline).toBe('rgba(255, 255, 255, 0.92)');
  });
}

// The Card banner's strip of picks: on a wide window each frame names its title (two lines at most, never a third
// peeking out), and on a narrower one the strip still shows, below the text, with the text kept inside the banner.
for (const [look, width, height] of [['top-bar', 1920, 1080], ['glass', 1920, 1080], ['largest', 1920, 1080], ['top-bar', 1000, 760]] as const) {
  test(`${look} ${width}px: the banner's strip of picks fits beside its text`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openHome(page, lookQuery(look));
    const found = await page.evaluate(() => {
      const hero = [...document.querySelectorAll<HTMLElement>('.outlet .hero')].find((el) => el.checkVisibility({ visibilityProperty: true }))!;
      const box = (el: Element) => el.getBoundingClientRect();
      const strip = hero.querySelector('.hero-queue')!;
      const names = [...hero.querySelectorAll<HTMLElement>('.hero-queue-thumb-name')];
      const content = box(hero.querySelector('.hero-content')!);
      const frame = box(hero);
      const s = box(strip);
      const apart = s.top >= content.bottom || s.left >= content.right;
      return {
        stripShown: strip.checkVisibility({ visibilityProperty: true }),
        named: names.filter((n) => n.checkVisibility({ visibilityProperty: true })).length,
        picks: names.length,
        apart,
        inside: content.top >= frame.top && s.bottom <= frame.bottom,
        clamped: names.every((n) => !n.checkVisibility({ visibilityProperty: true }) || n.scrollHeight <= n.clientHeight + 1 || getComputedStyle(n).webkitLineClamp === '2'),
      };
    });
    expect(found.stripShown).toBe(true);
    expect(found.apart).toBe(true);
    expect(found.inside).toBe(true);
    expect(found.named).toBe(width >= 1920 ? found.picks : 0);
    expect(found.clamped).toBe(true);
  });
}

// The mood chips run off a narrow page: the edge with more chips beyond it fades, as the rows below do,
// instead of slicing a chip mid-word.
for (const look of ['largest', 'rail', 'arc']) {
  test(`${look} 1100px: the mood chips fade where more of them run off the page`, async ({ page }) => {
    await page.setViewportSize({ width: 1100, height: 800 });
    // Full effects: on Auto a GPU-less test browser counts as a slow machine, which draws no fades at all.
    await openHome(page, `${lookQuery(look)}&set.appearance=${encodeURIComponent(JSON.stringify({ effects: 'full' }))}`);
    const row = page.locator('.outlet .mood-chips');
    await row.scrollIntoViewIfNeeded();
    await expect(row).toHaveClass(/more-after/);
    const mask = await row.evaluate((el) => getComputedStyle(el).maskImage);
    expect(mask).toContain('gradient');
  });
}

// Right to left the chips run off the left edge, so that is the edge that fades (it faded the right one, where the row starts).
test('Arabic 1100px: the mood chips fade on the left, where more of them run off', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await openHome(page, `${lookQuery('largest')}&lang=ar&set.appearance=${encodeURIComponent(JSON.stringify({ effects: 'full' }))}`);
  const row = page.locator('.outlet .mood-chips');
  await row.scrollIntoViewIfNeeded();
  await expect(row).toHaveClass(/more-after/);
  expect(await row.evaluate((el) => getComputedStyle(el).maskImage)).toMatch(/^linear-gradient\(270deg/);
});

// Light themes over the banner's art: the title bar's items turn light until the page scrolls. The bell was left
// out of that list, so it stayed near-black on the art (Crimson's cinematic banner, and the Showcase title page).
for (const where of ['room=home', 'room=home&title=The Last Harbor'] as const) {
  test(`Crimson, light theme, ${where}: the bell is light over the art like the rest of the bar`, async ({ page }) => {
    await page.goto(`/tests/ui/app.html?${where}&look=crimson&theme=light`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    const colours = await page.evaluate(() => {
      const bar = document.querySelector('.titlebar')!;
      const of = (sel: string) => {
        const el = bar.querySelector<HTMLElement>(sel);
        return el?.checkVisibility({ visibilityProperty: true }) ? getComputedStyle(el).color : null;
      };
      return { bell: of('[data-bar="alerts"]'), settings: of('[data-bar="settings"]') };
    });
    test.skip(!colours.bell, 'no bell in this bar');
    expect(colours.bell).toBe(colours.settings);
  });
}

// Discover's Featured titles list beside the banner scrolls when its picks don't all fit: its bottom (or top) edge
// fades where more of them are, as the scrolling rows do, rather than cutting the last one in half.
for (const look of ['premiere', 'afterglow']) {
  test(`${look} Discover: the Featured titles list fades where more picks are scrolled out of it`, async ({ page }) => {
    await page.goto(`/tests/ui/app.html?room=explore&look=${look}&set.appearance=${encodeURIComponent(JSON.stringify({ effects: 'full' }))}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    const list = page.locator('.outlet .hero-queue-list').filter({ visible: true }).first();
    const sizes = await list.evaluate((el) => ({ overflows: el.scrollHeight > el.clientHeight + 4 }));
    test.skip(!sizes.overflows, 'every pick fits in this list');
    await expect(list).toHaveClass(/more-after/);
    expect(await list.evaluate((el) => getComputedStyle(el).maskImage)).toContain('calc(100% - 40px)');
    await list.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
    await expect(list).toHaveClass(/more-before/);
    await expect(list).not.toHaveClass(/more-after/);
  });
}

// "Saturday morning" was cut along the bottom of its g: the headline's box (one line, clipped for a long day name)
// ended at the line's height, above the letters that hang below the line. Every Look's font is checked.
for (const look of LOOK_IDS) {
  test(`${look}: the greeting's headline shows its g, y and p whole`, async ({ page }) => {
    // Turned on: Orbit Arc has none unless it is.
    await page.goto(`/tests/ui/app.html?room=home&look=${look}&set.home.layout.main={"greeting":true}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    const day = page.locator('.home-greeting-day');
    await expect(day).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const cut = await day.evaluate((el) => {
      el.firstChild!.textContent = 'Saturday morning gypsy ÉÀ';
      const style = getComputedStyle(el);
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const ink = ctx.measureText(el.firstChild!.textContent);
      // The baseline: where an empty inline-block sits on it.
      const mark = document.createElement('span');
      mark.style.cssText = 'display:inline-block;width:0;height:0';
      el.append(mark);
      const baseline = mark.getBoundingClientRect().top;
      mark.remove();
      const box = el.getBoundingClientRect();
      return { below: baseline + ink.actualBoundingBoxDescent - box.bottom, above: box.top - (baseline - ink.actualBoundingBoxAscent) };
    });
    expect(cut.below, 'px of the letters below the line cut off').toBeLessThanOrEqual(0.5);
    expect(cut.above, 'px of the letters above the line cut off').toBeLessThanOrEqual(0.5);
  });
}

// The largest type at 900px squeezed "What are you in the mood for?" onto two lines beside its hint, itself folded into a
// narrow column. A row's name keeps its line; the note beside it goes under it when they don't fit side by side.
test("a row's name keeps its line in a narrow window, its note going under it", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto(`/tests/ui/app.html?room=home&${lookQuery('largest')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const folded = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.home-rails .rail-titles')]
      .filter((titles) => titles.checkVisibility({ visibilityProperty: true }) && titles.querySelector('.rail-source'))
      .flatMap((titles) =>
        [...titles.querySelectorAll<HTMLElement>('.rail-heading, .rail-source')].filter((el) => el.getClientRects().length && el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight) * 1.5).map((el) => el.textContent),
      ),
  );
  expect(folded).toEqual([]);
});

// "Can't decide?" picks from saved titles not started yet. Starting the pick (or any of them) didn't count until
// the library itself changed: the card kept offering a title already being watched.
test("Can't decide? drops a pick once it's started", async ({ page }) => {
  await openHome(page, 'look=arc');
  const spin = page.locator('.outlet .home-spin');
  await expect(spin).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await spin.locator('.home-spin-button').click();
  const name = spin.locator('.home-spin-name');
  await expect(name).toBeVisible();
  const picked = (await name.textContent())!;
  await page.evaluate(async (picked) => {
    const library = (await import('/src/library/library.ts' as string)) as typeof import('../../src/library/library');
    const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
    const title = library.libraryEntries().find((e) => e.title.name === picked)!.title;
    watch.recordProgress(title, undefined, 600, 6000);
  }, picked);
  await expect(name, 'the started pick is gone').toBeHidden();
});

// Glass draws its mood chips with their own edge and shadow, which took the place of the focus ring: tabbing along
// them, nothing showed which one had focus. Every Look rings the focused chip.
for (const look of LOOK_IDS) {
  test(`${look}: a mood chip reached with the keyboard shows its focus ring`, async ({ page }) => {
    await openHome(page, `look=${look}`);
    let found = false;
    for (let i = 0; i < 60 && !found; i++) {
      await page.keyboard.press('Tab');
      found = await page.evaluate(() => !!document.activeElement?.classList.contains('mood-chip'));
    }
    expect(found, 'Tab reaches a mood chip').toBe(true);
    const shadows = await page.evaluate(() => {
      const chip = document.activeElement as HTMLElement;
      const other = [...document.querySelectorAll<HTMLElement>('.mood-chip')].find((c) => c !== chip && c.getAttribute('aria-pressed') !== 'true')!;
      return { focused: getComputedStyle(chip).boxShadow, resting: getComputedStyle(other).boxShadow };
    });
    expect(shadows.focused, 'the focused chip looks different').not.toBe(shadows.resting);
  });
}

// At the smallest window the banner is its minimum 440px, and a pick with a tall logo, an award line and two lines of
// description pushed its eyebrow ("On your watchlist") out of the banner's top edge. Every pick fits.
for (const look of [...LOOK_IDS, 'largest']) {
  test(`${look}, 960×600: every banner pick's text stays inside the banner`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 });
    await page.goto(`/tests/ui/app.html?room=home&${lookQuery(look)}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
    const out = await page.evaluate(async () => {
      const dots = [...document.querySelectorAll<HTMLElement>('.hero-dots button, .hero-dot')].filter((el) => el.checkVisibility({ visibilityProperty: true }));
      const found: string[] = [];
      for (const dot of dots.length ? dots : [null]) {
        dot?.click();
        await new Promise((resolve) => setTimeout(resolve, 600));
        const content = [...document.querySelectorAll<HTMLElement>('.outlet .hero-content')].find((el) => el.checkVisibility({ visibilityProperty: true }));
        if (!content) continue;
        const hero = content.closest('.hero')!.getBoundingClientRect();
        const box = content.getBoundingClientRect();
        if (box.top < hero.top - 0.5) found.push(`${content.textContent!.slice(0, 40)}: ${Math.round(hero.top - box.top)}px over the top`);
      }
      return found;
    });
    expect(out).toEqual([]);
  });
}
