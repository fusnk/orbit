/**
 * Christmas snow (Little extras): slow snow over the pages and a little on top of the cards, through the
 * Christmas season only, never in the player, and gone with its switch, Seasonal touches, Reduce motion
 * (the falling part) or Reduce visual effects (both).
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
const appearance = (a: object) => `set.appearance=${encodeURIComponent(JSON.stringify({ effects: 'full', ...a }))}`;
const fun = (f: object) => `set.fun=${encodeURIComponent(JSON.stringify(f))}`;

async function open(page: Page, query: string, date = '2026-12-10T12:00:00'): Promise<void> {
  await page.clock.setFixedTime(new Date(date));
  await page.goto(`/tests/ui/app.html?room=home&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** Whether snow is falling, and whether the first card on Home has its cap. */
const snow = (page: Page) =>
  page.evaluate(() => {
    const layer = document.querySelector('.snowfall');
    const frame = document.querySelector('.card > :is(.poster-frame, .still-frame)');
    return {
      falling: !!layer && getComputedStyle(layer).display !== 'none',
      capped: !!frame && getComputedStyle(frame, '::before').content !== 'none',
    };
  });

for (const look of LOOKS) {
  test(`${look}: in December snow falls and the cards wear caps, and no click lands on the snow`, async ({ page }) => {
    await open(page, `look=${look}&${appearance({})}`);
    expect(await snow(page)).toEqual({ falling: true, capped: true });
    const card = page.locator('.outlet .card:has(> .poster-frame)').filter({ visible: true }).first();
    await card.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.evaluate(() => window.orbitTest.settled());
    const box = (await card.boundingBox())!;
    const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.card')?.className ?? document.elementFromPoint(x!, y!)?.className, [box.x + box.width / 2, box.y + 6]);
    expect(hit, 'the card under its cap still takes the click').toContain('poster-card');
  });
}

test('outside the Christmas season there is no snow', async ({ page }) => {
  await open(page, `look=arc&${appearance({})}`, '2026-07-01T12:00:00');
  expect(await snow(page)).toEqual({ falling: false, capped: false });
});

test('its switch, or Seasonal touches off, takes the snow away', async ({ page }) => {
  await open(page, `look=arc&${appearance({})}&${fun({ snow: false })}`);
  expect(await snow(page)).toEqual({ falling: false, capped: false });
  await open(page, `look=arc&${appearance({})}&${fun({ seasonal: false })}`);
  expect(await snow(page)).toEqual({ falling: false, capped: false });
});

test('Reduce motion stops the falling snow but keeps the still caps; Reduce visual effects takes both', async ({ page }) => {
  await open(page, `look=arc&${appearance({ motion: 'reduce' })}`);
  expect(await snow(page)).toEqual({ falling: false, capped: true });
  await open(page, `look=arc&${appearance({ effects: 'reduced' })}`);
  expect(await snow(page)).toEqual({ falling: false, capped: false });
});

test('no snow over the player', async ({ page }) => {
  await open(page, `look=glass&${appearance({})}`);
  await page.evaluate(() => window.orbitTest.openPlayer());
  expect((await snow(page)).falling).toBe(false);
});

/** How many times the far layer moved in a second. */
const movesPerSecond = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const layer = document.querySelector('.snow-layer.far')!;
        let moves = 0;
        const watch = new MutationObserver(() => moves++);
        watch.observe(layer, { attributes: true, attributeFilter: ['style'] });
        setTimeout(() => (watch.disconnect(), resolve(moves)), 1000);
      }),
  );

test('the snow moves about 30 times a second, never at the screen\'s own rate, and not at all while it is hidden', async ({ page }) => {
  test.setTimeout(60_000); // four app loads and five one-second counts
  await open(page, `look=glass&${appearance({})}`);
  const moving = await movesPerSecond(page);
  expect(moving).toBeGreaterThan(20);
  expect(moving).toBeLessThan(40);
  await page.evaluate(() => window.orbitTest.openPlayer());
  expect(await movesPerSecond(page), 'no timer behind the player').toBe(0);
  await open(page, `look=glass&${appearance({ motion: 'reduce' })}`);
  expect(await movesPerSecond(page), 'none with Reduce motion').toBe(0);
  await open(page, `look=glass&${appearance({})}`);
  await page.evaluate(() => document.documentElement.setAttribute('data-page-unseen', ''));
  expect(await movesPerSecond(page), 'held still behind ambient mode or out of sight').toBe(0);
  await page.evaluate(() => document.documentElement.removeAttribute('data-page-unseen'));
  expect(await movesPerSecond(page), 'moving again once seen').toBeGreaterThan(20);
});

/** Opens Quick settings (the title bar's sliders button) and returns its Holiday effects switch. */
async function holidaySwitch(page: Page) {
  await page.locator('[data-bar="settings"]').click();
  await expect(page.locator('.quick-panel')).toBeVisible();
  return page.locator('.quick-panel .quick-tile-wide');
}

for (const look of LOOKS) {
  test(`${look}: Quick settings' Holiday effects switch, last in the panel's switches, takes the snow away and brings it back`, async ({ page }) => {
    await open(page, `look=${look}&${appearance({})}`);
    const tile = await holidaySwitch(page);
    await expect(tile).toHaveAttribute('aria-checked', 'true');
    await expect(tile).toHaveAccessibleName(/Holiday effects/);
    // Along the bottom: under every other tile, the grid's whole width, the snowflake as its icon.
    const place = await page.evaluate(() => {
      const wide = document.querySelector('.quick-tile-wide')!.getBoundingClientRect();
      const grid = document.querySelector('.quick-toggles')!;
      const others = [...grid.querySelectorAll('.quick-tile:not(.quick-tile-wide)')].map((el) => el.getBoundingClientRect().bottom);
      const pad = parseFloat(getComputedStyle(grid).paddingInlineStart);
      return { below: wide.top >= Math.max(...others), width: Math.round(wide.width - (grid.getBoundingClientRect().width - 2 * pad)), snowflake: !!document.querySelector('.quick-tile-wide .seasonal-mark.christmas') };
    });
    expect(place).toEqual({ below: true, width: 0, snowflake: true });
    await tile.click();
    await expect(tile).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => snow(page)).toEqual({ falling: false, capped: false });
    expect(await page.evaluate(() => document.documentElement.dataset.season), 'the glyph by the logo goes too').toBeUndefined();
    await tile.click();
    await expect(tile).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => snow(page)).toEqual({ falling: true, capped: true });
  });
}

test('Holiday effects turns on the snow too when only the snow was off, and shows off then', async ({ page }) => {
  await open(page, `look=arc&${appearance({})}&${fun({ snow: false })}`);
  const tile = await holidaySwitch(page);
  await expect(tile).toHaveAttribute('aria-checked', 'false');
  await tile.click();
  await expect.poll(() => snow(page)).toEqual({ falling: true, capped: true });
});

test('outside the holidays Quick settings has no Holiday effects switch', async ({ page }) => {
  await open(page, `look=arc&${appearance({})}`, '2026-07-01T12:00:00');
  await holidaySwitch(page);
  await expect(page.locator('.quick-panel .quick-tile-wide')).toHaveCount(0);
});

test('with Reduce visual effects the switch still shows its snowflake', async ({ page }) => {
  await open(page, `look=glass&${appearance({ effects: 'reduced' })}`);
  const tile = await holidaySwitch(page);
  await expect(tile.locator('.seasonal-mark')).toBeVisible();
});
