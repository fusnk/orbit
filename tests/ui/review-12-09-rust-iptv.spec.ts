/**
 * Review 12-09 (rust-iptv): Live TV sources in Settings → Accounts & Services, and Addons → Share your addons.
 */
import { expect, test, type Page } from '@playwright/test';

async function liveTv(page: Page, query = ''): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/tests/ui/app.html?room=settings&set.settings.show-all=true&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="accounts"]').click();
  await expect(page.locator('.tv-source').first()).toBeVisible();
}

/** The source's guide error becomes `error`, as after a refresh. */
async function guideError(page: Page, error: string): Promise<void> {
  await page.evaluate(async (epgError) => {
    // The sample source never has an error (typed `null`).
    (window.orbitTest.data.tvSources[0] as { epgError: string | null }).epgError = epgError;
    await window.orbitTest.emit('iptv://updated', 'tv1');
    await window.orbitTest.settled();
  }, error);
}

test('a source with several guides says which one failed, and why, in its own words', async ({ page }) => {
  await liveTv(page);
  await guideError(page, 'err.iptv.status|status=404|guide=2');
  await expect(page.locator('.tv-source .setting-hint').first()).toContainText('Guide 2: Your TV provider had a problem (error 404). Try again later.');
  // One guide: no number.
  await guideError(page, 'err.iptv.status|status=404');
  await expect(page.locator('.tv-source .setting-hint').first()).toContainText('Guide: Your TV provider had a problem (error 404). Try again later.');
});

test('the failed guide is named in other languages too', async ({ page }) => {
  await liveTv(page, 'lang=de');
  await guideError(page, 'err.iptv.too-large|guide=3');
  await expect(page.locator('.tv-source .setting-hint').first()).toContainText('Programmführer 3: ');
});

test('Share your addons: a file that couldn’t be saved says so, not that Orbit’s own data is unreadable', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=addons&fail.addon_bundle_save=storage:err.file.save');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('button[data-focus-id="addons-more"]').click();
  await page.getByRole('menuitem', { name: 'Share your addons' }).click();
  await page.getByRole('button', { name: 'Save as file' }).click();
  await expect(page.locator('.addon-bundle .status')).toHaveText('Couldn’t save the file.');
});
