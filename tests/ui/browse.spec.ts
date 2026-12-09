/**
 * Layout checks for the browsing pages: Movies, TV Shows, Anime, Discover, Search,
 * My Library (and its collections) and Downloads, measured in the whole app (app-fixture.ts).
 */
import { expect, test, type Page } from '@playwright/test';
import { fonts } from './setups';

async function openApp(page: Page, query: string, size = { width: 1280, height: 1100 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

const settled = (page: Page) => page.evaluate(() => window.orbitTest.settled());

/** My Library's view called `name` (All, History, Release Radar, Stats…). */
async function libraryView(page: Page, name: RegExp): Promise<void> {
  await page.locator('.library-tabs .segment').filter({ hasText: name }).click();
  await settled(page);
}

/** Buttons on the page that still look like the browser's own (grey, with a raised 2px border). */
const browserButtons = (page: Page) =>
  page.locator('.outlet').evaluate((outlet) =>
    [...outlet.querySelectorAll('button')]
      .filter((b) => b.getBoundingClientRect().width > 0 && getComputedStyle(b).borderTopStyle === 'outset')
      .map((b) => b.className || b.textContent?.trim()),
  );

test.describe('no button keeps the browser’s own look', () => {
  for (const room of ['movies', 'series', 'anime', 'explore', 'search', 'library', 'downloads']) {
    test(room, async ({ page }) => {
      await openApp(page, `room=${room}`, { width: 1280, height: 4000 });
      expect(await browserButtons(page)).toEqual([]);
    });
  }

  test('Release Radar', async ({ page }) => {
    await openApp(page, 'room=library', { width: 1280, height: 3000 });
    await libraryView(page, /Release Radar/);
    await expect(page.locator('.outlet .see-all-tile').filter({ visible: true }).first()).toBeVisible();
    expect(await browserButtons(page)).toEqual([]);
  });
});

test('Release Radar: on a wide screen the featured backdrop isn’t stretched across the whole banner', async ({ page }) => {
  await openApp(page, 'room=library', { width: 2560, height: 1100 });
  await libraryView(page, /Release Radar/);
  const [card, art] = await Promise.all(['.radar-featured', '.radar-featured-art'].map((s) => page.locator(`.outlet ${s}`).first().boundingBox()));
  expect(card && art).toBeTruthy();
  // Spread over 2480×380 a 16:9 backdrop shows only a thin band of itself, faces and logo cut off.
  expect(art!.width).toBeLessThan(card!.width * 0.7);
  expect(art!.x + art!.width).toBeCloseTo(card!.x + card!.width, 0);
});

test('History lists its entries without saying nothing matches', async ({ page }) => {
  await openApp(page, 'room=library', { width: 1280, height: 2200 });
  await libraryView(page, /History/);
  await expect(page.locator('.outlet .history-entry').first()).toBeVisible();
  await expect(page.locator('.outlet').getByText('Nothing here matches these filters.')).toBeHidden();
  // …and says it once the filter leaves nothing.
  const filter = page.locator('.outlet .history .library-search').filter({ visible: true });
  await filter.click();
  await filter.pressSequentially('zzzz no such title');
  await expect(page.locator('.outlet').getByText('Nothing here matches these filters.')).toBeVisible();
});

test('Stats: every genre’s bar starts and ends in the same place', async ({ page }) => {
  await openApp(page, 'room=library', { width: 1280, height: 2200 });
  await libraryView(page, /Stats/);
  const meters = await page.locator('.outlet .stats-genre .stats-meter').evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => [Math.round(r.left), Math.round(r.right)]));
  expect(meters.length).toBeGreaterThan(2);
  for (const meter of meters) expect(meter).toEqual(meters[0]);
});

test("Stats: a month with hours keeps its bar and name level with the other months'", async ({ page }) => {
  await openApp(page, 'room=library');
  await libraryView(page, /^Stats$/);
  const tops = await page.locator('.stats-chart-month').evaluateAll((months) =>
    months.map((m) => ['.stats-chart-track', '.stats-chart-label'].map((sel) => m.querySelector(sel)!.getBoundingClientRect().top.toFixed(1)).join('/')),
  );
  expect(new Set(tops).size, tops.join(', ')).toBe(1);
});

test('Collections: the search field is as tall as other fields', async ({ page }) => {
  await openApp(page, 'room=library');
  await page.locator('.outlet button').filter({ hasText: 'Collections' }).first().click();
  await settled(page);
  const field = page.getByPlaceholder('Find a collection');
  await expect(field).toBeVisible();
  // The control height every .text-field is given (--control-compact).
  const { height, wanted } = await field.evaluate((el) => {
    const probe = document.createElement('div');
    probe.style.height = 'var(--control-compact)';
    el.parentElement!.append(probe);
    const wanted = probe.getBoundingClientRect().height;
    probe.remove();
    return { height: el.getBoundingClientRect().height, wanted };
  });
  expect(wanted).toBeGreaterThan(20);
  expect(height).toBeCloseTo(wanted, 0);
});

test('Arabic: an English description keeps its full stop at its end', async ({ page }) => {
  await openApp(page, 'room=search&lang=ar', { width: 1280, height: 1100 });
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.pressSequentially('harbor');
  await input.press('Enter');
  await settled(page);
  const desc = page.locator('.outlet .search-top-desc');
  await expect(desc).toBeVisible();
  // Left to right, the last character (the full stop) sits right of the one before it; read right to left it jumps to the line's left end.
  const [stop, before] = await desc.evaluate((el) => {
    const text = el.firstChild as Text;
    const n = text.length;
    const rect = (i: number) => {
      const range = document.createRange();
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      return range.getBoundingClientRect().left;
    };
    return [rect(n - 1), rect(n - 2)];
  });
  expect(stop).toBeGreaterThan(before);
});

test('Discover: Surprise me keeps the page gutter on both sides when the Discovery Queue hides itself', async ({ page }) => {
  await openApp(page, 'room=explore', { width: 1400, height: 900 });
  // Lower on the page since the rows of titles lead: its section loads once it's scrolled near.
  await page.locator('.outlet [data-section="surprise"]').scrollIntoViewIfNeeded();
  const strip = page.locator('.outlet [data-section="surprise"] > .explore-strip');
  await expect(strip).toBeVisible();
  // The queue hides itself when it can't load (offline, TMDB down): Surprise me kept the pair's layout, flush to the edge.
  await page.locator('.outlet [data-section="queue"] > *').evaluateAll((els) => els.forEach((el) => el.setAttribute('hidden', '')));
  const gaps = await strip.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [Math.round(r.left), Math.round(document.documentElement.clientWidth - r.right)];
  });
  expect(gaps[1], gaps.join(' / ')).toBe(gaps[0]);
});

// A streaming service's page lists its genres on one sideways-scrolling line, cut on a hard line partway through a
// genre in a narrow window. It fades where more are scrolled out of it, as rows do.
test("a streaming service's genres fade where more are out of sight", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto('/tests/ui/app.html?room=home&set.streaming.services=["netflix"]');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const tile = page.locator('.outlet .service-card').first();
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  await page.locator('.outlet .segment', { hasText: 'Movies' }).filter({ visible: true }).click();
  const genres = page.locator('.outlet .genre-row').filter({ visible: true });
  await expect(genres).toHaveClass(/(^|\s)more-after(\s|$)/);
});

// Movies / TV Shows' banner writes a title's name when it has no logo (none made, or the picture didn't
// load). Its two-line limit cut the name flat at the baseline: the tails of g, p, y went, and set tighter still, a
// third line's tops would show. Measured from the font's own glyph bounds, in every Look's display font.
test.describe("the banner's written name keeps its letters whole", () => {
  // The Looks with a display font of their own, and the other pairs (Orbit Arc and Crimson leave the person's own).
  const cases = [...['premiere', 'glass', 'afterglow'].map((look) => [look, `look=${look}`]), ...['inter', 'orbit', 'grotesk', 'montserrat'].map((pair) => [`${pair} fonts`, `look=arc&${fonts(pair)}`])];
  for (const [name, query] of cases) {
    test(name!, async ({ page }) => {
      await openApp(page, `room=series&${query}&odd-titles&no-art`, { width: 1440, height: 900 });
      const title = page.locator('.outlet .featured-title').filter({ visible: true }).first();
      await expect(title).toHaveText('Specials Only');
      const measure = (name: string) =>
        title.evaluate((h, name) => {
          const span = h.querySelector('.title-logo-name')!;
          span.textContent = name;
          const cs = getComputedStyle(h);
          const ctx = document.createElement('canvas').getContext('2d')!;
          ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          const tall = ctx.measureText('Hlk');
          const deep = ctx.measureText('gjpqy');
          const range = document.createRange();
          range.selectNodeContents(span);
          // One box per line (a line can report two at the same height).
          const tops = [...new Set([...range.getClientRects()].map((r) => Math.round(r.top * 10) / 10))];
          const lines = tops.map((top) => {
            const baseline = top + tall.fontBoundingBoxAscent;
            return { top: baseline - tall.actualBoundingBoxAscent, bottom: baseline + deep.actualBoundingBoxDescent };
          });
          return { clip: h.getBoundingClientRect().bottom, lines };
        }, name);
      const one = await measure('Specials Only');
      expect(one.lines.length, 'fits one line').toBe(1);
      expect(one.lines[0]!.bottom, 'the tails of g, p and y show').toBeLessThanOrEqual(one.clip + 0.5);
      const long = await measure('The Longest Night of Gregory Pumpkinhead and Everyone Else Waiting Quietly');
      expect(long.lines.length, 'runs past two lines').toBeGreaterThan(2);
      expect(long.lines[1]!.bottom, "the second line's tails show").toBeLessThanOrEqual(long.clip + 0.5);
      expect(long.lines[2]!.top, 'the third line stays hidden').toBeGreaterThanOrEqual(long.clip);
    });
  }
});

// Discover with no TMDB key (a new install): "Connect TMDB to discover more" was a bare block set 40px out from both
// sides, a gap under the title as if a banner hadn't loaded, between framed cards. It's a card like the others now,
// spaced from the title as the cards are from each other.
test('Discover without TMDB: Connect TMDB is a card, spaced like the cards around it', async ({ page }) => {
  await openApp(page, 'room=explore&fail.tmdb_token_saved=null', { width: 1440, height: 900 });
  const notice = page.locator('.outlet .explore-notice').filter({ visible: true });
  await expect(notice).toContainText('Connect TMDB to discover more');
  const look = await notice.evaluate((el) => {
    const cs = getComputedStyle(el);
    const head = el.closest('.explore')!.querySelector('.explore-head')!.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const slot = el.parentElement!;
    let next = slot.nextElementSibling as HTMLElement | null;
    while (next && !next.querySelector('.explore-strip')) next = next.nextElementSibling as HTMLElement | null;
    const strip = next!.querySelector('.explore-strip')!.getBoundingClientRect();
    return { framed: cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none', above: Math.round(box.top - head.bottom), below: Math.round(strip.top - box.bottom) };
  });
  expect(look.framed, 'a card, as the strips are').toBe(true);
  expect(Math.abs(look.above - look.below), `${look.above}px under the title, ${look.below}px to the next card`).toBeLessThanOrEqual(4);
});

// My Library scrolled: the sticky filter bar was 96% solid with a blur behind it, and the blur didn't always take
// (the text under it stayed sharp), so "Continue Watching" read faintly between the tabs and the filters. Nothing under
// the bar shows through it now: its pixels are the same with the heading there or gone.
for (const theme of ['', 'theme=light']) {
  test(`My Library's sticky bar shows nothing of what's under it ${theme || 'dark'}`, async ({ page }) => {
    await openApp(page, `room=library&${theme}`, { width: 1440, height: 900 });
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
    const bar = page.locator('.outlet .library-bar').filter({ visible: true });
    const heading = page.locator('.outlet .rail-heading').filter({ visible: true, hasText: 'Continue Watching' }).first();
    // Scrolled so the heading is under the bar, between its two rows.
    await page.locator('.outlet').evaluate((el, h) => (el.scrollTop += h), await heading.evaluate((h) => h.getBoundingClientRect().top - 110));
    await page.evaluate(() => window.orbitTest.settled());
    const withText = await bar.screenshot();
    await heading.evaluate((h) => (h.style.visibility = 'hidden'));
    const without = await bar.screenshot();
    expect(withText.equals(without), 'the heading under the bar shows through it').toBe(true);
  });
}

// A themed row mixes films and shows from two TMDB queries. One of them failing (TMDB's TV side down for a moment)
// failed the whole row, though its films had loaded: the row shows what came back.
test("Discover: a themed row keeps its films when its shows don't load", async ({ page }) => {
  await openApp(page, 'room=explore&fail.tmdb_source_page:"media":"tv"=network', { width: 1440, height: 2400 });
  const themed = page.locator('.outlet [data-section="themes-1"] .rail').filter({ visible: true }).first();
  await expect(themed.locator('.card').first()).toBeVisible();
  await expect(themed.locator('.rail-error')).toHaveCount(0);
});

// Themed rows mix films and shows, as a streaming service's do ("Trust Nobody": Homeland beside Zero Dark Thirty).
test('Discover: a themed row holds films and shows alike', async ({ page }) => {
  await openApp(page, 'room=explore', { width: 1440, height: 2400 });
  const themed = page.locator('.outlet [data-section="themes-1"] .rail').filter({ visible: true }).first();
  await expect(themed.locator('.card').first()).toBeVisible();
  const kinds = await themed.locator('.card').evaluateAll((cards) => {
    const data = (window as unknown as { orbitTest: { data: { byName(name: string): { type: string } | undefined } } }).orbitTest.data;
    return [...new Set(cards.map((card) => data.byName(card.getAttribute('title') ?? '')?.type))];
  });
  expect(kinds.sort()).toEqual(['movie', 'series']);
});

// "Everyone's talking about this": today's trending films and shows as a spotlight row, without what the person has
// already started (that's Continue Watching's).
test("Discover: Everyone's talking about this is a spotlight row of what you haven't started", async ({ page }) => {
  await openApp(page, 'room=explore', { width: 1440, height: 2400 });
  const slot = page.locator('.outlet [data-section="talked-about"]');
  await slot.scrollIntoViewIfNeeded();
  const cards = slot.locator('.spotlight-card');
  await expect(cards.first()).toBeVisible();
  const started = await cards.evaluateAll((all) => all.map((card) => card.getAttribute('title')));
  const watched = await page.evaluate(async (names) => {
    const { lastWatchedAt } = await import('/src/library/watch.ts' as string);
    const data = (window as unknown as { orbitTest: { data: { byName(n: string): { id: string } | undefined } } }).orbitTest.data;
    return names.filter((n) => n && (lastWatchedAt as (id: string) => number)(data.byName(n)?.id ?? '') > 0);
  }, started);
  expect(watched, 'no title already started').toEqual([]);
});
