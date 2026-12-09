/**
 * Three picks from the 11-25 Harbor comparison, all in Orbit Arc:
 * the window's buttons sit in the bar's line rather than up in its corner, Home has no greeting unless it's turned on,
 * and focus and hover are quiet (a thin neutral ring for the keyboard only; hover dims a card rather than lifting it).
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string, size = { width: 1920, height: 1080 }): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

const middle = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.top + r.height / 2;
  });

// Pick 1: the minimize, maximize and close buttons were flush in the window's corner, 12 px above the bar's own line.
// The floating bar design (topbar-6) has them in its capsule, centred with everything else, as Harbor's bar does.
for (const size of [
  { width: 900, height: 600 },
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
])
  test(`arc: the window's buttons sit in the bar's capsule, in its line (${size.width})`, async ({ page }) => {
    await open(page, 'look=arc&room=home', size);
    const line = await middle(page, '.titlebar .ab-actions');
    const capsule = (await page.locator('.titlebar .ab-capsule').boundingBox())!;
    const buttons = await page.locator('.titlebar .caption-button').all();
    expect(buttons.length).toBe(3);
    for (const button of buttons) {
      const box = (await button.boundingBox())!;
      expect(Math.abs(box.y + box.height / 2 - line), 'centred on the bar line').toBeLessThanOrEqual(1);
      expect(box.x >= capsule.x && box.x + box.width <= capsule.x + capsule.width, 'inside the capsule').toBe(true);
    }
  });

test('the other Looks keep their window buttons where they were', async ({ page }) => {
  // Glass's, Afterglow's and Premiere's are inside their bars' capsules now (glass.css, bar-looks.spec.ts).
  for (const look of ['crimson']) {
    await open(page, `look=${look}&room=home`);
    const top = await page.locator('.titlebar .caption-button').first().evaluate((el) => el.getBoundingClientRect().top);
    expect(top, look).toBeLessThanOrEqual(1);
  }
});

// Pick 2: Arc's Home had "Wednesday morning." (about 64 px) between the banner and the rows. Harbor has none.
test("arc: Home has no greeting unless it's turned on in the Home builder", async ({ page }) => {
  await open(page, 'look=arc&room=home');
  await expect(page.locator('.home-greeting')).toBeHidden();
  await open(page, 'look=arc&room=home&set.home.layout.main={"greeting":true}');
  await expect(page.locator('.home-greeting')).toBeVisible();
});

test('the other Looks keep the greeting on by default', async ({ page }) => {
  await open(page, 'look=crimson&room=home');
  await expect(page.locator('.home-greeting')).toBeVisible();
});

// Pick 3: Quick settings opened with the mouse and closed with Esc left a thick red ring on its button.
test('Quick settings opened with the mouse and closed with Esc leaves no focus ring on its button', async ({ page }) => {
  await open(page, 'look=arc&room=home');
  const button = page.locator('.titlebar :is(.settings-button, .ab-profile)');
  await button.click();
  await expect(page.locator('.quick-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.quick-panel')).toHaveCount(0);
  await expect(button).toBeFocused();
  expect(await button.evaluate((el) => el.matches(':focus-visible'))).toBe(false);
});

test('Quick settings opened from the keyboard still shows where focus went back', async ({ page }) => {
  await open(page, 'look=arc&room=home');
  const button = page.locator('.titlebar :is(.settings-button, .ab-profile)');
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.quick-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button).toBeFocused();
  expect(await button.evaluate((el) => el.matches(':focus-visible'))).toBe(true);
});

test("arc: the keyboard's focus ring is thin and neutral, not the accent", async ({ page }) => {
  await open(page, 'look=arc&room=home');
  const [ring, accent] = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return [style.getPropertyValue('--focus-ring'), style.getPropertyValue('--color-accent').trim()];
  });
  expect(ring).not.toContain('--color-accent');
  expect(ring).not.toContain(accent);
});

// Hover grew a card's art 5 % inside its frame. Harbor-quiet: a poster keeps its small lift and light rim, but its art
// stays its size; Continue Watching's art dims behind its Play button.
test("arc: a poster under the mouse doesn't grow its art, and its rim isn't the accent", async ({ page }) => {
  await open(page, 'look=arc&room=home');
  await page.locator('.outlet').evaluate((el) => (el.scrollTop = 900));
  await page.waitForTimeout(400);
  const card = page.locator('.outlet .home-rails .poster-card:visible').nth(1);
  await card.hover();
  await page.waitForTimeout(500);
  const [grow, rim, accent] = await card.evaluate((el) => [getComputedStyle(el.querySelector('.art')!).transform, getComputedStyle(el.querySelector('.frame')!).boxShadow, getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim()]);
  expect(grow).toBe('none');
  expect(rim).not.toBe('none');
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16));
  expect(rim).not.toContain(`rgb(${r}, ${g}, ${b})`);
});

test("arc: Continue Watching's art dims under the mouse", async ({ page }) => {
  await open(page, 'look=arc&room=home');
  const card = page.locator('.outlet .continue-card:visible').first();
  await card.scrollIntoViewIfNeeded();
  await card.hover();
  await page.waitForTimeout(500);
  expect(await card.evaluate((el) => getComputedStyle(el.querySelector('.art')!).filter)).toMatch(/brightness\(0\.\d+\)/);
});

test('arc: keyboard focus on a card still shows clearly', async ({ page }) => {
  await open(page, 'look=arc&room=home');
  await page.locator('.outlet').evaluate((el) => (el.scrollTop = 900));
  const card = page.locator('.outlet .home-rails .poster-card:visible').nth(1);
  await card.evaluate((el) => (el as HTMLElement).focus({ focusVisible: true } as FocusOptions));
  const shadow = await card.evaluate((el) => getComputedStyle(el.querySelector('.frame')!).boxShadow);
  expect(shadow).not.toBe('none');
});
