/**
 * Settings → General after a backup from another computer was restored (app-fixture.ts `sign-ins`): the
 * "Sign in again on this computer" card, in every Look, wide and in a small window. It sits in the page's
 * column, nothing in it runs past its edge or over anything else, each Open goes to the place that sets
 * that thing up, and Dismiss keeps only what can't be opened here. With nothing owed, there's no card.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];
/** `SIGN_INS_SHOTS=<folder>` saves the card in each Look there, to look through by eye. */
const SHOTS = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SIGN_INS_SHOTS;

async function open(page: Page, query: string, width = 1920, height = 1080): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/tests/ui/app.html?room=settings&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.settings-nav-item[data-category="general"]').click();
  await page.evaluate(() => window.orbitTest.settled(4000));
}

/** Pairs of the card's parts drawn over each other, and parts that leave the card. */
async function overlaps(page: Page): Promise<string[]> {
  return page.locator('.sign-ins-card').evaluate((card) => {
    const box = card.getBoundingClientRect();
    const parts = [...card.querySelectorAll<HTMLElement>('.settings-subheading, .sign-ins-hint, .sign-ins-label, .sign-ins-detail, .sign-ins-item .button, .sign-ins-dismiss')].filter((el) => el.checkVisibility());
    const out: string[] = [];
    const rects = parts.map((el) => [el, el.getBoundingClientRect()] as const);
    for (const [el, r] of rects) {
      if (r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5) out.push(`outside: ${el.className} ${el.textContent}`);
    }
    for (let i = 0; i < rects.length; i++)
      for (let j = i + 1; j < rects.length; j++) {
        const [a, ra] = rects[i]!;
        const [b, rb] = rects[j]!;
        if (a.contains(b) || b.contains(a)) continue;
        const x = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const y = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (x > 1 && y > 1) out.push(`${a.className} "${a.textContent}" over ${b.className} "${b.textContent}"`);
      }
    return out;
  });
}

for (const look of LOOKS) {
  for (const [width, height] of [
    [1920, 1080],
    [900, 600],
  ] as const) {
    test(`the sign in again card sits cleanly (${look}, ${width}×${height})`, async ({ page }) => {
      await open(page, `sign-ins&look=${look}`, width, height);
      const card = page.locator('.sign-ins-card');
      await expect(card).toBeVisible();
      await expect(card.locator('.sign-ins-item')).toHaveCount(6);
      await expect(card.locator('.sign-ins-label')).toHaveText(['Torrentio', /^AIOStreams/, 'Real-Debrid', 'Live TV', 'TMDB key', 'Plex']);
      expect(await overlaps(page)).toEqual([]);
      // In the page's column: as wide as the groups under it.
      const [cardBox, groupBox] = await Promise.all([card.boundingBox(), page.locator('.general-page .settings-group:not(.sign-ins-card)').first().boundingBox()]);
      expect(Math.abs(cardBox!.x - groupBox!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(cardBox!.width - groupBox!.width)).toBeLessThanOrEqual(1);
      // Nothing scrolls sideways.
      expect(await page.locator('.outlet').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
      if (SHOTS) await card.screenshot({ path: `${SHOTS}/sign-ins-${look}-${width}.png` });
    });
  }
}

test('each Open goes to where that sign-in is set up, and Dismiss keeps what this computer can’t open', async ({ page }) => {
  await open(page, 'sign-ins');
  const card = page.locator('.sign-ins-card');
  await card.locator('.sign-ins-item', { hasText: 'TMDB key' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('.settings-nav-item[data-category="accounts"]')).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.settings-pane .tmdb-row')).toBeInViewport();

  await page.locator('.settings-nav-item[data-category="general"]').click();
  await card.locator('.sign-ins-item', { hasText: 'Torrentio' }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('.settings-nav-item[data-category="addons"]')).toHaveAttribute('aria-current', 'true');

  await page.locator('.settings-nav-item[data-category="general"]').click();
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card.locator('.sign-ins-label')).toHaveText(['Plex']);
  await expect(card.locator('button').first()).toBeFocused();
});

test('the card is read in other languages and right to left', async ({ page }) => {
  for (const lang of ['de', 'ar', 'ja']) {
    await open(page, `sign-ins&lang=${lang}`, 900, 600);
    const card = page.locator('.sign-ins-card');
    await expect(card).toBeVisible();
    await expect(card.locator('.settings-subheading')).not.toHaveText('Sign in again on this computer');
    expect(await overlaps(page)).toEqual([]);
    expect(await page.locator('.outlet').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    if (SHOTS) await card.screenshot({ path: `${SHOTS}/sign-ins-${lang}-900.png` });
  }
});

test('with nothing to sign in to again, there is no card', async ({ page }) => {
  await open(page, '');
  await expect(page.locator('.general-page .settings-group:not(.sign-ins-card)').first()).toBeVisible();
  await expect(page.locator('.sign-ins-card')).toBeHidden();
});
