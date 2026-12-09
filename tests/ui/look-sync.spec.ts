/**
 * A Look picked outside Settings (Quick settings) must show in Settings' Appearance page once it's opened:
 * the Looks cards and the theme cards both tick the Look's theme, not the one Settings drew with.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

async function openAppearance(page: Page): Promise<void> {
  await page.evaluate(() => window.orbitTest.go('settings'));
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  await page.evaluate(() => window.orbitTest.settled(3000));
}

async function pickInQuickSettings(page: Page, look: string): Promise<void> {
  await page.locator('[data-bar="settings"]').click();
  await page.locator(`.quick-look[data-look="${look}"]`).click();
  await expect(page.locator(`.quick-look[data-look="${look}"]`)).toHaveAttribute('aria-pressed', 'true');
}

/** The names on the pressed theme card and the pressed Look card. */
async function ticked(page: Page): Promise<{ theme: string; look: string }> {
  const pressed = (selector: string) => page.locator(`.settings-category[data-category="appearance"] ${selector}[aria-pressed="true"] .theme-card-name`).allTextContents();
  return { theme: (await pressed('.themes > .theme-grid .theme-card')).join('|'), look: (await pressed('.look-card')).join('|') };
}

test('a Look picked in Quick settings from another page shows in Settings once it is opened again', async ({ page }) => {
  await openApp(page, 'room=home&look=arc');
  await openAppearance(page);
  expect(await ticked(page)).toEqual({ theme: 'Orbit', look: 'Orbit Arc' });
  await page.evaluate(() => window.orbitTest.go('home'));
  await pickInQuickSettings(page, 'crimson');
  await page.keyboard.press('Escape');
  // Opened as the Settings button does, on the category it was left on (not by clicking Appearance again).
  await page.evaluate(() => window.orbitTest.go('settings'));
  await expect.poll(() => ticked(page)).toEqual({ theme: 'Crimson', look: 'Crimson' });
});

test('a Look picked in Quick settings over the Settings page shows on it', async ({ page }) => {
  await openApp(page, 'room=home&look=arc');
  await openAppearance(page);
  await pickInQuickSettings(page, 'glass');
  await page.keyboard.press('Escape');
  await expect.poll(() => ticked(page)).toEqual({ theme: 'Glass', look: 'Glass' });
});

test('a Look picked in Quick settings, with the panel closed by clicking the page, shows in Settings', async ({ page }) => {
  await openApp(page, 'room=home&look=arc');
  await openAppearance(page);
  await page.evaluate(() => window.orbitTest.go('home'));
  await pickInQuickSettings(page, 'premiere');
  // Closed by a click outside it: focus goes to the page body, not back to a control.
  await page.mouse.click(200, 700);
  await page.evaluate(() => window.orbitTest.go('settings'));
  await expect.poll(() => ticked(page)).toEqual({ theme: 'Midnight', look: 'Premiere' });
});

test('a Look applied while nothing has focus, with Settings left, shows in Settings once it is opened again', async ({ page }) => {
  await openApp(page, 'room=home&look=arc');
  await openAppearance(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.orbitTest.settled(2000));
  await page.evaluate(async (path) => {
    (document.activeElement as HTMLElement | null)?.blur();
    // Nothing in Orbit to click does this with focus nowhere; it's how a change from outside the page arrives.
    const looks = (await import(path)) as { applyLook(id: string): Promise<void> };
    await looks.applyLook('glass');
  }, '/src/theme/looks.ts');
  await page.evaluate(() => window.orbitTest.go('settings'));
  await expect.poll(() => ticked(page)).toEqual({ theme: 'Glass', look: 'Glass' });
});
