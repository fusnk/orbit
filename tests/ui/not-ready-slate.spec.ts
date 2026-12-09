/**
 * A debrid service's "Not ready yet" clip (ElfHosted's slate, AIOStreams' downloading clip: two minutes of a
 * card saying the torrent isn't cached) is never played as the movie or episode: the player moves to the next
 * source, and nothing about the clip is kept (app-fixture.ts, with mpv's events sent by hand).
 */
import { expect, test, type Page } from '@playwright/test';

test.use({ viewport: { width: 1280, height: 800 } });

/** Plays an episode of a show whose episodes run most of an hour (Dexter S1E2 on ElfHosted, as it was reported). */
async function open(page: Page, query = '', title = 'Blackwater County'): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate((name) => window.orbitTest.openPlayer(name, false), title);
}

/** mpv opens the clip and shows its first frame before it knows the length (as it does), then its two minutes. */
async function slate(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await window.orbitTest.player({ kind: 'loaded' });
    await window.orbitTest.player({ kind: 'ready' });
    await window.orbitTest.status({ timePos: 6, duration: 120, height: 720 });
  });
}

const opened = (page: Page) => page.evaluate(() => window.orbitTest.calls.filter(([c]) => c === 'player_open').map(([, a]) => (a as { url: string }).url));

test('a two-minute "Not ready yet" clip gives way to the next source, and is not kept as watched or as the last source', async ({ page }) => {
  await open(page);
  const first = (await opened(page)).at(-1);
  await slate(page);
  // Moved on, and says why.
  await expect.poll(async () => (await opened(page)).length).toBe(2);
  expect((await opened(page)).at(-1)).not.toBe(first);
  await expect(page.locator('.toast').filter({ hasText: 'isn’t ready on your debrid service yet' })).toBeVisible();
  const kept = await page.evaluate(() => ({
    progress: window.orbitTest.calls.filter(([c]) => c === 'watch_put_progress').length,
    last: [...window.orbitTest.settings.keys()].filter((k) => k.startsWith('player.last-source')).length,
  }));
  expect(kept.progress, 'no watch progress for the clip').toBe(0);
  expect(kept.last, 'the clip is not kept as the last source').toBe(0);
  // No content advisory was put up over the clip.
  await expect(page.locator('.player .shown[class*="advisory"]')).toHaveCount(0);
});

test('with nowhere to move to, the clip stops with its error instead of playing as the film', async ({ page }) => {
  await open(page, 'set.playback.auto-switch=false');
  await slate(page);
  await expect(page.locator('.player-error')).toContainText('placeholder clip');
  // The clip's 0:06 is no place in the episode: Try again starts where the episode was asked to.
  await expect(page.locator('.player-error').getByRole('button', { name: /Try again/ })).not.toContainText('0:06');
  expect((await opened(page)).length).toBe(1);
  const progress = await page.evaluate(() => window.orbitTest.calls.filter(([c]) => c === 'watch_put_progress').length);
  expect(progress).toBe(0);
});

test('a real episode still plays and is kept as the last source', async ({ page }) => {
  await open(page);
  await page.evaluate(() => window.orbitTest.start());
  await expect(page.locator('.player.started')).toBeVisible();
  expect((await opened(page)).length).toBe(1);
  await expect.poll(() => page.evaluate(() => [...window.orbitTest.settings.keys()].some((k) => k.startsWith('player.last-source')))).toBe(true);
});
