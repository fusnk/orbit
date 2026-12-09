/**
 * A card the mouse rests on gets its title page ready (rooms/detail/warm.ts): the details, TMDB's text and the
 * banner's picture are asked for before the click, so the page opens with its banner at once. A mouse passing
 * over a row asks for nothing. (Held back while the player shows, hidden or offline: warm.test.ts.)
 */
import { expect, test, type Page } from '@playwright/test';

// Real-world delays: an addon's details and TMDB take a few hundred milliseconds, a banner picture too.
const SLOW = '&fail.addon_request=slow:400&fail.tmdb_*=slow:350&slow-art=300';

async function home(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?room=home${SLOW}${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(() => window.orbitTest.settled(15000));
  await page.locator('.outlet').evaluate((el) => el.scrollBy(0, 700));
  await page.waitForTimeout(300);
}

/** Cards fully on screen whose titles nothing has asked about yet. */
async function coldCards(page: Page, count: number): Promise<{ id: string; x: number; y: number }[]> {
  return page.evaluate((count) => {
    const asked = JSON.stringify(window.orbitTest.calls);
    return [...document.querySelectorAll<HTMLElement>('.outlet > .view-shown .poster-card')]
      .map((card) => ({ card, box: card.getBoundingClientRect(), id: card.dataset.focusId!.slice('poster:'.length) }))
      .filter(({ box, id }) => box.width > 40 && box.top > 80 && box.bottom < innerHeight - 10 && box.left >= 0 && box.right <= innerWidth && !asked.includes(id))
      .slice(0, count)
      .map(({ box, id }) => ({ id, x: box.left + box.width / 2, y: box.top + box.height / 2 }));
  }, count);
}

const askedAbout = (page: Page, id: string) => page.evaluate((id) => window.orbitTest.calls.filter(([cmd, args]) => /^(addon_request|tmdb_)/.test(cmd) && JSON.stringify(args).includes(id)).map(([cmd]) => cmd), id);

/** From the next click: ms until a title page shows its banner with its picture drawn (-1: not within 5 s). */
async function armBannerTimer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { bannerAt?: number };
    delete w.bannerAt;
    document.addEventListener('click', () => {
      const start = performance.now();
      const frame = () => {
        const view = document.querySelector('.outlet > .view-shown');
        const art = view?.querySelector<HTMLImageElement>('.detail-art');
        if (view?.classList.contains('detail') && !view.classList.contains('hero-pending') && art?.complete && art.naturalWidth) w.bannerAt = performance.now() - start;
        else if (performance.now() - start < 5000) requestAnimationFrame(frame);
        else w.bannerAt = -1;
      };
      requestAnimationFrame(frame);
    }, { once: true, capture: true });
  });
}
const bannerAt = async (page: Page) => {
  await page.waitForFunction(() => (window as unknown as { bannerAt?: number }).bannerAt !== undefined);
  return page.evaluate(() => (window as unknown as { bannerAt: number }).bannerAt);
};

test('a card rested on opens its page with the banner showing at once, with its own picture', async ({ page }) => {
  await home(page);
  const [card, other] = await coldCards(page, 2);
  // Another title warmed first: its picture must never show on this one's page.
  await page.mouse.move(other!.x, other!.y, { steps: 4 });
  await page.waitForTimeout(1500);
  await page.mouse.move(card!.x, card!.y, { steps: 4 });
  // Rested on: its details and TMDB's text are asked for before any click.
  await expect.poll(() => askedAbout(page, card!.id)).toEqual(expect.arrayContaining(['addon_request', 'tmdb_extras']));
  await page.waitForTimeout(1500);
  await armBannerTimer(page);
  await page.mouse.down();
  await page.mouse.up();
  const at = await bannerAt(page);
  // Without the warm-up: ~750 ms here (details, TMDB and the picture, one after another).
  expect(at, 'the banner shows within a few frames of the click').toBeGreaterThanOrEqual(0);
  expect(at).toBeLessThan(150);
  const shown = await page.locator('.outlet > .view-shown .detail-art').getAttribute('src');
  const ownArt = await page.evaluate((id) => window.orbitTest.data.movies.concat(window.orbitTest.data.shows).find((t) => t.id === id)?.background, card!.id);
  expect(shown, "its own picture, not the other title's").toBe(ownArt);
});

test('a mouse passing over a row asks for nothing', async ({ page }) => {
  await home(page);
  const cards = await coldCards(page, 5);
  expect(cards.length).toBeGreaterThanOrEqual(3);
  const before = await page.evaluate(() => window.orbitTest.calls.length);
  // Across the row at a brisk pace: about 60 ms on each card.
  for (const card of cards) await page.mouse.move(card.x, card.y, { steps: 2 });
  await page.mouse.move(cards.at(-1)!.x, 30);
  await page.waitForTimeout(800);
  const asked = await page.evaluate((n) => window.orbitTest.calls.slice(n).filter(([cmd]) => /^(addon_request|tmdb_)/.test(cmd)).length, before);
  expect(asked).toBe(0);
});

test('a card reached with the keyboard and stayed on gets its page ready too', async ({ page }) => {
  await home(page);
  const [card] = await coldCards(page, 1);
  await page.evaluate((id) => (document.querySelector(`.outlet > .view-shown [data-focus-id="poster:${id}"]`) as HTMLElement).focus(), card!.id);
  // Focus from code isn't the keyboard's: an arrow press moves it as the keyboard does, then back.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect.poll(() => askedAbout(page, card!.id)).toEqual(expect.arrayContaining(['addon_request', 'tmdb_extras']));
});

for (const look of ['glass', 'premiere'])
  test(`${look}: resting on Home banner's Details readies the title page it opens`, async ({ page }) => {
    await page.goto(`/tests/ui/app.html?room=home&look=${look}${SLOW}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    await page.evaluate(() => window.orbitTest.settled(15000));
    const details = page.locator('.outlet .hero-details').filter({ visible: true }).first();
    const box = (await details.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
    await page.waitForTimeout(1200);
    await armBannerTimer(page);
    await page.mouse.down();
    await page.mouse.up();
    const at = await bannerAt(page);
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(150);
  });

test("resting on a cast card readies their page, and opening it again doesn't ask TMDB twice", async ({ page }) => {
  await page.goto(`/tests/ui/app.html?room=home&title=The Last Harbor${SLOW}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(() => window.orbitTest.settled(15000));
  const member = page.locator('.outlet > .view-shown .cast-member').first();
  await member.scrollIntoViewIfNeeded();
  const box = (await member.boundingBox())!;
  const asks = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'tmdb_person').length);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 3 });
  await expect.poll(asks, { message: 'asked for while rested on' }).toBe(1);
  await page.waitForTimeout(600);
  const shownIn = await page.evaluate(() => {
    const start = performance.now();
    return new Promise<number>((done) => {
      (document.querySelector('.outlet > .view-shown .cast-member') as HTMLElement).click();
      const frame = () => (document.querySelector('.outlet > .view-shown .person-header') ? done(performance.now() - start) : performance.now() - start > 5000 ? done(-1) : requestAnimationFrame(frame));
      requestAnimationFrame(frame);
    });
  });
  expect(shownIn).toBeGreaterThanOrEqual(0);
  expect(shownIn, 'their page shows at once').toBeLessThan(100);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.orbitTest.settled());
  await page.locator('.outlet > .view-shown .cast-member').first().click();
  await expect(page.locator('.outlet > .view-shown .person-header')).toBeVisible();
  expect(await asks(), 'their page again: no second request').toBe(1);
});
