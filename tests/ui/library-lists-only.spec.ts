/**
 * A library that holds only lists (nothing saved, watched or in progress): My Library opens on the lists rather
 * than an empty All tab with nothing under its filters.
 */
import { expect, test } from '@playwright/test';

test('a library of only lists opens on them, not a blank All tab', async ({ page }) => {
  // Nothing saved, watched or in progress from the start (the fake IPC wrapped before the app installs it); the lists stay.
  await page.addInitScript(() => {
    const internals: Record<string, unknown> = {};
    let real: ((cmd: string, args?: unknown) => Promise<unknown>) | null = null;
    Object.defineProperty(internals, 'invoke', {
      configurable: true,
      get: () => async (cmd: string, args?: unknown) => {
        if (cmd === 'library_list' || cmd === 'history_list' || cmd === 'favourite_episode_all') return [];
        if (cmd === 'watch_list') return { progress: [], titles: [] };
        return real!(cmd, args);
      },
      set: (v) => (real = v),
    });
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = internals;
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/ui/app.html?room=library');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);

  const library = page.locator('.outlet .library').filter({ visible: true });
  await expect(library.locator('.list-grid .list-tile, .list-grid > *').first()).toBeVisible();
  await expect(library.locator('.library-tabs .segment').filter({ hasText: /^All/ })).toHaveCount(0);
});
