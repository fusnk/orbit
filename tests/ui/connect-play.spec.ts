/**
 * Orbit Connect's "Play on" arriving while this device is still finding sources for something else
 * (app/connect.ts, detail/streams.ts). It used to be dropped unseen: "PC started …" showed here and
 * "Sent" on the other device, and nothing played. The newest now wins.
 */
import { expect, test, type Page } from '@playwright/test';

// Sample films (tests/ui/app-data.ts); the first one's addon never answers, so its search stays up.
const STUCK = 'tt9100006';
const NEXT = 'tt9100007';

const playOn = (page: Page, id: string) =>
  page.evaluate(
    (id) => window.orbitTest.emit('connect://play', { from: 'Living room TV', play: { type: 'movie', id, season: null, episode: null, position: null, audio: null, subtitle: null, handoff: false } }),
    id,
  );

test('a title sent from another device takes over a search still running, rather than being dropped', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/tests/ui/app.html?fail.addon_request:/stream/movie/${STUCK}=hang`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await playOn(page, STUCK);
  await expect(page.locator('.source-search')).toBeVisible();
  await playOn(page, NEXT);
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').length), { timeout: 15_000 }).toBe(1);
  const opened = await page.evaluate(() => JSON.stringify(window.orbitTest.calls.find(([cmd]) => cmd === 'player_open')?.[1]));
  expect(opened).toContain('.mkv');
  await expect(page.locator('.player')).toContainText(await page.evaluate((id) => window.orbitTest.data.findTitle(id)!.name, NEXT));
  // The stuck search went with it: nothing is left over the player.
  await expect(page.locator('.source-search')).toHaveCount(0);
});

test('a double-click on Play here still starts one search and one player', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tests/ui/app.html');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const play = page.getByRole('button', { name: 'Play', exact: true }).first();
  await expect(play).toBeVisible();
  // Two presses in one go, before the first's search is even drawn.
  await play.evaluate((button) => {
    (button as HTMLElement).click();
    (button as HTMLElement).click();
  });
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').length), { timeout: 15_000 }).toBe(1);
  // Nothing to wait on for "nothing more happened": a second's grace for a second player that shouldn't open.
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').length)).toBe(1);
});

test('two titles sent quickly: the one sent last plays, even when the first is slower to look up', async ({ page }) => {
  const SLOW = 'tt9100008';
  const QUICK = 'tt9100009';
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/tests/ui/app.html?fail.addon_request:/meta/movie/${SLOW}=slow:2500`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await playOn(page, SLOW);
  await playOn(page, QUICK);
  const name = (id: string) => page.evaluate((id) => window.orbitTest.data.findTitle(id)!.name, id);
  await expect(page.locator('.player')).toContainText(await name(QUICK), { timeout: 15_000 });
  // The slow lookup answers later, and gives way rather than replacing what plays.
  await page.waitForTimeout(3500);
  expect(await page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').length)).toBe(1);
  await expect(page.locator('.player')).not.toContainText(await name(SLOW));
});
