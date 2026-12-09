/**
 * The theme's blurred backdrop (styles.css .settings-backdrop): behind Settings only, chosen by the theme,
 * and gone when the person's own wallpaper is on.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

const backdrop = (page: Page) =>
  page.locator('.settings-backdrop').evaluate((el) => {
    const style = getComputedStyle(el);
    return { display: style.display, image: style.backgroundImage };
  });

test('Settings shows the Look theme\'s backdrop in place of the Glass field; Home has none', async ({ page }) => {
  await openApp(page, 'look=glass&room=settings');
  const shown = await backdrop(page);
  expect(shown.display).toBe('block');
  expect(shown.image).toContain('settings-backdrops/glass');
  // Glass's painted field steps aside so the two don't stack.
  expect(await page.locator('.ambient').evaluate((el) => getComputedStyle(el).display)).toBe('none');

  await openApp(page, 'look=glass&room=home');
  expect((await backdrop(page)).display).toBe('none');
});

test('Settings: a theme without a backdrop shows none', async ({ page }) => {
  await openApp(page, 'theme=nord&room=settings');
  expect((await backdrop(page)).display).toBe('none');
});

test('Settings: the person\'s wallpaper takes the backdrop\'s place', async ({ page }) => {
  await openApp(page, 'look=arc&room=settings');
  expect((await backdrop(page)).display).toBe('block');
  await page.evaluate(async () => {
    const { setWallpaper } = (await import('/src/theme/appearance.ts' as string)) as typeof import('../../src/theme/appearance');
    await setWallpaper(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'wall.png', { type: 'image/png' }));
  });
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'on');
  expect((await backdrop(page)).display).toBe('none');
});

test('Settings: the Settings backdrop switch hides and shows it at once', async ({ page }) => {
  await openApp(page, 'look=glass&room=settings&set.settings.show-all=true');
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  expect((await backdrop(page)).display).toBe('block');
  const toggle = page.getByRole('switch', { name: 'Settings backdrop' });
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).toBeChecked();

  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-settings-backdrop', 'off');
  expect((await backdrop(page)).display).toBe('none');
  // Glass's painted field comes back in its place.
  expect(await page.locator('.ambient').evaluate((el) => getComputedStyle(el).display)).not.toBe('none');

  await toggle.click();
  await expect(toggle).toBeChecked();
  expect((await backdrop(page)).display).toBe('block');
});
