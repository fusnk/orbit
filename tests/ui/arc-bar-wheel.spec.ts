/**
 * At the smallest window (960 wide) the Arc bar's pages scroll inside the capsule and Downloads sits past the fade
 * on most pages. A mouse wheel (up and down only) couldn't bring it into view; now it moves the pages along.
 */
import { expect, test } from '@playwright/test';

for (const look of ['arc', 'premiere']) {
  test(`${look} at 960: the mouse wheel brings the pages past the fade into view`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 });
    await page.goto(`/tests/ui/app.html?look=${look}&room=library`);
    await page.waitForFunction(() => 'orbitTest' in window);
    expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
    await expect(page.locator('.arc-bar')).toHaveAttribute('data-fit', 'scroll');
    const shown = () =>
      page.evaluate(() => {
        const links = document.querySelector('.ab-links')!.getBoundingClientRect();
        const tab = document.querySelector('.ab-tab[data-room="downloads"]')!.getBoundingClientRect();
        return tab.right <= links.right + 1;
      });
    expect(await shown()).toBe(false);
    const box = (await page.locator('.ab-links').boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await expect.poll(shown).toBe(true);
    // The page itself didn't scroll instead.
    expect(await page.locator('.outlet').filter({ visible: true }).first().evaluate((el) => el.scrollTop)).toBe(0);
  });
}
