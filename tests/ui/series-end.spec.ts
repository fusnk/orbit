/**
 * A show's series finale ends on the end screen (end-screen.ts) as a film does: the show's name and
 * "How did you like it?". A season's last episode keeps Next Up.
 */
import { expect, test, type Page } from '@playwright/test';

/** Plays an episode of a show from a saved moment (the fixture's shows play their Continue Watching episode), then lets it end. */
async function playToTheEnd(page: Page, show: string, season: number, episode: number): Promise<void> {
  await page.goto('/tests/ui/app.html?room=home');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate(
    ([name, s, e]) => {
      const id = window.orbitTest.data.byName(name)!.id;
      window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: s, episode: e, at: 60, added: 1 }]);
    },
    [show, season, episode] as const,
  );
  await page.evaluate((name) => window.orbitTest.openTitle(name), show);
  await page.locator('.outlet .detail-moments .moment-play').filter({ visible: true }).click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.some(([cmd]) => cmd === 'player_open'))).toBe(true);
  // A file as long as the episode (the show's runtime): the fixture's usual hour-long one would be taken for two
  // episodes in one and give way to the next source (failover.ts). Changing the show's runtime here came too late:
  // Home had already read the show at start.
  const length = await page.evaluate((name) => parseInt(window.orbitTest.data.byName(name)!.runtime!, 10) * 60, show);
  await page.evaluate((duration) => {
    void window.orbitTest.player({ kind: 'loaded' });
    void window.orbitTest.status({ duration });
    return window.orbitTest.player({ kind: 'ready' });
  }, length);
  await page.evaluate((duration) => window.orbitTest.status({ duration, timePos: duration - 0.5, eof: true }), length);
  await page.evaluate(() => window.orbitTest.player({ kind: 'ended' }));
}

test("a show's series finale ends on the end screen, with the show to rate", async ({ page }) => {
  await playToTheEnd(page, 'Kitchen Confidential', 3, 8);
  await expect(page.locator('.player.end-screen-on')).toHaveCount(1);
  await expect(page.locator('.end-film-name')).toHaveText('Kitchen Confidential');
});

test("a season's last episode doesn't: Next Up has the next season", async ({ page }) => {
  await playToTheEnd(page, 'Kitchen Confidential', 2, 8);
  await expect(page.locator('.next-up:not([hidden])')).toHaveCount(1);
  await expect(page.locator('.player.end-screen-on')).toHaveCount(0);
});
