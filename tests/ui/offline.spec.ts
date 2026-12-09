/**
 * Offline (app-fixture.ts `offline`), and the connection coming back (`orbitTest.reconnect()`).
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 800 } });

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?offline&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

// Every rail fails together offline: the offline banner says so once, and the rows stay empty
// rather than each drawing its own error box, then come back with the connection.
test('offline rails stay quiet under the banner and come back with the connection', async ({ page }) => {
  await open(page, '');
  await page.evaluate(() => window.orbitTest.go('home'));
  expect(await page.locator('.outlet .rail-error').filter({ visible: true }).count(), 'no error box per row').toBe(0);
  const cards = () => page.locator('.outlet .home .rail .card').filter({ visible: true }).count();
  const offline = await cards();
  await page.evaluate(() => window.orbitTest.reconnect());
  await expect.poll(cards, { message: 'the rows load once the connection is back' }).toBeGreaterThan(offline);
});

// Pictures that failed offline come back with the connection: nothing redraws the hero or Continue Watching then.
test('artwork that failed offline loads once the connection is back', async ({ page }) => {
  await open(page, '');
  await page.evaluate(() => window.orbitTest.go('home'));
  const art = page.locator('.outlet .hero .hero-art.active, .outlet .continue-card .art').filter({ visible: true });
  await expect(page.locator('.outlet .hero .hero-art.active')).toHaveCount(1);
  expect(await page.locator('.outlet .hero .hero-art.loaded, .outlet .continue-card .art.loaded').count()).toBe(0);
  await page.evaluate(() => window.orbitTest.reconnect());
  await expect(page.locator('.outlet .hero .hero-art.active.loaded')).toBeVisible();
  await expect.poll(() => page.locator('.outlet .continue-card .art.loaded').count()).toBeGreaterThan(0);
  expect(await art.count()).toBeGreaterThan(1);
});

// A downloaded film's page can't load its details offline, but its saved copy still plays from there.
test("offline, a downloaded film's page still plays its copy", async ({ page }) => {
  await open(page, 'room=library');
  await page.locator('.outlet .card', { hasText: 'The Archivist' }).filter({ visible: true }).first().click();
  const failure = page.locator('.outlet .detail-failure').filter({ visible: true });
  await expect(failure).toBeVisible();
  await expect(failure.locator('button.primary')).toHaveText('Play');
  await failure.locator('button.primary').click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.some(([cmd]) => cmd === 'player_open'))).toBe(true);
});

// A row that hides itself (offline, or with nothing to show) was hidden only on Home: on Search, Discover and a
// title page its heading stayed, "Trending movies" over nothing. Hidden rows go wherever they are.
test('offline, rows on Search and Discover hide their headings with their cards', async ({ page }) => {
  for (const room of ['search', 'explore']) {
    await open(page, `room=${room}`);
    await page.waitForTimeout(1500);
    const shown = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.outlet .rail[hidden]')].filter((rail) => rail.checkVisibility({ visibilityProperty: true })).map((rail) => rail.querySelector('.rail-heading')?.textContent));
    expect(shown, room).toEqual([]);
  }
});

// Movies offline with nothing loaded: the whole filter bar (Popular / New / Featured, genres, the catalog source) stayed
// above "You're offline", controls that could do nothing. It steps aside until the connection is back, then returns
// with the titles.
test('offline Movies hides its filter bar until the connection is back', async ({ page }) => {
  await open(page, 'room=movies');
  await expect(page.locator('.outlet .grid-status').filter({ visible: true })).toContainText('offline');
  const bar = page.locator('.outlet .discover > .discover-bar');
  await expect(bar).toBeHidden();
  await page.evaluate(() => window.orbitTest.reconnect());
  await expect(bar).toBeVisible();
  await expect(page.locator('.outlet .discover .title-grid .card').first()).toBeVisible();
});

/** Whether two boxes share any pixels. */
const meet = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

// Crimson's Discover offline has no banner art, but the offline banner still floated over the top of the page as it
// does over Home's cinematic art: it covered "Discover" and its Customize button.
test('Crimson, Discover offline: the offline banner sits above the page heading, not on it', async ({ page }) => {
  await open(page, 'look=crimson&room=explore');
  const boxes = await page.evaluate(() => ({
    banner: document.querySelector('#app > .offline-banner')!.getBoundingClientRect().toJSON() as DOMRect,
    heading: [...document.querySelectorAll('h1.explore-title')].find((el) => el.checkVisibility({ visibilityProperty: true }))!.getBoundingClientRect().toJSON() as DOMRect,
  }));
  expect(meet(boxes.banner, boxes.heading), JSON.stringify(boxes)).toBe(false);
});

// Glass, offline, on Downloads (where offline starts): its own note stands in for the app's banner, but the page
// still gave up the room it keeps for the floating bar, so "Downloads" ran under the wordmark and its settings
// button under the window's buttons. Glass's bar is the Arc bar in clear glass (glass.css): its pages are
// `.ab-links`, and the whole capsule floats over the page, so the page starts below all of it. Wide and narrow.
test('Glass, Downloads offline: the page starts below the title bar and its pill', async ({ page }) => {
  await open(page, 'look=glass&room=downloads');
  for (const size of [{ width: 1280, height: 800 }, { width: 900, height: 600 }]) {
    await page.setViewportSize(size);
    await page.waitForTimeout(300);
    const boxes = await page.evaluate(() => {
      const of = (sel: string) => [...document.querySelectorAll(sel)].find((el) => el.checkVisibility({ visibilityProperty: true }))!.getBoundingClientRect().toJSON() as DOMRect;
      return { bar: of('#app > .titlebar .ab-capsule'), nav: of('.titlebar .ab-links'), caption: of('.caption-button'), wordmark: of('.titlebar [data-bar="home"]'), heading: of('.outlet .downloads h1, .outlet .downloads-title'), note: of('.downloads-offline'), settings: of('.outlet .downloads .button') };
    });
    for (const bar of ['bar', 'nav', 'caption', 'wordmark'] as const) {
      for (const part of ['heading', 'note', 'settings'] as const) expect(meet(boxes[bar], boxes[part]), `${size.width}: ${part} under the ${bar}`).toBe(false);
    }
  }
});
