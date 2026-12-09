/**
 * A text field left behind (Search's, the command palette's) mustn't leave the browser hunting for a caret
 * spot on every frame: after Search was opened once, a paused player (or Home with its banner drifting)
 * cost several times the work per frame for the rest of the session (src/app/stale-selection.ts).
 * Chromium's trace names that hunt; it should not show up at all.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?look=glass&set.playback.resume-source.main=%22best%22&${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

/** How often, over two seconds of frames, the browser looked for a place for a caret. */
async function caretHunts(page: Page): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  const events: Record<string, string>[] = [];
  cdp.on('Tracing.dataCollected', (e) => events.push(...e.value));
  const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve));
  await cdp.send('Tracing.start', { categories: '*,disabled-by-default-blink.debug', transferMode: 'ReportEvents' });
  await page.waitForTimeout(2000);
  await cdp.send('Tracing.end');
  await done;
  await cdp.detach();
  return events.filter((e) => e.name?.startsWith('EditingUtility::')).length;
}

test('Search, typed in and left, leaves nothing for a paused player to hunt every frame', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.evaluate(() => window.orbitTest.go('search'));
  await page.keyboard.type('harbor');
  await page.evaluate(() => window.orbitTest.settled());
  await page.evaluate(() => window.orbitTest.go('home'));
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await page.evaluate(() => window.orbitTest.status({ pause: true }));
  expect(await caretHunts(page)).toBe(0);
});

test('the command palette, typed in and closed, leaves nothing for Home to hunt every frame', async ({ page }) => {
  await openApp(page, 'room=home');
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette input')).toBeFocused();
  await page.keyboard.type('harb');
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
  // Its closing frames aside: what matters is every frame after.
  await page.waitForTimeout(300);
  expect(await caretHunts(page)).toBe(0);
});
