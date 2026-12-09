/**
 * Missing artwork (app-fixture.ts `no-art`: every picture fails, as with a dead CDN): no page shows the browser's
 * broken-image icon. A picture that fails gives way to the page's own fallback (a title card, a name, initials).
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?no-art&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** Pictures on screen that failed to load and are still drawn (the browser draws its broken-image icon for them). */
const broken = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('img')]
      .filter((img) => img.complete && img.naturalWidth === 0 && img.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
      .filter((img) => {
        const box = img.getBoundingClientRect();
        return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight;
      })
      .map((img) => `${img.className || img.parentElement?.className}: ${img.src}`),
  );

const PAGES = ['room=home', 'room=movies', 'room=series', 'room=explore', 'room=search', 'room=library', 'room=downloads', 'room=live', 'room=addons', 'title=The Last Harbor', 'title=Blackwater County', ...['The Last Harbor', 'Blackwater County'].map((name) => `set.appearance=${encodeURIComponent('{"detailLayout":"showcase"}')}&title=${name}`)];

// Live TV's guide (its channel logos).
test('the Live TV guide: no broken-image icons', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await open(page, 'room=live');
  await page.getByRole('button', { name: 'Guide', exact: true }).click();
  await page.evaluate(() => window.orbitTest.settled(3000));
  await expect(page.locator('.guide-channel').first()).toBeVisible();
  expect(await broken(page)).toEqual([]);
});

// An addon's catalog preview (Addons → Details → Preview).
test("an addon's catalog preview: no broken-image icons", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await open(page, 'room=addons');
  await page.locator('.addons-page .addon-row').first().getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Details' }).click();
  await page.getByRole('button', { name: 'Preview' }).filter({ visible: true }).first().click();
  await expect(page.locator('.meta-card').first()).toBeVisible();
  await page.locator('.meta-grid').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.orbitTest.settled(3000));
  expect(await broken(page)).toEqual([]);
});

// Downloads whose poster wasn't saved with them fall back to the title's poster online.
test('Downloads without saved posters: no broken-image icons', async ({ page }) => {
  await open(page, 'room=downloads&fail.download_art=empty');
  await expect(page.locator('.download-poster').first()).toBeVisible();
  await page.evaluate(() => window.orbitTest.settled(3000));
  expect(await broken(page)).toEqual([]);
});

for (const query of PAGES) {
  test(`${query}: no broken-image icons`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 2400 });
    await open(page, query);
    // Down the page, so lazy pictures further down are asked for too.
    for (let y = 0; y <= 6000; y += 1200) {
      await page.locator('.outlet').evaluate((el, top) => (el.scrollTop = top), y);
      await page.evaluate(() => window.orbitTest.settled(3000));
      expect(await broken(page)).toEqual([]);
    }
  });
}

// A film page's info line wrapped between its two streaming logos, leaving one alone on the next line.
for (const width of [1920, 1100]) {
  test(`${width}px: a title page's streaming logos stay together on one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1080 });
    await page.goto('/tests/ui/app.html?room=home&title=The Last Harbor');
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    await page.evaluate(() => window.orbitTest.settled());
    const tops = await page.locator('.detail-hero .hero-tags .watch-badge').evaluateAll((all) => all.map((badge) => Math.round(badge.getBoundingClientRect().top)));
    expect(tops.length).toBeGreaterThan(1);
    expect(new Set(tops).size).toBe(1);
  });
}

// "No artwork" flashed on every poster of a fresh search while the pictures were still on their way.
test('a poster still loading says no "No artwork"; one that failed does', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=movies');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  const label = (frame: string) =>
    page.evaluate((sel) => getComputedStyle(document.querySelector(sel)!.querySelector('.no-art-label')!).visibility, frame);
  // A picture that never arrives: still loading.
  await page.evaluate(() => {
    const frame = [...document.querySelectorAll('.poster-frame')].find((f) => f.querySelector(':scope > .art') && f.checkVisibility({ visibilityProperty: true }) && f.getBoundingClientRect().top < innerHeight)!;
    frame.id = 'loading-frame';
    frame.querySelector<HTMLImageElement>(':scope > .art')!.classList.remove('loaded');
  });
  expect(await label('#loading-frame')).toBe('hidden');
  // Failed for good: the picture is gone and the frame says so.
  await page.evaluate(() => document.querySelector('#loading-frame > .art')!.remove());
  expect(await label('#loading-frame')).toBe('visible');
});
