/**
 * Class names two pages share, each page keeping its own look whatever order the sheets load in. The app
 * looked right only by luck: the profile editor's `.swatch` rules and the title page's `.quality-badge` were
 * overruled by another page's sheet loaded after them (Settings', the player's), so the title page's badges
 * wore the player's box and 8px margin, and swapping two imports would have changed both pages.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string, [width, height] = [1920, 1080]): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

/** Vite dev's <style> for a source file: moved to the end of <head> (loaded last), or switched off. */
const sheet = (page: Page, file: string, action: 'last' | 'off' | 'on') =>
  page.evaluate(
    ([file, action]) => {
      const style = document.querySelector<HTMLStyleElement>(`style[data-vite-dev-id$="${file}"]`);
      if (!style) throw new Error(`no sheet ${file}`);
      if (action === 'last') document.head.append(style);
      else style.media = action === 'off' ? 'not all' : '';
    },
    [file, action] as const,
  );

const LOOK = ['padding-inline-start', 'padding-inline-end', 'padding-block-start', 'margin-inline-end', 'border-start-start-radius', 'box-shadow', 'font-size', 'letter-spacing', 'white-space', 'width', 'height', 'flex-wrap'];
const styleOf = (page: Page, selector: string) =>
  page.locator(selector).filter({ visible: true }).first().evaluate((el, props) => Object.fromEntries(props.map((p) => [p, getComputedStyle(el).getPropertyValue(p)])), LOOK);

test("a title page's quality badges keep their own look, with or without the player's sheet", async ({ page }) => {
  // Crimson's banner shows them boxed (not as the plain dotted words of .hero-tags).
  await open(page, 'look=crimson');
  await page.evaluate(() => window.orbitTest.openTitle('The Last Harbor'));
  const badge = '.detail .quality-badges .quality-badge';
  const withPlayer = await styleOf(page, badge);
  await sheet(page, 'rooms/player/player.css', 'off');
  const withoutPlayer = await styleOf(page, badge);
  expect(withPlayer).toEqual(withoutPlayer);
  // Spaced by the row's own gap only, not the player's margin after each.
  expect(withPlayer['margin-inline-end']).toBe('0px');
});

test("the player's quality badge keeps its look when the title page's sheet loads after it", async ({ page }) => {
  // Crimson's former player, Theater, shows the badge in its bar (Stage puts the quality in its Source pill).
  await open(page, `look=crimson&set.player.layout=${encodeURIComponent(JSON.stringify({ preset: 'theater' }))}`);
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await page.mouse.move(900, 600);
  const badge = '.player .quality-badge';
  const before = await styleOf(page, badge);
  await sheet(page, 'rooms/detail/detail.css', 'last');
  expect(await styleOf(page, badge)).toEqual(before);
  expect(before['padding-inline-start']).toBe('7px');
});

for (const [where, query, size] of [
  ['Settings', 'room=settings&look=arc', [1280, 800]],
  ['the profile editor', 'room=settings&look=arc', [1280, 720]],
] as const) {
  test(`${where}'s colour swatches keep their look when the profile editor's sheet loads last`, async ({ page }) => {
    await open(page, query, [...size]);
    if (where === 'Settings') {
      await page.locator('.settings-nav-item[data-category="appearance"]').click();
    } else {
      await page.evaluate(async () => {
        const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
        void openProfileSwitcher(true);
      });
      await page.locator('.who [data-focus-id="main"]').click();
    }
    const scope = where === 'Settings' ? '.settings-pane' : '.who';
    const swatch = `${scope} .swatch[aria-pressed="true"], ${scope} button.swatch`;
    const before = { swatch: await styleOf(page, swatch), row: await styleOf(page, `${scope} .swatches`) };
    await sheet(page, 'rooms/profiles/profiles.css', 'last');
    expect({ swatch: await styleOf(page, swatch), row: await styleOf(page, `${scope} .swatches`) }).toEqual(before);
    expect(before.swatch.width).toBe('28px');
    expect(before.row['flex-wrap']).toBe('wrap');
  });
}
