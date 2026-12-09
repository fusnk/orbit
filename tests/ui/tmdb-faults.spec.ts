/**
 * TMDB (and the other metadata services) failing while addons work (app-fixture.ts "Faults"):
 * the pages stay usable and say what happened in words a person can act on.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

// A TMDB key that TMDB stopped accepting (revoked or regenerated): Retry can't bring its rows back, Settings can.
test("TMDB's rows offer Fix in Settings once TMDB rejects the saved key", async ({ page }) => {
  await open(page, 'fail.tmdb_*=http:401');
  const failed = page.locator('.outlet .rail-error').filter({ visible: true });
  await expect(failed.first()).toBeVisible();
  for (const box of await failed.all()) {
    await expect(box.getByRole('button', { name: 'Fix in Settings' })).toBeVisible();
    await expect(box.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  }
  await failed.first().getByRole('button', { name: 'Fix in Settings' }).click();
  await expect(page.locator('.tmdb-row').filter({ visible: true })).toBeVisible();
});

// TMDB unreachable while the token is saved: Discover's TMDB rows fail (with Retry), they don't ask to connect TMDB.
for (const fault of ['fail.tmdb_*=network', 'offline']) {
  test(`${fault}: Discover doesn't ask to connect a TMDB that is connected`, async ({ page }) => {
    await open(page, `room=explore&${fault}`);
    await expect(page.getByText('Connect TMDB to discover more')).toHaveCount(0);
  });
}

// TMDB down takes every TMDB row with it. Each row said so in its own box ("Couldn't load In cinemas now … Other rails
// aren't affected"), a wall of the same error, wrong about the other rows. The page says it once, and its Retry
// reloads every row that failed.
for (const room of ['explore', 'search']) {
  test(`${room}: TMDB unreachable is said once for every row, and one Retry reloads them all`, async ({ page }) => {
    await open(page, `room=${room}&fail.tmdb_*=network`);
    await page.evaluate(() => window.orbitTest.settled());
    const boxes = page.locator('.outlet > .view-shown .rail-error').filter({ visible: true });
    await expect(boxes).toHaveCount(1);
    await expect(boxes).toContainText('Couldn’t reach TMDB');
    await expect(boxes).not.toContainText('Other rails');
    const tmdbCalls = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd.startsWith('tmdb_') && !cmd.includes('token')).length);
    const before = await tmdbCalls();
    await boxes.getByRole('button', { name: 'Try again' }).click();
    await page.evaluate(() => window.orbitTest.settled());
    expect(await tmdbCalls() - before, 'every row asked TMDB again, not just the first').toBeGreaterThan(1);
    await expect(boxes).toHaveCount(1);
  });
}

// Only a failure that names its service is said once: rows from addons timing out with the same plain words each keep
// their own box, naming their row, rather than one "Some rows couldn't load" that says nothing of which.
test('addon rows that time out keep a box each, naming their row', async ({ page }) => {
  await open(page, 'room=home&fail.addon_request=timeout');
  await page.evaluate(() => window.orbitTest.settled());
  const boxes = page.locator('.outlet .rail-error').filter({ visible: true });
  expect(await boxes.count(), 'more than one failed row').toBeGreaterThan(1);
  await expect(page.locator('.outlet .rail-error-title').filter({ visible: true, hasText: 'Some rows couldn’t load' })).toHaveCount(0);
});
