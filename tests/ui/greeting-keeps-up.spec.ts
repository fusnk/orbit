/**
 * Home's greeting left on screen: "Good evening · 30 minutes until midnight" stayed as it was
 * overnight (or across sleep) until Home was left and opened again.
 */
import { expect, test } from '@playwright/test';

test('the greeting keeps up with the clock while Home stays open', async ({ page }) => {
  // The idle screen off (it would cover Home after 10 minutes without input).
  await page.clock.install({ time: new Date('2026-09-10T23:30:00') });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/tests/ui/app.html?room=home&set.onboarding.done=true&set.home.layout.main={"greeting":true}&set.ambient.after=0');
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
  const line = page.locator('.home-greeting-line').filter({ visible: true });
  await expect(line).toContainText('30 minutes');
  // 10 minutes on, still on Home.
  await page.clock.runFor(10 * 60_000);
  await expect(line).toContainText('20 minutes');
});
