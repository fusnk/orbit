/**
 * Search in the whole app (app-fixture.ts): its behaviour while typing, and its unhappy paths
 * (queries that find nothing, addons that fail, and odd queries).
 */
import { expect, test, type Page } from '@playwright/test';

async function openSearch(page: Page, query: string, size = { width: 1280, height: 800 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?room=search${query ? `&${query}` : ''}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** Types `text` into Search's field (focus doesn't start editing; Enter does) and searches for it. */
async function search(page: Page, text: string): Promise<void> {
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.fill(text);
  await input.press('Enter');
  await page.evaluate(() => window.orbitTest.settled());
}

test('a search for one long unbroken word wraps inside the No results box', async ({ page }) => {
  await openSearch(page, '', { width: 900, height: 800 });
  await search(page, 'supercalifragilistic'.repeat(15));
  const box = page.locator('.outlet .search-body .grid-message');
  await expect(box.locator('.home-message-title')).toContainText('No results');
  const [boxRight, titleRight, scrollWidth] = await box.evaluate((el) => [el.getBoundingClientRect().right, el.querySelector('.home-message-title')!.getBoundingClientRect().right, document.querySelector('.outlet')!.scrollWidth]);
  expect(titleRight).toBeLessThanOrEqual(boxRight);
  expect(scrollWidth).toBeLessThanOrEqual(900);
});

test('a TMDB people search that never answers doesn’t hold back the addons’ results', async ({ page }) => {
  await openSearch(page, 'fail.tmdb_search_people=hang');
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.fill('harbor');
  await input.press('Enter');
  await expect(page.locator('.outlet .search-top')).toContainText('The Last Harbor', { timeout: 15_000 });
});

test('an addon that answers with something unreadable is said to have failed, not to have stayed silent', async ({ page }) => {
  await openSearch(page, 'fail.addon_request:search=junk');
  await search(page, 'harbor');
  const box = page.locator('.outlet .search-body .grid-message');
  await expect(box.locator('.home-message-title')).toHaveText('Search didn’t work');
  await expect(box.locator('.search-failures')).toHaveText('Cinemeta couldn’t search. The answer came back in a form Orbit couldn’t read.');
  await expect(box.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('offline, a search says so once, without asking to connect TMDB (the saved token is still there)', async ({ page }) => {
  await openSearch(page, 'offline');
  await search(page, 'best horror movies');
  const body = page.locator('.outlet .search-body');
  await expect(body.locator('.grid-message .home-message-title')).toHaveText('You’re offline');
  await expect(body.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(body.getByText('Connect TMDB')).toHaveCount(0);
});

test('offline, an IMDb id isn’t reported as a title that doesn’t exist', async ({ page }) => {
  await openSearch(page, 'offline');
  await search(page, 'tt9100001');
  const box = page.locator('.outlet .search-body .grid-message');
  await expect(box.locator('.home-message-title')).toHaveText('You’re offline');
  await expect(box.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('a search read as filters that TMDB can’t answer says search didn’t work, not to check the spelling', async ({ page }) => {
  await openSearch(page, 'fail.tmdb_source_page=error:err.tmdb.unreachable');
  await search(page, 'best horror movies');
  const box = page.locator('.outlet .search-body .grid-message');
  await expect(box.locator('.home-message-title')).toHaveText('Search didn’t work');
  await expect(box.locator('p')).toHaveText('Couldn’t reach TMDB. Check your connection, then try again.');
  await expect(box.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('with no addon that can search, Search says so and offers the addons, not "No results"', async ({ page }) => {
  await openSearch(page, 'addons-off=cinemeta');
  await search(page, 'harbor');
  const box = page.locator('.outlet .search-body .grid-message');
  await expect(box.locator('.home-message-title')).toHaveText('None of your addons can search');
  await expect(box.getByRole('button', { name: 'Manage addons' })).toBeVisible();
});

test('long recent searches stay on one line inside the page, each with its remove button', async ({ page }) => {
  await openSearch(page, '', { width: 900, height: 800 });
  await search(page, 'supercalifragilistic'.repeat(12));
  await search(page, 'harbor '.repeat(40));
  const input = page.locator('.outlet .search-box input');
  await input.fill('');
  await input.press('Space');
  await input.press('Backspace');
  const chips = page.locator('.outlet .search-recent-slot .recent-chip');
  await expect(chips).toHaveCount(2);
  for (const chip of await chips.all()) {
    const box = (await chip.boundingBox())!;
    expect(box.height).toBeLessThanOrEqual(40);
    expect(box.x + box.width).toBeLessThanOrEqual(900);
    await expect(chip.locator('.recent-remove')).toBeInViewport();
  }
});

const settled = (page: Page) => page.evaluate(() => window.orbitTest.settled());

test('a space typed after the words keeps the results instead of searching again', async ({ page }) => {
  await openSearch(page, '', { width: 1280, height: 1100 });
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.pressSequentially('harbor');
  await settled(page);
  await expect(page.locator('.outlet .search-top')).toBeVisible();
  // Watch for the loading skeleton: the results must not blink away while the next word is typed.
  await page.evaluate(() => {
    const seen = { skeleton: false };
    (window as unknown as { seen: typeof seen }).seen = seen;
    new MutationObserver(() => {
      if (document.querySelector('.outlet .search-top-skeleton')) seen.skeleton = true;
    }).observe(document.body, { subtree: true, childList: true });
  });
  await input.press(' ');
  await page.waitForTimeout(800);
  await settled(page);
  expect(await page.evaluate(() => (window as unknown as { seen: { skeleton: boolean } }).seen.skeleton)).toBe(false);
  await expect(page.locator('.outlet .search-top')).toBeVisible();
});

// A light theme and a title with no art: the banner showed the page's white panel
// through the shade's clear side, a smear from dark to white under white text.
test('the top result without art is a dark banner on a light theme', async ({ page }) => {
  await openSearch(page, 'theme=light&no-art');
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.fill('harbor');
  await input.press('Enter');
  const top = page.locator('.outlet .search-top');
  await expect(top).toContainText('The Last Harbor', { timeout: 15_000 });
  // Once it's done waiting for a picture (it shows the loading placeholder's tint meanwhile, review-fixes.spec.ts)
  // and its colour has eased to the banner's.
  await expect(top).not.toHaveClass(/art-waiting/, { timeout: 3000 });
  await page.waitForTimeout(600);
  const light = await top.evaluate((el) => {
    const [r, g, b] = getComputedStyle(el).backgroundColor.match(/\d+/g)!.map(Number);
    return (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255;
  });
  expect(light, 'the banner behind white text is dark').toBeLessThan(0.2);
});

// "See all" on a row of three results opened the Movies tab on the same three: a row that fits has no "See all".
test('under All, a row of a few results has no See all; a long one keeps it', async ({ page }) => {
  await openSearch(page, '');
  const rows = [];
  for (const query of ['the', 'black']) {
    await search(page, query);
    rows.push(
      ...(await page.locator('.outlet .search-body .rail').evaluateAll((all) =>
        all.map((row) => ({ cards: row.querySelectorAll('.rail-track > :not(.see-all-tile)').length, seeAll: row.querySelectorAll('.see-all, .see-all-tile').length > 0 })),
      )),
    );
  }
  expect(rows.some((row) => row.cards <= 5)).toBe(true);
  expect(rows.some((row) => row.cards > 5)).toBe(true);
  for (const row of rows) expect(row, `a row of ${row.cards}`).toEqual({ cards: row.cards, seeAll: row.cards > 5 });
});

// Played from the top result, a film still said "Play" (or its old time) back on Search: the label is drawn again there.
test('back from playing the top result, its Play says where the film now resumes', async ({ page }) => {
  await openSearch(page, '');
  await search(page, 'harbor');
  const play = page.locator('.outlet .search-top .hero-actions .primary');
  await expect(play).toHaveText('Continue at 23:02');
  await play.click();
  await page.waitForFunction(() => window.orbitTest.calls.some(([c]) => c === 'player_open'));
  await page.evaluate(() => window.orbitTest.start());
  await page.evaluate(() => window.orbitTest.status({ timePos: 1800, paused: true }));
  await page.waitForFunction(() => window.orbitTest.calls.some(([c, a]) => c === 'watch_put_progress' && JSON.stringify(a).includes('1800')));
  // Back's button, or Close where the player has it in Back's place (Stage).
  await page.locator('.player :is(button[aria-label^="Back"], .cinema-close)').filter({ visible: true }).first().click();
  await expect(play).toHaveText('Continue at 30:00');
});

// A search for someone by name started on the Movies tab loaded only their films, and switching tabs doesn't search
// again, so TV Shows (and All) never had their shows. Their films and shows load together, whichever tab is open.
test("a person searched on the Movies tab still has their shows on TV Shows", async ({ page }) => {
  await openSearch(page, '');
  const name = await page.evaluate(() => window.orbitTest.data.shows[0]!.cast[0]!);
  await page.locator('.outlet .segment').filter({ visible: true, hasText: /^Movies$/ }).first().click();
  await search(page, name);
  // Their shows come from their TMDB page (discover finds only films): asked for even on the Movies tab.
  expect(await page.evaluate(() => window.orbitTest.calls.some(([cmd]) => cmd === 'tmdb_person')), 'their shows were looked up').toBe(true);
  // And shown on TV Shows, without searching again.
  await page.locator('.outlet .segment').filter({ visible: true, hasText: /^TV Shows$/ }).first().click();
  await expect(page.locator('.outlet .search-suggestions .card').filter({ visible: true }).first()).toBeVisible();
});

// Removing a filter from a smart search ("80s comedies") searches again, which can take TMDB a few seconds. Focus
// moved meanwhile (up to the tabs, the menu) was pulled back to a chip when the results arrived.
test('a chip removed while focus moves on: the results arriving leave focus where it went', async ({ page }) => {
  await openSearch(page, 'fail.tmdb_*=slow:1500');
  await search(page, '80s comedies');
  const remove = page.locator('.outlet .smart-chip .recent-remove').filter({ visible: true }).first();
  await expect(remove).toBeVisible();
  await remove.focus();
  await page.keyboard.press('Enter');
  // On to the menu before the slow search answers.
  const home = page.locator('.titlebar [data-room="home"]');
  await home.focus();
  await page.evaluate(() => window.orbitTest.settled(8000));
  await expect(home).toBeFocused();
});

// "Searching 1 addon" stayed up before a search and long after its results came, as if still searching.
test('"Searching N addons" shows only while a search is out', async ({ page }) => {
  await openSearch(page, '');
  const note = page.locator('.outlet .search-note');
  await expect(note).toBeHidden();
  await search(page, 'harbor');
  await expect(page.locator('.outlet .search-top')).toContainText('The Last Harbor');
  await expect(note).toBeHidden();
});

// The best match drew as a black slab for a moment on every search, before its picture came.
test('the best match waits unseen for its picture rather than showing a black slab', async ({ page }) => {
  await openSearch(page, '');
  await page.evaluate(() => {
    const w = window as unknown as { topAtInsert?: { waiting: boolean; background: string } };
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes) {
          const top = node instanceof Element ? (node.matches('.search-top') ? node : node.querySelector('.search-top')) : null;
          if (top && !w.topAtInsert) w.topAtInsert = { waiting: top.classList.contains('art-waiting'), background: getComputedStyle(top).backgroundColor };
        }
    }).observe(document.body, { childList: true, subtree: true });
  });
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  // A title whose backdrop Home doesn't draw (Arc's Home has The Last Harbor's, so that one is to hand).
  await input.fill('calder');
  await input.press('Enter');
  const top = page.locator('.outlet .search-top');
  await expect(top).toBeAttached({ timeout: 10_000 });
  const atInsert = await page.evaluate(() => (window as unknown as { topAtInsert?: { waiting: boolean; background: string } }).topAtInsert);
  expect(atInsert?.waiting, 'waits for its picture').toBe(true);
  // The loading placeholder's tint meanwhile (review-fixes.spec.ts), not the card's near-black.
  expect(atInsert?.background, 'no black behind it').not.toBe('rgb(11, 10, 9)');
  await expect(top).not.toHaveClass(/art-waiting/, { timeout: 3000 });
  await expect(top.locator('.search-top-text')).toHaveCSS('opacity', '1');
});

// Back on Search with the last query still in its box, typing tacked the new search onto the old one.
test('coming back to Search, typing replaces the last search instead of adding to it', async ({ page }) => {
  await openSearch(page, '');
  await search(page, 'harbor');
  await page.evaluate(() => window.orbitTest.go('home'));
  await page.evaluate(() => window.orbitTest.go('search'));
  await page.keyboard.type('county');
  await expect(page.locator('.outlet .search-box input')).toHaveValue('county');
});
