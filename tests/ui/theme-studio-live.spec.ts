/**
 * Theme Studio live edits: every change shows on the real pages at once, nothing is saved until Save,
 * and Discard / Undo put the screen back exactly.
 */
import { expect, test, type Page } from '@playwright/test';

async function openStudio(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?room=settings&set.settings.show-all=true${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  await page.locator('.studio-open-row button').click();
  await expect(page.locator('.studio')).toBeVisible();
}

/** A custom property as the root has it (what every page reads). */
const rootVar = (page: Page, name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

/** A colour as the page resolves it: a probe painted with `value`. */
const painted = (page: Page, value: string) =>
  page.evaluate((v) => {
    const probe = document.createElement('div');
    probe.style.setProperty('background-color', v);
    document.body.append(probe);
    const colour = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return colour;
  }, value);

/** Settings saved under the theme's keys since the page loaded. */
const themeWrites = (page: Page) =>
  page.evaluate(() => window.orbitTest.calls.filter(([cmd, args]) => cmd === 'settings_set' && String((args as { key?: string }).key).startsWith('theme')).map(([, args]) => (args as { key: string }).key));

/** Types into a Studio text field as a person does: a click starts editing (fields are read-only while only focused). */
async function typeIn(page: Page, key: string, value: string): Promise<void> {
  const field = page.locator(`[data-studio-key="${key}"]`);
  await field.click();
  await expect(field).not.toHaveAttribute('readonly', '');
  await field.fill(value);
}

const dirty = (page: Page) => page.locator('.studio').getAttribute('data-dirty');

test('typing an accent shows it on the page at once, and saves nothing until Save', async ({ page }) => {
  await openStudio(page);
  const before = await rootVar(page, '--color-accent');
  const writesBefore = (await themeWrites(page)).length;
  await typeIn(page, 'hex:accent', '#12ab34');
  await expect.poll(() => rootVar(page, '--color-accent')).toBe('#12ab34');
  expect(await painted(page, 'var(--color-accent)')).toBe('rgb(18, 171, 52)');
  // The swatch beside it follows, and the Studio knows there's something to save.
  await expect(page.locator('[data-studio-key="color:accent"]')).toHaveValue('#12ab34');
  expect(await dirty(page)).toBe('true');
  await expect(page.locator('.studio-status')).not.toBeEmpty();
  expect((await themeWrites(page)).length).toBe(writesBefore);
  expect(before).not.toBe('#12ab34');

  await page.locator('[data-studio-key="foot:save"]').click();
  await expect(page.locator('.studio')).toHaveAttribute('data-dirty', 'false');
  // Saved as a theme of the person's own, carrying the new accent, and still showing it.
  const mine = await page.evaluate(() => window.orbitTest.settings.get('theme.mine') as { colors: { accent: string } }[]);
  expect(mine.some((theme) => theme.colors.accent === '#12ab34')).toBe(true);
  expect(await rootVar(page, '--color-accent')).toBe('#12ab34');
});

test('a short hex is read in full, and a half-typed one changes nothing until it is whole', async ({ page }) => {
  await openStudio(page);
  const before = await rootVar(page, '--color-accent');
  const hex = page.locator('[data-studio-key="hex:accent"]');
  await typeIn(page, 'hex:accent', '#12');
  await expect(hex).toHaveClass(/invalid/);
  expect(await rootVar(page, '--color-accent')).toBe(before);
  expect(await dirty(page)).toBe('false');
  await typeIn(page, 'hex:accent', '#f0a');
  await expect(hex).not.toHaveClass(/invalid/);
  await expect.poll(() => rootVar(page, '--color-accent')).toBe('#ff00aa');
  // Leaving a field with junk in it puts the colour in use back in it.
  await typeIn(page, 'hex:accent', 'zzz');
  await page.locator('[data-studio-key="tab:look"]').focus();
  await expect(hex).toHaveValue('#ff00aa');
  await expect(hex).not.toHaveClass(/invalid/);
});

test('a preset recolours the whole app at once and shows as chosen', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-key="preset:nord"]').click();
  await expect.poll(() => rootVar(page, '--base-bg')).toBe('#2e3440');
  expect(await rootVar(page, '--base-text')).toBe('#eceff4');
  expect(await rootVar(page, '--color-accent')).toBe('#88c0d0');
  await expect(page.locator('[data-studio-key="preset:nord"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-studio-key="preset:dark"]')).toHaveAttribute('aria-pressed', 'false');
  // Every colour field shows the preset's value.
  await expect(page.locator('[data-studio-key="hex:bg"]')).toHaveValue('#2e3440');
  // A light preset switches the app to light.
  await page.locator('[data-studio-key="preset:sky"]').click();
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe('light');
});

test('corners and glow change the cards and the glow on a real page while the Studio stays open', async ({ page }) => {
  await openStudio(page);
  await page.evaluate(() => window.orbitTest.go('home'));
  await expect(page.locator('.studio')).toBeVisible();
  const frame = page.locator('.outlet .frame').filter({ visible: true }).first();
  await expect(frame).toBeVisible();
  const radius = () => frame.evaluate((el) => getComputedStyle(el).borderTopLeftRadius);

  await page.locator('[data-studio-key="corners:0"]').click();
  await expect.poll(radius).toBe('4px');
  await page.locator('[data-studio-key="corners:2"]').click();
  await expect.poll(radius).toBe('22px');
  await expect(page.locator('[data-studio-key="corners:2"]')).toHaveAttribute('aria-pressed', 'true');

  const glowBefore = await rootVar(page, '--ambient-strength');
  await page.locator('[data-studio-key="glow:0"]').click();
  const glowOff = await rootVar(page, '--ambient-strength');
  await page.locator('[data-studio-key="glow:3"]').click();
  await expect.poll(() => rootVar(page, '--ambient-strength')).not.toBe(glowOff);
  expect(Number(await rootVar(page, '--ambient-strength'))).toBeGreaterThan(Number(glowOff));
  expect(glowBefore).not.toBe('');
});

test('undo and redo step the page back and forward through colour edits', async ({ page }) => {
  await openStudio(page);
  const start = await rootVar(page, '--color-accent');
  await typeIn(page, 'hex:accent', '#112233');
  await page.locator('[data-studio-key="preset:forest"]').click();
  await expect.poll(() => rootVar(page, '--color-accent')).toBe('#7bd77f');

  await page.locator('[data-studio-key="head:undo"]').click();
  await expect.poll(() => rootVar(page, '--color-accent')).toBe('#112233');
  await page.locator('[data-studio-key="head:undo"]').click();
  await expect.poll(() => rootVar(page, '--color-accent')).toBe(start);
  await expect(page.locator('[data-studio-key="head:undo"]')).toBeDisabled();
  expect(await dirty(page)).toBe('false');

  await page.keyboard.press('Control+y');
  await expect.poll(() => rootVar(page, '--color-accent')).toBe('#112233');
  await expect(page.locator('[data-studio-key="hex:accent"]')).toHaveValue('#112233');
});

test('closing with unsaved edits asks first; Keep editing keeps them, Discard puts the saved look back', async ({ page }) => {
  await openStudio(page);
  await page.evaluate(() => window.orbitTest.go('home'));
  const accent = await rootVar(page, '--color-accent');
  const radius = await rootVar(page, '--radius-card');
  const writes = (await themeWrites(page)).length;
  await typeIn(page, 'hex:accent', '#abcdef');
  await page.locator('[data-studio-key="corners:0"]').click();
  await expect.poll(() => rootVar(page, '--radius-card')).toBe('4px');

  await page.locator('[data-studio-key="head:close"]').click();
  await expect(page.locator('.studio-confirm-card')).toBeVisible();
  await expect(page.locator('[data-studio-key="confirm:keep"]')).toBeFocused();
  await page.locator('[data-studio-key="confirm:keep"]').click();
  await expect(page.locator('.studio-confirm-card')).toHaveCount(0);
  expect(await rootVar(page, '--color-accent')).toBe('#abcdef');

  await page.keyboard.press('Escape');
  await page.locator('[data-studio-key="confirm:discard"]').click();
  await expect(page.locator('.studio')).toHaveCount(0);
  await expect.poll(() => rootVar(page, '--color-accent')).toBe(accent);
  expect(await rootVar(page, '--radius-card')).toBe(radius);
  expect((await themeWrites(page)).length).toBe(writes);
});

test("the theme's name shows in the Studio's heading as it's typed, and an empty one reads as untitled", async ({ page }) => {
  await openStudio(page);
  const heading = page.locator('.studio-name');
  const name = page.locator('[data-studio-key="name"]');
  await typeIn(page, 'name', 'Late Night Blue');
  await expect(heading).toHaveText('Late Night Blue');
  await typeIn(page, 'name', '   ');
  await expect(heading).not.toHaveText('');
  await expect(heading).toHaveText(await name.getAttribute('placeholder') ?? '');
});

test('colours that would be hard to read are called out as they are picked, and the warning goes when fixed', async ({ page }) => {
  await openStudio(page);
  const warnings = page.locator('.studio .theme-warnings li');
  await expect(warnings).toHaveCount(0);
  const bg = (await page.locator('[data-studio-key="hex:bg"]').inputValue()) || '#0b0a09';
  await typeIn(page, 'hex:text', bg);
  await expect(warnings.first()).toBeVisible();
  // Still applied: a warning, not a refusal.
  await expect.poll(() => rootVar(page, '--base-text')).toBe(bg);
  await typeIn(page, 'hex:text', '#ffffff');
  await expect(warnings).toHaveCount(0);
});

test('Code tab: CSS applies to the page a moment after typing stops, and Clear takes it off', async ({ page }) => {
  await openStudio(page);
  await page.locator('[data-studio-key="tab:code"]').click();
  const editor = page.locator('[data-studio-key="css"]');
  await editor.click();
  await expect(editor).not.toHaveAttribute('readonly', '');
  await editor.fill('.titlebar { outline: 3px solid rgb(1, 2, 3); }');
  const outline = () => page.locator('.titlebar').first().evaluate((el) => getComputedStyle(el).outlineColor);
  await expect.poll(outline).toBe('rgb(1, 2, 3)');
  await expect(page.locator('.studio')).toHaveAttribute('data-dirty', 'true');
  await page.locator('[data-studio-key="css:clear"]').click();
  await expect.poll(outline).not.toBe('rgb(1, 2, 3)');
  await expect(editor).toHaveValue('');
});

// The Studio's X sat 8 px under the window's Close in the same corner: a click a little high quit Orbit (12-08 audit).
for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow'])
  test(`${look}: the Studio's close sits well clear of the window's Close`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    await openStudio(page, `&look=${look}`);
    const windowClose = page.locator('.studio-caption button').last();
    test.skip(!(await windowClose.count()), 'no window buttons in this build');
    const win = (await windowClose.boundingBox())!;
    const own = (await page.locator('.studio-header-actions button').last().boundingBox())!;
    expect(own.y - (win.y + win.height), 'gap under the window Close').toBeGreaterThanOrEqual(20);
  });
