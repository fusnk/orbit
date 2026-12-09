/**
 * The Next Up card (next-up-controller.ts) says when the next episode starts a new season,
 * the pause screen (pause-info.ts) when the episode paused is a finale, and so does the player's docked Episodes list.
 */
import { expect, test, type Page } from '@playwright/test';

/** Plays Blackwater County's season 3 finale (or another of its episodes), from a saved moment (the fixture's shows play their Continue Watching episode). */
async function playSeason3Finale(page: Page, query = '', episode = 6): Promise<void> {
  await page.goto(`/tests/ui/app.html?room=home${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate((episode) => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 3, episode, at: 60, added: 1 }]);
  }, episode);
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  await page.locator('.outlet .detail-moments .moment-play').filter({ visible: true }).click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.some(([cmd]) => cmd === 'player_open'))).toBe(true);
  await page.evaluate(() => window.orbitTest.start());
}

test("the Next Up card after a season's last episode says the next season begins", async ({ page }) => {
  await playSeason3Finale(page);
  await page.evaluate(() => window.orbitTest.status({ timePos: 3570 }));
  const card = page.locator('.next-up:not([hidden])');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.next-up-label')).toHaveText('Season 4 begins');
});

// The episode before a finale: the card says the finale is next.
test('the Next Up card before a season finale says so', async ({ page }) => {
  await playSeason3Finale(page, '', 5);
  await page.evaluate(() => window.orbitTest.status({ timePos: 3570 }));
  const card = page.locator('.next-up:not([hidden])');
  await expect(card).toHaveCount(1);
  await expect(card.locator('.next-up-label')).toHaveText(/^Season finale( · \d+s)?$/);
});

test("the pause screen over a season's last episode says it's the finale", async ({ page }) => {
  await playSeason3Finale(page);
  await page.evaluate(() => window.orbitTest.status({ paused: true }));
  await expect(page.locator('.pause-info .pause-info-finale')).toHaveText('Season finale', { timeout: 9000 });
});

// The player's docked Episodes list tags a finale as the show's page does (the panel's rows are too narrow).
test("the player's docked Episodes list tags the season finale", async ({ page }) => {
  await playSeason3Finale(page, '&set.player.episodes-docked=true');
  await page.mouse.move(900, 600);
  await page.getByRole('button', { name: /Episodes/ }).first().click();
  const meta = page.locator('.episode-dock .dock-row-meta').filter({ visible: true });
  await expect(meta.filter({ hasText: 'Season finale' })).toHaveCount(1);
  await expect(meta.filter({ hasText: 'Playing' })).toHaveText('Episode 6 · Playing · Season finale');
});

// The docked list's season menu checks the seasons watched to their end, as the show's page does.
test("the docked Episodes list's season menu checks the seasons watched", async ({ page }) => {
  await playSeason3Finale(page, '&set.player.episodes-docked=true');
  await page.mouse.move(900, 600);
  await page.getByRole('button', { name: /Episodes/ }).first().click();
  await page.locator('.episode-dock .dock-season').click();
  const options = page.locator('.episode-dock .dock-season-option');
  await expect(options).toHaveCount(4);
  await expect(options.locator('.dock-season-done')).toHaveCount(3);
  await expect(options.nth(3).locator('.dock-season-done')).toHaveCount(0);
});

// An episode part way through says what's left of it in the docked list, as on the show's page.
test("the docked Episodes list says what's left of an episode part way through", async ({ page }) => {
  await playSeason3Finale(page, '&set.player.episodes-docked=true');
  await page.mouse.move(900, 600);
  await page.getByRole('button', { name: /Episodes/ }).first().click();
  await page.locator('.episode-dock .dock-season').click();
  await page.locator('.episode-dock .dock-season-option').nth(3).click();
  await expect(page.locator('.episode-dock [data-focus-id="dock-ep-4-3"] .dock-row-meta')).toHaveText(/^E3 · \d+ min left$/);
});

// In German the card's two buttons don't fit side by side: they wrap inside the card rather than poke out of it.
test("the Next Up card's buttons stay inside it in German", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await playSeason3Finale(page, '&lang=de', 5);
  await page.evaluate(() => window.orbitTest.status({ timePos: 3570 }));
  const card = page.locator('.next-up:not([hidden])');
  await expect(card).toHaveCount(1);
  const [box, cancel] = await Promise.all([card.boundingBox(), card.locator('.next-up-actions .button').last().boundingBox()]);
  expect(cancel!.x + cancel!.width).toBeLessThanOrEqual(box!.x + box!.width);
});

// The Episodes panel says it as well.
test("the Episodes panel says what's left of an episode part way through", async ({ page }) => {
  await playSeason3Finale(page);
  await page.mouse.move(900, 600);
  await page.getByRole('button', { name: /Episodes/ }).first().click();
  await page.locator('.player-panel [data-focus-id="season-4"]').click();
  await expect(page.locator('.player-panel [data-focus-id="ep-4-3"] .panel-row-detail')).toHaveText(/^Episode 3 · \d+ min left$/);
});
