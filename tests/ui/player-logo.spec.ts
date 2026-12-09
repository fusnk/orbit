/**
 * The title's logo in the player's controls (index.ts, layout.ts): a wide logo takes the
 * name's place in every preset, sized to the line the name had; a stacked one keeps the name
 * in the slim bars; Settings → Use title logos off keeps the name everywhere.
 */
import { expect, test, type Page } from '@playwright/test';

const PRESETS = ['orbit', 'minimal', 'streaming', 'theater', 'cinema', 'compact', 'floating', 'tv', 'arc'];

async function play(page: Page, title: string, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.evaluate((name) => window.orbitTest.openPlayer(name), title);
  await page.evaluate(() => window.orbitTest.status({ paused: true }));
}

const layout = (preset: string) => `set.player.layout=${encodeURIComponent(JSON.stringify({ preset }))}`;

for (const preset of PRESETS) {
  test(`${preset}: a wide logo replaces the name and fits its line`, async ({ page }) => {
    // Two words: the sample logo is one wide line.
    await play(page, 'Blackwater County', layout(preset));
    const heading = page.locator(preset === 'streaming' ? '.layout-info-title' : '.player-name .player-title');
    await expect(heading).toHaveClass(/has-logo/);
    const logo = heading.locator('.title-logo');
    await expect(logo).toBeVisible();
    // The name stays for screen readers.
    await expect(heading.locator('.title-logo-name')).toHaveText('Blackwater County');
    const box = await logo.boundingBox();
    expect(box!.height, 'the logo is drawn').toBeGreaterThan(16);
    // TV draws everything larger, for across the room.
    const most = preset === 'streaming' ? 140 : ['cinema', 'arc'].includes(preset) ? 50 : preset === 'tv' ? 40 : 32;
    expect(box!.height, 'the logo keeps to its line').toBeLessThanOrEqual(most);
  });
}

test('a stacked logo keeps the name in the slim bar', async ({ page }) => {
  // Three words: the sample logo is a stacked block.
  await play(page, 'The Last Harbor', layout('orbit'));
  const heading = page.locator('.player-name .player-title');
  await expect(heading.locator('.title-logo-name')).toBeVisible();
  await expect(heading).not.toHaveClass(/has-logo/);
  await expect(heading.locator('.title-logo')).toHaveCount(0);
});

test('with title logos off, the bar keeps the name', async ({ page }) => {
  await play(page, 'Blackwater County', `${layout('orbit')}&set.appearance={"logos":false}`);
  await expect(page.locator('.player-name .player-title .title-logo-name')).toBeVisible();
  await expect(page.locator('.player-name .title-logo')).toHaveCount(0);
});
