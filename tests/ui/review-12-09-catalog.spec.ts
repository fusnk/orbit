/**
 * Review 12-09, catalog fixes: what Search and Discover read from the person's words and language.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

// Discover's "{Country} films" row is the interface language's own country, as for every other language.
for (const [lang, region, tag] of [
  ['ja', 'JP', 'ja-JP'],
  ['ko', 'KR', 'ko-KR'],
  ['zh', 'CN', 'zh-CN'],
  ['tr', 'TR', 'tr-TR'],
] as const) {
  test(`Discover in ${lang} shows the films of ${region}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, `look=arc&room=explore&lang=${lang}`);
    const country = await page.evaluate(([tag, region]) => new Intl.DisplayNames([tag], { type: 'region' }).of(region)!, [tag, region] as const);
    // Its section loads once it's scrolled near.
    await page.locator('.outlet [data-section="country"]').scrollIntoViewIfNeeded();
    const heading = page.locator('.outlet [data-section="country"] .rail-heading');
    await expect(heading).toContainText(country);
  });
}
