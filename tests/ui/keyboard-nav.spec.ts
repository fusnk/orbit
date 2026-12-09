/**
 * Keyboard navigation end to end (src/app/spatial.ts, lib/keymap.ts, main.ts): arrows walk rows and pages
 * without ever losing the focus or leaving it off screen, Enter opens and Back returns to the same card,
 * and the app's shortcuts open what they say, can be changed, and leave text fields alone.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?set.appearance={"motion":"reduce"}&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

interface Focus {
  id: string | null;
  tag: string;
  x: number;
  /** Down the page (scrolling included). */
  y: number;
  /** Inside the window, at least partly. */
  onScreen: boolean;
  /** The rail (row) it's in, by its heading. */
  row: string | null;
  inBar: boolean;
}

const focus = (page: Page): Promise<Focus> =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    const r = el?.getBoundingClientRect();
    return {
      id: el?.dataset.focusId ?? null,
      tag: el?.tagName.toLowerCase() ?? 'none',
      x: Math.round(r?.left ?? 0),
      // In the page, not the window: moving down scrolls the page under the focus.
      y: Math.round((r?.top ?? 0) + (document.querySelector('.outlet')?.scrollTop ?? 0)),
      onScreen: !!r && r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight,
      row: el?.closest('.rail')?.querySelector('.rail-heading')?.textContent?.trim() ?? null,
      inBar: !!el?.closest('.titlebar'),
    };
  });

/**
 * Focuses the first poster in the page on show, as arrows would (a key first, so the ring shows): in a row
 * (`.rail`, Home) or the grid (Movies). Home stays in the page, inert, behind the others: only the shown page counts.
 */
async function focusFirstCard(page: Page, within = '.title-grid'): Promise<Focus> {
  await page.keyboard.press('ArrowDown');
  const card = page.locator(`.outlet > .view-shown ${within} .poster-card`).filter({ visible: true }).first();
  await card.scrollIntoViewIfNeeded();
  await card.focus();
  return focus(page);
}

const shown = (page: Page) => page.evaluate(() => location.hash || document.querySelector('.outlet > :not([hidden])')?.className || '');

test('Right and Left walk a row card by card, and the focused card is always on screen', async ({ page }) => {
  await openApp(page, 'room=home');
  const first = await focusFirstCard(page, '.rail');
  expect(first.id).toMatch(/^poster:/);
  const walked: Focus[] = [first];
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press('ArrowRight');
    walked.push(await focus(page));
  }
  for (const [i, step] of walked.entries()) {
    expect(step.row, `step ${i} stays in the row`).toBe(first.row);
    expect(step.onScreen, `step ${i} on screen`).toBe(true);
  }
  // Every step lands on a new card.
  expect(new Set(walked.map((s) => s.id)).size).toBe(walked.length);
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowLeft');
  expect((await focus(page)).id).toBe(first.id);
});

test('Down and Up move between rows to the nearest card, and come back to the one they left', async ({ page }) => {
  await openApp(page, 'room=home');
  const start = await focusFirstCard(page, '.rail');
  await page.keyboard.press('ArrowRight');
  const from = await focus(page);
  await page.keyboard.press('ArrowDown');
  const below = await focus(page);
  expect(below.y).toBeGreaterThan(from.y);
  expect(below.onScreen).toBe(true);
  expect(below.id).not.toBe(from.id);
  await page.keyboard.press('ArrowUp');
  expect((await focus(page)).id).toBe(from.id);
  expect(start.id).not.toBe(from.id);
});

test('in a grid, Down lands on the card straight below and Right on the next one in the line', async ({ page }) => {
  await openApp(page, 'room=movies');
  const first = await focusFirstCard(page);
  await page.keyboard.press('ArrowRight');
  const right = await focus(page);
  expect(right.y).toBe(first.y);
  expect(right.x).toBeGreaterThan(first.x);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  const below = await focus(page);
  expect(below.y).toBeGreaterThan(first.y);
  expect(Math.abs(below.x - first.x)).toBeLessThanOrEqual(2);
  expect(below.onScreen).toBe(true);
});

test("Enter opens a card's title page, and Back (Escape or Backspace) returns to that card", async ({ page }) => {
  await openApp(page, 'room=movies');
  await focusFirstCard(page);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const card = await focus(page);
  for (const back of ['Escape', 'Backspace']) {
    await page.keyboard.press('Enter');
    await expect(page.locator('.outlet > .view-shown.detail, .outlet > .view-shown .detail').first()).toBeVisible();
    await page.evaluate(() => window.orbitTest.settled());
    // Focus starts on the title page (its Play), not lost.
    expect((await focus(page)).tag).not.toBe('body');
    await page.keyboard.press(back);
    await expect(page.locator('.outlet > .view-shown.detail, .outlet > .view-shown .detail')).toHaveCount(0);
    await expect.poll(async () => (await focus(page)).id, `${back} returns to the card`).toBe(card.id);
    expect((await focus(page)).onScreen).toBe(true);
  }
});

test('arrows never lose the focus or leave it off screen, wherever they go on Home, Movies and My Library', async ({ page }) => {
  test.slow();
  // A fixed walk over every direction, long enough to reach the bar, the rows' ends and back.
  const walk = 'DDRRRRDDLLDRRRUUUULLLDDDDDRRRRRRRUUDDDLLLLLLLLUUUUUUUURRRDDDD';
  const key = { U: 'ArrowUp', D: 'ArrowDown', L: 'ArrowLeft', R: 'ArrowRight' } as const;
  for (const room of ['home', 'movies', 'library']) {
    await openApp(page, `room=${room}`);
    await page.keyboard.press('ArrowDown');
    for (const [i, step] of [...walk].entries()) {
      await page.keyboard.press(key[step as keyof typeof key]);
      const now = await focus(page);
      expect(now.tag, `${room}: step ${i} (${step}) kept the focus`).not.toBe('body');
      expect(now.onScreen, `${room}: step ${i} (${step}) is on screen at ${now.x},${now.y}`).toBe(true);
    }
  }
});

test('/ opens Search ready to type, and what is typed there stays text, shortcuts included', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('/');
  const box = page.locator('.search-input').filter({ visible: true });
  await expect(box).toBeFocused();
  await expect(box).toHaveClass(/editing/);
  await page.keyboard.type('a/b?L');
  await expect(box).toHaveValue('a/b?L');
  // None of those keys opened anything: no palette, no Settings.
  await expect(page.locator('.palette-input')).toHaveCount(0);
  await expect(page.locator('.settings-nav-item').filter({ visible: true })).toHaveCount(0);
});

test('Ctrl+K opens the command palette over the page, and Escape closes it, giving the focus back', async ({ page }) => {
  await openApp(page, 'room=movies');
  const card = await focusFirstCard(page);
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette-input')).toHaveCount(0);
  await expect.poll(async () => (await focus(page)).id).toBe(card.id);
  // Pressed twice, it toggles.
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette-input')).toBeVisible();
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette-input')).toHaveCount(0);
});

test('Ctrl+, opens Settings and ? opens its Shortcuts', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Control+,');
  await expect(page.locator('.settings-nav-item').filter({ visible: true }).first()).toBeVisible();
  await page.evaluate(() => window.orbitTest.go('home'));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('?');
  await expect(page.locator('.settings-nav-item[data-category="shortcuts"]')).toHaveAttribute('aria-current', /page|true/);
});

test('a changed shortcut works and the old key no longer does', async ({ page }) => {
  await openApp(page, `room=home&set.shortcuts.keys=${encodeURIComponent(JSON.stringify({ 'app.search': ['Ctrl+F'] }))}`);
  await page.keyboard.press('ArrowDown');
  const before = await shown(page);
  await page.keyboard.press('/');
  await page.waitForTimeout(300);
  await expect(page.locator('.search-input').filter({ visible: true })).toHaveCount(0);
  expect(await shown(page)).toBe(before);
  await page.keyboard.press('Control+f');
  await expect(page.locator('.search-input').filter({ visible: true })).toBeFocused();
});

test('L on a focused card saves it to My Library and again takes it out', async ({ page }) => {
  await openApp(page, 'room=movies');
  await focusFirstCard(page);
  const name = await page.evaluate(() => (document.activeElement as HTMLElement).title);
  const toast = page.locator('.toast .toast-text');
  await page.keyboard.press('l');
  await expect(toast).toHaveText(`Added ${name} to My Library`);
  await page.keyboard.press('l');
  await expect(toast).toHaveText(`Removed ${name} from My Library`);
  // The focus stayed on the card.
  expect((await focus(page)).id).toMatch(/^poster:/);
});

test('with a dialog open, arrows stay inside it', async ({ page }) => {
  await openApp(page, 'room=movies');
  await focusFirstCard(page);
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette-input')).toBeFocused();
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => !!document.activeElement?.closest('.palette, [class*="palette"]')), key).toBe(true);
  }
});
