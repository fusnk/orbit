/**
 * A finished show played again and stopped short of the watched threshold (Dexter, 12-06: S1 E1 stopped at
 * 88% under 90%) left Continue Watching: the episode was neither part-way nor finished, and nothing was up next.
 */
import { expect, test } from '@playwright/test';

// Folder for before/after pictures (SHOTS=dir), as sweep.spec.ts reads its own.
const SHOTS = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.SHOTS;

for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow']) {
  test(`${look}: a rewatch stopped at 88% stays in Continue Watching at that episode`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(`/tests/ui/app.html?room=home&rewatch&look=${look}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    const row = page.locator('.outlet .rail').filter({ visible: true, has: page.locator('.rail-heading', { hasText: 'Continue Watching' }) }).first();
    await row.scrollIntoViewIfNeeded();
    const card = row.locator('[data-id], .card').filter({ hasText: 'Signal Lost' }).first();
    await expect(card).toBeVisible();
    if (SHOTS) await row.screenshot({ path: `${SHOTS}/${look}-continue.png` });
    await page.evaluate(() => window.orbitTest.openTitle('Signal Lost'));
    // Crimson's panel says Resume (with the time left above it); the others name the episode and the time.
    await expect(page.locator('.outlet button').filter({ visible: true, hasText: /Continue S1 · E1 at|^\s*Resume\s*$/ }).first()).toBeVisible();
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/${look}-title.png` });
  });
}
