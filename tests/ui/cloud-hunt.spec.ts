/**
 * The cloud bug hunt of 2026-12-02: what each fix keeps true, in every Look.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

const play = (page: Page) => page.locator('[data-focus-id="play"]').filter({ visible: true }).first();

for (const look of LOOKS) {
  // A show announced before any episode is out (Cinemeta sends it with an empty episode list) offered "Play", which
  // asked the addons for the show itself as if it were a movie. In Crimson its Episodes heading also kept three
  // loading placeholders for good: the panel's `display: grid` outranked the section's hidden attribute.
  test(`${look}: a show listing no episode yet says so, and has no Episodes waiting to load`, async ({ page }) => {
    await open(page, `look=${look}&odd-titles&title=${encodeURIComponent('Announced, Not Aired')}`);
    await expect(play(page)).toHaveText(/Not yet aired/);
    await expect(play(page)).toBeDisabled();
    await expect(page.locator('.detail .episodes').filter({ visible: true })).toHaveCount(0);
    expect(await page.evaluate(() => window.orbitTest.settled(3000)), 'nothing left loading').toBe(true);
  });

  // Search's top result had the catalog's preview of the show (no episode list) and said "Play" while the show's page
  // said where it continues; Play then started that episode anyway.
  test(`${look}: the top search result for a show part way through says where it continues`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, `look=${look}&room=search`);
    const input = page.locator('.outlet .search-box input');
    await input.focus();
    await input.fill('Blackwater');
    await input.press('Enter');
    await page.evaluate(() => window.orbitTest.settled());
    await expect(page.locator('.outlet .search-top .hero-actions .primary')).toHaveText(/Continue S4 · E3 at 21:50/);
  });
}

for (const look of LOOKS) {
  // Caught up with more to come, Play said "Caught up · S4 · E5 · Airs Mon" while Episodes opened on Season 1
  // ("6 of 6 watched"): the next episode's season opens.
  test(`${look}: a show caught up opens on the season of the episode still to come`, async ({ page }) => {
    await open(page, `look=${look}`);
    const header = await page.evaluate(async () => {
      const { loadMeta } = (await import('/src/catalog/service.ts' as string)) as typeof import('../../src/catalog/service');
      const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
      const title = (await loadMeta('series', window.orbitTest.data.byName('Blackwater County')!.id))!;
      const aired = title.seasons!.flatMap((s) => s.episodes.filter((e) => !e.airs).map((episode) => ({ season: s.number, episode })));
      watch.setEpisodesWatched(title, aired, true);
      await window.orbitTest.go('home');
      await window.orbitTest.openTitle('Blackwater County');
      return [...document.querySelectorAll('.episodes')].find((e) => (e as HTMLElement).checkVisibility())?.textContent ?? '';
    });
    await expect(play(page)).toHaveText(/Caught up · S4 · E5/);
    expect(header).toContain('4 of 4 watched');
    expect(header).toContain('Season 4');
  });
}

for (const look of LOOKS) {
  // On a profile with a content limit (Kids), My Library counted and headed what the limit hides: "10 titles",
  // "Continue Watching 7" and a Continue Watching heading over no card, for one card showing.
  test(`${look}: a kids profile's library counts only the titles it shows`, async ({ page }) => {
    await open(page, `look=${look}&room=library&profile=kids`);
    const library = page.locator('.outlet').filter({ visible: true }).first();
    const cards = library.locator('.library-results [data-focus-id^="poster:"]').filter({ visible: true });
    const shown = await cards.count();
    expect(shown, 'some title is allowed').toBeGreaterThan(0);
    await expect(library.locator('.discover-head .count')).toHaveText(shown === 1 ? '1 title' : `${shown} titles`);
    await expect(library.locator('.library-tabs').getByText('Continue Watching')).toHaveCount(0);
    await expect(page.locator('.library-body .rail-track.continue')).toHaveCount(0);
  });
}

for (const look of LOOKS) {
  // The same on My Lists: "Date night · 5 titles" with the posters of titles the limit hides, opening on no card.
  test(`${look}: a kids profile's list counts only the titles it shows`, async ({ page }) => {
    await open(page, `look=${look}&room=library&profile=kids`);
    await page.locator('.library-tabs button').filter({ hasText: 'My Lists' }).click();
    const tile = page.locator('.list-tile').filter({ hasText: 'Date night' });
    const said = Number((await tile.locator('.muted').textContent())!.match(/\d+/)?.[0] ?? 0);
    await tile.click();
    await page.evaluate(() => window.orbitTest.settled());
    const listPage = page.locator('.list-page').filter({ visible: true });
    await expect(listPage.locator('.count')).toHaveText(said === 1 ? '1 title' : `${said} titles`);
    await expect(listPage.locator('.title-grid [data-focus-id^="poster:"]').filter({ visible: true })).toHaveCount(said);
  });
}
