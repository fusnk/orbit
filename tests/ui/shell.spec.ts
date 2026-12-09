/**
 * The app shell: the title bar and its nav in every Look, at narrow and wide windows, in a
 * language with long names (German) and a right-to-left one (Arabic).
 */
import { expect, test, type Page } from '@playwright/test';
import { lookQuery } from './setups';

async function openApp(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** Looks whose nav sits in the title bar's row, between the wordmark and the avatar (Orbit Arc's own bar: arc-bar.spec.ts; Afterglow's and Premiere's: bar-looks.spec.ts). */
const BAR_LOOKS = ['crimson'];

for (const look of BAR_LOOKS) {
  test(`${look}: the title bar's nav keeps clear of the wordmark and the avatar`, async ({ page }) => {
    const found: string[] = [];
    for (const lang of ['en', 'de', 'ar']) {
      await openApp(page, `look=${look}&lang=${lang}&room=movies`);
      for (const width of [900, 1100, 1280, 1920]) {
        await page.setViewportSize({ width, height: 720 });
        // nav.ts picks icons-only a frame after a resize.
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        const gaps = await page.evaluate(() => {
          const nav = document.querySelector('.titlebar nav.nav')!.getBoundingClientRect();
          const neighbours = [...document.querySelectorAll<HTMLElement>('.titlebar-start > *, .titlebar-tools > *')].filter((el) => el.offsetWidth > 0 && getComputedStyle(el).visibility !== 'hidden');
          return neighbours.map((el) => {
            const box = el.getBoundingClientRect();
            return { name: el.className, gap: Math.round(Math.max(box.left - nav.right, nav.left - box.right)) };
          });
        });
        for (const { name, gap } of gaps) if (gap < 8) found.push(`${lang} ${width}px: ${gap}px to .${name}`);
      }
    }
    expect(found).toEqual([]);
  });
}

for (const look of BAR_LOOKS) {
  test(`${look}: a nav item's focus ring isn't cut off by the scrolling nav`, async ({ page }) => {
    await openApp(page, `look=${look}&room=movies`);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    // Back, the wordmark, then the current page's nav item (roving tabindex).
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    await expect(page.locator('.nav-item.active')).toBeFocused();
    const cut = await page.evaluate(() => {
      const item = document.activeElement!;
      // How far the ring reaches outside the item: the widest outer (not inset) box-shadow spread.
      const outer = getComputedStyle(item)
        .boxShadow.split(/,(?![^(]*\))/)
        .filter((shadow) => !shadow.includes('inset'))
        .map((shadow) => Number(shadow.match(/(-?[\d.]+)px\s*$/)?.[1] ?? 0));
      const reach = Math.max(0, ...outer);
      const b = item.getBoundingClientRect();
      const nav = item.closest('nav')!.getBoundingClientRect();
      return Math.max(nav.left - (b.left - reach), b.right + reach - nav.right, nav.top - (b.top - reach), b.bottom + reach - nav.bottom);
    });
    expect(cut, 'px of the ring outside the nav, which clips it').toBeLessThanOrEqual(0);
  });
}

/** How far the focused element and its ring (outer box-shadow or outline) reach outside `container`'s visible box. */
async function ringOutside(page: Page, container: string): Promise<number> {
  return page.evaluate((container) => {
    const el = document.activeElement!;
    const cs = getComputedStyle(el);
    const shadows = cs.boxShadow
      .split(/,(?![^(]*\))/)
      .filter((shadow) => shadow !== 'none' && !shadow.includes('inset'))
      .map((shadow) => Number(shadow.match(/(-?[\d.]+)px\s*$/)?.[1] ?? 0));
    const outline = cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
    const reach = Math.max(0, outline, ...shadows);
    const b = el.getBoundingClientRect();
    const box = document.querySelector(container)!.getBoundingClientRect();
    return Math.max(box.left - (b.left - reach), b.right + reach - box.right, box.top - (b.top - reach), b.bottom + reach - box.bottom);
  }, container);
}

test('Quick settings: Tab past either end brings the control it wraps to into view, ring and all', async ({ page }) => {
  // Short enough that the panel scrolls.
  await page.setViewportSize({ width: 1280, height: 720 });
  await openApp(page, 'room=movies');
  await page.locator('[data-bar="settings"]').click();
  await expect(page.locator('.quick-panel')).toBeVisible();
  const found: string[] = [];
  // Through every control and around to the first again, then back the other way.
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press(key);
      const outside = await ringOutside(page, '.quick-panel');
      if (outside > 0) found.push(`${key} ${i}: ${await page.evaluate(() => document.activeElement!.textContent)} ${outside}px outside`);
    }
  }
  expect(found).toEqual([]);
});

test('Quick settings opens under its button in a short window, clear of the title bar', async ({ page }) => {
  // Taller than the room under the button: it scrolls there rather than climbing over the button and the window's own buttons.
  for (const [width, height] of [[1280, 720], [960, 600]] as const) {
    await page.setViewportSize({ width, height });
    await openApp(page, 'room=movies');
    await page.locator('[data-bar="settings"]').click();
    await expect(page.locator('.quick-panel')).toBeVisible();
    const gap = await page.evaluate(() => {
      const panel = document.querySelector('.quick-panel')!.getBoundingClientRect();
      const under = (sel: string) => Math.round(panel.top - document.querySelector(sel)!.getBoundingClientRect().bottom);
      return { button: under('[data-bar="settings"]'), caption: under('.titlebar .caption'), bottom: Math.round(innerHeight - panel.bottom) };
    });
    expect(gap.button, `${width}×${height}: under its button`).toBeGreaterThanOrEqual(0);
    expect(gap.caption, `${width}×${height}: under the window's buttons`).toBeGreaterThanOrEqual(0);
    expect(gap.bottom, `${width}×${height}: inside the window`).toBeGreaterThanOrEqual(0);
  }
});

test('Quick settings: every on/off tile is one height, whether its name takes one line or two', async ({ page }) => {
  await openApp(page, 'room=movies');
  await page.locator('[data-bar="settings"]').click();
  await expect(page.locator('.quick-panel')).toBeVisible();
  // The holiday switch along the bottom (in season only) is one line by design.
  const heights = await page.locator('.quick-tile:not(.quick-tile-wide)').evaluateAll((tiles) => tiles.map((tile) => `${tile.textContent!.trim()}: ${tile.getBoundingClientRect().height.toFixed(1)}`));
  expect(new Set(heights.map((line) => line.split(': ')[1])).size, heights.join(', ')).toBe(1);
});

test('New episodes: Play shows on the new ones, and on a seen one only when it is pointed at', async ({ page }) => {
  const item = (n: number, read: boolean) => ({ videoId: `tt9200005:2:${n}`, titleId: 'tt9200005', show: 'Northside Precinct', season: 2, episode: n, title: `Episode ${n}`, airedAt: Date.now() - n * 3_600_000, read });
  const seen = { checkedAt: Date.now(), items: [item(1, false), item(2, true)], follows: {} };
  await openApp(page, `room=movies&set.alerts.seen.main=${encodeURIComponent(JSON.stringify(seen))}`);
  await page.locator('[data-bar="alerts"]').click();
  const play = (n: number) => page.locator('.alerts-item').nth(n).locator('.alerts-play');
  const opacity = (n: number) => play(n).evaluate((el) => getComputedStyle(el).opacity);
  expect(await opacity(0)).toBe('1');
  await expect.poll(() => opacity(1)).toBe('0');
  await page.locator('.alerts-item').nth(1).hover();
  await expect.poll(() => opacity(1)).toBe('1');
});

for (const look of ['arc', 'crimson']) test(`Tonight: the moods are Time's height and fit on one line (${look})`, async ({ page }) => {
  // Crimson's own 46px for Home's chips also took Tonight's, wrapping them onto two lines.
  await openApp(page, `room=movies&look=${look}`);
  await page.locator('[data-bar="settings"]').click();
  await page.getByRole('button', { name: 'Tonight' }).click();
  const chips = page.locator('.tonight-moods .mood-chip');
  await expect(chips.first()).toBeVisible();
  const tops = await chips.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size, tops.join(', ')).toBe(1);
  const heights = await page.evaluate(() => [document.querySelector('.tonight .segment')!, document.querySelector('.tonight-moods .mood-chip')!].map((el) => Math.round(el.getBoundingClientRect().height)));
  expect(heights[1]).toBe(heights[0]);
});

test('Quick settings: every on/off tile has its disc and switch at the same height', async ({ page }) => {
  await openApp(page, 'room=movies');
  await page.locator('[data-bar="settings"]').click();
  await expect(page.locator('.quick-panel')).toBeVisible();
  // A two-line name ("Reduce visual effects") sat them 4px above the one-line tile beside it.
  const offsets = await page.locator('.quick-tile:not(.quick-tile-wide)').evaluateAll((tiles) =>
    tiles.map((tile) => {
      const top = tile.getBoundingClientRect().top;
      const at = (sel: string) => Math.round(tile.querySelector(sel)!.getBoundingClientRect().top - top);
      return `${tile.textContent!.trim()}: ${at('.quick-tile-icon')}/${at('.switch-track')}`;
    }),
  );
  expect(new Set(offsets.map((line) => line.split(': ')[1])).size, offsets.join(', ')).toBe(1);
});

test("Nav: a tooltip only where the page's name isn't shown", async ({ page }) => {
  // Five page loads, each a few seconds of unbundled modules from Vite: more than the default 30s on a busy runner.
  test.slow();
  const found: string[] = [];
  // Names shown: the top bar, the sidebar, the pill; icons only: the rail, a narrow top bar (its names don't fit
  // beside the wordmark and the avatar under about 1400px since the moon-marker nav).
  for (const [look, width, named] of [
    ['top-bar', 1600, true],
    ['largest', 1280, true],
    ['glass', 1280, true],
    ['rail', 1280, false],
    ['top-bar', 1280, false],
  ] as const) {
    await page.setViewportSize({ width, height: 720 });
    await openApp(page, `${lookQuery(look)}&room=movies`);
    const item = page.locator('.titlebar [data-room="series"]');
    await item.hover();
    const title = await item.getAttribute('title');
    if (named && title) found.push(`${look} ${width}px: "${title}" repeats the name beside it`);
    if (!named && !title) found.push(`${look} ${width}px: no tooltip on an icon`);
  }
  expect(found).toEqual([]);
});

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

/** The nav items and title bar buttons that `selector`'s box overlaps. */
async function covered(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const box = document.querySelector(selector)!.getBoundingClientRect();
    const hits: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('nav.nav .nav-item, .titlebar-start > *, .titlebar-tools > *')) {
      if (el.offsetWidth === 0 || getComputedStyle(el).visibility === 'hidden') continue;
      const b = el.getBoundingClientRect();
      if (Math.min(b.right, box.right) > Math.max(b.left, box.left) && Math.min(b.bottom, box.bottom) > Math.max(b.top, box.top)) hits.push(el.className);
    }
    return hits;
  }, selector);
}

for (const look of LOOKS) {
  test(`${look}: the offline and update banners keep clear of the nav, in both directions`, async ({ page }) => {
    // Four page loads (two languages, two widths): close to the default 30s on a busy runner.
    test.slow();
    const found: string[] = [];
    for (const lang of ['en', 'ar']) {
      for (const width of [1280, 900]) {
        await page.setViewportSize({ width, height: 720 });
        await page.context().setOffline(false);
        // Effects full, so Glass shows its liquid bar (its title bar floats over the page).
        await openApp(page, `look=${look}&lang=${lang}&room=movies&set.appearance={"effects":"full"}`);
        await page.context().setOffline(true);
        await expect(page.locator('.offline-banner:not(.update-banner)')).toBeVisible();
        for (const hit of await covered(page, '.offline-banner:not(.update-banner)')) found.push(`${lang} ${width}px: offline banner under .${hit}`);
        await page.context().setOffline(false);
        await page.evaluate(() => window.orbitTest.emit('update-ready', { version: '9.9.9' }));
        await expect(page.locator('.update-banner')).toBeVisible();
        for (const hit of await covered(page, '.update-banner')) found.push(`${lang} ${width}px: update banner under .${hit}`);
      }
    }
    expect(found).toEqual([]);
  });

  test(`${look}: a toast keeps clear of the nav`, async ({ page }) => {
    await openApp(page, `look=${look}&room=movies`);
    await page.evaluate(async () => {
      const { toast } = (await import('/src/components/toast.ts' as string)) as typeof import('../../src/components/toast');
      toast('Removed “The Lighthouse Keeper’s Cat” from My Library', { action: { label: 'Undo', run() {} } });
    });
    await expect(page.locator('.toast.show')).toBeVisible();
    // Where it settles after sliding up: its transition's end, not a guess at how long that takes.
    await page.locator('.toast').evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    expect(await covered(page, '.toast')).toEqual([]);
  });
}

// Glass's bar is Orbit Arc's bar in clear glass, floating over the page (glass.css): scrolled, the page runs on under
// it, all the way up, nothing faded or masked, and what's under the capsule shows through it (Harbor's bar, which
// as asked for). It used to fade the page out beside an older pill.
test('Glass, scrolled: the page runs on under the floating capsule and shows through it', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto('/tests/ui/app.html?look=glass&title=The Last Harbor');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const outlet = page.locator('.outlet').filter({ visible: true }).first();
  const seen = await page.evaluate(async () => {
    const o = [...document.querySelectorAll<HTMLElement>('.outlet')].find((el) => el.checkVisibility({ visibilityProperty: true }))!;
    o.scrollTop = 600;
    o.dispatchEvent(new Event('scroll'));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const header = document.querySelector<HTMLElement>('#app > .titlebar')!;
    const capsule = getComputedStyle(header.querySelector('.ab-capsule')!);
    const tint = /rgba?\(([^)]+)\)|oklab\(([^)]+)\)/.exec(capsule.backgroundColor);
    const alpha = Number(/\/\s*([\d.]+)/.exec(capsule.backgroundColor)?.[1] ?? (tint?.[1]?.split(',')[3] ?? 1));
    const blur = Number(/blur\(([\d.]+)px\)/.exec(capsule.backdropFilter)?.[1] ?? 0);
    return { mask: getComputedStyle(o).maskImage, floats: getComputedStyle(header).position, alpha, blur };
  });
  await expect(outlet).toHaveClass(/scrolled/);
  expect(seen.mask, 'nothing masks the page').toBe('none');
  expect(seen.floats, 'the bar floats over the page').toBe('absolute');
  expect(seen.alpha, 'a faint tint, not a slab').toBeLessThan(0.3);
  expect(seen.blur, 'a light blur at most').toBeLessThanOrEqual(2);
});

// A count pinned to the bell's shoulder covered most of the bell (two digits hid it) and, in Crimson's ringed
// circle, sat half outside the ring ("falling out the circle"). With news the circle grows into a pill
// holding the bell and the count side by side, inside the button and clear of the bell, in every Look.
// Orbit Arc's bar, and Glass's (the Arc bar in clear glass), show a dot instead (arc-bar.spec.ts).
for (const look of ['crimson', 'largest']) {
  for (const count of [3, 12]) {
    test(`${look}: the bell's count of ${count} sits inside its button and clear of the bell`, async ({ page }) => {
      const items = Array.from({ length: count }, (_, i) => ({ videoId: `tt9200005:2:${i + 1}`, titleId: 'tt9200005', show: 'Northside Precinct', season: 2, episode: i + 1, title: `Episode ${i + 1}`, airedAt: Date.now() - (i + 1) * 3_600_000, read: false }));
      const seen = { checkedAt: Date.now(), items, follows: {} };
      await openApp(page, `room=movies&${lookQuery(look)}&set.alerts.seen.main=${encodeURIComponent(JSON.stringify(seen))}`);
      await expect(page.locator('.alerts-badge')).toBeVisible();
      const box = await page.locator('[data-bar="alerts"]').evaluate((button) => {
        const of = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect;
        return { button: of(button), badge: of(button.querySelector('.alerts-badge')!), bell: of(button.querySelector('.icon')!) };
      });
      expect(box.badge.left, 'inside on the left').toBeGreaterThanOrEqual(box.button.left);
      expect(box.badge.right, 'inside on the right').toBeLessThanOrEqual(box.button.right);
      expect(box.badge.top, 'inside at the top').toBeGreaterThanOrEqual(box.button.top);
      expect(box.badge.bottom, 'inside at the foot').toBeLessThanOrEqual(box.button.bottom);
      const overlap = Math.max(0, Math.min(box.badge.right, box.bell.right) - Math.max(box.badge.left, box.bell.left)) * Math.max(0, Math.min(box.badge.bottom, box.bell.bottom) - Math.max(box.badge.top, box.bell.top));
      expect(overlap, 'the count covers none of the bell').toBe(0);
    });
  }
}

// Opened, then the window changes size (restored from maximized, snapped to half the screen): the menu or panel
// stayed where the old window put it, half off the new one or far from its button.
for (const [what, open, sel] of [
  ['the ⋯ menu', async (page: Page) => page.getByRole('button', { name: 'More actions' }).filter({ visible: true }).first().click(), '.menu'],
  ['Quick settings', async (page: Page) => page.locator('[data-bar="settings"]').click(), '.quick-panel'],
  ['the new episodes panel', async (page: Page) => page.locator('[data-bar="alerts"]').click(), '.alerts-panel'],
] as const) {
  test(`${what}: open while the window shrinks, it stays inside the window and by its button`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openApp(page, 'room=home&title=Blackwater County');
    await open(page);
    await expect(page.locator(sel)).toBeVisible();
    await page.setViewportSize({ width: 960, height: 600 });
    await expect.poll(() => page.locator(sel).evaluate((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; })).toBe(true);
  });
}

// A side drawer (Add to a list here) started 12px from the top, over minimize, maximize and close, and
// the scrim and the inert app put the title bar's own out of reach. Every Look, and right to left.
for (const look of [...BAR_LOOKS, 'glass']) {
  test(`${look}: a drawer leaves the window's buttons in sight and working`, async ({ page }) => {
    for (const lang of ['en', 'ar']) {
      await openApp(page, `look=${look}&lang=${lang}&room=movies`);
      await page.evaluate(async () => {
        const lists = (await import('/src/rooms/lists/lists.ts' as string)) as typeof import('../../src/rooms/lists/lists');
        lists.openListPicker({ id: 'tt0000001', type: 'movie', name: 'Test' } as Parameters<typeof lists.openListPicker>[0]);
      });
      const drawer = page.locator('.drawer.open');
      await expect(drawer).toBeVisible();
      const buttons = page.locator('.drawer-caption .caption-button');
      await expect(buttons).toHaveCount(3);
      const panel = (await drawer.boundingBox())!;
      for (const button of await buttons.all()) {
        const box = (await button.boundingBox())!;
        expect(box.y + box.height, `${lang}: the drawer starts below ${await button.getAttribute('aria-label')}`).toBeLessThanOrEqual(panel.y);
        const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.caption-button')?.getAttribute('aria-label') ?? null, [box.x + box.width / 2, box.y + box.height / 2]);
        expect(hit, `${lang}: nothing covers it`).toBe(await button.getAttribute('aria-label'));
      }
      // Where the title bar's own were.
      const own = (await page.locator('#app > .titlebar .caption').boundingBox())!;
      const set = (await page.locator('.drawer-caption').boundingBox())!;
      expect(Math.abs(own.x - set.x) + Math.abs(own.y - set.y)).toBeLessThan(1);
      await page.keyboard.press('Escape');
      await expect(page.locator('.drawer-caption')).toHaveCount(0);
    }
  });
}
