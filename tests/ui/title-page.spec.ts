/**
 * The title page (app-fixture.ts), in every Look: its sections' layout invariants.
 */
import { expect, test, type Page } from '@playwright/test';
import { lookQuery } from './setups';

/** src/theme/looks.ts LOOK_IDS (importing it here would bring the app's CSS into Node). */
const LOOK_IDS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

async function openTitle(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** Each scroll arrow that can be pressed, and whether its row has more that way. */
const arrows = (page: Page) =>
  page.locator('.outlet').evaluate((outlet) =>
    [...outlet.querySelectorAll<HTMLElement>('.rail-arrows .rail-scroll')]
      .filter((button) => button.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && getComputedStyle(button).pointerEvents !== 'none')
      .map((button) => {
        const section = button.closest<HTMLElement>('.rail') ?? button.closest('.cast-header')!.parentElement!;
        const row = section.querySelector<HTMLElement>(':scope > .scroll-fade, :scope > .rail-track')!;
        const back = button === button.parentElement!.firstElementChild;
        return { section: section.className, back, more: row.classList.contains(back ? 'more-before' : 'more-after') };
      }),
  );

for (const look of LOOK_IDS) {
  for (const name of ['The Last Harbor', 'Blackwater County']) {
    // A row that fits has no arrows, and an arrow is live only where there's more that way, as on Home's rows.
    test(`${look}: ${name}'s scroll arrows only where its row scrolls`, async ({ page }) => {
      await openTitle(page, `look=${look}&title=${encodeURIComponent(name)}`);
      // Over each section, as the mouse would be (Home's rows show theirs on hover).
      for (const section of await page.locator('.outlet > .view-shown :is(.detail-cast, .detail-media, .rail)').filter({ visible: true }).all()) {
        await section.hover();
        for (const arrow of await arrows(page)) expect(arrow, `an arrow in ${arrow.section}`).toMatchObject({ more: true });
      }
    });
  }
}

// The classic banner's credits (Director, Starring) keep their own width, under the buttons when the banner is narrow,
// never squeezed into what the text column leaves (a word a line) by a narrow window, a side menu or a larger scale.
for (const look of ['arc', 'glass', 'bottom-pill', 'largest']) {
  for (const [width, height] of [[900, 700], [1280, 720], [1920, 1080]] as const) {
    test(`${look} at ${width}×${height}: the banner's credits keep their width`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await openTitle(page, `${lookQuery(look)}&title=${encodeURIComponent('The Last Harbor')}`);
      const { credits, room } = await page.locator('.detail:not(.showcase) .detail-content').evaluate((content) => {
        const style = getComputedStyle(content);
        const inner = content.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return { credits: Math.round(content.querySelector('.detail-credits')!.getBoundingClientRect().width), room: Math.round(Math.min(inner, 300)) };
      });
      expect(credits).toBe(room);
    });
  }
}

test("a cast that runs past the window keeps its forward arrow", async ({ page }) => {
  // The side menu and the largest type leave the cast, beside Details, less room than its six faces.
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTitle(page, `${lookQuery('largest')}&title=${encodeURIComponent('The Last Harbor')}`);
  await page.locator('.detail-cast').hover();
  const live = await arrows(page);
  expect(live.filter((a) => a.section.includes('detail-cast'))).toEqual([{ section: 'detail-cast', back: false, more: true }]);
});

// A name with no break in it (addons that list file names send these) wraps inside the banner instead of running past it.
for (const layout of ['classic', 'showcase']) {
  test(`${layout}: a name with no break in it stays in the banner`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 });
    await openTitle(page, `odd-titles&set.appearance=${encodeURIComponent(JSON.stringify({ detailLayout: layout }))}&title=tt9300003`);
    const title = page.locator('.outlet .detail-title').filter({ visible: true });
    const { overflow, right, banner } = await title.evaluate((el) => ({
      overflow: el.scrollWidth - el.clientWidth,
      right: el.getBoundingClientRect().right,
      banner: el.closest('.detail-content')!.getBoundingClientRect().right,
    }));
    expect(overflow).toBe(0);
    expect(right).toBeLessThanOrEqual(banner);
  });
}

// TMDB's network and studio logos above the name (who airs or made it) show in both layouts.
for (const layout of ['classic', 'showcase']) {
  test(`${layout}: the network and studio logos show above the name`, async ({ page }) => {
    await openTitle(page, `set.appearance=${encodeURIComponent(JSON.stringify({ detailLayout: layout }))}&title=${encodeURIComponent('Blackwater County')}`);
    const logo = page.locator('.outlet .title-logos img').filter({ visible: true }).first();
    await expect(logo).toBeVisible();
    expect(await logo.evaluate((img: HTMLImageElement) => img.naturalWidth > 0 && img.getBoundingClientRect().height > 0)).toBe(true);
  });
}

// Details that fail to load (an addon that took too long here) keep the catalog's preview on the page, with a note and Try again.
for (const layout of ['classic', 'showcase']) {
  test(`${layout}: details that don't load keep the preview, with a note and Try again`, async ({ page }) => {
    await openTitle(page, `fail.addon_request:/meta/=timeout&set.appearance=${encodeURIComponent(JSON.stringify({ detailLayout: layout }))}&title=${encodeURIComponent('The Last Harbor')}`);
    const note = page.locator('.outlet .detail-failure').filter({ visible: true });
    await expect(note).toContainText('Couldn’t load all the details');
    await expect(note.getByRole('button', { name: 'Try again' })).toBeVisible();
    // The banner is still the title's, and a film can still be played.
    await expect(page.locator('.outlet .detail-hero').filter({ visible: true }).getByRole('heading', { name: 'The Last Harbor', level: 1 })).toBeVisible();
    await expect(page.locator('.outlet .detail-hero [data-focus-id="play"]').filter({ visible: true })).toBeEnabled();
  });
}

// Each redraw of the episode list (a season picked, ratings or air times arriving) drew the tabs anew,
// scrolled back to season 1: the season just picked went off the row.
test("a long-running show's season row keeps the picked season in view", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`/tests/ui/app.html?odd-titles&title=tt9300014`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const row = page.locator('.episodes .season-numbers').filter({ visible: true });
  const tab = row.locator('[data-focus-id="season-24"]');
  await tab.scrollIntoViewIfNeeded();
  await tab.click();
  await expect(row.locator('[data-focus-id="season-24"]')).toHaveAttribute('aria-pressed', 'true');
  const [box, picked] = await Promise.all([row.boundingBox(), row.locator('[data-focus-id="season-24"]').boundingBox()]);
  expect(picked!.x).toBeGreaterThanOrEqual(box!.x - 1);
  expect(picked!.x + picked!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
});

// The TMDB addon names its titles by TMDB id ("tmdb:61889"): TMDB's cast, ratings and More like this are looked up under its IMDb id.
test('a show its addon names by TMDB id gets its cast, TMDB rating and More like this', async ({ page }) => {
  await openTitle(page, `tmdb-ids&title=${encodeURIComponent('Crystal Lake')}`);
  const detail = page.locator('.outlet .detail').filter({ visible: true });
  await expect(detail.locator('.cast-member .has-photo').first()).toBeVisible();
  await expect(detail.locator('.rating-badge.tmdb')).toBeVisible();
  await expect(detail.locator('.rail', { hasText: 'More like this' }).locator('.card').first()).toBeVisible();
});

// Its ⋯ menu links to its IMDb page too, by the IMDb id TMDB gave for it.
test('a show its addon names by TMDB id links to its IMDb page', async ({ page }) => {
  await openTitle(page, `tmdb-ids&title=${encodeURIComponent('Crystal Lake')}`);
  const detail = page.locator('.outlet .detail').filter({ visible: true });
  await expect(detail.locator('.rating-badge.tmdb')).toBeVisible();
  await detail.locator('[data-focus-id="more"]').first().click();
  // The sites are under one "Open on…" (title-menu.spec.ts).
  await page.getByRole('menuitem', { name: 'Open on…' }).click();
  await expect(page.getByRole('menuitem', { name: 'IMDb' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'TMDB' })).toBeVisible();
});

// Beside "2 of 4 watched": how long the rest of the season would take from now (half of episode 3, then episode 4, at 52 min).
test("a season's header says how long the rest of it takes, and when it would end", async ({ page }) => {
  await openTitle(page, `title=${encodeURIComponent('Blackwater County')}`);
  await expect(page.locator('.outlet .episodes-header .rail-source').filter({ visible: true })).toHaveText(/^2 of 4 watched · 1 h 22 min left · Ends at \d{1,2}:\d{2}\s?[AP]M$/);
});

// The Favourites tab's heart sits a little apart from its word, centred on it (it touched the F and rode 3 px high).
test("the episodes' Favourites tab keeps its heart apart from its word, and level with it", async ({ page }) => {
  await openTitle(page, `title=${encodeURIComponent('Blackwater County')}`);
  const tab = page.locator('.outlet [data-focus-id="favourites-tab"]').filter({ visible: true });
  const { gap, offset } = await tab.evaluate((el) => {
    const heart = el.querySelector('svg')!.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(el.lastChild!);
    const word = range.getBoundingClientRect();
    return { gap: word.left - heart.right, offset: Math.abs(word.top + word.height / 2 - (heart.top + heart.height / 2)) };
  });
  expect(gap).toBeGreaterThanOrEqual(4);
  expect(offset).toBeLessThanOrEqual(1);
});

// A season's ratings strip: a bar an aired episode, the season's best in the accent, a click going to its row.
test("the ratings strip marks the season's best episode and goes to it", async ({ page }) => {
  await openTitle(page, `title=${encodeURIComponent('Blackwater County')}`);
  const strip = page.locator('.outlet .rating-strip').filter({ visible: true });
  await expect(strip.locator('.rating-strip-best')).toHaveText('Best: E2 · 9.0');
  // Season 4: four aired episodes with ratings, two still to come (hairlines).
  await expect(strip.locator('.rating-bar:not(.empty)')).toHaveCount(4);
  await expect(strip.locator('.rating-bar.empty')).toHaveCount(2);
  const best = strip.locator('.rating-bar.best');
  await expect(best).toHaveCount(1);
  await best.click();
  await expect(page.locator('.outlet [data-focus-id="ep-4-2"]')).toBeFocused();
});

test('the ratings strip stays away while spoiler settings hide ratings', async ({ page }) => {
  await openTitle(page, `set.library.spoilers.main=${encodeURIComponent(JSON.stringify({ ratings: true }))}&title=${encodeURIComponent('Blackwater County')}`);
  await expect(page.locator('.outlet .episodes-header').filter({ visible: true })).toBeVisible();
  await expect(page.locator('.outlet .rating-strip')).toHaveCount(0);
});

// A season tab says how much of it is watched: a check when all of it is, a ring partly filled until then.
test('season tabs show how much of each season is watched', async ({ page }) => {
  await openTitle(page, `title=${encodeURIComponent('Blackwater County')}`);
  const tab = (n: number) => page.locator(`.outlet [data-focus-id="season-${n}"]`).filter({ visible: true });
  for (const n of [1, 2, 3]) await expect(tab(n).locator('.season-done')).toHaveCount(1);
  // Season 4: two of its four aired episodes.
  await expect(tab(4)).toHaveClass(/season-watched/);
  expect(await tab(4).evaluate((el) => el.style.getPropertyValue('--watched'))).toBe('0.5');
  await expect(tab(4)).toHaveAttribute('title', '2 of 4 watched');
});

// The last episode of a season a later one follows is tagged; the running season's isn't (more may come).
test("a season's last episode is tagged as its finale", async ({ page }) => {
  await openTitle(page, `title=${encodeURIComponent('Blackwater County')}`);
  await expect(page.locator('.outlet .finale-tag').filter({ visible: true })).toHaveCount(0);
  await page.locator('.outlet [data-focus-id="season-3"]').filter({ visible: true }).click();
  const tags = page.locator('.outlet .finale-tag').filter({ visible: true });
  await expect(tags).toHaveText(['Season finale']);
  await expect(page.locator('.outlet .episode-item').filter({ visible: true }).last().locator('.finale-tag')).toHaveCount(1);
});

// The episode before a long break in a season's air dates is its midseason finale. A show Home doesn't load at
// start (Blackwater County is in Continue Watching, so its episodes were already read and the dates moved here
// never reached its page).
test("the episode before a long break is tagged as the midseason finale", async ({
  page,
}) => {
  await openTitle(page, "room=home");
  // Season 3's first three episodes aired ten weeks earlier than they did.
  await page.evaluate(() => {
    const show = window.orbitTest.data.byName("Village Vets")!;
    for (const v of show.videos!)
      if (v.season === 3 && v.episode <= 3)
        v.released = new Date(
          Date.parse(v.released!) - 70 * 86_400_000,
        ).toISOString();
  });
  await page.evaluate(() => window.orbitTest.openTitle("Village Vets"));
  await page
    .locator('.outlet [data-focus-id="season-3"]')
    .filter({ visible: true })
    .click();
  const rows = page.locator(".outlet .episode-item").filter({ visible: true });
  await expect(rows.nth(2).locator(".finale-tag")).toHaveText(
    "Midseason finale",
  );
  await expect(
    page.locator(".outlet .finale-tag").filter({ visible: true }),
  ).toHaveText(["Midseason finale", "Season finale"]);
});

// A show started with seasons still to go says how much of it is left; in its last season the Episodes heading says that.
test("a started show's hero says how much of it is left", async ({ page }) => {
  await openTitle(page, `title=${encodeURIComponent('Kitchen Confidential')}`);
  await expect(page.locator('.outlet .show-progress').filter({ visible: true })).toHaveText('21 episodes · 9 h 26 min left');
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  await expect(page.locator('.outlet .detail-main').filter({ visible: true })).toContainText('Continue S4 · E3');
  await expect(page.locator('.outlet .show-progress').filter({ visible: true })).toHaveCount(0);
});

test("a started show's progress shows in the Showcase layout too", async ({ page }) => {
  await openTitle(page, `look=crimson&set.appearance=${encodeURIComponent('{"detailLayout":"showcase"}')}&title=${encodeURIComponent('Kitchen Confidential')}`);
  await expect(page.locator('.outlet .sc-desc + .show-progress').filter({ visible: true })).toHaveText('21 episodes · 9 h 26 min left');
});

// The Showcase season menu says how much of each season is watched, as the Classic tabs show it.
test("the Showcase season menu says how much of each season is watched", async ({ page }) => {
  await openTitle(page, `look=crimson&title=${encodeURIComponent('Blackwater County')}`);
  await page.locator('.outlet .sc-season').filter({ visible: true }).click();
  const items = page.getByRole('menuitemradio');
  await expect(items.filter({ hasText: 'Season 1' })).toHaveText(/Season 1 · 6 episodes · Watched/);
  await expect(items.filter({ hasText: 'Season 4' })).toHaveText(/Season 4 · 6 episodes · 2 of 4 watched/);
  // The button itself keeps to the season.
  await expect(page.locator('.outlet .sc-season-text').filter({ visible: true })).toHaveText('Season 4 · 6 episodes');
});

// An episode part way through says how long is left of it, as the hero does for the one up next.
test('an episode part way through says how many minutes are left', async ({ page }) => {
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const row = page.locator('.outlet .episode-row[data-focus-id="ep-4-3"]').filter({ visible: true });
  await expect(row.locator('.episode-status')).toHaveText(/^\d+ min left$/);
  await expect(page.locator('.outlet .episode-row .episode-status').filter({ visible: true }).filter({ hasText: 'In progress' })).toHaveCount(0);
});

// When the episode Play starts is a finale, the Showcase Play button says so under its label.
test('the Showcase Play button says when the episode up next is a finale', async ({ page }) => {
  await openTitle(page, `look=crimson&set.appearance=${encodeURIComponent('{"detailLayout":"showcase"}')}&title=${encodeURIComponent('Kitchen Confidential')}`);
  const sub = page.locator('.outlet .sc-play-sub').filter({ visible: true });
  await expect(sub).not.toContainText('finale');
  // Episodes 4 to 7 watched: the season's last is up next.
  for (const n of [4, 5, 6, 7]) await page.locator(`.outlet [data-focus-id="check-1-${n}"]`).filter({ visible: true }).click();
  await expect(page.locator('.outlet .sc-play-label').filter({ visible: true })).toContainText('S1 · E8');
  await expect(sub).toHaveText('Up next · Season finale');
});

// Details runs down the side of the cast, Media and the reviews: on a narrow page (the smallest window, 960px, with
// the side menu beside it) that left them a strip about 150px wide. It drops under the cast there instead.
for (const look of ['largest']) {
  test(`${look}, 960px window: the cast and Details each get the page's width`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 700 });
    await openTitle(page, `${lookQuery(look)}&title=The Last Harbor`);
    const box = await page.locator('.outlet').filter({ visible: true }).first().evaluate((outlet) => {
      const r = (s: string) => outlet.querySelector(s)!.getBoundingClientRect();
      const cast = r('.detail-lower > :first-child');
      const facts = r('.detail-facts');
      const reviews = r('.detail-reviews');
      return { cast: Math.round(cast.width), reviews: Math.round(reviews.width), under: facts.top >= cast.bottom - 1 };
    });
    expect(box.cast, 'the cast row is wide enough for several faces').toBeGreaterThan(400);
    expect(box.reviews, 'the reviews too').toBeGreaterThan(400);
    expect(box.under, 'Details under the cast').toBe(true);
  });
}

test('1600px window: Details still runs down the side of the cast', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openTitle(page, `${lookQuery('largest')}&title=The Last Harbor`);
  const beside = await page.locator('.outlet').filter({ visible: true }).first().evaluate((outlet) => {
    const cast = outlet.querySelector('.detail-lower > :first-child')!.getBoundingClientRect();
    const facts = outlet.querySelector('.detail-facts')!.getBoundingClientRect();
    return facts.left >= cast.right && facts.top < cast.bottom;
  });
  expect(beside).toBe(true);
});

// The Showcase title page (Crimson pinned to it, its own is Panel; Afterglow) on a light theme: its art fades into the light page and the hero's
// text is white. The near-black shade under the text sat in the art's layer, whose bottom fades out, so the rating
// row and the credits were white on near-white; and the title bar's wordmark and bell stayed near-black on the art.
for (const look of ['crimson', 'afterglow']) {
  test(`${look}, light theme: the Showcase hero's text and title bar read on its art`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await openTitle(page, `look=${look}&theme=light&set.appearance=${encodeURIComponent('{"detailLayout":"showcase"}')}&title=${encodeURIComponent('The Last Harbor')}`);
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
    await page.evaluate(() => window.orbitTest.settled());
    // The brightest pixel in a strip just left of each piece of text: the backdrop it's read on.
    const backdrop = async (selector: string) => {
      const box = (await page.locator(selector).filter({ visible: true }).first().boundingBox())!;
      const shot = await page.screenshot({ clip: { x: Math.max(0, box.x - 14), y: box.y + box.height / 2, width: 10, height: 1 } });
      return page.evaluate(async (b64) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = 1;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, img.width, 1).data;
        let max = 0;
        for (let i = 0; i < d.length; i += 4) max = Math.max(max, (d[i]! + d[i + 1]! + d[i + 2]!) / 3);
        return max;
      }, shot.toString('base64'));
    };
    // White text needs a backdrop well under mid-grey.
    expect(await backdrop('.detail.showcase .my-rating-label'), 'behind the rating row').toBeLessThan(110);
    // Afterglow's cinematic menu has a light wash of its own; Crimson's bar sits on the art.
    if (look !== 'crimson') return;
    const colours = await page.evaluate(() =>
      ['.titlebar [data-bar="home"]', '.titlebar [data-bar="alerts"]'].map((s) => getComputedStyle(document.querySelector(s)!).color),
    );
    for (const colour of colours) expect(colour, 'light on the art').toBe('rgb(244, 242, 239)');
  });
}

// The season row scrolls sideways in a narrow window and was cut on a hard line partway through a number: it fades
// where more seasons are scrolled out of it, as rows do.
test("a long-running show's season row fades where more seasons are out of sight", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`/tests/ui/app.html?odd-titles&title=tt9300014`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const row = page.locator('.episodes .season-numbers').filter({ visible: true });
  await expect(row).toHaveClass(/(^|\s)more-after(\s|$)/);
  await row.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(row).toHaveClass(/(^|\s)more-before(\s|$)/);
});

// The hero stacked four rows before the description: the facts, the streaming logos, outlined quality boxes and genre
// chips, pushing Play down. The facts take one line and the rest a quieter second line; in Arabic the dot between two
// genres sits between them, not inside the first (an English name runs the other way inside its link).
for (const lang of ['en', 'ar']) {
  test(`the hero's facts and tags are two lines above the description (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`/tests/ui/app.html?room=home&title=The%20Last%20Harbor&lang=${lang}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    await page.evaluate(() => window.orbitTest.settled());
    const layout = await page.locator('.outlet .detail-main').filter({ visible: true }).first().evaluate((main) => {
      const desc = main.querySelector('.detail-desc')!.getBoundingClientRect();
      const meta = main.querySelector('.hero-meta')!.getBoundingClientRect();
      const tags = main.querySelector('.hero-tags')!.getBoundingClientRect();
      const links = [...main.querySelectorAll('.genre-link')].map((el) => el.getBoundingClientRect());
      const dot = main.querySelector('.genre-sep');
      if (links.length < 2 || !dot) return { lines: -1, tagsOneLine: false, between: false, genres: links.length };
      const [a, b] = links as [DOMRect, DOMRect];
      const sep = dot.getBoundingClientRect();
      const between = sep.left >= Math.min(a.right, b.right) - 1 && sep.right <= Math.max(a.left, b.left) + 1;
      return { genres: links.length, lines: [...main.children].filter((el) => { const r = el.getBoundingClientRect(); return r.height > 0 && r.bottom <= desc.top + 1 && r.top >= meta.top - 1; }).length, tagsOneLine: tags.height < 40, between };
    });
    expect(layout.genres, 'the sample film has two genres').toBeGreaterThanOrEqual(2);
    expect(layout.lines, 'facts and tags, then the description').toBe(2);
    expect(layout.tagsOneLine, 'genres, services and quality share one line').toBe(true);
    expect(layout.between, 'the dot sits between the two genres').toBe(true);
  });
}

// A long name and no logo (TMDB not connected, or the title has none): set at full size it ran to eight lines and
// pushed Play out of the window. A long name is set smaller, so the buttons stay on the first screen.
for (const look of ['arc', 'crimson', 'glass']) {
  test(`${look}: a very long name without a logo still leaves Play on the first screen`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/tests/ui/app.html?odd-titles&room=home&title=tt9300002&look=${look}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    const play = page.locator('.outlet [data-focus-id="play"]').filter({ visible: true }).first();
    const box = (await play.boundingBox())!;
    expect(box.y + box.height, 'Play ends inside the window').toBeLessThanOrEqual(800);
  });
}
