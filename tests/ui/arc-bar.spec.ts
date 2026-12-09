/**
 * The Orbit Arc Look's own bar (src/app/arc-bar.ts, the floating bar design): one capsule in the middle with
 * the window's buttons inside it, nothing in it overlapping anything else, at every window size, with every page
 * on, in a language with long names (German) and a right-to-left one (Arabic). And its Home banner (home.css).
 */
import { expect, test, type Page } from '@playwright/test';
import { set } from './setups';

const ALL_PAGES = ['home', 'movies', 'series', 'anime', 'explore', 'live', 'library', 'downloads', 'addons', 'search'].map((id) => ({ id, label: null, hidden: false }));
const allPages = `set.nav.anime=true&${set('theme.layout', { position: 'arc', side: 'start', align: 'start', place: 'top', items: ALL_PAGES })}`;

async function openApp(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?look=arc&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

const frames = (page: Page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

/** Every visible part of the bar that mustn't touch another, with its box (pages clipped to the capsule's scroller). */
function parts(page: Page) {
  return page.evaluate(() => {
    const links = document.querySelector('.ab-links')!.getBoundingClientRect();
    const seen = (el: Element) => (el as HTMLElement).offsetWidth > 0 && !(el as HTMLElement).hidden;
    const list: { name: string; left: number; right: number; top: number; bottom: number }[] = [];
    const add = (name: string, el: Element) => {
      const b = el.getBoundingClientRect();
      list.push({ name, left: b.left, right: b.right, top: b.top, bottom: b.bottom });
    };
    for (const el of document.querySelectorAll('.arc-bar :is(.ab-back, .ab-brand, .ab-actions > *, .caption)')) if (seen(el)) add(el.className || el.tagName, el);
    for (const tab of document.querySelectorAll<HTMLElement>('.ab-tab')) {
      if (!seen(tab)) continue;
      const b = tab.getBoundingClientRect();
      // Scrolled out of the capsule's view: not drawn there.
      const left = Math.max(b.left, links.left);
      const right = Math.min(b.right, links.right);
      if (right - left > 1) list.push({ name: `tab ${tab.dataset.room}`, left, right, top: b.top, bottom: b.bottom });
    }
    return list;
  });
}

for (const lang of ['en', 'de', 'ar']) {
  test(`${lang}: nothing in the Arc bar overlaps anything else, every page on, 960 to 2560 wide`, async ({ page }) => {
    await openApp(page, `lang=${lang}&room=movies&${allPages}`);
    const found: string[] = [];
    for (const width of [960, 1100, 1280, 1600, 1920, 2560]) {
      await page.setViewportSize({ width, height: 720 });
      await frames(page);
      await frames(page);
      const list = await parts(page);
      for (const [i, a] of list.entries()) {
        for (const b of list.slice(i + 1)) {
          const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (x > 0 && y > 0) found.push(`${width}px: ${a.name} over ${b.name} by ${Math.round(x)}px`);
        }
        if (a.left < 0 || a.right > width) found.push(`${width}px: ${a.name} off the window`);
      }
    }
    expect(found).toEqual([]);
  });
}

test("the capsule is the design's: centred, 13px down, 56px tall, up to 1398px wide, the window's buttons at its end", async ({ page }) => {
  for (const query of ['room=home', `room=home&${allPages}`]) {
    await openApp(page, query);
    for (const width of [1280, 1920, 2560]) {
      await page.setViewportSize({ width, height: 1080 });
      await frames(page);
      const m = await page.evaluate(() => {
        const capsule = document.querySelector('.ab-capsule')!.getBoundingClientRect();
        const caption = document.querySelector('.ab-capsule > .caption');
        const buttons = [...document.querySelectorAll('.ab-capsule .caption-button')].map((b) => b.getBoundingClientRect());
        return { left: capsule.left, right: innerWidth - capsule.right, top: capsule.top, height: capsule.height, width: capsule.width, inside: !!caption && buttons.length === 3 && buttons.every((b) => b.left >= capsule.left && b.right <= capsule.right), endRoom: capsule.right - buttons.at(-1)!.right };
      });
      expect(Math.abs(m.left - m.right), `${width}px: centred`).toBeLessThanOrEqual(1);
      expect(m.top).toBe(13);
      expect(m.height).toBe(56);
      expect(m.width, `${width}px: width`).toBeLessThanOrEqual(Math.min(1398, width - 32));
      expect(m.inside, `${width}px: minimize, maximize and close inside the capsule`).toBe(true);
      expect(m.endRoom, `${width}px: room after close`).toBeLessThanOrEqual(16);
    }
  }
});

// Five pages left the full-width capsule with an empty run between My Library and the buttons; it now
// hugs what's in it, so the widest space inside is the set gap between the pages and the buttons.
const yourPages = set('theme.layout', { position: 'arc', side: 'start', align: 'start', place: 'top', items: ['home', 'movies', 'series', 'explore', 'library', 'search'].map((id) => ({ id, label: null, hidden: false })).concat(['anime', 'live'].map((id) => ({ id, label: null, hidden: true }))) });
for (const lang of ['en', 'ar'])
  for (const [pages, query] of [
    ['five pages', yourPages],
    ['every page', allPages],
  ] as const)
    test(`${lang}, ${pages}: no empty run inside the capsule, 1280 to 2560 wide`, async ({ page }) => {
      await openApp(page, `lang=${lang}&room=home&${query}`);
      for (const width of [1280, 1920, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        await frames(page);
        await frames(page);
        const m = await page.evaluate(() => {
          const shown = (el: Element) => (el as HTMLElement).offsetWidth > 0;
          const boxes = [...document.querySelectorAll('.ab-capsule :is(.ab-brand, .ab-divider, .ab-tab, .ab-actions > *, .caption-button)')]
            .filter(shown)
            .map((el) => el.getBoundingClientRect())
            .sort((a, b) => a.left - b.left);
          let widest = 0;
          for (let i = 1; i < boxes.length; i++) widest = Math.max(widest, boxes[i]!.left - boxes[i - 1]!.right);
          const capsule = document.querySelector('.ab-capsule')!.getBoundingClientRect();
          const gap = document.querySelector('.ab-gap')!;
          // The set gap (arc-bar.css): --space-8.
          return { widest, gap: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-8')), drawn: gap.getBoundingClientRect().width, offCentre: Math.abs(capsule.left - (innerWidth - capsule.right)), max: capsule.width <= 1398 };
        });
        expect(m.drawn, `${width}px: the pages and the buttons keep the set gap`).toBeCloseTo(m.gap, 0);
        expect(m.widest, `${width}px: the widest space between two things in the capsule`).toBeLessThanOrEqual(m.gap + 0.5);
        expect(m.offCentre, `${width}px: centred`).toBeLessThanOrEqual(1);
        expect(m.max, `${width}px: at most 1398px`).toBe(true);
      }
    });

test('the round button and the bare icons show their icons, and the bell its dot with news', async ({ page }) => {
  const items = Array.from({ length: 3 }, (_, i) => ({ videoId: `tt9200005:2:${i + 1}`, titleId: 'tt9200005', show: 'Northside Precinct', season: 2, episode: i + 1, title: `Episode ${i + 1}`, airedAt: Date.now() - (i + 1) * 3_600_000, read: false }));
  await openApp(page, `room=movies&set.alerts.seen.main=${encodeURIComponent(JSON.stringify({ checkedAt: Date.now(), items, follows: {} }))}`);
  await expect(page.locator('.ab-dot')).toBeVisible();
  const rounds = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.ab-actions :is(.ab-round, .ab-icon)')].map((button) => {
      const b = button.getBoundingClientRect();
      const svg = button.querySelector('svg')!.getBoundingClientRect();
      const dot = button.querySelector('.ab-dot:not([hidden])')?.getBoundingClientRect();
      return { name: button.dataset.bar ?? button.dataset.room, size: [b.width, b.height], icon: svg.width, centred: Math.abs(svg.left + svg.width / 2 - (b.left + b.width / 2)) < 1 && Math.abs(svg.top + svg.height / 2 - (b.top + b.height / 2)) < 1, dotInside: !dot || (dot.left >= b.left && dot.right <= b.right && dot.top >= b.top && dot.bottom <= b.bottom) };
    }),
  );
  expect(rounds.map((r) => r.name)).toEqual(['profiles', 'search', 'alerts']);
  for (const r of rounds) {
    expect(r.size, r.name).toEqual([38, 38]);
    expect(r.icon, r.name).toBe(15);
    expect(r.centred, `${r.name}: icon in the middle`).toBe(true);
    expect(r.dotInside, `${r.name}: dot inside the circle`).toBe(true);
  }
});

test('the current page is marked, Search and Settings included, and hidden pages leave the bar', async ({ page }) => {
  // Discover turned off by the person (Theme Studio); Addons is off by default.
  await openApp(page, `room=movies&${set('theme.layout', { position: 'arc', side: 'start', align: 'start', place: 'top', items: [{ id: 'explore', label: null, hidden: true }] })}`);
  await expect(page.locator('.ab-tab.active')).toHaveAttribute('data-room', 'movies');
  for (const id of ['explore', 'addons']) await expect(page.locator(`.ab-tab[data-room="${id}"]`)).toBeHidden();
  await expect(page.locator('.ab-tab[data-room="library"]')).toBeVisible();
  await page.locator('.titlebar [data-room="search"]').click();
  await expect(page.locator('.ab-icon[data-room="search"]')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.ab-tab.active')).toHaveCount(0);
  await page.keyboard.press('Control+Comma');
  await expect(page.locator('.ab-profile')).toHaveAttribute('aria-current', 'page');
});

test('the profile chip opens Quick settings, the bell its panel, the round button the profile picker', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.locator('[data-bar="settings"]').click();
  await expect(page.locator('.quick-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('[data-bar="alerts"]').click();
  await expect(page.locator('.alerts-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('[data-bar="profiles"]').click();
  await expect(page.locator('[data-focus-id="kids"]')).toBeVisible();
});

test("a page's keyboard ring stays whole, scrolled pages included", async ({ page }) => {
  await openApp(page, `room=movies&${allPages}`);
  for (const width of [960, 1920]) {
    await page.setViewportSize({ width, height: 720 });
    await frames(page);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.locator('.ab-tab.active').focus();
    await page.keyboard.press('ArrowRight');
    const ring = await page.evaluate(() => {
      const item = document.activeElement as HTMLElement;
      const style = getComputedStyle(item);
      const reach = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
      const b = item.getBoundingClientRect();
      const clip = getComputedStyle(item.parentElement!).overflowX === 'visible' ? document.querySelector('.ab-capsule')!.getBoundingClientRect() : item.parentElement!.getBoundingClientRect();
      return { room: item.dataset.room, style: style.outlineStyle, cut: Math.max(clip.left - (b.left - reach), b.right + reach - clip.right) };
    });
    expect(ring.room, `${width}px: Right moved along the pages`).toBe('series');
    expect(ring.style).toBe('solid');
    expect(ring.cut, `${width}px: px of the ring cut off`).toBeLessThanOrEqual(0);
  }
});

test('the Arc bar comes and goes with the Arc layout', async ({ page }) => {
  await openApp(page, 'room=home');
  await expect(page.locator('#app > .titlebar.arc-bar')).toHaveCount(1);
  await page.evaluate(async () => {
    const { applyNavLayout } = (await import('/src/theme/layout.ts' as string)) as typeof import('../../src/theme/layout');
    applyNavLayout({ position: 'top', side: 'start', align: 'center', place: 'top', items: [] });
  });
  await expect(page.locator('#app > .titlebar.arc-bar')).toHaveCount(0);
  await expect(page.locator('#app > .titlebar nav.nav')).toHaveCount(1);
  await expect(page.locator('#app > .titlebar')).toHaveCount(1);
});

test("Home's banner is the design's inset card: 40px in, 420px tall at 1920, its dots and Edit Home under it, steady as slides change", async ({ page }) => {
  await openApp(page, 'room=home');
  const measure = () =>
    page.evaluate(() => {
      const hero = document.querySelector('.home .hero')!.getBoundingClientRect();
      const dots = document.querySelector('.home .hero-dots')!.getBoundingClientRect();
      const edit = document.querySelector('.home-customize')!.getBoundingClientRect();
      const content = document.querySelector('.home .hero-content')!.getBoundingClientRect();
      const details = document.querySelector<HTMLElement>('.home .hero-details')!;
      return { left: hero.left, right: innerWidth - hero.right, top: hero.top, height: hero.height, dotsBelow: dots.top - hero.bottom, editBelow: edit.top - hero.bottom, textInside: content.bottom <= hero.bottom - 8, details: details.offsetWidth };
    });
  const first = await measure();
  expect(first).toMatchObject({ left: 40, right: 40, top: 84, height: 420, textInside: true, details: 0 });
  expect(first.dotsBelow).toBeGreaterThanOrEqual(0);
  expect(first.editBelow).toBeGreaterThanOrEqual(0);
  // Every slide keeps the card's height (the page below never jumps) and its text inside.
  for (const dot of await page.locator('.home .hero-dot').all()) {
    await dot.click();
    const m = await measure();
    expect(m.height).toBe(420);
    expect(m.textInside).toBe(true);
  }
  await page.locator('.home .hero-title').click();
  await expect(page.locator('.outlet .detail')).toBeVisible();
});
