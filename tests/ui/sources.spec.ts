/**
 * Finding sources from a title's page (app-fixture.ts) when the stream addon answers badly: the source list
 * always ends on a state that says what happened and offers the way on, never a bare line or a spinner.
 */
import { expect, test, type Page } from '@playwright/test';

/** Opens The Last Harbor's page with `query`, then the source list (Play set to "Let me choose"). */
async function openSources(page: Page, query: string): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('The Last Harbor')}&set.playback.play="choose"&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.outlet [data-focus-id="play"]').filter({ visible: true }).first().click();
  await expect(page.locator('.picker .picker-footer')).toBeVisible();
  await expect(page.locator('.picker .provider.pending')).toHaveCount(0);
}

// The whole app loads for each test, and the sources are asked for first: slower than one page.
test.describe.configure({ timeout: 90_000 });

const state = (page: Page) => page.locator('.picker .picker-empty');

test('an addon with nothing for the title: a "nothing to play" state that leads to installing another addon', async ({ page }) => {
  await openSources(page, 'fail.addon_request:sample-streams=empty');
  await expect(state(page).locator('.picker-empty-title')).toHaveText('Nothing to play yet');
  await expect(state(page).getByRole('button', { name: 'Install an addon' })).toBeFocused();
  // Quality filters have nothing to filter.
  await expect(page.locator('.picker .picker-filters')).toHaveCount(0);
});

test('only torrents while torrents are off: says so, and leads to the torrent setting', async ({ page }) => {
  await openSources(page, 'streams=torrents');
  await expect(state(page).locator('.picker-empty-title')).toHaveText('Only torrents found');
  await state(page).getByRole('button', { name: 'Open torrent settings' }).click();
  await expect(page.locator('.picker')).toHaveCount(0);
  await expect(page.locator('.titlebar [data-room="settings"], .settings').first()).toBeVisible();
});

test('an addon refusing the request: Fix in Settings rather than "try again"', async ({ page }) => {
  await openSources(page, 'fail.addon_request:sample-streams=http:403');
  await expect(state(page).getByRole('button', { name: 'Fix in Settings' })).toBeFocused();
  await expect(page.locator('.picker .provider.failed')).toHaveText(/refused the request/);
});

for (const mode of ['timeout', 'rate-limited', 'junk']) {
  test(`an addon failing (${mode}): Try again, focused`, async ({ page }) => {
    await openSources(page, `fail.addon_request:sample-streams=${mode}`);
    await expect(state(page).getByRole('button', { name: 'Try again' })).toBeFocused();
    await expect(page.locator('.picker .provider.failed')).not.toHaveText(/· failed$/);
  });
}

test("sources named for an earlier country's release aren't called another film; an older film's still is", async ({ page }) => {
  await openSources(page, 'streams=earlier-year');
  const rows = page.locator('.picker .source-item');
  await expect(rows).toHaveCount(4);
  const tagged = page.locator('.picker .source-item .failed-note', { hasText: 'Different film?' });
  await expect(tagged).toHaveCount(1);
  await expect(tagged).toHaveText('Different film? (1987)');
  // The older film's source goes last.
  await expect(rows.last()).toContainText('Different film? (1987)');
});

test("an episode's files named for its spin-off are left out; a name no catalog knows stays", async ({ page }) => {
  // 12-05: AIOStreams answered Dexter's S01E01 with Dexter: Resurrection's and New Blood's, and they played as Dexter.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}&set.playback.play="choose"&streams=other-show`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  // Continue: an episode (season 4's third).
  await page.locator('.outlet [data-focus-id="play"]').filter({ visible: true }).first().click();
  await expect(page.locator('.picker .picker-footer')).toBeVisible();
  await expect(page.locator('.picker .provider.pending')).toHaveCount(0);
  const rows = page.locator('.picker .source-item');
  await expect(rows).toHaveCount(3);
  await expect(page.locator('.picker')).not.toContainText('Origins');
  await expect(page.locator('.picker')).toContainText('Rebirth');
  await expect(page.locator('.picker .provider-status')).toContainText('Files from other shows hidden');
  await page.screenshot({ path: test.info().outputPath('other-show-picker.png') });
});

test("Play (best ranked) on an episode never starts its spin-off's file", async ({ page }) => {
  // 12-05: Play on Dexter's episode started Dexter: Resurrection's.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}&streams=other-show`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.outlet [data-focus-id="play"]').filter({ visible: true }).first().click();
  await expect(page.locator('.player')).toBeVisible();
  // Loads mpv with this show's own file, never Origins'.
  await expect.poll(() => page.evaluate(() => (window.orbitTest.calls as [string, unknown][]).filter(([cmd]) => cmd === 'player_open').map(([, args]) => JSON.stringify(args)).join('\n'))).toMatch(/blackwater/i);
  const loads = await page.evaluate(() => (window.orbitTest.calls as [string, unknown][]).filter(([cmd]) => cmd === 'player_open').map(([, args]) => JSON.stringify(args)).join('\n'));
  // Files 1 and 3 are Origins' (app-data.ts `other-show`).
  expect(loads).not.toMatch(/\.(1|3)\.mkv/);
  // mpv says it's playing, so the controls (and the Source list) show.
  await page.evaluate(() => window.orbitTest.start());
  await page.mouse.move(640, 400);
  await page.locator('.player button', { hasText: /Source/ }).filter({ visible: true }).first().click();
  await expect(page.locator('.player [data-focus-id^="source-"]').filter({ visible: true })).toHaveCount(3);
});
