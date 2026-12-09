/**
 * Rows dragged sideways with the mouse (components/drag-scroll.ts), with real mouse input, in every Look, in a
 * small window and a full-screen one, each case five times over.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'] as const;
const SIZES = [
  { width: 900, height: 600 },
  { width: 1920, height: 1080 },
] as const;
const TIMES = 5;

async function open(page: Page, look: string, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?look=${look}&room=home`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

/** A row that scrolls, brought to the middle of the window, at its start; and the middle of its second card. */
async function row(page: Page) {
  const at = await page.evaluate(async () => {
    let track: HTMLElement | undefined;
    // Rows further down load as the page reaches them.
    const outlet = document.querySelector<HTMLElement>('.outlet')!;
    for (let i = 0; i < 50 && !track; i++, await new Promise((r) => setTimeout(r, 100))) {
      track = [...document.querySelectorAll<HTMLElement>('.outlet .view-shown .rail-track:not(.continue)')].find((t) => !!t.querySelector('.poster-card, .landscape-card') && t.scrollWidth - t.clientWidth > 600 && t.children.length > 4);
      if (!track && i % 5 === 4) outlet.scrollTop += outlet.clientHeight * 0.8;
    }
    if (!track) return null;
    track.id = 'dragged';
    track.scrollLeft = 0;
    outlet.scrollTop += track.getBoundingClientRect().top - innerHeight / 3;
    await new Promise((r) => setTimeout(r, 250));
    const card = track.children[1]!.getBoundingClientRect();
    return { x: card.left + card.width / 2, y: card.top + Math.min(card.height / 2, 60) };
  });
  expect(at, 'a row that scrolls').not.toBeNull();
  return at!;
}

const scrollLeft = (page: Page) => page.evaluate(() => document.getElementById('dragged')!.scrollLeft);
const titleOpen = (page: Page) => page.evaluate(() => !!document.querySelector('.outlet > .view-shown.detail'));
const dragging = (page: Page) => page.evaluate(() => !!document.querySelector('.drag-scrolling'));
/** Waits for a glide to rest, and says where the row rests and whether a card starts there. */
async function rest(page: Page) {
  return page.evaluate(async () => {
    const el = document.getElementById('dragged')!;
    let last = NaN;
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 50));
      if (el.scrollLeft === last) break;
      last = el.scrollLeft;
    }
    const pad = parseFloat(getComputedStyle(el).scrollPaddingLeft) || 0;
    const line = el.getBoundingClientRect().left + el.clientLeft + pad;
    const max = el.scrollWidth - el.clientWidth;
    const onCard = [...el.children].some((c) => Math.abs(c.getBoundingClientRect().left - line) < 1.5);
    return { at: el.scrollLeft, onCard: onCard || el.scrollLeft <= 0.5 || el.scrollLeft >= max - 1 };
  });
}
async function reset(page: Page) {
  await page.mouse.up().catch(() => {});
  if (await titleOpen(page)) await page.evaluate(() => window.orbitTest.go('home'));
  await page.evaluate(() => (document.getElementById('dragged')!.scrollLeft = 0));
}

for (const look of LOOKS)
  for (const size of SIZES)
    test(`${look} ${size.width}x${size.height}: rows drag sideways, clicks still open cards`, async ({ page }) => {
      test.setTimeout(180_000);
      await open(page, look, size);
      let { x, y } = await row(page);

      // A plain click on a card still opens it.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.click(x, y);
        await expect.poll(() => titleOpen(page), 'the click opened the title').toBe(true);
        await page.evaluate(() => window.orbitTest.go('home'));
        await expect.poll(() => titleOpen(page)).toBe(false);
        ({ x, y } = await row(page));
      }

      // A slip under the threshold (4px) is still a click.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 4, y + 1, { steps: 2 });
        await page.mouse.up();
        await expect.poll(() => titleOpen(page), 'a 4px slip still opens it').toBe(true);
        await page.evaluate(() => window.orbitTest.go('home'));
        await expect.poll(() => titleOpen(page)).toBe(false);
        ({ x, y } = await row(page));
      }

      // A drag follows the pointer 1:1, shows the closed hand only while held, hides the card's details, and its release opens nothing.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 150, y, { steps: 15 });
        expect(await scrollLeft(page), 'the row followed the pointer').toBeCloseTo(150, -0.5);
        expect(await dragging(page), 'the closed hand while held').toBe(true);
        expect(await page.locator('.hover-info, .hover-preview').filter({ visible: true }).count(), 'no card details while dragging').toBe(0);
        // Held still before letting go: no flick, it rests on a card.
        await page.waitForTimeout(150);
        await page.mouse.up();
        expect(await dragging(page)).toBe(false);
        const r = await rest(page);
        expect(r.onCard, 'rests with a card on the row start').toBe(true);
        expect(Math.abs(r.at - 150), 'a small correction, not a jump').toBeLessThan(220);
        await page.waitForTimeout(150);
        expect(await titleOpen(page), 'the release opened nothing').toBe(false);
        // Let go, the card under the pointer takes its hover back.
        await page.mouse.move(x - 148, y + 2);
        expect(await page.evaluate(() => !!document.querySelector('#dragged .card:hover')), 'hover is back after the release').toBe(true);
        await reset(page);
      }

      // A flick carries the row on further than the pointer went, and stops on a card.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x + 100, y);
        await page.mouse.down();
        await page.mouse.move(x - 200, y, { steps: 6 });
        await page.mouse.up();
        const r = await rest(page);
        expect(r.at, 'carried on past the drag').toBeGreaterThan(300 + 50);
        expect(r.onCard).toBe(true);
        expect(await titleOpen(page)).toBe(false);
        await reset(page);
      }

      // Up or down on a row is not a grab: the row stays.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 3, y + 60, { steps: 8 });
        expect(await dragging(page)).toBe(false);
        expect(await scrollLeft(page)).toBe(0);
        await page.mouse.move(x - 3, y, { steps: 4 });
        await page.mouse.up();
        await reset(page);
        ({ x, y } = await row(page));
      }

      // Escape lets go (and isn't Back); the release that follows opens nothing.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 120, y, { steps: 10 });
        await page.keyboard.press('Escape');
        expect(await dragging(page), 'Escape let go').toBe(false);
        // It comes to rest on a card where it was let go.
        const held = (await rest(page)).at;
        await page.mouse.move(x - 300, y, { steps: 5 });
        expect(await scrollLeft(page), 'no longer follows the pointer').toBe(held);
        await page.mouse.move(x, y, { steps: 5 });
        await page.mouse.up();
        await page.waitForTimeout(150);
        expect(await titleOpen(page), 'the release after Escape opened nothing').toBe(false);
        expect(await page.evaluate(() => !!document.querySelector('.outlet > .view-shown .rail-track#dragged')), 'still on the page').toBe(true);
        await reset(page);
      }

      // Let go outside the window, or the window losing focus, or a button release that never arrived: never left holding the row.
      const cdp = await page.context().newCDPSession(page);
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 100, y, { steps: 8 });
        await page.mouse.move(-40, y, { steps: 4 });
        await page.mouse.up();
        expect(await dragging(page), 'released outside the window').toBe(false);
        await reset(page);

        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 100, y, { steps: 8 });
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        expect(await dragging(page), 'the window lost focus').toBe(false);
        await page.mouse.up();
        await reset(page);

        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 100, y, { steps: 8 });
        // The button is up, though no release came: the next move says so.
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 130, y, button: 'none', buttons: 0 });
        expect(await dragging(page), 'a lost release').toBe(false);
        const held = (await rest(page)).at;
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x - 300, y, button: 'none', buttons: 0 });
        expect(await scrollLeft(page), 'the row no longer follows').toBe(held);
        await page.mouse.up();
        await reset(page);
      }

      // The wheel stops a glide where it is; a page change mid-drag lets go.
      for (let i = 0; i < TIMES; i++) {
        await page.mouse.move(x + 100, y);
        await page.mouse.down();
        await page.mouse.move(x - 200, y, { steps: 6 });
        await page.mouse.up();
        await page.waitForTimeout(60);
        await page.mouse.wheel(0, 1);
        const stopped = await scrollLeft(page);
        await page.waitForTimeout(400);
        expect(Math.abs((await scrollLeft(page)) - stopped), 'the wheel stopped the glide').toBeLessThan(2);
        await reset(page);

        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x - 100, y, { steps: 8 });
        await page.evaluate(() => window.orbitTest.go('movies'));
        expect(await dragging(page), 'a page change let go').toBe(false);
        await page.mouse.up();
        await page.evaluate(() => window.orbitTest.go('home'));
        await page.waitForTimeout(200);
        ({ x, y } = await row(page));
      }
    });

// Pages keep the wheel: a drag on the page (not on a row) moves nothing.
test('a drag on the page outside a row moves nothing', async ({ page }) => {
  await open(page, 'arc', { width: 1920, height: 1080 });
  const outlet = page.locator('.outlet');
  const before = await outlet.evaluate((el) => el.scrollTop);
  const heading = (await page.locator('.outlet .view-shown .rail-heading').first().boundingBox())!;
  await page.mouse.move(heading.x + 4, heading.y + 4);
  await page.mouse.down();
  await page.mouse.move(heading.x + 4, heading.y + 200, { steps: 10 });
  await page.mouse.up();
  expect(await outlet.evaluate((el) => el.scrollTop)).toBe(before);
  expect(await page.evaluate(() => !!document.querySelector('.drag-scrolling'))).toBe(false);
});

// A drag let go of in another window (no release ever comes back): Enter on a card in that row still opens it.
test('after a drag ended by the window losing focus, Enter on a card still opens it', async ({ page }) => {
  await open(page, 'arc', { width: 1920, height: 1080 });
  const { x, y } = await row(page);
  for (let i = 0; i < TIMES; i++) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 100, y, { steps: 8 });
    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.evaluate(() => (document.getElementById('dragged')!.children[2] as HTMLElement).focus());
    await page.keyboard.press('Enter');
    await expect.poll(() => titleOpen(page), 'Enter opened the title').toBe(true);
    await page.mouse.up();
    await page.evaluate(() => window.orbitTest.go('home'));
    await row(page);
  }
});
