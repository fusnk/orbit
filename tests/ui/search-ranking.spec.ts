/**
 * Search's order on Cinemeta's real answers (app-fixture.ts `real-search`): films and shows
 * come in two lists without popularity, which the page looks up from each title's meta.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'] as const;

async function searchFor(page: Page, text: string, look: string = 'arc'): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/tests/ui/app.html?room=search&real-search&look=${look}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.fill(text);
  await input.press('Enter');
  await page.evaluate(() => window.orbitTest.settled());
}

const top = (page: Page) => page.locator('.outlet .search-top');

// Severance: the 2006 film led, since Cinemeta lists films before shows.
test('"severance" leads with the show', async ({ page }) => {
  await searchFor(page, 'severance');
  await expect(top(page)).toContainText('Severance', { timeout: 15_000 });
  await expect(top(page)).toContainText('2022');
});

/** The names on the Movies or TV Shows tab, in order. */
async function tab(page: Page, name: 'Movies' | 'TV Shows'): Promise<string[]> {
  await page.locator('.outlet .segment', { hasText: new RegExp(`^${name}$`) }).click();
  const cards = page.locator('.outlet .title-grid > *');
  await expect(cards.first()).toBeVisible();
  return cards.evaluateAll((els) => els.map((el) => (el.getAttribute('aria-label') ?? el.querySelector('[aria-label]')?.getAttribute('aria-label') ?? el.textContent ?? '').trim()));
}

// Dune: Part Two was 9th, after Dune (1989), The Dune (2013) and every "Dune <word>".
test('"dune" leads with Dune (2021), then Part Two and the 1984 Dune head the films', async ({ page }) => {
  await searchFor(page, 'dune');
  await expect(top(page)).toContainText('2021', { timeout: 15_000 });
  // The Movies tab: Dune (2021) is its Top result, the rest a grid.
  const films = await tab(page, 'Movies');
  await expect(top(page)).toContainText('2021');
  expect(films[0], JSON.stringify(films.slice(0, 4))).toContain('Dune: Part Two');
  expect(films[1], JSON.stringify(films.slice(0, 4))).toMatch(/1984$/);
});

test('"severance" lists the show first on TV Shows and the 2006 film first on Movies', async ({ page }) => {
  await searchFor(page, 'severance');
  await expect(top(page)).toContainText('2022', { timeout: 15_000 });
  await tab(page, 'Movies');
  await expect(top(page)).toContainText('2006');
});

test('"it" leads with It, not the far more watched show that starts with it', async ({ page }) => {
  await searchFor(page, 'it');
  await expect(top(page)).toContainText('2017', { timeout: 15_000 });
  await expect(top(page)).not.toContainText('Sunny');
});

/** Shots for the eye: the Top result, then scrolled to its Movies and TV Shows rows. */
async function shoot(page: Page, name: string): Promise<void> {
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/search-ranking/${name}-top.png` });
  await page.locator('.outlet').evaluate((el) => el.scrollBy(0, 560));
  await page.waitForTimeout(500);
  await page.screenshot({ path: `test-results/search-ranking/${name}-rows.png` });
}

for (const look of LOOKS) {
  test(`the Search page with real answers (${look})`, async ({ page }) => {
    await searchFor(page, 'severance', look);
    await expect(top(page)).toContainText('2022', { timeout: 15_000 });
    await shoot(page, `${look}-severance`);
    await searchFor(page, 'dune', look);
    await expect(top(page)).toContainText('2021', { timeout: 15_000 });
    await shoot(page, `${look}-dune`);
  });
}
