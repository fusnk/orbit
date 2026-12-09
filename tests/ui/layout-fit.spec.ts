/**
 * Things laid out from guessed sizes: badges stacked in a card's corner by fixed offsets, scroll boxes sized from
 * the window's height rather than the page area's, and a banner's text kept clear of its rail by physical
 * padding. Each test makes the guess wrong (a taller badge, a pill or banner taking part of the window, right to
 * left) and checks nothing ends up under something else or out of reach.
 */
import { expect, test, type Page } from '@playwright/test';
import { lookQuery } from './setups';

async function open(page: Page, query: string, size = { width: 1440, height: 900 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
}

/** The first four films of Home's Top 10 row, watched: their cards everywhere get the check. */
async function watchTopTen(page: Page): Promise<void> {
  await page.evaluate(() => window.orbitTest.settled());
  await page.evaluate(async () => {
    const rail = [...document.querySelectorAll('.outlet .rail')].find((r) => r.querySelector('.ranked-card'))!;
    const films = [...rail.querySelectorAll('.ranked-card')].slice(0, 4).map((card) => window.orbitTest.data.movies.find((m) => card.getAttribute('aria-label')!.includes(m.name))!);
    const { setWatched } = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
    for (const film of films) setWatched(film as unknown as Parameters<typeof setWatched>[0], true);
  });
  await expect(page.locator('.outlet .ranked-card .watched-mark').first()).toBeVisible();
}

/** Pairs of corner marks drawn over each other, on the cards on screen. The Top 10 badge of a poster was `::after`. */
const cornerOverlaps = (page: Page) =>
  page.evaluate(() => {
    const hits: string[] = [];
    const shown = (el: Element) => el.checkVisibility({ opacityProperty: true }) && el.getBoundingClientRect().width > 0;
    for (const frame of document.querySelectorAll('.outlet .view-shown .frame')) {
      const boxes = [...frame.querySelectorAll('.watched-mark, .poster-scores, .top-ten-badge, .rank-badge')].filter(shown).map((el) => ({ name: el.className, box: el.getBoundingClientRect() }));
      const after = getComputedStyle(frame, '::after');
      if (frame.classList.contains('ranked-frame') && after.position === 'absolute' && after.content !== 'none') {
        const f = frame.getBoundingClientRect();
        boxes.push({ name: 'rank badge', box: new DOMRect(f.right - parseFloat(after.width), f.top, parseFloat(after.width), parseFloat(after.height)) });
      }
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!.box;
          const b = boxes[j]!.box;
          if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) hits.push(`${boxes[i]!.name} × ${boxes[j]!.name}`);
        }
    }
    return hits;
  });

// Crimson's Top 10 posters put "TOP 1" in the corner the watched check uses; the check sat 26px down, the badge's
// height at Crimson's usual text size. Taller text (a larger font, another script) ran the badge over the check.
test('Crimson: a watched Top 10 poster keeps its check below a taller rank badge', async ({ page }) => {
  await open(page, 'look=crimson&room=home');
  await page.addStyleTag({ content: ':root { --font-size-2xs: 22px; }' });
  await watchTopTen(page);
  await page.locator('.outlet .ranked-card:has(.watched-mark)').first().scrollIntoViewIfNeeded();
  expect(await cornerOverlaps(page)).toEqual([]);
});

// A logo card's score chip sat 36px down when there was a watched check: room for a 20px check. A bigger check
// (a Look's, or larger text) ran over the chip.
for (const look of ['arc', 'crimson']) {
  test(`${look}: a watched logo card's score stays below a bigger watched check`, async ({ page }) => {
    await open(page, `look=${look}&room=home&set.appearance=${encodeURIComponent('{"rowStyle":"landscape"}')}`);
    await page.addStyleTag({ content: '.landscape-card .watched-mark { width: 34px !important; height: 34px !important; }' });
    await watchTopTen(page);
    const card = page.locator('.outlet .view-shown .landscape-card:has(.watched-mark):has(.poster-scores)').first();
    await card.scrollIntoViewIfNeeded();
    expect(await cornerOverlaps(page)).toEqual([]);
  });
}

// The corner stack keeps the marks where they were at the usual sizes, in both directions.
for (const lang of ['en', 'ar']) {
  test(`crimson (${lang}): the check sits 8px under the rank badge, and a logo card's marks beside the Top 10 badge`, async ({ page }) => {
    await open(page, `look=crimson&room=home&lang=${lang}`);
    await watchTopTen(page);
    const poster = await page.locator('.outlet .ranked-card:has(.watched-mark) .frame').first().evaluate((frame) => {
      const f = frame.getBoundingClientRect();
      const mark = frame.querySelector('.watched-mark')!.getBoundingClientRect();
      const rtl = getComputedStyle(frame).direction === 'rtl';
      return { top: Math.round(mark.top - f.top), side: Math.round(rtl ? mark.left - f.left : f.right - mark.right) };
    });
    expect(poster).toEqual({ top: 26, side: 8 });
    const wide = await page.locator('.outlet .view-shown .landscape-card .frame:has(.watched-mark):has(.top-ten-badge):has(.poster-scores)').first().evaluate((frame) => {
      const f = frame.getBoundingClientRect();
      const rtl = getComputedStyle(frame).direction === 'rtl';
      const at = (sel: string) => {
        const r = frame.querySelector(sel)!.getBoundingClientRect();
        return { top: Math.round(r.top - f.top), side: Math.round(rtl ? r.left - f.left : f.right - r.right) };
      };
      return { badge: at('.top-ten-badge'), mark: at('.watched-mark'), score: at('.poster-scores') };
    });
    expect(wide).toEqual({ badge: { top: 0, side: 0 }, mark: { top: 8, side: 38 }, score: { top: 36, side: 38 } });
  });
}

/** The page area a reader sees: the outlet less the pill's room, below the title bar and any banner over it. */
const visibleBottom = (page: Page) =>
  page.evaluate(() => {
    const outlet = document.querySelector('.outlet')!;
    let bottom = outlet.getBoundingClientRect().bottom - parseFloat(getComputedStyle(outlet).paddingBottom);
    // Orbit Arc's bar has no pill: nothing of it floats over the page.
    const nav = document.querySelector('.titlebar nav.nav')?.getBoundingClientRect();
    if (nav && document.documentElement.dataset.nav === 'dock' && nav.top > innerHeight / 2) bottom = Math.min(bottom, nav.top);
    return Math.min(bottom, innerHeight);
  });

// Settings' categories scroll in their own box, sized from the window's height less the title bar. Where the page
// area is less than that (a pill at the bottom or top, the offline banner), the box ran under the
// pill or off the window, and its last categories couldn't be scrolled into sight.
for (const [look, extra] of [
  ['bottom-pill', ''],
  ['glass', ''],
  ['largest', ''],
  ['arc', '&offline'],
] as const) {
  test(`${look}${extra ? ' offline' : ''}: Settings' category list ends inside the page area`, async ({ page }) => {
    // Wide enough that the categories keep their own column beside the page (narrower, they stack above it).
    await open(page, `${lookQuery(look)}&room=settings${extra}`, { width: 1440, height: 900 });
    const list = page.locator('.settings-sidebar-scroll');
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const box = (await list.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual((await visibleBottom(page)) + 0.5);
  });
}

// Live TV's group list and guide: the same, sized from the window. (On a window as short as 600px the guide's head
// wraps taller than the room it's given, so the page scrolls to it there, in every Look.)
for (const look of ['bottom-pill', 'glass', 'largest']) {
  for (const view of ['list', 'guide']) {
    test(`${look}: Live TV's ${view === 'list' ? 'group list' : 'guide'} ends inside the page area`, async ({ page }) => {
      await open(page, `${lookQuery(look)}&room=live&tv-many`);
      if (view === 'guide') await page.locator('.outlet .segment', { hasText: 'Guide' }).click();
      const box = (await page.locator(view === 'list' ? '.live-groups' : '.guide-scroller').boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual((await visibleBottom(page)) + 0.5);
    });
  }
}

// The stats banner kept its words clear of the ring rail by padding on the right; in Arabic and Hebrew the rail
// moves to the left and the words ran under it.
for (const lang of ['en', 'ar', 'he']) {
  test(`stats banner (${lang}): no words under the rail`, async ({ page }) => {
    await open(page, `room=library&lang=${lang}`);
    await page.locator('.outlet .segment').last().click();
    await expect(page.locator('.stats-hero')).toBeVisible();
    const under = await page.locator('.stats-hero').evaluate((hero) => {
      const rail = hero.querySelector('.stats-rail')!.getBoundingClientRect();
      return [...hero.querySelectorAll('.stats-hero-copy *')]
        .filter((el) => el.children.length === 0)
        .filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.left < rail.right - 1 && r.right > rail.left + 1 && r.top < rail.bottom && r.bottom > rail.top;
        })
        .map((el) => el.textContent || el.className);
    });
    expect(under).toEqual([]);
  });
}

// The panel title page (Crimson's) with the pill at the top (Glass): the room kept for the pill went inside the
// sheet, an empty band over the picture that pushed Play off a short window.
for (const size of [
  { width: 900, height: 600 },
  { width: 1440, height: 900 },
]) {
  test(`glass, panel title page at ${size.width}×${size.height}: Play is on screen and the picture starts at the sheet's top`, async ({ page }) => {
    await open(page, `look=glass&room=home&title=The Last Harbor&set.appearance=${encodeURIComponent('{"detailLayout":"panel"}')}`, size);
    const [sheet, stage, play] = await page.evaluate(() => ['.detail.panel', '.pn-stage', '.pn-stage-body button'].map((s) => document.querySelector(s)!.getBoundingClientRect()));
    expect(stage!.top).toBe(sheet!.top);
    expect(play!.bottom).toBeLessThanOrEqual(size.height);
  });
}
