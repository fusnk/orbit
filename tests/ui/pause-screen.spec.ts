/**
 * The pause screen (player/pause-info.ts): a title card over the paused picture, with the episode's
 * code, its name, the rating with its logo, and a timeline of where you are along the foot.
 */
import { expect, test, type Page } from '@playwright/test';
import { lookQuery } from './setups';

/** Opens `title` in the player, pauses it at 30:30 of 52:00, and waits out the pause screen's delay. */
async function pauseIn(page: Page, query: string, title: string): Promise<void> {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate((name) => window.orbitTest.openPlayer(name), title);
  await expect(page.locator('.player.started')).toBeAttached();
  await page.evaluate(() => window.orbitTest.status({ timePos: 1830, duration: 3120, paused: true }));
  await page.clock.runFor(6000);
  await expect(page.locator('.player.pause-info-on')).toBeAttached();
}

for (const [name, query] of [['arc', 'look=arc'], ['glass light', 'look=glass&theme=light'], ['largest Arabic', `${lookQuery('largest')}&lang=ar`]]) {
  test(`pause screen (${name}): the episode, the rating's logo and the timeline`, async ({ page }) => {
    await pauseIn(page, query!, 'Blackwater County');
    const info = page.locator('.pause-info');
    await expect(info.locator('.pause-info-code')).toHaveText(/4.*3/);
    await expect(info.locator('.pause-info-episode')).toHaveText('The Visitor');
    await expect(info.locator('.rating-badge.imdb')).toBeVisible();
    // Light over the picture in every theme.
    expect(await info.locator('.rating-value').evaluate((el) => getComputedStyle(el).color)).toBe('rgb(242, 238, 232)');
    await expect(info.locator('.pause-info-time').first()).toHaveText('30:30');
    await expect(info.locator('.pause-info-time').last()).toHaveText('52:00');
    const progress = await info.locator('.pause-info-track').evaluate((el) => parseFloat(el.style.getPropertyValue('--pause-progress')));
    expect(progress).toBeCloseTo(1830 / 3120, 3);
    // The timeline runs along the foot, under the words and on screen.
    const { body, timeline } = await info.evaluate((el) => ({
      body: el.querySelector('.pause-info-body')!.getBoundingClientRect().bottom,
      timeline: el.querySelector('.pause-info-timeline')!.getBoundingClientRect(),
    }));
    expect(timeline.top).toBeGreaterThan(body);
    expect(timeline.bottom).toBeLessThanOrEqual(900);
  });
}

test('pause screen over a film without its logo: the name in the serif face, no episode line', async ({ page }) => {
  await pauseIn(page, `look=arc&set.appearance=${encodeURIComponent(JSON.stringify({ logos: false }))}`, 'The Last Harbor');
  const info = page.locator('.pause-info');
  await expect(info.locator('.pause-info-episode')).toHaveCount(0);
  await expect(info.locator('.pause-info-code')).toHaveCount(0);
  await expect(info.locator('.pause-info-title')).toContainText('The Last Harbor');
  expect(await info.locator('.pause-info-title').evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Fraunces');
});
