/**
 * Logic fixes from the 12-07 cloud hunt that show in the page.
 */
import { expect, test, type Page } from '@playwright/test';

async function openPlayer(page: Page): Promise<void> {
  await page.goto('/tests/ui/player.html');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.start());
  await expect(page.locator('.player.started')).toBeVisible();
}

const unmutes = (page: Page) => page.evaluate(() => window.orbitTest.commands().filter((c) => c.cmd === 'player_set_muted' && !(c.args as { muted: boolean }).muted).length);

test('muted, the mouse wheel turning the volume down over the picture keeps it muted', async ({ page }) => {
  await openPlayer(page);
  await page.evaluate(() => window.orbitTest.status({ muted: true, volume: 60 }));
  const stage = await page.locator('.player').boundingBox();
  await page.mouse.move(stage!.x + stage!.width / 2, stage!.y + stage!.height / 2);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(100);
  expect(await unmutes(page)).toBe(0);
  // Up brings the sound back.
  await page.mouse.wheel(0, -100);
  await expect.poll(() => unmutes(page)).toBe(1);
});

test("the addons list offers no move across the built-ins' line, which did nothing", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=addons');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const menu = async (n: number) => {
    await page.locator('.addons-page .addon-row').nth(n).getByRole('button', { name: 'More actions' }).click();
    const items = await page.getByRole('menuitem').allTextContents();
    await page.keyboard.press('Escape');
    return items;
  };
  // Cinemeta and OpenSubtitles are built in; Sample Streams is the first of the person's own.
  expect(await menu(1)).not.toContain('Move down');
  expect(await menu(1)).toContain('Move up');
  expect(await menu(2)).not.toContain('Move up');
  expect(await menu(2)).toContain('Move down');
});

test('Live TV: Esc while editing groups ends editing, and stays on Live TV', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=live');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.locator('[data-focus-id="groups:edit"]').click();
  await expect(page.locator('.editing-groups')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.editing-groups')).toHaveCount(0);
  await expect(page.locator('.room.live')).toBeVisible();
  await expect(page.locator('[data-focus-id="groups:edit"]')).toBeFocused();
});

test("a collection counts, and takes its cover from, only titles the profile may see", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=library');
  await page.waitForFunction(() => 'orbitTest' in window);
  const id = await page.evaluate(() => window.orbitTest.data.byName('Paper Lanterns')!.id);
  const blocked = JSON.stringify([{ id, type: 'movie', name: 'Paper Lanterns', at: 1 }]);
  await page.goto(`/tests/ui/app.html?room=library&set.titles.blocked=${encodeURIComponent(blocked)}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const poster = await page.evaluate(() => window.orbitTest.data.byName('Paper Lanterns')!.poster);
  await page.getByRole('button', { name: 'Collections', exact: true }).click();
  const tile = page.locator('.collection-tile', { hasText: 'Cosy nights' }).first();
  await expect(tile).toBeVisible();
  expect(await tile.locator('img').evaluateAll((imgs, p) => imgs.some((img) => (img as HTMLImageElement).src.includes(p as string)), poster)).toBe(false);
  await tile.click();
  await expect(page.locator('.collection-hero-text .muted')).toHaveText('3 titles');
});

test("Add to list counts a list's titles as its tile does, without blocked ones", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=library');
  await page.waitForFunction(() => 'orbitTest' in window);
  const id = await page.evaluate(() => window.orbitTest.data.byName('Paper Lanterns')!.id);
  const blocked = JSON.stringify([{ id, type: 'movie', name: 'Paper Lanterns', at: 1 }]);
  await page.goto(`/tests/ui/app.html?title=The Last Harbor&set.titles.blocked=${encodeURIComponent(blocked)}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.outlet [data-focus-id="more"]').filter({ visible: true }).click();
  await page.getByRole('menuitem', { name: 'Add to list…' }).click();
  // Date night holds 5 titles, one of them blocked.
  await expect(page.locator('.list-picker').getByText('4 titles').first()).toBeVisible();
  await expect(page.locator('.list-picker').getByText('5 titles')).toHaveCount(0);
});

// A show's trailer plays under `trailer:{id}`: its Episodes played real episodes and saved them under that id, and
// the About sheet saved `trailer:tt…` to My Library and opened a second, broken title page from Details.
test("a show's trailer offers no Episodes, and its About sheet works on the show itself", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/tests/ui/app.html?title=Blackwater County&trailer=/tests/ui/trailer-cards.webm');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.locator('.detail [data-focus-id="trailer"]').first().click();
  await expect(page.locator('.player')).toBeAttached();
  await page.evaluate(() => window.orbitTest.start());
  await expect(page.locator('.player.started')).toBeAttached();
  await expect(page.locator('.player-bottom .player-button[data-panel="episodes"], .player [aria-label^="Episodes"]').filter({ visible: true })).toHaveCount(0);

  await page.keyboard.press('a');
  const sheet = page.locator('.title-sheet');
  await expect(sheet).toBeVisible();
  await sheet.locator('.title-sheet-library').click();
  // Whichever way it goes (the sample show may be saved already), it's the show's own id.
  const saved = () => page.evaluate(() => (window.orbitTest.calls as [string, { id?: string }][]).filter(([cmd]) => cmd === 'library_add' || cmd === 'library_remove').map(([, args]) => args.id));
  await expect.poll(saved).toHaveLength(1);
  expect((await saved())[0]).toMatch(/^tt/);
  await sheet.locator('.title-sheet-details').click();
  await expect(page.locator('.player')).toHaveCount(0);
  await expect(page.locator('.detail')).toHaveCount(1);
  await expect(page.locator('.detail').first()).not.toHaveAttribute('data-title-id', /^trailer:/);
});

const homeWithBlocked = async (page: Page, blocked: { id: string; type: string; name: string }[]) => {
  const list = JSON.stringify(blocked.map((title) => ({ ...title, at: 1 })));
  await page.goto(`/tests/ui/app.html?room=home&set.titles.blocked=${encodeURIComponent(list)}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
};
/** The titles "Because you watched…" rows (their lead name) and banners name. */
const becauseNames = (page: Page) =>
  page.evaluate(() => [
    ...[...document.querySelectorAll('.outlet .for-you-slot .rail-heading-name')].map((el) => el.textContent!.trim()),
    ...[...document.querySelectorAll('.outlet .hero-eyebrow')].map((el) => el.textContent!.trim()).filter((text) => text.startsWith('Because you watched ')).map((text) => text.replace('Because you watched ', '')),
  ]);

// A title blocked from its menu still headed a "Because you watched…" row (over its own picture) and the banner.
test('Home: no row or banner says "Because you watched" a blocked title', async ({ page }) => {
  await homeWithBlocked(page, []);
  await expect.poll(() => becauseNames(page), { message: 'the sample profile has a Because you watched row' }).not.toEqual([]);
  const seed = (await becauseNames(page))[0]!;
  const title = await page.evaluate((name) => window.orbitTest.data.byName(name)!, seed);
  await homeWithBlocked(page, [{ id: title.id, type: title.type, name: title.name }]);
  await expect(page.locator('.outlet .for-you-slot .rail').first()).toBeAttached();
  expect(await becauseNames(page)).not.toContain(seed);
});

// "Can't decide?" spun up titles blocked from their menu (they stay saved, and My Library hides them).
test("Home: Can't decide? leaves out blocked titles", async ({ page }) => {
  await homeWithBlocked(page, []);
  const spin = page.locator('.outlet .home-spin');
  await expect(spin).toBeVisible();
  // Block every title it could pick but one: with fewer than two to pick from, the card goes.
  await page.evaluate(async () => {
    const library = (await import('/src/library/library.ts' as string)) as typeof import('../../src/library/library');
    const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
    const blocked = (await import('/src/catalog/blocked.ts' as string)) as typeof import('../../src/catalog/blocked');
    const pool = library.libraryEntries().filter((e) => watch.lastWatchedAt(e.title.id) === 0);
    for (const entry of pool.slice(1)) await blocked.blockTitle(entry.title);
  });
  await expect(spin).toBeHidden();
});

// A website's Install link on a profile that uses another profile's addons opened Addons with its review hidden:
// nothing said what had happened to the link.
test("an install link on a profile using another's addons says only they can add addons", async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=addons&profile=kids');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  await page.evaluate(async () => {
    const { ADDON_LINK } = (await import('/src/rooms/addons/install.ts' as string)) as typeof import('../../src/rooms/addons/install');
    document.querySelector('.outlet .addons-page .addons-panel')!.dispatchEvent(new CustomEvent(ADDON_LINK, { detail: 'https://cool-films.example.com/manifest.json' }));
  });
  await expect(page.locator('.toast')).toHaveText('This profile uses Sam’s addons. Only Sam can add, remove or change them.');
  await expect(page.locator('.addons-install')).toBeHidden();
});
