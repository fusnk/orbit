/**
 * The release review of 2026-12-09, title page group: what each fix keeps true.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

const play = (page: Page) => page.locator('[data-focus-id="play"]').filter({ visible: true }).first();
const endsAt = (page: Page) => page.locator('.detail :is(.meta-ends, .sc-ends)').filter({ visible: true });

// Panel (Crimson) has no "Ends at"; the Classic and Showcase pages do.
for (const look of ['arc', 'premiere', 'glass', 'afterglow']) {
  // Caught up with the next episode still to come, Play waits ("Caught up · S1 · E5 · Airs …"), yet the meta line said
  // "Ends at 11:32 PM", as if Play would start a whole episode now.
  test(`${look}: a show caught up with more to come doesn't say when it would end`, async ({ page }) => {
    await open(page, `look=${look}&title=The Long Game`);
    await expect(endsAt(page), 'a show with something to play says when it ends').toHaveCount(1);
    await page.evaluate(async () => {
      const { loadMeta } = (await import('/src/catalog/service.ts' as string)) as typeof import('../../src/catalog/service');
      const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
      const title = (await loadMeta('series', window.orbitTest.data.byName('The Long Game')!.id))!;
      const aired = title.seasons!.flatMap((s) => s.episodes.filter((e) => !e.airs).map((episode) => ({ season: s.number, episode })));
      watch.setEpisodesWatched(title, aired, true);
      await window.orbitTest.go('home');
      await window.orbitTest.openTitle('The Long Game');
    });
    await expect(play(page)).toContainText(/Caught up · S1 · E\d+ · Airs /);
    await expect(endsAt(page)).toHaveCount(0);
  });
}

for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow']) {
  // While the banner waits for the full details (`hero-pending`) it has no picture yet, and the "no artwork at all"
  // rules (keyed to no `.detail-art` in it) made it the short art-less banner: it grew to full height when the
  // details came, and everything under it jumped down.
  test(`${look}: the title banner keeps its height when the details come in`, async ({ page }) => {
    // Two title pages (or one waiting on slow details) on a busy machine.
    test.slow();
    await open(page, `look=${look}&fail.addon_request:/meta/=slow:2500`);
    await page.evaluate(() => void window.orbitTest.openTitle('The Last Harbor'));
    const hero = page.locator('.detail.hero-pending .detail-hero').filter({ visible: true });
    await expect(hero).toHaveCount(1);
    const waiting = await hero.evaluate((el) => el.getBoundingClientRect().height);
    await expect(page.locator('.detail.hero-pending')).toHaveCount(0, { timeout: 10_000 });
    const shown = page.locator('.detail .detail-hero').filter({ visible: true });
    await expect(shown.locator('img.detail-art')).toHaveCount(1);
    expect(await shown.evaluate((el) => el.classList.contains('artless'))).toBe(false);
    // At 1920 x 1080 it grew by 44 px (Classic), 218 (Showcase) and 281 (Panel). In a small window the banner is as
    // tall as its text, and the details' longer text still makes it taller: that is another matter.
    const after = await shown.evaluate((el) => el.getBoundingClientRect().height);
    expect(Math.abs(after - waiting), `${waiting} px waiting, ${after} px shown`).toBeLessThan(2);
  });

  // The art-less banner itself stays: a title with no picture at all still gets the short one, not a full-height slab.
  test(`${look}: a title with no picture at all still has the short banner`, async ({ page }) => {
    // Two title pages (or one waiting on slow details) on a busy machine.
    test.slow();
    await open(page, `look=${look}&odd-titles&title=The Last Harbor`);
    const banner = page.locator('.detail .detail-hero').filter({ visible: true });
    await expect(banner.locator('img.detail-art')).toHaveCount(1);
    const withArt = await banner.evaluate((el) => el.getBoundingClientRect().height);
    await page.evaluate(() => window.orbitTest.openTitle('Nameplate Only'));
    await expect(banner.locator('.detail-title')).toContainText('Nameplate Only');
    await expect(page.locator('.detail.hero-pending')).toHaveCount(0);
    await expect(banner).toHaveClass(/\bartless\b/);
    const artless = await banner.evaluate((el) => el.getBoundingClientRect().height);
    expect(artless, `${artless} px without a picture, ${withArt} px with one`).toBeLessThan(withArt - 40);
  });
}

for (const theme of ['light', 'sky']) {
  // On the Panel page your rating sits on the sheet, in the theme's colours; the note kept the hero's light grey
  // (#cdc7c0) and its near-white rule, barely readable on a light theme's sheet.
  test(`Panel on the ${theme} theme: your note is in the theme's colours, as the rest of your rating`, async ({ page }) => {
    await open(page, `look=crimson&theme=${theme}&title=Iron Orchard`);
    const about = page.locator('.detail.panel .pn-about').filter({ visible: true });
    const note = about.locator('.my-rating-note');
    await expect(note).toHaveText('That ending.');
    const label = await about.locator('.my-rating-label').evaluate((el) => getComputedStyle(el).color);
    const strong = await about.locator('.my-rating-note-button').evaluate((el) => getComputedStyle(el).boxShadow);
    const style = await note.evaluate((el) => ({ color: getComputedStyle(el).color, rule: getComputedStyle(el).borderInlineStartColor }));
    expect(style.color).toBe(label);
    // The same rule as the note button's ring beside it.
    expect(strong).toContain(style.rule);
  });
}

// "Add a note", nothing typed, Save: it said "Note deleted" though there was no note, and saved an empty one.
test('saving an empty note where there was none just closes the editor', async ({ page }) => {
  test.slow();
  await open(page, 'title=The Last Harbor');
  await page.locator('.detail .my-rating-note-button').filter({ visible: true }).click();
  const editor = page.locator('.my-rating-editor');
  await expect(editor).toBeVisible();
  await editor.locator('.my-rating-note-field').fill('   ');
  const before = await page.evaluate(() => window.orbitTest.calls.filter(([command]) => command === 'rating_set').length);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor).toBeHidden();
  await page.waitForTimeout(500);
  await expect(page.locator('.toast')).not.toContainText('Note deleted');
  expect(await page.evaluate(() => window.orbitTest.calls.filter(([command]) => command === 'rating_set').length)).toBe(before);
  // A note written is still saved.
  await page.locator('.detail .my-rating-note-button').filter({ visible: true }).click();
  await editor.locator('.my-rating-note-field').fill('Worth it.');
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.toast')).toContainText('Note saved');
  expect(await page.evaluate(() => window.orbitTest.calls.filter(([command]) => command === 'rating_set').length)).toBe(before + 1);
});

// The source picker's header showed the addon's own runtime ("2h 22min") where the title page says "142 min".
test("the source picker's header gives a film's length as the title page does", async ({ page }) => {
  await open(page, 'title=The Last Harbor');
  await page.evaluate(async () => {
    const { loadMeta } = (await import('/src/catalog/service.ts' as string)) as typeof import('../../src/catalog/service');
    const { openStreams } = (await import('/src/rooms/detail/streams.ts' as string)) as typeof import('../../src/rooms/detail/streams');
    const title = (await loadMeta('movie', window.orbitTest.data.byName('The Last Harbor')!.id))!;
    openStreams({ ...title, runtime: '2h 22min' });
  });
  await expect(page.locator('.picker-sub').filter({ visible: true })).toHaveText(/ · 142 min$/);
});

// A saved moment's chip shows at once, but pressed before the show's details were in it said "No episode
// “S2 · E1 · 31:20” here": the catalog's preview has no episodes. It waits for them and plays.
test("a show's saved moment plays when pressed before its episodes are in", async ({ page }) => {
  test.slow();
  await open(page, 'room=home&fail.addon_request:/meta/=slow:3000');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 2, episode: 1, at: 1880, added: 1 }]);
  });
  // Not waited for: it settles with the page, after the details.
  void page.evaluate(() => window.orbitTest.openTitle('Blackwater County')).catch(() => undefined);
  const chip = page.locator('.outlet .detail-moments .moment-play').filter({ visible: true });
  await expect(chip).toHaveText('S2 · E1 · 31:20');
  await expect(page.locator('.detail.hero-pending'), 'pressed before the details are in').toHaveCount(1);
  await chip.click();
  // The player opens on that episode.
  await expect(page.getByText('Season 2, Episode 1').filter({ visible: true })).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.toast')).not.toContainText('No episode');
});
