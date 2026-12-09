/**
 * The overlap check: every screen, popup and player state, in every Look, at 2560×1440, at 1920×1080 and at
 * the smallest window, 960×600, checked by sweep.ts for anything drawn over something else, cut by its box or the window, or a short label
 * cut with "…". Where sweep.spec.ts walks the pages as they open, this one puts them in their fullest state on
 * purpose: every card badge at once (watched, score, Top 10, new episode, progress), the longest real titles, both
 * card shapes and poster sizes, each hero style and title page layout, each Library view and Settings category,
 * the popups and the player's panels, Next Up, Skip and end screen.
 *
 * A failure names the screen, the Look, the window size and the two things drawn over each other, and attaches a
 * screenshot with them outlined in red. `pnpm test:ui overlap -g crimson` runs one Look.
 */
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { LARGEST } from './setups';
import { fittedScale } from '../../src/theme/scale-fit';
import { findLayoutProblems, type Problem } from './sweep';

/** src/theme/looks.ts LOOK_IDS (importing it here would bring the app's CSS into Node). */
const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
// Node's `process`, without its types (the specs are typed for the page).
const ENV = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
/** `OVERLAP_SIZES=960x600,1280x720` checks other window sizes instead. */
const SIZES = ENV.OVERLAP_SIZES ? ENV.OVERLAP_SIZES.split(',').map((s) => ({ width: Number(s.split('x')[0]), height: Number(s.split('x')[1]) })) : [
  { width: 2560, height: 1440 },
  { width: 1920, height: 1080 },
  // The smallest window Orbit allows (tauri.conf.json). `OVERLAP_SIZES=900x600` goes below it.
  { width: 960, height: 600 },
];
const STILL = '*, *::before, *::after { transition: none !important; animation: none !important; caret-color: transparent !important; }';

/**
 * Drawn over on purpose, each with why: `kind` and a piece of `what`. Narrow: an entry hides that problem everywhere.
 */
const ACCEPTED: { kind: Problem['kind']; what: string; why: string; narrowerThan?: number }[] = [
  { kind: 'overlap', what: 'span.player-tip-label', why: "a control's tooltip is meant to float over what's beside it" },
  { kind: 'overlap', what: 'kbd "', why: "a tooltip's key cap, as above" },
  { kind: 'truncated', what: 'span.episode-title', why: "an episode's name is a title, cut with … to the list's width" },
  { kind: 'clipped', what: 'by div.reel-cards "Episodes"', why: "Reel's episodes peek in above the window's edge at rest, cut by their row on purpose; hover or focus lifts the row and shows them whole (reel-player.spec.ts)" },
  { kind: 'overlap', what: 'span.seek-fill × span.seek-knob', why: "the seek bar's knob sits on the end of its fill" },
  { kind: 'truncated', what: 'span.end-other-name', why: "the end screen's other titles are cards: their names are cut with … to the card's width, as a card title is" },
  { kind: 'truncated', what: 'span.card-title', why: "a card's title is cut with … to the poster's width; small posters cut even short names, the full name is on hover and the title page" },
  { kind: 'overlap', what: 'span.rail-heading-top "Top 10" × span.rail-heading-rest', why: "the two lines of a Top 10 heading are set tight: their line boxes meet, the letters don't" },
  { kind: 'overlap', what: 'h1.explore-title "Discover" × p.muted', why: "the Bebas Neue title (the Orbit font pair) is set at line-height 1: the font's box reaches 8px under it into the line below, its capitals (it has no lower case) don't" },
];
const accepted = (p: Problem, width: number) => ACCEPTED.some((a) => a.kind === p.kind && p.what.includes(a.what) && width < (a.narrowerThan ?? Infinity));

const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** Checks the screen as it is now; attaches it outlined where wrong. Returns "where: kind: what" lines. */
async function check(page: Page, info: TestInfo, where: string): Promise<string[]> {
  await frames(page);
  const width = page.viewportSize()?.width ?? 0;
  // The Stage player's menus are popovers over the picture and its bar: what they cover (the title, the timeline, a
  // pill) is covered on purpose while they're open, as a side panel never did. Only what meets the open menu is let go.
  type Box = Problem['boxes'][number];
  const stage = await page.evaluate(() => {
    const panel = document.querySelector('.player[data-layout="stage"] .player-panel:not([hidden])');
    if (!panel) return null;
    const bar = [...document.querySelectorAll('.player :is(.player-top, .player-bottom) :is(button, .seek, .player-time, .cinema-elapsed, .player-title, .player-episode-full)')];
    return { menu: panel.getBoundingClientRect().toJSON() as Box, bar: bar.map((el) => el.getBoundingClientRect().toJSON() as Box) };
  });
  const within = (b: Box, r: Box) => b.x >= r.x - 1 && b.y >= r.y - 1 && b.x + b.width <= r.x + r.width + 1 && b.y + b.height <= r.y + r.height + 1;
  const inMenu = (b: Box) => !!stage && within(b, stage.menu) && !stage.bar.some((r) => within(b, r));
  // One side in the menu, the other under it (part of the bar); two things inside the menu drawn over each other are still a problem.
  const underMenu = (p: Problem) => !!stage && p.kind === 'overlap' && p.boxes.some(inMenu) && !p.boxes.every(inMenu);
  const problems = (await page.evaluate(findLayoutProblems)).filter((p) => !accepted(p, width) && !underMenu(p));
  if (problems.length) {
    await page.evaluate((boxes) => {
      for (const b of boxes) {
        const el = document.createElement('div');
        el.className = 'sweep-outline';
        el.style.cssText = `position:fixed;left:${b.x}px;top:${b.y}px;width:${b.width}px;height:${b.height}px;outline:2px solid red;outline-offset:-1px;z-index:2147483647;pointer-events:none`;
        document.body.append(el);
      }
    }, problems.flatMap((p) => p.boxes));
    const file = info.outputPath(`${where.replace(/[^\w-]+/g, '-')}.png`);
    await page.screenshot({ path: file });
    await info.attach(`${where}.png`, { path: file, contentType: 'image/png' });
    await page.evaluate(() => document.querySelectorAll('.sweep-outline').forEach((el) => el.remove()));
  }
  return problems.map((p) => `${where}: ${p.kind}: ${p.what}`);
}

async function open(page: Page, query: string, size: { width: number; height: number }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.addStyleTag({ content: STILL });
}

/** Every badge a card can wear, at once: the first Top 10 films watched (they have a score and a Top 10 badge). */
async function everyBadge(page: Page): Promise<void> {
  await page.evaluate(() => window.orbitTest.settled());
  await page.evaluate(async () => {
    const rail = [...document.querySelectorAll('.outlet .rail')].find((r) => r.querySelector('.ranked-card'));
    if (!rail) return;
    const films = [...rail.querySelectorAll('.ranked-card')].slice(0, 6).map((card) => window.orbitTest.data.movies.find((m) => card.getAttribute('aria-label')?.includes(m.name))).filter(Boolean);
    const { setWatched } = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
    for (const film of films) setWatched(film as unknown as Parameters<typeof setWatched>[0], true);
  });
  await page.evaluate(() => window.orbitTest.settled());
}

// The check itself is the test that it finds what it's for: the landscape card's watched check moved onto its
// score (what shipped once) must be reported, naming both.
test('the check finds a watched check drawn on a card score', async ({ page }, info) => {
  await open(page, `look=arc&room=home&set.appearance=${encodeURIComponent('{"rowStyle":"landscape"}')}`, SIZES[0]!);
  await everyBadge(page);
  const card = page.locator('.outlet .view-shown .landscape-card:has(.watched-mark):has(.poster-scores)').first();
  await card.scrollIntoViewIfNeeded();
  expect(await check(page, info, 'canary before')).toEqual([]);
  await page.addStyleTag({ content: '.landscape-card .poster-scores { translate: 0 -28px; }' });
  const found = await check(page, info, 'canary');
  expect(found.some((line) => /watched-mark/.test(line) && /poster-scores|score/.test(line))).toBe(true);
});

/** `OVERLAP_SHOTS=1` saves every screen checked to test-results/overlap/, to look through by eye. */
const SHOTS = !!ENV.OVERLAP_SHOTS;

type Size = { width: number; height: number };
/** One state of a screen to check: returns false when it doesn't exist here (a Look without that button). */
type Step = [name: string, run: (page: Page) => Promise<boolean | void>];

const shown = (page: Page, selector: string) => page.locator(selector).filter({ visible: true }).first();
/** Clicks the first visible match, if there is one. */
async function tap(page: Page, selector: string): Promise<boolean> {
  const el = shown(page, selector);
  if (!(await el.count())) return false;
  await el.click({ timeout: 3000 });
  await page.evaluate(() => window.orbitTest.settled(4000));
  return true;
}
const settle = (page: Page) => page.evaluate(() => window.orbitTest.settled(4000));
async function scrollOutlet(page: Page, windows: number): Promise<boolean> {
  return shown(page, '.outlet').evaluate((el, windows) => {
    const before = el.scrollTop;
    el.scrollTop = Math.round(windows * Math.max(200, el.clientHeight - 120));
    return el.scrollTop !== before || windows === 0;
  }, windows).then(async (moved) => (await settle(page), moved)).catch(() => false);
}
async function escape(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await settle(page);
}

/**
 * Opens the app at each size and walks `steps`, checking the screen after each. Every problem, at every size, is
 * collected before the test fails, so one run names them all.
 */
async function walk(page: Page, info: TestInfo, label: string, query: string, steps: Step[], sizes: Size[] = SIZES): Promise<void> {
  const found: string[] = [];
  const missing: string[] = [];
  // An interface scale (setups.ts LARGEST's 150%) is the app zooming the window's page (appearance.ts), as far as
  // the window has room for it (scale-fit.ts): at 150% a 1920×1080 window lays out as 1280×720, a 960×600 one at
  // 100%. The fixture can't zoom, so the page is that size.
  const scale = Number(/"scale":(\d+)/.exec(decodeURIComponent(query))?.[1] ?? 100);
  for (const size of sizes) {
    const zoom = fittedScale(scale, size.width, size.height) / 100;
    await open(page, query, { width: Math.round(size.width / zoom), height: Math.round(size.height / zoom) });
    for (const [name, run] of steps) {
      const where = `${label} › ${name} @ ${size.width}×${size.height}`;
      let ok: boolean | void;
      try {
        ok = await run(page);
      } catch (err) {
        missing.push(`${where}: ${String(err).split('\n')[0]}`);
        continue;
      }
      if (ok === false) {
        missing.push(where);
        continue;
      }
      found.push(...(await check(page, info, where)));
      if (SHOTS) await page.screenshot({ path: `test-results/overlap/${where.replace(/[^\w-]+/g, '-')}.png` });
    }
  }
  if (missing.length) info.annotations.push({ type: 'not shown here', description: missing.join('\n') });
  if (ENV.OVERLAP_VERBOSE && missing.length) console.log(`not shown here:\n  ${missing.join('\n  ')}`);
  expect(found, `${label}: drawn over, cut off or cut short`).toEqual([]);
}

const appearance = (value: Record<string, unknown>) => `set.appearance=${encodeURIComponent(JSON.stringify(value))}`;

/** Home: the top, two windows down, a card hovered and one focused from the keyboard, every badge on. */
const homeSteps: Step[] = [
  ['top', (page) => everyBadge(page)],
  ['card hovered', async (page) => {
    const card = shown(page, '.outlet .view-shown .rail .card');
    if (!(await card.count())) return false;
    await card.scrollIntoViewIfNeeded();
    await card.hover();
    await settle(page);
  }],
  ['card focused', async (page) => {
    const card = page.locator('.outlet .view-shown .rail .ranked-card, .outlet .view-shown .rail .landscape-card').filter({ visible: true }).nth(1);
    if (!(await card.count())) return false;
    await page.mouse.move(0, 0);
    await card.focus();
    await settle(page);
  }],
  ['scrolled 1', (page) => scrollOutlet(page, 1)],
  ['scrolled 2', (page) => scrollOutlet(page, 2)],
];

const ROOMS: Step[] = (['movies', 'series', 'anime', 'explore', 'live', 'downloads', 'addons'] as const).flatMap((room): Step[] => [
  [room, async (page) => {
    await page.evaluate((room) => window.orbitTest.go(room), room);
  }],
  [`${room} scrolled`, (page) => scrollOutlet(page, 1)],
]);

const SEARCH: Step[] = [
  ['search results', async (page) => {
    await page.evaluate(() => window.orbitTest.go('search'));
    const input = shown(page, '.outlet .search-box input');
    await input.focus();
    await input.press('Enter');
    await input.fill('the');
    await input.press('Enter');
    await settle(page);
  }],
  ['search results scrolled', (page) => scrollOutlet(page, 1)],
];

const GUIDE: Step[] = [
  ['live guide', async (page) => {
    await page.evaluate(() => window.orbitTest.go('live'));
    await page.evaluate(() => window.orbitTest.settings.set('live.view', 'guide'));
    // As the view switch does it.
    return tap(page, '.outlet .live-view-switch [data-view="guide"], .outlet .segment:has-text("Guide")');
  }],
];

const LIBRARY: Step[] = [
  ['library', async (page) => {
    await page.evaluate(() => window.orbitTest.go('library'));
  }],
  ...['Continue Watching', 'Watched', 'Favourite episodes', 'History', 'My Lists', 'Release Radar', 'Stats', 'All'].map((tab): Step => [
    `library ${tab}`,
    async (page) => {
      const seg = page.locator('.outlet .library-tabs .segment').filter({ visible: true, hasText: tab }).first();
      if (!(await seg.count())) return false;
      await seg.click();
      await settle(page);
    },
  ]),
  ['library Stats scrolled', async (page) => {
    await page.locator('.outlet .library-tabs .segment').filter({ visible: true, hasText: 'Stats' }).first().click();
    await settle(page);
    return scrollOutlet(page, 1);
  }],
  ['library filter menu', async (page) => {
    await page.locator('.outlet .library-tabs .segment').filter({ visible: true, hasText: 'All' }).first().click();
    return tap(page, '.outlet .library-pick');
  }],
  ['collections', async (page) => {
    await escape(page);
    const button = page.locator('.outlet').getByRole('button', { name: 'Collections', exact: true }).filter({ visible: true });
    if (!(await button.count())) return false;
    await button.first().click();
    await settle(page);
  }],
];

/** Settings: every category, at its top and a window down. */
const SETTINGS: Step[] = [
  ['settings', async (page) => {
    await page.evaluate(() => window.orbitTest.go('settings'));
  }],
  // Every category its nav lists (they differ by profile and build), each at its top and a window down.
  ...Array.from({ length: 16 }, (_, n): Step[] => [
    [`settings category ${n + 1}`, async (page) => {
      const item = page.locator('.settings-nav-item').filter({ visible: true }).nth(n);
      if (!(await item.count())) return false;
      await item.click();
      await settle(page);
    }],
    [`settings category ${n + 1} scrolled`, async (page) => {
      if (!(await page.locator('.settings-nav-item').filter({ visible: true }).nth(n).count())) return false;
      const moved = await page.evaluate(() => {
        const pane = [...document.querySelectorAll<HTMLElement>('.outlet, .outlet *')].find((el) => /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 40 && el.checkVisibility({ visibilityProperty: true }) && el.querySelector('.settings-category'));
        if (!pane) return false;
        pane.scrollTop = Math.max(200, pane.clientHeight - 120);
        return true;
      });
      await settle(page);
      return moved;
    }],
  ]).flat(),
  ['theme studio', async (page) => {
    if (!(await tap(page, '.settings-nav-item[data-category="appearance"]'))) return false;
    return tap(page, '.studio-open-row button');
  }],
];

/** Popups over Home and a title page. */
const POPUPS: Step[] = [
  ['quick settings', async (page) => {
    await everyBadge(page);
    return tap(page, '[data-bar="settings"]');
  }],
  ['new episodes', async (page) => {
    await escape(page);
    return tap(page, '[data-bar="alerts"]');
  }],
  ['profile menu', async (page) => {
    await escape(page);
    return tap(page, '.profile-button');
  }],
  ['palette', async (page) => {
    await escape(page);
    await page.keyboard.press('Control+k');
    await shown(page, '.palette input').fill('the');
    await settle(page);
  }],
  ['card menu', async (page) => {
    await escape(page);
    const card = shown(page, '.outlet .view-shown .rail .card');
    await card.scrollIntoViewIfNeeded();
    await card.click({ button: 'right' });
    await settle(page);
    return (await shown(page, '.menu').count()) > 0;
  }],
  ['title more menu', async (page) => {
    await escape(page);
    await page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'));
    return tap(page, '.outlet button[aria-label="More actions"]');
  }],
  ['toast', async (page) => {
    await escape(page);
    // Adding to (or taking from) My Library says so in a toast.
    // By its words or, where Showcase and Panel draw it as an icon, its label.
    const ok = await tap(page, '.outlet .view-shown :is(button:has-text("My Library"), button[aria-label*="My Library"])');
    return ok && (await shown(page, '.toast').count()) > 0;
  }],
  ['source picker', async (page) => {
    // Escape on a title page goes back: open it again.
    await page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'));
    return tap(page, '.outlet .view-shown :is(button:has-text("Download"), button[aria-label="Download"])');
  }],
  ['resume choice', async (page) => {
    await escape(page);
    await page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'));
    // Played once from a source, the next Continue asks whether to use it again.
    await tap(page, '.outlet button.large.primary');
    await page.evaluate(() => window.orbitTest.start());
    await page.keyboard.press('Escape');
    await settle(page);
    await tap(page, '.outlet button.large.primary');
    return (await shown(page, '.resume-choice').count()) > 0;
  }],
  ['settings reset dialog', async (page) => {
    await escape(page);
    await page.evaluate(() => window.orbitTest.go('settings'));
    await tap(page, '.settings-nav-item[data-category="general"]');
    return tap(page, '.outlet button:has-text("Reset this section")');
  }],
  ['who is watching', async (page) => {
    await escape(page);
    await page.evaluate(async () => {
      const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
      void openProfileSwitcher(true);
    });
    await settle(page);
    return (await shown(page, '.who').count()) > 0;
  }],
];

/** A show's subtitle tracks, so the bar has its Subtitles chip too. */
const TRACKS = [
  { id: 1, kind: 'audio', title: null, lang: 'eng', codec: 'eac3', channels: 6, selected: true, secondary: false, external: false, default: true, forced: false },
  { id: 1, kind: 'sub', title: 'English', lang: 'eng', codec: 'subrip', channels: null, selected: true, secondary: false, external: false, default: true, forced: false },
  { id: 2, kind: 'sub', title: null, lang: 'fra', codec: 'ass', channels: null, selected: false, secondary: false, external: false, default: false, forced: false },
];

/** Controls showing: the pointer on the bottom bar. */
async function controls(page: Page): Promise<void> {
  const bar = await shown(page, '.player-bottom').boundingBox();
  if (bar) await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height - 10);
  await frames(page);
}
const closePanels = (page: Page) => page.evaluate(() => document.querySelectorAll<HTMLElement>('.player-panel').forEach((p) => (p.hidden = true)));

/** The player (no media: the fixture's mpv events) with a show: controls, panels, Skip, Next Up, paused. */
const PLAYER: Step[] = [
  ['player controls', async (page) => {
    await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
    await expect(page.locator('.player.started')).toBeVisible();
    await page.evaluate(async (tracks) => {
      const open = window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').at(-1);
      await window.orbitTest.emit('player://event', { load: (open?.[1] as { load: number }).load, kind: 'tracks', tracks });
    }, TRACKS);
    await controls(page);
  }],
  ['player volume', async (page) => {
    const volume = shown(page, '.player-volume');
    const knob = (await volume.count()) ? await volume.boundingBox() : null;
    if (!knob) return false;
    await page.mouse.move(knob.x + 12, knob.y + knob.height / 2);
  }],
  ...['Settings', 'Episodes', 'Subtitles', 'Speed', 'Stream info'].map((label): Step => [
    `player ${label} panel`,
    async (page) => {
      await closePanels(page);
      await controls(page);
      // A control, not a group: Reel's Episodes are a row of cards (clicking it would start one), with no panel.
      const button = shown(page, `.player [aria-label^="${label}"]:not([role="group"])`);
      if (!(await button.count())) return false;
      await button.click();
      await frames(page);
    },
  ]),
  ['player skip intro', async (page) => {
    await closePanels(page);
    await controls(page);
    return page.locator('.skip-segment').evaluate((el: HTMLElement) => {
      el.hidden = false;
      el.textContent = 'Skip intro';
      el.dataset.prominence = 'prominent';
      return true;
    }).catch(() => false);
  }],
  ['player next up', async (page) => {
    await page.locator('.skip-segment').evaluate((el: HTMLElement) => (el.hidden = true)).catch(() => {});
    await page.evaluate(() => window.orbitTest.status({ timePos: 3570 }));
    await controls(page);
    return (await shown(page, '.next-up').count()) > 0;
  }],
  ['player paused', async (page) => {
    await page.evaluate(() => window.orbitTest.status({ timePos: 1200, paused: true }));
    await page.mouse.move(5, 5);
    await settle(page);
  }],
];

/** A film played to its end: the end screen. */
const END: Step[] = [
  ['end screen', async (page) => {
    await page.evaluate(() => window.orbitTest.openPlayer('The Last Harbor'));
    await expect(page.locator('.player.started')).toBeVisible();
    await page.evaluate(() => window.orbitTest.status({ timePos: 3599.5, eof: true }));
    await page.evaluate(() => window.orbitTest.player({ kind: 'ended' }));
    await settle(page);
    return (await page.locator('.player.end-screen-on').count()) > 0;
  }],
];

/** A title page in one layout: a film, a show with episodes, each at its top and a window down. */
const TITLE: Step[] = [
  ['film', (page) => page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'))],
  ['film scrolled', (page) => scrollOutlet(page, 1)],
  ['show', (page) => page.evaluate(() => window.orbitTest.openTitle('Blackwater County'))],
  ['show scrolled', (page) => scrollOutlet(page, 1)],
  ['show scrolled 2', (page) => scrollOutlet(page, 2)],
];

const OTHER_SHAPE: Record<string, string> = { crimson: 'poster' };

// Each test walks many screens at three sizes (2560×1440 screenshots are slow on a failure).
test.describe.configure({ timeout: 300_000 });

for (const look of LOOKS) {
  test.describe(look, () => {
    test(`${look} home`, async ({ page }, info) => {
      await walk(page, info, `${look} home`, `look=${look}&room=home`, homeSteps);
    });
    test(`${look} home cards: other shape, small and large posters`, async ({ page }, info) => {
      const big = [SIZES[0]!, SIZES.at(-1)!];
      const shape = OTHER_SHAPE[look] ?? 'landscape';
      await walk(page, info, `${look} home ${shape} cards`, `look=${look}&room=home&${appearance({ rowStyle: shape })}`, homeSteps.slice(0, 4), big);
      for (const posterSize of ['small', 'large']) {
        await walk(page, info, `${look} home ${posterSize} posters`, `look=${look}&room=home&${appearance({ rowStyle: 'poster', posterSize })}`, [homeSteps[0]!, homeSteps[3]!], big);
      }
    });
    test(`${look} pages`, async ({ page }, info) => {
      await walk(page, info, `${look}`, `look=${look}&room=home`, [...ROOMS, ...SEARCH, ...GUIDE]);
    });
    test(`${look} title pages`, async ({ page }, info) => {
      for (const layout of ['classic', 'showcase', 'panel']) {
        await walk(page, info, `${look} title (${layout})`, `look=${look}&room=home&${appearance({ detailLayout: layout })}`, TITLE);
      }
    });
    test(`${look} library`, async ({ page }, info) => {
      await walk(page, info, `${look}`, `look=${look}&room=home`, LIBRARY);
    });
    test(`${look} settings`, async ({ page }, info) => {
      await walk(page, info, `${look}`, `look=${look}&room=home&set.settings.show-all=true`, SETTINGS);
    });
    test(`${look} popups`, async ({ page }, info) => {
      await walk(page, info, `${look}`, `look=${look}&room=home`, POPUPS);
    });
    test(`${look} player`, async ({ page }, info) => {
      await walk(page, info, `${look}`, `look=${look}&room=home`, [...PLAYER, ...END]);
    });
  });
}

// Once, not per Look: every hero style, every player preset, light, Arabic, the longest real titles, setup.
test('every hero style', async ({ page }, info) => {
  for (const heroStyle of ['card', 'cinematic', 'spotlight', 'carousel', 'split']) {
    await walk(page, info, `orbit hero ${heroStyle}`, `look=arc&room=home&${appearance({ heroStyle })}`, [homeSteps[0]!]);
  }
});
for (const preset of ['orbit', 'minimal', 'streaming', 'theater', 'cinema', 'compact', 'floating', 'tv', 'arc', 'stage', 'bar', 'pills', 'reel']) {
  test(`player preset ${preset}`, async ({ page }, info) => {
    await walk(page, info, `player ${preset}`, `room=home&set.player.layout=${encodeURIComponent(JSON.stringify({ preset, background: 'blur' }))}`, PLAYER);
  });
}
for (const [label, query] of [
  ['light', 'theme=light'],
  ['arabic', 'lang=ar'],
] as const) {
  test(`${label}: home, pages, library, title, popups`, async ({ page }, info) => {
    await walk(page, info, label, `look=arc&room=home&${query}`, [...homeSteps.slice(0, 1), ...ROOMS, ...SEARCH, ...LIBRARY.slice(0, 9), ...TITLE]);
  });
}
test('longest real titles', async ({ page }, info) => {
  await walk(page, info, 'odd titles', 'look=arc&room=home&odd-titles', [homeSteps[0]!, homeSteps[3]!, ...SEARCH]);
});
test('first-run setup', async ({ page }, info) => {
  const steps: Step[] = [0, 1, 2, 3, 4].map((n): Step => [`setup step ${n + 1}`, async (page) => {
    if (n === 0) return (await shown(page, '.onboard').count()) > 0;
    return tap(page, '.onboard-foot .button.primary');
  }]);
  await walk(page, info, 'setup', 'fresh', steps);
});

// The end screen at its largest at a middling window (150% at 1280×800 lays out as 1024×640, the 125% it has room for):
// the stars are sized for a TV and the column under the credits card is 22% of the window; the fifth star ran under
// the synopsis beside it.
test('largest end screen at 1280×800: the rating stars fit their column', async ({ page }, info) => {
  await walk(page, info, 'largest', `${LARGEST}&room=home`, END, [{ width: 1280, height: 800 }]);
});
