/**
 * Settings laid out in Chromium (app-fixture.ts): every category's page stays inside
 * the window at Orbit's smallest window size (tauri.conf.json: 960×600), whatever
 * takes room beside it (a sidebar nav) and however long its words (German).
 */
import { expect, test, type Page } from '@playwright/test';
import { lookQuery } from './setups';

const CATEGORIES = ['general', 'appearance', 'home-library', 'playback', 'player', 'subtitles', 'picture-sound', 'addons', 'accounts', 'downloads', 'shortcuts'];

async function openSettings(page: Page, query: string, [width, height] = [960, 600]): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/tests/ui/app.html?room=settings&lang=de&set.settings.show-all=true&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

/** What on the shown category's page reaches past the window's sides (or, with `pane`, the page's own). */
const pastWindow = (page: Page, pane = false) =>
  page.locator('.settings-pane').evaluate((root, pane) => {
    // Against the page, a row's value button may reach a little past it on purpose (its hover wash, settings.css).
    const edge = pane ? root.getBoundingClientRect() : { left: 0, right: innerWidth };
    const slack = pane ? 12 : 0.5;
    return [...root.querySelectorAll<HTMLElement>('*')]
      .filter((el) => {
        const box = el.getBoundingClientRect();
        const past = (b: DOMRect) => b.right > edge.right + slack || b.left < edge.left - slack;
        // Cut off by a box that clips it and is itself inside (a Look's mini row runs on past its card on purpose).
        for (let up = el.parentElement; up && up !== root; up = up.parentElement) {
          if (getComputedStyle(up).overflowX !== 'visible' && !past(up.getBoundingClientRect())) return false;
        }
        return box.width > 0 && el.checkVisibility({ visibilityProperty: true }) && past(box);
      })
      .map((el) => `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}"`);
  }, pane);

for (const [name, query] of [
  ['the top nav', ''],
  ['a sidebar nav', 'set.theme.layout={"position":"sidebar"}'],
  ['a rail nav', 'set.theme.layout={"position":"rail"}'],
] as const) {
  test(`every category stays inside a 960px window, with ${name}`, async ({ page }) => {
    await openSettings(page, query);
    for (const category of CATEGORIES) {
      await page.locator(`.settings-nav-item[data-category="${category}"]`).click();
      await page.evaluate(() => window.orbitTest.settled(4000));
      expect(await pastWindow(page), category).toEqual([]);
    }
  });
}

// The fixture can't zoom the webview, so 150% at the smallest window is a 640×400 page.
test('every category stays inside its page in a narrow pane (the largest type at the smallest window)', async ({ page }) => {
  await openSettings(page, lookQuery('largest'), [640, 400]);
  for (const category of CATEGORIES) {
    await page.locator(`.settings-nav-item[data-category="${category}"]`).click();
    await page.evaluate(() => window.orbitTest.settled(4000));
    expect(await pastWindow(page, true), category).toEqual([]);
  }
});

test("a switch in a row is named by the row's label, not shown with it again beside it", async ({ page }) => {
  await openSettings(page, '');
  for (const category of CATEGORIES) {
    await page.locator(`.settings-nav-item[data-category="${category}"]`).click();
    await page.evaluate(() => window.orbitTest.settled(4000));
    const repeated = await page.locator('.settings-pane').evaluate((pane) =>
      [...pane.querySelectorAll('.setting-row .switch-label')].map((label) => label.textContent ?? '').filter((text) => text.trim()),
    );
    expect(repeated, category).toEqual([]);
  }
});

test("a row's controls leave its text room to be read, at the smallest window with a rail nav", async ({ page }) => {
  await openSettings(page, lookQuery('rail'));
  for (const category of CATEGORIES) {
    await page.locator(`.settings-nav-item[data-category="${category}"]`).click();
    await page.evaluate(() => window.orbitTest.settled(4000));
    const squeezed = await page.locator('.settings-pane').evaluate((pane) =>
      [...pane.querySelectorAll<HTMLElement>('.setting-row > .setting-text')]
        .filter((text) => text.checkVisibility({ visibilityProperty: true }) && text.getBoundingClientRect().width < 140)
        .map((text) => `${text.querySelector('.setting-label')?.textContent} (${Math.round(text.getBoundingClientRect().width)}px)`),
    );
    expect(squeezed, category).toEqual([]);
  }
});

test("Home rows: a row's name keeps room to be read and stays off its buttons (Arabic, the smallest window)", async ({ page }) => {
  // Arabic's short button labels fit the whole row of buttons beside the name, which was squeezed to a word a line.
  await page.setViewportSize({ width: 960, height: 600 });
  await page.goto('/tests/ui/app.html?room=settings&lang=ar');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="home-library"]').click();
  await page.evaluate(() => window.orbitTest.settled(4000));
  const found = await page.locator('.home-rows-list').evaluate((list) =>
    [...list.querySelectorAll<HTMLElement>('.home-row-item')].flatMap((row) => {
      const name = row.querySelector<HTMLElement>('.home-row-name');
      if (!name) return [];
      const box = name.getBoundingClientRect();
      const words = [...name.textContent!.matchAll(/\S+/g)].length;
      const range = document.createRange();
      range.selectNodeContents(name);
      const text = range.getBoundingClientRect();
      const hit = [...row.querySelectorAll('button, [role="switch"]')].some((b) => {
        const r = b.getBoundingClientRect();
        return Math.min(r.right, text.right) - Math.max(r.left, text.left) > 1 && Math.min(r.bottom, text.bottom) - Math.max(r.top, text.top) > 1;
      });
      return (words > 1 && box.width < 140) || hit ? [`${name.textContent} (${Math.round(box.width)}px${hit ? ', under a button' : ''})`] : [];
    }),
  );
  expect(found).toEqual([]);
});

test('the categories stay below the title bar at the end of a long category', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.outlet').evaluate((outlet) => (outlet.scrollTop = outlet.scrollHeight));
  const [sidebar, outlet] = await Promise.all([page.locator('.settings-sidebar').boundingBox(), page.locator('.outlet').boundingBox()]);
  expect(sidebar!.y, 'sidebar top').toBeGreaterThanOrEqual(outlet!.y);
});

test('a shortcut waiting for its key lets go when another device opens a title over Settings', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="shortcuts"]').click();
  await page.locator('[data-focus-id="replace-app.search"]').click();
  await expect(page.locator('.shortcut-row[data-action="app.search"] .shortcut-keys.listening')).toBeVisible();
  // As a phone remote or Orbit Connect does: no key, no click.
  expect(await page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'))).toBe(true);
  await page.keyboard.press('KeyS');
  await page.keyboard.press('Slash');
  // The keys did what they do there: S went by, and / went to Search, rather than becoming Search's key.
  expect(await page.evaluate(() => window.orbitTest.settings.get('shortcuts.keys') ?? null)).toBeNull();
  await expect(page.locator('.outlet .search-box input')).toBeVisible();
});

test('About Orbit credits TMDB and TVmaze for the data they provide', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings&set.settings.show-all=true');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="general"]').click();
  const legal = page.locator('.about-legal');
  await expect(legal).toContainText('This product uses the TMDB API but is not endorsed or certified by TMDB.');
  await expect(legal).toContainText('Episode air times from TVmaze (tvmaze.com), CC BY-SA 4.0');
});

test('moving a subtitle style slider saves the style once it rests, not on every step', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/ui/app.html?room=settings&set.settings.show-all=true');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="subtitles"]').click();
  const size = page.locator('[data-focus-id="subtitle-size"]');
  await size.focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  await page.evaluate(() => window.orbitTest.settled());
  const saves = await page.evaluate(() => window.orbitTest.calls.filter(([cmd, args]) => cmd === 'settings_set' && (args as { key?: string }).key === 'player.subtitles').map(([, args]) => (args as { value: { size: number } }).value.size));
  expect(saves).toEqual([Number(await size.getAttribute('aria-valuenow'))]);
});

/** The rows that moved, appeared or went on the shown page over the frames after `category` is opened, once it first had rows. */
const rowsMovingAfterOpening = (page: Page, category: string) =>
  page.evaluate(async (category) => {
    const tops = () => {
      const seen = new Map<Element, number>();
      for (const row of document.querySelectorAll('.settings-pane .setting-row')) if (row.getClientRects().length) seen.set(row, Math.round(row.getBoundingClientRect().top));
      return seen;
    };
    const name = (row: Element) => row.querySelector('.setting-label')?.textContent ?? '?';
    document.querySelector<HTMLElement>(`.settings-nav-item[data-category="${category}"]`)!.click();
    let first: Map<Element, number> | null = null;
    const moved = new Set<string>();
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      const now = tops();
      if (!first) {
        if (now.size) first = now;
        continue;
      }
      for (const [row, top] of now) if (first.get(row) !== top) moved.add(`${name(row)} (${first.has(row) ? `${first.get(row)} → ${top}` : 'appeared'})`);
      for (const row of first.keys()) if (!now.has(row)) moved.add(`${name(row)} (went)`);
    }
    return [...moved];
  }, category);

test('a page opens with its rows where they stay: a changed option under "More options" is there from the start', async ({ page }) => {
  // The fixture starts with options changed on General, Playback, Player and Subtitles, two of them folded ones.
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(() => window.orbitTest.settled());
  for (const visit of ['first', 'again'])
    for (const category of CATEGORIES) {
      expect(await rowsMovingAfterOpening(page, category), `${category}, ${visit}`).toEqual([]);
      await page.evaluate(() => window.orbitTest.settled(4000));
    }
});

test('a stall while switching Settings pages is noted in the log with the page it happened on', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(() => window.orbitTest.settled());
  // Opening Addons holds the window up for 400 ms, as a slow page would.
  await page.evaluate(() =>
    document.querySelector('.settings-nav-item[data-category="addons"]')!.addEventListener('click', () => {
      const end = performance.now() + 400;
      while (performance.now() < end);
    }),
  );
  await page.locator('.settings-nav-item[data-category="addons"]').click();
  const logged = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'diagnostics_log').map(([, args]) => (args as { message: string }).message));
  await expect.poll(logged, { timeout: 5000 }).toContainEqual(expect.stringMatching(/^Window stalled: .*\d+ ms frame.*on settings\/addons, /));
});

// The profile card's counts name themselves in full in every Look: the largest type (and Premiere's Jakarta) cut
// "Completed" to "Complete" in an even quarter of the card, though the four names fit side by side.
for (const look of [...['arc', 'crimson', 'premiere', 'glass', 'afterglow'], 'largest']) {
  test(`${look}: the profile card's count names aren't cut off`, async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.goto(`/tests/ui/app.html?room=settings&${lookQuery(look)}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    const labels = page.locator('.settings-stat-label');
    await expect(labels).toHaveCount(4);
    const cut = await labels.evaluateAll((all) => all.filter((l) => l.scrollWidth > l.clientWidth + 0.5).map((l) => l.textContent));
    expect(cut).toEqual([]);
  });
}

// Seventeen rows each showing Posters / Landscape / Top 10 and Half width were a wall of the same buttons: a row now
// says how it looks in one value, with the choices in its menu.
test("Home rows: a row's look is one value, changed from its menu", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="home-library"]').click();
  await page.evaluate(() => window.orbitTest.settled(4000));
  const row = page.locator('.home-row-item', { hasText: 'Trending This Week' });
  await expect(row.locator('button')).toHaveCount(4); // up, down, its look, the switch
  const look = row.locator('.home-row-look');
  await expect(look).toHaveText('Posters');
  await look.click();
  await expect(page.locator('.menu-item')).toHaveText(['Posters', 'Landscape', 'Top 10', 'Spotlight', 'Full width', 'Half width']);
  await page.getByRole('menuitemradio', { name: 'Half width' }).click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(page.locator('.home-row-item', { hasText: 'Trending This Week' }).locator('.home-row-look')).toHaveText('Posters · Half width');
  await expect(page.locator('.home-row-item', { hasText: 'Trending This Week' }).locator('.home-row-look')).toBeFocused();
});

// A row opens its whole hint once its control has focus: pressed with the mouse, the switch moved down under the
// pointer before the release and the click missed. The hint opens once the click is done.
test('a switch beside a long hint stays put while pressed, and the click turns it on', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="subtitles"]').click();
  const row = page.locator('.settings-pane .setting-row').filter({ hasText: 'Remove hearing-impaired text' });
  const control = row.getByRole('switch');
  const was = await control.getAttribute('aria-checked');
  const box = (await control.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  expect((await control.boundingBox())!.y, 'the switch stays under the pointer while pressed').toBeCloseTo(box.y, 0);
  await page.mouse.up();
  await expect(control).toHaveAttribute('aria-checked', String(was !== 'true'));
  // Then the row explains itself in full, as with the keyboard.
  await expect.poll(() => row.locator('.setting-hint').evaluate((hint) => getComputedStyle(hint).webkitLineClamp)).toBe('none');
});

// A sticky sidebar that was a scroll box itself was drawn where the page had scrolled it after a scroll made by
// code (picking a theme), while clicks still went where it should have been: onto the hidden profile card's
// counts, which opened My Library. Orbit's WebView only: here, the sticky part must not be the scroll box.
test('the sticky categories column is not itself the box that scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const styles = await page.locator('.settings-sidebar').evaluate((sidebar) => {
    const inner = sidebar.querySelector<HTMLElement>('.settings-sidebar-scroll')!;
    return { sticky: getComputedStyle(sidebar).position, own: getComputedStyle(sidebar).overflowY, inner: getComputedStyle(inner).overflowY, fits: inner.clientHeight < 600 };
  });
  expect(styles).toEqual({ sticky: 'sticky', own: 'visible', inner: 'auto', fits: true });
});

// The profile's four counts sit under its name in a narrow card: in German, Czech, Portuguese, Russian and Ukrainian
// their names ran long ("Stunden geschaut", "Часов просмотра") and were hyphenated, then cut ("Abge-schlos-..").
// Every language's names read whole, in the largest type too.
const STAT_LANGS = ['ar', 'cs', 'de', 'en', 'es', 'fr', 'he', 'id', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'ru', 'sv', 'tr', 'uk', 'zh'];
// Glass's slimmer sidebar in a narrower window (900px) cut the fourth count off the card's edge ("3 / Ho / wat").
for (const [look, width] of [['arc', 1280], ['largest', 1280], ['glass', 1280], ['glass', 900]] as const) {
  test(`${look} at ${width}px: the profile's counts name themselves whole in every language`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 800 });
    const cut: string[] = [];
    for (const lang of STAT_LANGS) {
      await page.goto(`/tests/ui/app.html?room=settings&lang=${lang}&${lookQuery(look)}`);
      await page.waitForFunction(() => 'orbitTest' in window);
      expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
      const labels = await page.evaluate(() => {
        const card = document.querySelector('.settings-profile')!.getBoundingClientRect();
        // Cut inside its column, or its column past the card's edge.
        return [...document.querySelectorAll<HTMLElement>('.settings-stat-label')]
          .filter((l) => {
            const box = l.closest('.settings-profile-stat')!.getBoundingClientRect();
            return l.scrollHeight > l.clientHeight + 1 || l.scrollWidth > l.clientWidth + 1 || box.left < card.left - 0.5 || box.right > card.right + 0.5;
          })
          .map((l) => l.textContent);
      });
      cut.push(...labels.map((l) => `${lang}: ${l}`));
    }
    expect(cut).toEqual([]);
  });
}

// Appearance's sample card shows changes to the card shape, size and scores at once. With no poster of its own it
// read "No artwork", like a failure; it borrows one from the library now, and keeps the plain frame on an empty one.
test("Appearance: the sample card shows a poster from the library, not \"No artwork\"", async ({ page }) => {
  for (const [query, poster] of [['', true], ['empty-profile', false]] as const) {
    await page.goto(`/tests/ui/app.html?room=settings&${query}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    await page.locator('.settings-sidebar button, .settings-sidebar a').filter({ hasText: 'Appearance' }).first().click();
    const card = page.locator('.poster-preview .card');
    await expect(card).toBeVisible();
    expect(await card.locator('img.art').count(), query || 'a profile with a library').toBe(poster ? 1 : 0);
  }
});

// In a narrow window the categories sit above the category they open. Picking one changed only what lay below the
// fold: its name showed at the window's foot and its settings out of sight, as if nothing happened. It comes up now.
test('in a narrow window, picking a category brings it into view', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto(`/tests/ui/app.html?room=settings&${lookQuery('largest')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const nav = page.locator('.settings-nav-item[data-category="playback"]');
  const title = page.locator('.outlet .settings-title');
  // Stacked: the category starts below the list of categories.
  expect((await title.boundingBox())!.y).toBeGreaterThan((await nav.boundingBox())!.y);
  await nav.click();
  await expect(title).toHaveText('Playback');
  // Up as far as the page goes (a short category can't reach the top): its first settings show, not just its name.
  const row = page.locator('.outlet .settings-category .setting-row').first();
  await expect.poll(async () => { const box = (await row.boundingBox())!; return box.y + box.height; }, { message: "the category's settings are in view" }).toBeLessThan(800);
  // The glide up is smooth and outlasts that: a category opened while it's still going is left a step down by its
  // last frame. Settled first, the way a person's next click comes.
  const moving = () => page.evaluate(() => new Promise<number>((done) => {
    const outlet = document.querySelector('.outlet')!;
    const before = outlet.scrollTop;
    window.setTimeout(() => done(outlet.scrollTop - before), 150);
  }));
  await expect.poll(moving, { message: 'the glide up has stopped' }).toBe(0);
  // Wide, the categories stay beside it and nothing scrolls.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('.settings-nav-item[data-category="player"]').click();
  expect(await page.evaluate(() => document.querySelector('.outlet')!.scrollTop)).toBe(0);
});

// Remove on a Live TV source deleted it at once, with its channels and starred favourites (re-adding gives it a new
// id, so those don't come back), right beside Refresh. It takes two presses now, like an addon's Remove, and a
// double-click is one press.
test('Live TV: Remove asks for a second press before a source and its favourites go', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="accounts"]').click();
  await page.evaluate(() => window.orbitTest.settled(4000));
  const remove = page.locator('[data-focus-id^="remove:"]').filter({ visible: true }).first();
  await remove.scrollIntoViewIfNeeded();
  const removals = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'iptv_remove').length);
  await remove.dblclick();
  expect(await removals(), 'one click (or a double-click) removes nothing').toBe(0);
  await expect(remove).toHaveText('Confirm remove');
  await page.waitForTimeout(700);
  await remove.click();
  await expect.poll(removals, { message: 'a second, considered press removes it' }).toBe(1);
  // Pressed again while it goes: asked once only. Focus lands on what's left, not on nothing.
  await remove.click({ force: true, timeout: 1000 }).catch(() => {});
  expect(await removals(), 'removed once').toBe(1);
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body)).toBe(true);
});

// The row under the Looks named the Look that's on ("Glass"), beside a button that puts back the setup from
// before the first Look: read as "apply Glass".
test('the restore row says what it does, not the Look that is on', async ({ page }) => {
  await page.goto('/tests/ui/app.html?look=glass&room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(async () => {
    const looks = (await import('/src/theme/looks.ts' as string)) as typeof import('../../src/theme/looks');
    await looks.applyLook('crimson');
    await looks.applyLook('glass');
  });
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  const row = page.locator('.looks-restore');
  await expect(row.locator('.setting-label')).toHaveText('Restore my previous setup');
  await expect(row.getByRole('button', { name: 'Restore my previous setup' })).toHaveText('Restore');
});

// Next episode's "Appears at" slider sits in a slot the row fills in later: the row's slider rules missed it, so it
// printed its label a second time and its track collapsed to nothing (a knob alone).
test('the Next Up "Appears at" slider shows its track and no second label', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings&set.settings.show-all=true&set.playback.autoplay="always"');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="playback"]').click();
  const slider = page.locator('.setting-row .slider').filter({ has: page.locator('[data-focus-id="next-up-amount"]') });
  await expect(slider.locator('.slider-label')).toBeHidden();
  const track = await slider.locator('.slider-track').boundingBox();
  expect(track!.width).toBeGreaterThan(120);
});

// Taglines come from TMDB: without a token the switch is locked, and reads as off (not a dimmed "on"),
// while the choice itself is kept for when a token is added.
test('"Show taglines" reads off while it is locked for want of a TMDB token', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings&no-tmdb');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="accounts"]').click();
  const taglines = page.getByRole('switch', { name: 'Show taglines' }).filter({ visible: true });
  await expect(taglines).toBeDisabled();
  await expect(taglines).toHaveAttribute('aria-checked', 'false');
});

test('"Show taglines" shows the choice made once a TMDB token is saved', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="accounts"]').click();
  const taglines = page.getByRole('switch', { name: 'Show taglines' }).filter({ visible: true });
  await expect(taglines).toBeEnabled();
  await expect(taglines).toHaveAttribute('aria-checked', 'true');
});
