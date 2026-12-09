/**
 * What made Discover slow, kept from coming back (discover-perf-12-06):
 *
 * - Pages kept behind the one shown (router.ts `keep`) carried `visibility: hidden` and `inert`, both inherited,
 *   so every page change restyled every card of every kept page. They now carry neither, so nothing in them may be
 *   reachable: not by Tab, not by the arrows, and a focus pushed in from code doesn't scroll the page shown.
 * - A menu or the genre picker made the whole app `inert` (the same full restyle). The app now stays as it is under
 *   them, with a cover that catches the mouse: a click outside closes the menu and reaches nothing behind it.
 * - Crimson's faint-logo check decoded each backdrop on the main thread; the logos still come out dark as before.
 */
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(90_000);

async function open(page: Page, look: string, room = 'home') {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto(`/tests/ui/app.html?look=${look}&room=${room}&perf-catalog`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

const nav = (page: Page, room: string) => page.locator(`.titlebar [data-room="${room}"]`).filter({ visible: true }).first().click();

async function toMovies(page: Page) {
  await nav(page, 'movies');
  await expect(page.locator('.outlet > .discover.view-shown .title-grid > .card').first()).toBeVisible();
}

for (const look of ['arc', 'glass'] as const) {
  test(`${look}: a page kept behind Discover takes no restyle-wide styles and can't be reached`, async ({ page }) => {
    await open(page, look);
    await toMovies(page);
    const kept = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.outlet > :not(.view-shown)')].map((el) => ({
        name: el.className,
        visibility: getComputedStyle(el).visibility,
        inert: el.inert,
        hidden: el.getAttribute('aria-hidden'),
      })),
    );
    expect(kept.length, 'Home is kept behind Discover').toBeGreaterThan(0);
    for (const view of kept) {
      // Inherited by every element inside: the whole kept page restyled on every page change.
      expect(view.visibility, `${view.name}: no visibility: hidden`).toBe('visible');
      expect(view.inert, `${view.name}: not inert`).toBe(false);
      expect(view.hidden, `${view.name}: hidden from screen readers`).toBe('true');
    }

    // A focus pushed into a kept page from code is turned away, and the page shown stays where it was scrolled.
    const result = await page.evaluate(async () => {
      const outlet = document.querySelector<HTMLElement>('.outlet')!;
      outlet.scrollTop = 500;
      // Settled: nothing else moving it.
      for (let last = -1; outlet.scrollTop !== last; ) {
        last = outlet.scrollTop;
        await new Promise((r) => setTimeout(r, 150));
      }
      const before = outlet.scrollTop;
      document.querySelector<HTMLElement>('.outlet > :not(.view-shown) :is(button, a[href])')!.focus();
      await new Promise((r) => setTimeout(r, 100));
      return { before, after: outlet.scrollTop, inKept: !!document.activeElement?.closest('.outlet > :not(.view-shown)') };
    });
    expect(result.inKept, 'focus pushed into a kept page is turned away').toBe(false);
    expect(result.after, 'the page shown stays scrolled').toBe(result.before);

    // Tab and Shift+Tab, all the way round, never stop in a kept page.
    await page.locator('.outlet > .discover.view-shown .title-grid > .card').first().focus();
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press(key);
        const inKept = await page.evaluate(() => !!document.activeElement?.closest('.outlet > :not(.view-shown)'));
        expect(inKept, `${key} #${i + 1} stays out of kept pages`).toBe(false);
      }
    }

    // Arrow keys from a card don't reach a kept page either.
    await page.locator('.outlet > .discover.view-shown .title-grid > .card').first().focus();
    for (const key of ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowUp', 'ArrowUp']) {
      await page.keyboard.press(key);
      expect(await page.evaluate(() => !!document.activeElement?.closest('.outlet > :not(.view-shown)')), `${key} stays out`).toBe(false);
    }

  });

  test(`${look}: a card's menu leaves the app as it is, and a click outside reaches nothing behind it`, async ({ page }) => {
    await open(page, look);
    await toMovies(page);
    const cards = page.locator('.outlet > .discover.view-shown .title-grid > .card');
    await cards.first().click({ button: 'right' });
    await expect(page.locator('.menu')).toBeVisible();
    expect(await page.evaluate(() => document.getElementById('app')!.inert), 'the app is not made inert under a menu').toBe(false);

    // The wheel over the page behind doesn't scroll it, as when the app was inert.
    const outlet = page.locator('.outlet');
    const top = await outlet.evaluate((el) => el.scrollTop);
    const box = (await cards.nth(5).boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(400);
    expect(await outlet.evaluate((el) => el.scrollTop), 'no scroll behind an open menu').toBe(top);

    // A click on another card closes the menu, and doesn't open that card.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.menu')).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => !!document.querySelector('.outlet > .view-shown.detail')), 'no title page opened').toBe(false);
    expect(await page.evaluate(() => !!document.querySelector('.layer-cover')), 'the cover is gone').toBe(false);

    // Once it's gone the page takes the mouse again.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('.outlet > .view-shown.detail')).toBeVisible();
  });
}

test("crimson: logo cards read logos through Rust, and dark logos still come out dark", async ({ page }) => {
  await open(page, 'crimson');
  await toMovies(page);
  await expect
    .poll(() => page.evaluate(() => document.querySelectorAll('.outlet > .discover.view-shown .landscape-logo-img.logo-dark').length), { timeout: 15_000 })
    .toBeGreaterThan(0);
  const read = await page.evaluate(() =>
    window.orbitTest.calls.filter(([cmd, args]) => cmd === 'art_fetch' && /perfart\.orbit\.test\/logo\//.test(String((args as { url?: string }).url))).length,
  );
  expect(read, 'logos read through art_fetch').toBeGreaterThan(0);
});

// Each card is its own stacking group (styles.css `.card`): its logo, corner badges and quick buttons carry a
// z-index, and stacked page-wide they made Chromium re-sort every card's pieces against each other on each hover
// (about 50 ms a frame in Crimson's grid). A Look that takes it away brings that back.
for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow'] as const) {
  test(`${look}: every card keeps its raised pieces inside its own stacking group`, async ({ page }) => {
    await open(page, look);
    await toMovies(page);
    const loose = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.outlet .card')]
        .filter((card) => getComputedStyle(card).isolation !== 'isolate')
        .map((card) => card.className)
        .slice(0, 5),
    );
    expect(loose, 'cards stacked page-wide').toEqual([]);
    expect(await page.locator('.outlet .card').count()).toBeGreaterThan(20);
  });
}

// A fast flick down a long grid asked for every backdrop it went by, and the cards on screen when it stopped waited
// behind all of them (blank for 15 s and more, a few thousand cards down). A backdrop scrolled out of reach before it
// came is let go of (cards.ts `letGo`), and asked for again when its card comes back.
test('crimson: backdrops flown past are let go of, and come back when their cards do', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  // Backdrops take 30 s: none comes during the test, so each is either still asked for or let go of.
  await page.goto('/tests/ui/app.html?look=crimson&room=home&perf-catalog&slow-art=30000');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await toMovies(page);
  const outlet = page.locator('.outlet');
  const box = (await outlet.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const cards = () => page.locator('.outlet > .discover.view-shown .title-grid > .card').count();
  while ((await cards()) < 500) {
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(800);
  const asked = () =>
    page.evaluate(() => {
      const view = document.querySelector('.outlet')!.getBoundingClientRect();
      const arts = [...document.querySelectorAll<HTMLImageElement>('.outlet > .discover.view-shown .title-grid > .card img.art')];
      const far = arts.filter((img) => img.getBoundingClientRect().bottom < view.top - 2 * view.height);
      const near = arts.filter((img) => {
        const r = img.getBoundingClientRect();
        return r.bottom > view.top && r.top < view.bottom;
      });
      return { far: far.length, farAsked: far.filter((img) => img.hasAttribute('src')).length, near: near.length, nearAsked: near.filter((img) => img.hasAttribute('src')).length };
    });
  const deep = await asked();
  expect(deep.far, 'cards scrolled past').toBeGreaterThan(200);
  expect(deep.farAsked, 'backdrops still downloading far above').toBe(0);
  expect(deep.near, 'cards on screen').toBeGreaterThan(5);
  expect(deep.nearAsked, 'backdrops on screen asked for').toBe(deep.near);

  await outlet.evaluate((el) => el.scrollTo({ top: 0 }));
  await page.waitForTimeout(800);
  const top = await asked();
  expect(top.nearAsked, 'asked for again on coming back').toBe(top.near);
});

// The same for the logos over Crimson's backdrops: each card's logo was asked for once its card came near and never
// let go of, so after a fast flick a thousand logos still downloading held up the backdrops on screen (blank for
// seconds on a real image host). A logo flown past before it came is let go of too, and comes back with its card.
test('crimson: logos flown past are let go of, and come back when their cards do', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  // Logos (and posters) take 30 s: none comes during the test, so each is either still asked for or let go of.
  await page.goto('/tests/ui/app.html?look=crimson&room=home&perf-catalog&slow-cards=30000');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await toMovies(page);
  const outlet = page.locator('.outlet');
  const box = (await outlet.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const cards = () => page.locator('.outlet > .discover.view-shown .title-grid > .card').count();
  while ((await cards()) < 500) {
    await page.mouse.wheel(0, 3000);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(800);
  const asked = () =>
    page.evaluate(() => {
      const view = document.querySelector('.outlet')!.getBoundingClientRect();
      const logos = [...document.querySelectorAll<HTMLImageElement>('.outlet > .discover.view-shown .title-grid > .card img.landscape-logo-img')];
      const cardOf = (img: HTMLImageElement) => img.closest('.card')!.getBoundingClientRect();
      const far = logos.filter((img) => cardOf(img).bottom < view.top - 2 * view.height);
      const near = [...document.querySelectorAll<HTMLElement>('.outlet > .discover.view-shown .title-grid > .card')].filter((card) => {
        const r = card.getBoundingClientRect();
        return r.bottom > view.top && r.top < view.bottom && card.querySelector('.landscape-logo-img');
      });
      return {
        far: far.length,
        farAsked: far.filter((img) => img.hasAttribute('src')).length,
        near: near.length,
        nearAsked: near.filter((card) => card.querySelector('img.landscape-logo-img')!.hasAttribute('src')).length,
      };
    });
  const deep = await asked();
  expect(deep.far, 'logos scrolled past').toBeGreaterThan(100);
  expect(deep.farAsked, 'logos still downloading far above').toBe(0);
  expect(deep.near, 'logo cards on screen').toBeGreaterThan(5);
  expect(deep.nearAsked, 'logos on screen asked for').toBe(deep.near);

  await outlet.evaluate((el) => el.scrollTo({ top: 0 }));
  await page.waitForTimeout(800);
  const top = await asked();
  expect(top.near, 'logo cards on screen at the top').toBeGreaterThan(5);
  expect(top.nearAsked, 'asked for again on coming back').toBe(top.near);
});

// A flick down the grid asked for (and then let go of) the backdrop and logo of every card it went by: on a real art
// host a thousand downloads begun and cancelled, which it answered by dropping the connection. While the grid flies
// past nothing is asked for; once it slows, the cards then near the screen are.
test('crimson: a fast flick asks for no pictures on the way, only those where it lands', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/ui/app.html?look=crimson&room=home&perf-catalog&slow-art=30000&slow-cards=30000');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await toMovies(page);
  await page.waitForTimeout(500);
  let asked = 0;
  page.on('request', (request) => {
    if (/perfart\.orbit\.test\/(background|logo)\//.test(request.url())) asked++;
  });
  // One unbroken flick, a frame at a time (as a trackpad's or a scrollbar's), run in the page so the test's own
  // round trips can't pause it long enough to land on the way.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const outlet = document.querySelector('.outlet')!;
        const step = () => {
          outlet.scrollBy({ top: 600 });
          if (document.querySelectorAll('.outlet > .discover.view-shown .title-grid > .card').length >= 500) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
  const inFlight = asked;
  await page.waitForTimeout(1000);
  const onScreen = await page.evaluate(() => {
    const view = document.querySelector('.outlet')!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>('.outlet > .discover.view-shown .title-grid > .card')].filter((card) => {
      const r = card.getBoundingClientRect();
      return r.bottom > view.top && r.top < view.bottom;
    }).length;
  });
  expect(onScreen).toBeGreaterThan(5);
  // A screen or two of cards around where it landed (backdrop and logo each), not the hundreds it went by.
  expect(inFlight, 'pictures asked for while flying past').toBeLessThan(onScreen * 4);
  expect(asked, 'pictures asked for once landed').toBeLessThan(onScreen * 8);
  expect(asked - inFlight, 'the cards it landed on asked for').toBeGreaterThan(0);
});

// A flick slow enough that each card stays on screen a quarter of a second (as a wheel flick on a 4K screen) asked
// for a picture for every card it went by (the moment a card must stay on screen to be asked for passed), 1,200
// of them, which held up the ones where it landed: a fifth still empty 5 s after it stopped.
test('crimson: a flick at five screens a second asks for no pictures on the way', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/ui/app.html?look=crimson&room=home&perf-catalog&slow-art=30000&slow-cards=30000');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await toMovies(page);
  await page.waitForTimeout(500);
  let asked = 0;
  page.on('request', (request) => {
    if (/perfart\.orbit\.test\/(background|logo)\//.test(request.url())) asked++;
  });
  const onScreen = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const outlet = document.querySelector('.outlet')!;
        const perSecond = outlet.clientHeight * 5;
        const start = performance.now();
        let last = start;
        const step = (now: number) => {
          outlet.scrollBy({ top: (perSecond * (now - last)) / 1000 });
          last = now;
          if (now - start < 2000) return void requestAnimationFrame(step);
          const view = outlet.getBoundingClientRect();
          resolve(
            [...document.querySelectorAll<HTMLElement>('.outlet > .discover.view-shown .title-grid > .card')].filter((card) => {
              const r = card.getBoundingClientRect();
              return r.bottom > view.top && r.top < view.bottom;
            }).length,
          );
        };
        requestAnimationFrame(step);
      }),
  );
  expect(onScreen).toBeGreaterThan(5);
  // Ten screens went by: no more than the screen or so it started on and the one it is on now.
  expect(asked, 'pictures asked for while going by at five screens a second').toBeLessThan(onScreen * 4);
});

// An art host that drops its connection fails every picture on it at once; those cards stayed black for good (a
// failed picture was taken away while online). Each is tried again, and comes.
test('crimson: pictures that fail once while online are asked for again and come', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/ui/app.html?look=crimson&room=home&perf-catalog&flaky-art');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await toMovies(page);
  const shown = () =>
    page.evaluate(() => {
      const view = document.querySelector('.outlet')!.getBoundingClientRect();
      const on = [...document.querySelectorAll<HTMLElement>('.outlet > .discover.view-shown .title-grid > .card')].filter((card) => {
        const r = card.getBoundingClientRect();
        return r.bottom > view.top && r.top < view.bottom;
      });
      const drawn = on.filter((card) => {
        const img = card.querySelector<HTMLImageElement>('img.art');
        return !!img && img.complete && img.naturalWidth > 0;
      });
      return { on: on.length, drawn: drawn.length };
    });
  await expect.poll(async () => (await shown()).on).toBeGreaterThan(5);
  await expect.poll(async () => { const s = await shown(); return s.drawn === s.on; }, { message: 'every card on screen drawn', timeout: 10_000 }).toBe(true);
});

// Holding pictures back while the grid moves fast left a steady scroll (a held wheel, about two screens a second)
// showing only names until it stopped. A card that stays on screen a moment is asked for while it still moves.
test('crimson: a steady fast scroll fills the cards on screen as it goes', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/tests/ui/app.html?look=crimson&room=home&perf-catalog');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await toMovies(page);
  await page.waitForTimeout(500);
  // Two screens a second for 3 s, measured 2.5 s in, while it still moves.
  const mid = await page.evaluate(
    () =>
      new Promise<{ on: number; asked: number }>((resolve) => {
        const outlet = document.querySelector('.outlet')!;
        const perSecond = outlet.clientHeight * 2;
        const start = performance.now();
        let last = start;
        let result: { on: number; asked: number } | null = null;
        const step = (now: number) => {
          outlet.scrollBy({ top: (perSecond * (now - last)) / 1000 });
          last = now;
          if (!result && now - start > 2500) {
            const view = outlet.getBoundingClientRect();
            // The upper third came in a good while ago (well past the moment a card must stay on screen).
            const upper = [...document.querySelectorAll<HTMLElement>('.outlet > .discover.view-shown .title-grid > .card')].filter((card) => {
              const r = card.getBoundingClientRect();
              return r.top >= view.top && r.bottom < view.top + view.height / 3;
            });
            result = { on: upper.length, asked: upper.filter((card) => card.querySelector('img.art')?.hasAttribute('src')).length };
          }
          if (now - start < 3000) requestAnimationFrame(step);
          else resolve(result!);
        };
        requestAnimationFrame(step);
      }),
  );
  expect(mid.on).toBeGreaterThan(5);
  expect(mid.asked, 'cards on the upper third of the screen asked for mid-scroll').toBe(mid.on);
});
