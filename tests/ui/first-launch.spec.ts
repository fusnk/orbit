/**
 * A brand-new install (app-fixture.ts `new-install`): first-run setup, then the pages a person
 * with no addons of their own, no TMDB key and no Live TV source sees, online and offline.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/tests/ui/app.html?new-install&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

for (const query of ['', 'offline']) {
  test(`${query || 'online'}: setup opens on a new install, and skipping it starts Getting started`, async ({ page }) => {
    await open(page, query);
    await expect(page.locator('.onboard')).toBeVisible();
    await page.locator('.onboard-skip').click();
    await expect(page.locator('.onboard')).toHaveCount(0);
    await expect(page.locator('.checklist').filter({ visible: true })).toBeVisible();
  });
}

// The built-ins (Cinemeta, OpenSubtitles) are installed on the first launch, which can't happen offline:
// Home said "Enable Cinemeta" for an addon that wasn't there, rather than that it loads once back online.
test('offline: Home says it loads once back online, inside the gutter and under the greeting', async ({ page }) => {
  // The greeting is on (Orbit Arc, the default Look, has none unless turned on).
  await open(page, 'offline&set.onboarding.done=true&set.home.layout.main={"greeting":true}');
  const box = page.locator('.home-rails > .state-message');
  await expect(box).toContainText('You’re offline');
  await expect(box.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.locator('.home').getByText('Enable Cinemeta')).toHaveCount(0);
  const [banner, greeting, message] = await Promise.all(['#app > .offline-banner:not(.update-banner)', '.home-greeting', '.home-rails > .state-message'].map((s) => page.locator(s).boundingBox()));
  // The greeting starts below the offline banner, not under it.
  expect(greeting!.y).toBeGreaterThanOrEqual(banner!.y + banner!.height);
  // The box lines up with the banner (the page's gutter), not the window's edges.
  expect(message!.x).toBeCloseTo(banner!.x, 0);
  expect(message!.x + message!.width).toBeCloseTo(banner!.x + banner!.width, 0);
});

for (const room of ['movies', 'series']) {
  test(`offline: ${room} shows why there's nothing, without an empty banner or filter bar`, async ({ page }) => {
    await open(page, `offline&set.onboarding.done=true&room=${room}`);
    const discover = page.locator('.discover').filter({ visible: true });
    await expect(discover.locator('.state-message')).toContainText('You’re offline');
    await expect(discover.locator('.featured')).toBeHidden();
    await expect(discover.locator('.discover-bar')).toBeHidden();
  });
}

test('Live TV without a source: "No TV provider yet" takes the page width', async ({ page }) => {
  await open(page, 'set.onboarding.done=true&room=live');
  const message = page.locator('.live-body > .state-message');
  await expect(message).toContainText('No TV provider yet');
  expect((await message.boundingBox())!.width).toBeGreaterThan(800);
});

test('900px: Getting started keeps its dismiss button in the corner', async ({ page }) => {
  await open(page, '');
  await page.setViewportSize({ width: 900, height: 800 });
  await page.locator('.onboard-skip').click();
  const card = page.locator('.checklist').filter({ visible: true });
  await expect(card).toBeVisible();
  const [box, dismiss] = await Promise.all([card.boundingBox(), card.locator('.welcome-dismiss').boundingBox()]);
  expect(box!.x + box!.width - (dismiss!.x + dismiss!.width)).toBeLessThan(40);
});

// Setup covers the whole window, and the window has no frame of its own: it covered the title bar's minimize,
// maximize and close too ("Skip setup" sat on the first two), so a new install couldn't be closed or put away
// until setup was done.
test("setup leaves the window's own buttons on top, clear of Skip setup", async ({ page }) => {
  await open(page, '');
  await expect(page.locator('.onboard')).toBeVisible();
  const buttons = page.locator('.onboard .caption-button');
  await expect(buttons).toHaveCount(3);
  const skip = await page.locator('.onboard-skip').boundingBox();
  for (const button of await buttons.all()) {
    expect(await button.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return !!top && el.contains(top);
    }), `${await button.getAttribute('aria-label')} can be clicked`).toBe(true);
    const box = (await button.boundingBox())!;
    expect(box.x >= skip!.x + skip!.width || box.x + box.width <= skip!.x, 'beside Skip setup, not under it').toBe(true);
    expect(box.y, 'in the window corner').toBeLessThan(2);
  }
});

// On a wide window setup's column sits in the middle, and Get started / Continue sat in the window's far corner, about
// 1,000px from it at 2560. They line up with the column's edges now, at every width.
for (const width of [1280, 2560]) {
  test(`setup's Get started lines up with the column it finishes (${width}px)`, async ({ page }) => {
    await open(page, '');
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.onboard')).toBeVisible();
    const edges = await page.evaluate(() => {
      const column = document.querySelector('.onboard-column')!;
      const cs = getComputedStyle(column);
      const r = column.getBoundingClientRect();
      const next = document.querySelector('.onboard-foot .button.primary')!.getBoundingClientRect();
      return { contentEnd: Math.round(r.right - parseFloat(cs.paddingRight)), buttonEnd: Math.round(next.right) };
    });
    expect(Math.abs(edges.buttonEnd - edges.contentEnd), `button ends at ${edges.buttonEnd}, column at ${edges.contentEnd}`).toBeLessThanOrEqual(12);
  });
}

test.describe('on a Mac', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)' });

  // macOS asking whether Orbit may use its keychain holds the read until it's answered: setup still opens after.
  test('setup still opens when the keychain answers late', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/tests/ui/app.html?new-install&fail.stremio_signed_in=slow:5000');
    await page.waitForFunction(() => 'orbitTest' in window);
    await expect(page.locator('.onboard')).toBeVisible({ timeout: 15_000 });
  });
});
