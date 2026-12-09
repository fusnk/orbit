/**
 * Moments (library/moments.ts): a scene saved with B in the player, listed on its title's page to play from.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

test('B in the player saves the scene on screen, once', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  await page.keyboard.press('b');
  await expect(page.locator('.toast').filter({ hasText: 'Moment saved at 10:00' })).toBeVisible();
  const saved = await page.evaluate(() => window.orbitTest.settings.get('library.moments.main'));
  const id = await page.evaluate(() => window.orbitTest.data.byName('Blackwater County')!.id);
  expect(saved).toEqual([expect.objectContaining({ titleId: id, season: 4, episode: 3, at: 600 })]);
  // Again a moment later: the same moment, not saved twice.
  await page.keyboard.press('b');
  await expect(page.locator('.toast').filter({ hasText: 'This moment is already saved' })).toBeVisible();
  expect(await page.evaluate(() => (window.orbitTest.settings.get('library.moments.main') as unknown[]).length)).toBe(1);
});

// Without the keyboard: the settings hub has a row that saves the scene as B does.
test("the player's settings hub saves the scene too", async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  await page.locator('.player-button[aria-label="Settings"]').click();
  await page.locator('[data-focus-id="hub-moment"]').click();
  await expect(page.locator('.toast').filter({ hasText: 'Moment saved at 10:00' })).toBeVisible();
  expect(await page.evaluate(() => (window.orbitTest.settings.get('library.moments.main') as unknown[]).length)).toBe(1);
});

// Moments saved from the player (library/moments.ts) are listed on the title's page in watching order, and
// a chip's × takes one away (Undo brings it back).
test("a show's saved moments are listed in order and can be removed", async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [
      { titleId: id, season: 2, episode: 1, at: 1880, added: 2 },
      { titleId: id, season: 1, episode: 3, at: 65, added: 1 },
    ]);
  });
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  const chips = page.locator('.outlet .detail-moments .moment-play').filter({ visible: true });
  await expect(chips).toHaveText(['S1 · E3 · 1:05', 'S2 · E1 · 31:20']);
  // Each names its episode on hover (watched, so not hidden as a spoiler).
  const names = await page.evaluate(() => window.orbitTest.data.byName('Blackwater County')!.videos!.filter((v) => (v.season === 1 && v.episode === 3) || (v.season === 2 && v.episode === 1)).map((v) => v.title));
  await expect(chips.nth(0)).toHaveAttribute('title', names[0]!);
  await expect(chips.nth(1)).toHaveAttribute('title', names[1]!);
  await page.locator('.outlet .detail-moments .moment-remove').first().click();
  await expect(chips).toHaveText(['S2 · E1 · 31:20']);
  await page.locator('.toast-action').click();
  await expect(chips).toHaveCount(2);
});

// Removed from the keyboard, focus stays in the list (the next chip), then goes to Play with the last one gone,
// rather than dropping to the page so Tab starts from the top.
test('removing a moment with the keyboard keeps focus on the page', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [
      { titleId: id, season: 2, episode: 1, at: 1880, added: 2 },
      { titleId: id, season: 1, episode: 3, at: 65, added: 1 },
    ]);
  });
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  const section = page.locator('.outlet .detail-moments').filter({ visible: true });
  await section.locator('.moment-remove').first().focus();
  await page.keyboard.press('Enter');
  await expect(section.locator('.moment-play')).toHaveText(['S2 · E1 · 31:20']);
  await expect(section.locator('.moment-play')).toBeFocused();
  await section.locator('.moment-remove').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.outlet [data-focus-id="play"]').filter({ visible: true })).toBeFocused();
});

test('a title with no moments has no moments section', async ({ page }) => {
  await openApp(page, `title=${encodeURIComponent('Blackwater County')}`);
  await expect(page.locator('.outlet .detail-moments')).toBeHidden();
});

test('a moment plays its episode from where it was saved, without asking about resuming', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 2, episode: 1, at: 1880, added: 1 }]);
  });
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  await page.locator('.outlet .moment-play').filter({ visible: true }).click();
  // mpv is asked to open the episode's file at the saved second.
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').at(-1)?.[1])).toMatchObject({ start: 1880 });
  await expect(page.locator('.player').filter({ visible: true })).toContainText('Season 2, Episode 1');
});

test("the seek bar shows the moments saved in the episode playing, and names one under the pointer", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    // The episode the player opens (S4 · E3), an hour long, and one in another episode that isn't drawn.
    window.orbitTest.settings.set('library.moments.main', [
      { titleId: id, season: 4, episode: 3, at: 1800, added: 1 },
      { titleId: id, season: 4, episode: 2, at: 900, added: 2 },
    ]);
  });
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  const dots = page.locator('.player .seek-moment');
  await expect(dots).toHaveCount(1);
  const seek = page.locator('.player .seek');
  const [bar, dot] = await Promise.all([seek.boundingBox(), dots.boundingBox()]);
  expect(Math.abs(dot!.x + dot!.width / 2 - (bar!.x + bar!.width / 2))).toBeLessThan(2);
  await page.mouse.move(bar!.x + bar!.width / 2, bar!.y + bar!.height / 2);
  await expect(page.locator('.player .seek-hover')).toContainText('30:00 · Your moment');
});

test('My Library → Moments lists every saved moment by title, the latest first', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=home');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(() => {
    const show = window.orbitTest.data.byName('Blackwater County')!;
    const film = window.orbitTest.data.byName('The Last Harbor')!;
    window.orbitTest.settings.set('library.moments.main', [
      { titleId: show.id, season: 2, episode: 1, at: 1880, added: 1, name: show.name, type: 'series' },
      { titleId: film.id, at: 4210, added: 2, name: film.name, type: 'movie' },
      { titleId: show.id, season: 1, episode: 3, at: 65, added: 3, name: show.name, type: 'series' },
    ]);
  });
  await page.evaluate(() => window.orbitTest.go('library'));
  await page.locator('.outlet [data-focus-id$=":moments"]').filter({ visible: true }).click();
  const groups = page.locator('.outlet .library-moments .fav-episodes-group').filter({ visible: true });
  await expect(groups.locator('.fav-episodes-show')).toHaveText(['Blackwater County', 'The Last Harbor']);
  await expect(groups.first().locator('.moment-play')).toHaveText(['S1 · E3 · 1:05', 'S2 · E1 · 31:20']);
  await expect(groups.last().locator('.moment-play')).toHaveText(['1:10:10']);
  // Removing the film's only moment takes its group away.
  await groups.last().locator('.moment-remove').click();
  await expect(groups).toHaveCount(1);
  // And the last ones gone, the tab says how to save one.
  const pills = page.locator('.outlet .library-moments .moment-remove').filter({ visible: true });
  for (const left of [1, 0]) {
    await pills.first().click();
    await expect(pills).toHaveCount(left);
  }
  await expect(page.locator('.outlet .library-empty').filter({ visible: true })).toContainText('Press B in the player');
});

// The command palette (Ctrl+K) finds saved moments by their title's name, and plays from one.
test('Ctrl+K finds a saved moment by its show and plays from it', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 2, episode: 1, at: 1880, added: 2, name: 'Blackwater County', type: 'series' }]);
  });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('blackwater');
  const row = page.locator('.palette-item').filter({ hasText: 'Blackwater County · S2 · E1 · 31:20' });
  await expect(row).toHaveCount(1);
  await row.click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').at(-1)?.[1])).toMatchObject({ start: 1880 });
});

// A chip's menu names the moment ("The elevator"); the name shows on the pill and stays with the saved moment.
test('a saved moment can be named from its menu', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 2, episode: 1, at: 1880, added: 1 }]);
  });
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  const chip = page.locator('.outlet .detail-moments .moment-play').filter({ visible: true });
  // Escape leaves it as it was.
  await chip.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Name this moment' }).click();
  const field = page.locator('.outlet input.moment-name-field').filter({ visible: true });
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(chip).toHaveText('S2 · E1 · 31:20');
  await chip.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Name this moment' }).click();
  await field.fill('  The elevator  ');
  await page.keyboard.press('Enter');
  await expect(chip.locator('.moment-note')).toHaveText('The elevator');
  // Focus is back on the pill, to go on by keyboard.
  await expect(chip).toBeFocused();
  expect(await page.evaluate(() => window.orbitTest.settings.get('library.moments.main'))).toEqual([expect.objectContaining({ at: 1880, note: 'The elevator' })]);
  // Renamed to nothing, it's a plain pill again.
  await chip.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Rename moment' }).click();
  await field.fill('');
  await page.keyboard.press('Enter');
  await expect(chip.locator('.moment-note')).toHaveCount(0);
  expect(await page.evaluate(() => window.orbitTest.settings.get('library.moments.main'))).toEqual([expect.not.objectContaining({ note: expect.anything() })]);
});

test('Ctrl+K finds a named moment by its name', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 2, episode: 1, at: 1880, added: 2, name: 'Blackwater County', type: 'series', note: 'The elevator' }]);
  });
  await page.keyboard.press('Control+k');
  await page.keyboard.type('elevator');
  await expect(page.locator('.palette-item').filter({ hasText: 'Blackwater County · S2 · E1 · 31:20 · The elevator' })).toHaveCount(1);
});

test('a named moment says its name on the seek bar', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 4, episode: 3, at: 1800, added: 1, note: 'The elevator' }]);
  });
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  const bar = (await page.locator('.player .seek').boundingBox())!;
  await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
  await expect(page.locator('.player .seek-hover')).toContainText('30:00 · The elevator');
});

// A click a little to one side of a moment's dot lands on the second it was saved at.
test("clicking near a moment's dot on the seek bar plays from the moment", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 4, episode: 3, at: 1800, added: 1 }]);
  });
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  const bar = (await page.locator('.player .seek').boundingBox())!;
  await page.mouse.click(bar.x + bar.width / 2 + 4, bar.y + bar.height / 2);
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_seek').at(-1)?.[1])).toEqual({ seconds: 1800 });
  // Away from it, the bar seeks where it's clicked.
  await page.mouse.click(bar.x + bar.width / 4, bar.y + bar.height / 2);
  await expect.poll(() => page.evaluate(() => (window.orbitTest.calls.filter(([cmd]) => cmd === 'player_seek').at(-1)?.[1] as { seconds: number }).seconds)).not.toBe(1800);
});

// An episode's menu on the show's page plays it from a moment saved in it.
test("an episode's menu plays it from a moment saved in it", async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => {
    const id = window.orbitTest.data.byName('Blackwater County')!.id;
    window.orbitTest.settings.set('library.moments.main', [{ titleId: id, season: 4, episode: 2, at: 1880, added: 1, note: 'The elevator' }]);
  });
  await page.evaluate(() => window.orbitTest.openTitle('Blackwater County'));
  await page.locator('.outlet .episode-row[data-focus-id="ep-4-2"]').filter({ visible: true }).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Play from 31:20 · The elevator' }).click();
  await expect.poll(() => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').at(-1)?.[1])).toMatchObject({ start: 1880 });
});
