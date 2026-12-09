/**
 * Theme Studio (rooms/studio) in Chromium: keyboard focus through its redraws.
 */
import { expect, test, type Page } from '@playwright/test';

async function openStudio(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?room=settings&set.settings.show-all=true${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  await page.locator('.studio-open-row button').click();
}

const focusedKey = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.studioKey ?? document.activeElement?.tagName);

test('Save pressed from the keyboard keeps the focus on it', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-key="glow:3"]').click();
  await expect(page.locator('.studio')).toHaveAttribute('data-dirty', 'true');
  await page.locator('[data-studio-key="foot:save"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.studio')).toHaveAttribute('data-dirty', 'false');
  await expect(page.locator('[data-studio-key="foot:save"]')).not.toHaveAttribute('aria-disabled', 'true');
  expect(await focusedKey(page)).toBe('foot:save');
});

test('undo and redo pressed to the end of the history hand the focus to each other', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-key="glow:3"]').click();
  await page.locator('[data-studio-key="head:undo"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-studio-key="head:undo"]')).toBeDisabled();
  expect(await focusedKey(page)).toBe('head:redo');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-studio-key="head:redo"]')).toBeDisabled();
  expect(await focusedKey(page)).toBe('head:undo');
});

test('removing a seek-bar picture from the keyboard keeps the focus in the seek bar editor', async ({ page }) => {
  const bar = { style: 'flat', height: 4, color: null, barImage: 'upload-0123456789abcdef', buffered: true, bufferedBrightness: 30, dot: 'image', dotSize: 14, dotImage: 'upload-fedcba9876543210' };
  await openStudio(page, `&set.theme.seekbar=${encodeURIComponent(JSON.stringify(bar))}`);
  await page.locator('[data-studio-key="seek:barImage:remove"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-studio-key="seek:barImage:remove"]')).toBeHidden();
  expect(await focusedKey(page)).toBe('seek:barImage:choose');
  await page.locator('[data-studio-key="seek:dotImage:remove"]').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-studio-key="seek:dotImage:remove"]')).toHaveCount(0);
  expect(await focusedKey(page)).toBe('seek:dot:0');
});

test('Layout: moving a menu page to an end of the list keeps the keyboard focus on that page', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-key="tab:layout"]').click();
  const key = (row: number, glyph: string) => page.locator(`.studio-nav-item:nth-child(${row}) [data-studio-key$=":${glyph}"]`).getAttribute('data-studio-key');
  const focused = () => focusedKey(page);

  // The second page up to the top: its up button is now disabled, so its down button takes the focus.
  const second = (await key(2, 'chevronUp'))!.replace(':chevronUp', '');
  await page.locator(`[data-studio-key="${second}:chevronUp"]`).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.studio-nav-item:nth-child(1) [data-studio-key$=":chevronDown"]')).toHaveAttribute('data-studio-key', `${second}:chevronDown`);
  expect(await focused()).toBe(`${second}:chevronDown`);

  // The page before last down to the bottom: its up button takes the focus.
  const count = await page.locator('.studio-nav-item').count();
  const beforeLast = (await key(count - 1, 'chevronDown'))!.replace(':chevronDown', '');
  await page.locator(`[data-studio-key="${beforeLast}:chevronDown"]`).focus();
  await page.keyboard.press('Enter');
  expect(await focused()).toBe(`${beforeLast}:chevronUp`);

  // A move that doesn't reach an end keeps the focus on the same button.
  const middle = (await key(3, 'chevronUp'))!.replace(':chevronUp', '');
  await page.locator(`[data-studio-key="${middle}:chevronUp"]`).focus();
  await page.keyboard.press('Enter');
  expect(await focused()).toBe(`${middle}:chevronUp`);
});

test('nothing can be changed while a save is running, so no edit is lost when it ends', async ({ page }) => {
  await openStudio(page, '&fail.settings_set:theme.fonts=slow:3000');
  await page.locator('[data-studio-key="glow:3"]').click();
  const other = (await page.locator('[data-studio-key="glow:1"]').boundingBox())!;
  await page.locator('[data-studio-key="foot:save"]').click();
  // A click on another choice, then undo from the keyboard, while it saves (checked at once, not waited for).
  const state = () =>
    page.evaluate(() => ({
      saving: document.querySelector('[data-studio-key="foot:save"]')?.getAttribute('aria-disabled'),
      glow: [...document.querySelectorAll('[data-studio-key^="glow:"]')].find((b) => b.getAttribute('aria-pressed') === 'true')?.getAttribute('data-studio-key'),
    }));
  await page.mouse.click(other.x + other.width / 2, other.y + other.height / 2);
  expect(await state()).toEqual({ saving: 'true', glow: 'glow:3' });
  await page.keyboard.press('Control+z');
  expect(await state()).toEqual({ saving: 'true', glow: 'glow:3' });
  await expect(page.locator('[data-studio-key="foot:save"]')).not.toHaveAttribute('aria-disabled', 'true', { timeout: 10_000 });
  await expect(page.locator('.studio')).toHaveAttribute('data-dirty', 'false');
  await expect(page.locator('[data-studio-key="glow:3"]')).toHaveAttribute('aria-pressed', 'true');
  // Editable again once it's saved.
  await page.locator('[data-studio-key="glow:1"]').click();
  await expect(page.locator('.studio')).toHaveAttribute('data-dirty', 'true');
});

test('a slider adjusted from the keyboard takes the arrow keys until Enter again', async ({ page }) => {
  await openStudio(page);
  const height = page.locator('[data-studio-key="seek:height"]');
  await height.focus();
  const before = Number(await height.inputValue());
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  expect(await focusedKey(page)).toBe('seek:height');
  expect(Number(await height.inputValue())).toBe(before + 2);
  // A controller's arrows (synthetic key events, app/gamepad.ts) adjust it the same way.
  await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })));
  expect(await focusedKey(page)).toBe('seek:height');
  expect(Number(await height.inputValue())).toBe(before + 1);
  await page.keyboard.press('ArrowRight');
  // Only focused again: arrows move on, as from any control.
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  expect(await focusedKey(page)).not.toBe('seek:height');
  expect(Number(await height.inputValue())).toBe(before + 2);
});

// The menu list showed Anime and Live TV with an open eye while the top bar left them out (the Anime tab off, no
// Live TV source): a page Orbit is keeping out of the menu says why, and looks it.
test('Layout: a menu page Orbit keeps out of the menu says why', async ({ page }) => {
  await openStudio(page, '&fail.iptv_sources=empty');
  await page.locator('[data-studio-key="tab:layout"]').click();
  const row = (id: string) => page.locator('.studio-nav-item').filter({ has: page.locator(`[data-studio-key="item:${id}:hide"]`) });
  await expect(page.locator('nav.nav .titlebar [data-room="live"]')).toBeHidden();
  await expect(row('live')).toHaveAttribute('data-waiting', 'true');
  await expect(row('live').locator('.studio-nav-note')).toHaveText('Not in the menu until you add a Live TV source');
  await expect(row('anime').locator('.studio-nav-note')).toHaveText('Not in the menu while the Anime tab is off (Settings → Home & Library)');
  await expect(row('movies')).not.toHaveAttribute('data-waiting', 'true');
  await expect(row('movies').locator('.studio-nav-note')).toHaveCount(0);
  // Hidden by the person: the eye says so already, so no note.
  await row('anime').locator('[data-studio-key="item:anime:hide"]').click();
  await expect(row('anime').locator('.studio-nav-note')).toHaveCount(0);
});

// With the panel open the app narrows, and its title bar's minimize, maximize and close went with it: loose in the
// middle of the window's top edge, beside the panel's own close. They stay in the window's corner, over the panel.
for (const query of ['', '&lang=ar']) {
  test(`the window buttons stay in the window's corner while the studio is open${query ? ', right to left' : ''}`, async ({ page }) => {
    await openStudio(page, query);
    await expect(page.locator('.studio')).toBeVisible();
    await expect(page.locator('.titlebar .caption')).toBeHidden();
    const buttons = page.locator('.studio .caption .caption-button');
    await expect(buttons).toHaveCount(3);
    const { width } = page.viewportSize()!;
    const rtl = !!query;
    const close = (await buttons.nth(2).boundingBox())!;
    expect(close.y).toBe(0);
    expect(rtl ? close.x : close.x + close.width).toBeCloseTo(rtl ? 0 : width, 0);
    // Not over the panel's own buttons.
    const own = (await page.locator('.studio-header-actions').boundingBox())!;
    expect(own.y).toBeGreaterThanOrEqual(close.y + close.height);
  });
}

test.describe('on a Mac', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' });

  // WebKit on a Mac doesn't focus a button it clicks, so ⌘Z (and the Edit menu's Undo) reach the page body.
  test('⌘Z and ⌘⇧Z undo and redo after a click that left nothing focused', async ({ page }) => {
    await openStudio(page);
    const chip = page.locator('[data-studio-key="glow:3"]');
    const before = await chip.getAttribute('aria-pressed');
    await chip.click();
    await expect(chip).not.toHaveAttribute('aria-pressed', before ?? '');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.press('Meta+z');
    await expect(chip).toHaveAttribute('aria-pressed', before ?? '');
    await page.keyboard.press('Meta+Shift+z');
    await expect(chip).not.toHaveAttribute('aria-pressed', before ?? '');
  });

  test('Esc closes the Studio, not the Settings page beneath it, when nothing is focused', async ({ page }) => {
    await openStudio(page);
    await expect(page.locator('.studio')).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Escape');
    await expect(page.locator('.studio')).toHaveCount(0);
    await expect(page.locator('.settings-nav-item[data-category="appearance"]')).toBeVisible();
  });
});

// A name typed for a menu page applies as it's typed, without drawing the tab again; the tab's other controls then
// built on the tab as it was drawn, so hiding that page, or picking another nav or side, put the old name back.
test('Layout: a menu page renamed keeps its name when it is hidden or the nav is moved', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-key="tab:layout"]').click();
  const name = page.locator('[data-studio-key="item:movies:name"]');
  await name.click();
  await name.fill('Films');
  await expect(page.locator('[data-room="movies"]').filter({ visible: true }).first()).toContainText('Films');
  await page.locator('[data-studio-key="item:movies:hide"]').click();
  await expect(page.locator('[data-studio-key="item:movies:name"]')).toHaveValue('Films');
  await expect(page.locator('[data-studio-key="item:movies:hide"]')).toHaveAttribute('aria-pressed', 'true');
  // Shown again, after a second name and a move of the whole nav: still the newest name.
  await page.locator('[data-studio-key="item:movies:hide"]').click();
  await page.locator('[data-studio-key="item:movies:name"]').click();
  await page.locator('[data-studio-key="item:movies:name"]').fill('Cinema');
  await page.locator('[data-studio-key="layout:sidebar"]').click();
  await expect(page.locator('[data-studio-key="item:movies:name"]')).toHaveValue('Cinema');
  await expect(page.locator('[data-room="movies"]').filter({ visible: true }).first()).toContainText('Cinema');
});
