/**
 * The player's Settings views in the whole app (app.html), with a show's episode playing and
 * mpv's track and chapter lists sent as it would.
 */
import { expect, test, type Page } from '@playwright/test';
import { LARGEST } from './setups';

const TRACKS = [
  { id: 1, kind: 'audio', title: null, lang: 'eng', codec: 'eac3', channels: 6, selected: true, secondary: false, external: false, default: true, forced: false },
  { id: 1, kind: 'sub', title: 'English (SDH)', lang: 'eng', codec: 'subrip', channels: null, selected: true, secondary: false, external: false, default: true, forced: false },
  { id: 2, kind: 'sub', title: 'Forced', lang: 'eng', codec: 'subrip', channels: null, selected: false, secondary: false, external: false, default: false, forced: true },
  { id: 3, kind: 'sub', title: null, lang: 'fra', codec: 'ass', channels: null, selected: false, secondary: false, external: false, default: false, forced: false },
];

/** Sends a player event for the file open now. */
const send = (page: Page, event: Record<string, unknown>) =>
  page.evaluate(async (e) => {
    const open = window.orbitTest.calls.filter(([cmd]) => cmd === 'player_open').at(-1);
    await window.orbitTest.emit('player://event', { load: (open?.[1] as { load: number }).load, ...e });
  }, event);

async function openPlayer(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await send(page, { kind: 'tracks', tracks: TRACKS });
}

/** How far each of a view's chips, slider labels and values sits from the panel's sides (the narrowest). */
const insets = (page: Page) =>
  page.locator('.player-panel:not([hidden])').evaluate((panel) => {
    const edge = panel.getBoundingClientRect();
    const near = [...panel.querySelectorAll<HTMLElement>('.chip, .slider-label, .slider-value')].filter((el) => el.offsetWidth > 0).map((el) => el.getBoundingClientRect());
    return { start: Math.min(...near.map((r) => r.left - edge.left)), end: Math.min(...near.map((r) => edge.right - r.right)) };
  });

test('Controls size: the slider lines up with the chips, clear of the panel edges', async ({ page }) => {
  await openPlayer(page);
  await page.locator('.player-button[aria-label="Settings"]').click();
  await page.locator('[data-focus-id="hub-controls-size"]').click();
  const chip = (await page.locator('.player-panel:not([hidden]) .chip').first().boundingBox())!;
  const label = (await page.locator('.player-panel:not([hidden]) .slider-label').boundingBox())!;
  expect(Math.abs(label.x - chip.x), 'label under the first chip').toBeLessThanOrEqual(1);
  const { start, end } = await insets(page);
  expect(start).toBeGreaterThanOrEqual(16);
  expect(end).toBeGreaterThanOrEqual(16);
});

test("no view's contents touch the panel header", async ({ page }) => {
  test.setTimeout(120_000);
  await openPlayer(page);
  const gaps: Record<string, number> = {};
  const gap = () =>
    page.locator('.player-panel:not([hidden])').evaluate((panel) => {
      const header = panel.querySelector('.player-panel-header')!.getBoundingClientRect().bottom;
      const first = [...panel.querySelector('.player-panel-body')!.children].find((el) => (el as HTMLElement).offsetHeight > 0)!;
      return Math.round(first.getBoundingClientRect().top - header);
    });
  const views = ['picture', 'source', 'subtitles', 'audio', 'transcript', 'chapters', 'speed', 'subtitle-style', 'timing', 'sound', 'sleep', 'info', 'controls-size'];
  for (const view of views) {
    if (!(await page.locator('.player-panel:not([hidden]) .hub-grid').isVisible())) await page.keyboard.press('c');
    const entry = page.locator(`.player-panel:not([hidden]) [data-focus-id="hub-${view}"]`);
    if (!(await entry.isVisible())) continue;
    await entry.click();
    gaps[view] = await gap();
    await page.locator('.player-panel:not([hidden]) .player-panel-header button').first().click();
  }
  await page.keyboard.press('Escape');
  await page.locator('.player-button[aria-label="Episodes"]').click();
  gaps.episodes = await gap();
  expect(Object.keys(gaps).length).toBeGreaterThan(10);
  expect(Object.entries(gaps).filter(([, px]) => px < 6)).toEqual([]);
});

test("Stream info: the switch lines up with the list under it", async ({ page }) => {
  await openPlayer(page);
  await page.keyboard.press('c');
  await page.locator('[data-focus-id="hub-info"]').click();
  const label = (await page.locator('.player-panel:not([hidden]) .switch-label').boundingBox())!;
  const term = (await page.locator('.player-panel:not([hidden]) dt').first().boundingBox())!;
  expect(Math.abs(label.x - term.x), 'label over the first term').toBeLessThanOrEqual(1);
});

test('right to left, an English chapter name in the hub is cut at its end, not its start', async ({ page }) => {
  await openPlayer(page, 'lang=ar');
  await send(page, { kind: 'chapters', chapters: [{ time: 0, title: 'The harbour at night, and a very long chapter title that runs on and on' }] });
  await page.keyboard.press('c');
  const value = page.locator('[data-focus-id="hub-chapters"] .hub-row-value');
  const [box, first] = await value.evaluate((el) => {
    const range = document.createRange();
    range.setStart(el.firstChild!, 0);
    range.setEnd(el.firstChild!, 1);
    const r = range.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return [{ left: b.left, right: b.right }, { left: r.left, right: r.right }];
  });
  expect(first.left, 'its first letter shows').toBeGreaterThanOrEqual(box.left - 1);
  expect(first.right).toBeLessThanOrEqual(box.right + 1);
});

test('Subtitles opens on the language showing, not scrolled down to the second subtitle', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPlayer(page);
  await page.locator('.player-button[aria-label="Settings"]').click();
  await page.locator('[data-focus-id="hub-subtitles"]').click();
  await expect(page.locator('.player-panel:not([hidden]) [data-focus-id="sub-off"]')).toBeVisible();
  await expect(page.locator('[data-focus-id="lang-en"]')).toBeFocused();
  expect(await page.locator('.player-panel:not([hidden]) .player-panel-body').evaluate((el) => el.scrollTop)).toBe(0);
});

// Forty languages squeezed the list, and its search field gave up its height first: a sliver you could barely click.
test('Subtitles: with many languages the search field keeps its full height', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openPlayer(page);
  const langs = ['eng', 'fra', 'spa', 'ger', 'ita', 'por', 'dut', 'swe', 'nor', 'dan', 'fin', 'pol', 'cze', 'hun', 'rum', 'gre', 'tur', 'ara', 'heb', 'rus', 'ukr', 'chi', 'jpn', 'kor', 'tha', 'vie', 'ind', 'hin', 'bul', 'hrv'];
  await send(page, { kind: 'tracks', tracks: langs.map((lang, i) => ({ id: i + 1, kind: 'sub', title: null, lang, codec: 'subrip', channels: null, selected: i === 0, secondary: false, external: false, default: i === 0, forced: false })) });
  await page.locator('.player-button[aria-label="Settings"]').click();
  await page.locator('[data-focus-id="hub-subtitles"]').click();
  const search = page.locator('.player-panel:not([hidden]) .panel-search');
  await expect(search).toBeVisible();
  expect((await search.boundingBox())!.height).toBeGreaterThanOrEqual(32);
});

// A season too long for the panel (the largest type on a laptop screen): its foot fades where more episodes are,
// as the scrolling rows do, instead of cutting the last row in half; scrolled to the end, only the top fades.
test('largest 1366×768: the Episodes panel fades where more episodes are scrolled out of it', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await openPlayer(page, `${LARGEST}&set.appearance=${encodeURIComponent(JSON.stringify({ effects: 'full' }))}`);
  await page.locator('.player-button[aria-label="Episodes"]').click();
  const body = page.locator('.player-panel:not([hidden]) .player-panel-body');
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight + 4), 'the season runs past the panel').toBe(true);
  await expect(body).toHaveClass(/more-after/);
  expect(await body.evaluate((el) => getComputedStyle(el).maskImage)).toContain('calc(100% - 40px)');
  await body.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(body).toHaveClass(/more-before/);
  await expect(body).not.toHaveClass(/more-after/);
});

// Streaming and Cinema centre play/pause and the jumps on the picture. In a window under 1000px a panel or Next Up
// came down over them; they step aside while one is open, and Space still plays and pauses.
for (const preset of ['streaming', 'cinema']) {
  test(`${preset}, narrow window: a panel or Next Up hides the centred transport; Space still pauses`, async ({ page }) => {
    await page.setViewportSize({ width: 960, height: 600 });
    await openPlayer(page, `set.player.layout=${encodeURIComponent(JSON.stringify({ preset }))}`);
    const pause = page.locator('.player-bar-start > .large');
    const shown = () => pause.evaluate((el) => getComputedStyle(el).visibility === 'visible');
    const bar = (await page.locator('.player-bottom').boundingBox())!;
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height - 10);
    expect(await shown(), 'shown with nothing open').toBe(true);
    await page.locator('.player [aria-label^="Settings"]').first().click();
    await expect(page.locator('.player-panel')).toBeVisible();
    expect(await shown(), 'under a panel').toBe(false);
    await page.keyboard.press('Escape');
    await expect(page.locator('.player-panel')).toBeHidden();
    expect(await shown(), 'back once it closes').toBe(true);
    // Next Up, with play/pause focused before it came: Space pauses (the button can't take it, hidden).
    await pause.focus();
    await page.evaluate(() => window.orbitTest.status({ timePos: 3570 }));
    await expect(page.locator('.next-up')).toBeVisible();
    expect(await shown(), 'under Next Up').toBe(false);
    const pauses = () => page.evaluate(() => window.orbitTest.calls.filter(([cmd]) => cmd === 'player_set_paused').length);
    const before = await pauses();
    await page.keyboard.press('Space');
    await expect.poll(pauses, { message: 'Space toggles play' }).toBe(before + 1);
    // Wide, nothing changes: the panel stays clear of them.
    await page.setViewportSize({ width: 1920, height: 1080 });
    expect(await shown(), 'wide, beside Next Up').toBe(true);
  });
}
