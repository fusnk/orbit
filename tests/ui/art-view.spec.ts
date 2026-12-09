/**
 * The ⤢ on a title's banner (rooms/detail/art-view.ts): the artwork alone, filling the window,
 * in the Classic and Showcase title pages, and Esc or a click brings the page back.
 */
import { expect, test } from '@playwright/test';

for (const look of ['arc', 'crimson']) {
  test(`the artwork fills the window and Esc brings the page back (${look})`, async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`/tests/ui/app.html?look=${look}&title=${encodeURIComponent('Blackwater County')}`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
    const hero = page.locator('.detail-hero').filter({ visible: true });
    // Crimson's Panel title page sets its text on the picture's own stage.
    const content = look === 'crimson' ? '.pn-stage-body' : '.detail-content';
    await hero.locator('.art-view-button').click();
    await expect(hero).toHaveClass(/art-view/);
    // The whole window, with nothing of the page or its menu bar on it.
    // (Once it has slid in.)
    await expect.poll(async () => Object.values((await hero.boundingBox())!).map(Math.round)).toEqual([0, 0, 1400, 900]);
    await expect(hero.locator(content)).toBeHidden();
    await expect(page.locator('.titlebar')).toBeHidden();
    await expect(hero.locator('.art-view-caption')).toContainText('Blackwater County');
    await page.keyboard.press('Escape');
    await expect(hero).not.toHaveClass(/art-view/);
    await expect(hero.locator(content)).toBeVisible();
    await expect(hero.locator('.art-view-button')).toBeFocused();
    // And a click anywhere on it.
    await hero.locator('.art-view-button').click();
    await page.mouse.click(700, 450);
    await expect(hero).not.toHaveClass(/art-view/);
  });
}

// Showcase: the trailer's speaker button sits beside the ⤢, the same size, with a gap between them.
test('the ⤢ and the trailer’s speaker button sit side by side, apart (Showcase)', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/tests/ui/app.html?look=premiere&title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const hero = page.locator('.detail-hero').filter({ visible: true });
  // As when a trailer plays.
  await hero.locator('.trailer-sound').evaluate((b) => b.removeAttribute('hidden'));
  const sound = (await hero.locator('.trailer-sound').boundingBox())!;
  const art = (await hero.locator('.art-view-button').boundingBox())!;
  expect([Math.round(sound.width), Math.round(sound.height)]).toEqual([Math.round(art.width), Math.round(art.height)]);
  expect(Math.round(sound.y)).toBe(Math.round(art.y));
  expect(art.x - (sound.x + sound.width)).toBeGreaterThanOrEqual(6);
});

test('leaving the page while the artwork fills the window brings the menu bar back', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  await page.locator('.detail-hero').filter({ visible: true }).locator('.art-view-button').click();
  await expect(page.locator('.titlebar')).toBeHidden();
  // "/" opens Search over it: the title bar and menu stayed hidden there, and Esc didn't bring them back.
  await page.keyboard.press('/');
  await expect(page.locator('.outlet .search')).toBeVisible();
  await expect(page.locator('.titlebar')).toBeVisible();
  await expect(page.locator('html')).not.toHaveClass(/art-view-open/);
});

test('the artwork view keeps its Close button when the banner is drawn again', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/tests/ui/app.html?title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const hero = page.locator('.detail-hero').filter({ visible: true });
  await hero.locator('.art-view-button').click();
  await expect(hero.locator('.art-view-exit')).toBeVisible();
  // Details arriving (TMDB, quality badges) redraw the banner's contents, as here.
  await hero.evaluate((el) => el.replaceChildren(...[...el.children].filter((c) => !c.matches('.art-view-exit, .art-view-caption'))));
  await expect(hero.locator('.art-view-exit')).toBeVisible();
  await expect(hero.locator('.art-view-caption')).toBeAttached();
  await hero.locator('.art-view-exit').click();
  await expect(page.locator('.titlebar')).toBeVisible();
});

// Panel (Crimson): the speaker sits at the picture's bottom end corner, the ⤢ at its top, the same size.
test('the trailer’s speaker button sits at the foot of the Panel’s picture, the ⤢ at its top (crimson)', async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto(`/tests/ui/app.html?look=crimson&title=${encodeURIComponent('Blackwater County')}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
  const hero = page.locator('.detail-hero').filter({ visible: true });
  await hero.locator('.trailer-sound').evaluate((b) => b.removeAttribute('hidden'));
  const stage = (await hero.locator('.pn-stage').boundingBox())!;
  const sound = (await hero.locator('.trailer-sound').boundingBox())!;
  const art = (await hero.locator('.art-view-button').boundingBox())!;
  expect([Math.round(sound.width), Math.round(sound.height)]).toEqual([Math.round(art.width), Math.round(art.height)]);
  expect(sound.y + sound.height).toBeLessThanOrEqual(stage.y + stage.height);
  expect(sound.y).toBeGreaterThan(stage.y + stage.height / 2);
  expect(art.y).toBeLessThan(stage.y + stage.height / 2);
});
