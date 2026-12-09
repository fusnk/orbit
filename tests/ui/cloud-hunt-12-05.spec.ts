/**
 * The cloud bug hunt of 2026-12-05: what each fix keeps true, in every Look.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'];

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

for (const look of LOOKS) {
  // Settings' profile header counted the whole library on a Kids profile ("10 Watchlist") while My Library,
  // one click away, listed only what the limit lets it see.
  test(`${look}: a kids profile's Settings header counts what My Library shows`, async ({ page }) => {
    await open(page, `look=${look}&room=library&profile=kids`);
    const library = page.locator('.outlet').filter({ visible: true }).first();
    const shown = await library.locator('.library-results [data-focus-id^="poster:"]').filter({ visible: true }).count();
    expect(shown, 'some title is allowed').toBeGreaterThan(0);
    await page.evaluate(() => window.orbitTest.go('settings'));
    await page.evaluate(() => window.orbitTest.settled());
    const watchlist = page.locator('.settings-profile-stat').filter({ visible: true }).first();
    await expect(watchlist.locator('.settings-stat-value')).toHaveText(String(shown));
  });
}

// A child who gave their limited profile a PIN (and forgot it) left a profile no one could remove: its editor
// had no Delete, though a parent may delete a limited profile with their own PIN (profiles.rs `may_delete`).
test("a parent can still delete a Kids profile the child gave a PIN", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/tests/ui/app.html?room=settings');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(async () => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (cmd: string, args?: unknown, options?: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const invoke = internals.invoke.bind(internals);
    internals.invoke = async (cmd, args, options) => {
      const answer = await invoke(cmd, args, options);
      return cmd === 'profile_list' ? (answer as { id: string }[]).map((p) => (p.id === 'kids' ? { ...p, hasPin: true } : p)) : answer;
    };
    const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
    void openProfileSwitcher(true);
  });
  await page.locator('[data-focus-id="kids"]').click();
  await expect(page.locator('.who-name-field')).toBeDisabled();
  await expect(page.locator('.who-section .button.danger', { hasText: 'Delete' })).toBeVisible();
});

// The player's Source list piled a ready copy and one not cached yet into one "×2" row, so picking it could
// start the one that has to download first, and nothing said which was which.
for (const look of LOOKS) {
  test(`${look}: the player's Source list keeps a copy that isn't cached on its own row, marked`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, `look=${look}&title=${encodeURIComponent('The Last Harbor')}&streams=cached-pair`);
    await page.locator('.outlet [data-focus-id="play"]').filter({ visible: true }).first().click();
    await expect(page.locator('.player')).toBeVisible();
    await page.evaluate(() => window.orbitTest.start());
    await page.mouse.move(640, 400);
    await page.locator('.player button', { hasText: /Source/ }).filter({ visible: true }).first().click();
    const rows = page.locator('.player-panel:not([hidden]) [data-focus-id^="source-"]').filter({ visible: true });
    await expect(rows).toHaveCount(3);
    await expect(page.locator('.player-panel:not([hidden]) .panel-row-chip')).toHaveCount(0);
    await expect(page.locator('.player-panel:not([hidden]) .panel-row-note', { hasText: /not cached/i })).toHaveCount(1);
  });
}

// Taking a title off Continue Watching put its place back to the start, which also took it out of History.
for (const look of ['arc', 'glass']) {
  test(`${look}: a title taken off Continue Watching stays in History`, async ({ page }) => {
    test.slow();
    await open(page, `look=${look}&room=library`);
    const name = await page.evaluate(async () => {
      const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
      // One begun and nothing of it watched: only its place keeps it in History.
      const entry = watch.continueWatching().find((e) => watch.historyRows().filter((r) => r.title.id === e.title.id).every((r) => !r.row.watched));
      if (!entry) return null;
      watch.removeFromContinue(entry.title.id);
      return entry.title.name;
    });
    expect(name, 'a title only begun is in Continue Watching').not.toBeNull();
    await page.locator('.outlet .library-tabs .segment', { hasText: 'History' }).filter({ visible: true }).first().click();
    await expect(page.locator('.outlet .history-name', { hasText: name! }).filter({ visible: true }).first()).toBeVisible();
  });
}
