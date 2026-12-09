/**
 * Room kept for bars whose size isn't fixed: what sits above the player's controls, the page beside the
 * floating pill, and Home's cinematic banner. Each makes the bar bigger than its preset's usual size, as a
 * larger control, a taller pill or a bigger button would, and checks nothing ends up under it.
 */
import { expect, test, type Page } from '@playwright/test';
import { BOTTOM_PILL } from './setups';

const PRESETS = ['orbit', 'minimal', 'streaming', 'theater', 'cinema', 'compact', 'floating', 'tv', 'arc'];

async function openPlayer(page: Page, layout: string, css: string): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`/tests/ui/player.html?layout=${layout}&bg=gradient`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.addStyleTag({ content: `*, *::before, *::after { transition: none !important; animation: none !important; } ${css}` });
  await page.evaluate(() => window.orbitTest.start());
  await expect(page.locator('.player.started')).toBeVisible();
}

/** The top of the highest control drawn in the bottom bar's box, and the bottom of the top bar's controls. */
const bars = (page: Page) =>
  page.evaluate(() => {
    const shown = (el: Element) => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0;
    const bottom = document.querySelector('.player-bottom')!;
    const box = bottom.getBoundingClientRect();
    const tops = [...bottom.querySelectorAll('button, .seek, .player-time, .player-name')].filter(shown).map((el) => el.getBoundingClientRect().top).filter((top) => top >= box.top - 0.5);
    const top = document.querySelector('.player-top')!;
    const ends = [...top.querySelectorAll('button, .player-name, .source-group')].filter(shown).map((el) => el.getBoundingClientRect().bottom);
    return { controls: Math.min(...tops), top: Math.max(top.getBoundingClientRect().bottom, ...ends) };
  });

for (const layout of PRESETS) {
  test(`${layout}: Next Up, Skip and the panel stay above a taller control bar`, async ({ page }) => {
    // Every button in the bottom bar 60px taller than the preset draws it.
    await openPlayer(page, layout, '.player .player-bottom .player-button { height: calc(44px * var(--ps) + 60px) !important; }');
    for (const show of ['panel', 'next-up', 'skip']) {
      await page.evaluate((show) => {
        if (show === 'panel') document.querySelector<HTMLElement>('.player-button[aria-label="Settings"]')!.click();
        else {
          for (const el of document.querySelectorAll<HTMLElement>('.player-panel')) el.hidden = true;
          const el = document.querySelector<HTMLElement>(show === 'skip' ? '.skip-segment' : '.next-up')!;
          el.hidden = false;
          el.textContent ||= 'Skip intro';
        }
      }, show);
      const box = (await page.locator(show === 'panel' ? '.player-panel:not([hidden])' : `.${show === 'skip' ? 'skip-segment' : 'next-up'}`).boundingBox())!;
      const { controls } = await bars(page);
      expect(box.y + box.height, `${show} above the controls`).toBeLessThanOrEqual(controls + 0.5);
    }
  });

  test(`${layout}: the panel stays below a taller top bar`, async ({ page }) => {
    await openPlayer(page, layout, '.player .player-top { height: calc(88px * var(--ps) + 72px) !important; }');
    await page.locator('.player-button[aria-label="Settings"]').evaluate((el: HTMLElement) => el.click());
    const panel = (await page.locator('.player-panel:not([hidden])').boundingBox())!;
    const { top, controls } = await bars(page);
    expect(panel.y, 'below the top bar').toBeGreaterThanOrEqual(top);
    expect(panel.y + panel.height, 'above the controls').toBeLessThanOrEqual(controls + 0.5);
  });

  test(`${layout}: a panel from the top drops from a taller top bar, not over it`, async ({ page }) => {
    await openPlayer(page, layout, '.player .player-top { height: calc(88px * var(--ps) + 72px) !important; }');
    // The Source chip's list, which drops from the top bar (over its last 16px).
    await page.locator('.player-top .source-group button').first().evaluate((el: HTMLElement) => el.click());
    const panel = (await page.locator('.player-panel.from-top:not([hidden])').boundingBox())!;
    const bar = (await page.locator('.player-top').boundingBox())!;
    const ps = await page.locator('.player').evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue('--ps-size')) * parseFloat(getComputedStyle(el).getPropertyValue('--ps-base')));
    expect(panel.y).toBeGreaterThanOrEqual(bar.y + bar.height - 16 * ps - 0.5);
  });
}

async function openApp(page: Page, query: string, size: { width: number; height: number }, css = ''): Promise<void> {
  await page.setViewportSize(size);
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => window.orbitTest?.ready);
  await page.evaluate(() => window.orbitTest.ready);
  await page.addStyleTag({ content: `*, *::before, *::after { transition: none !important; animation: none !important; } ${css}` });
}

// A pill 30px taller than its usual 44px (bigger text, a theme's own padding).
const TALL_PILL = ':root[data-nav="dock"] .nav { padding-block: 20px !important; }';

test('a taller bottom pill: the last row scrolls clear of it, and a toast rises above it', async ({ page }) => {
  await openApp(page, BOTTOM_PILL, { width: 1280, height: 720 }, TALL_PILL);
  await page.locator('.home .hero').waitFor();
  await page.waitForTimeout(300);
  const result = await page.evaluate(async () => {
    const outlet = document.querySelector<HTMLElement>('#app > .outlet')!;
    outlet.scrollTop = outlet.scrollHeight;
    // The page's own module (Vite serves it once): the toast the app shows.
    const toastModule = '/src/components/toast.ts';
    const { toast } = (await import(/* @vite-ignore */ toastModule)) as { toast: (message: string) => void };
    toast('Added to your library');
    await new Promise((r) => setTimeout(r, 300));
    const leaves = [...outlet.querySelectorAll('*')].filter((el) => !el.children.length && !el.closest('.outlet > :not(.view-shown)') && el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().height > 0);
    return {
      pill: document.querySelector('.nav')!.getBoundingClientRect().top,
      last: Math.max(...leaves.map((el) => el.getBoundingClientRect().bottom)),
      toast: document.querySelector('.toast')!.getBoundingClientRect().bottom,
    };
  });
  expect(result.last, 'last row above the pill').toBeLessThanOrEqual(result.pill);
  expect(result.toast, 'toast above the pill').toBeLessThanOrEqual(result.pill);
});

test('a taller top pill: the first row starts below it', async ({ page }) => {
  await openApp(page, `look=arc&set.theme.layout=${encodeURIComponent(JSON.stringify({ position: 'dock', place: 'top' }))}&room=library`, { width: 1280, height: 720 }, TALL_PILL);
  await page.waitForTimeout(300);
  const result = await page.evaluate(() => {
    const outlet = document.querySelector<HTMLElement>('#app > .outlet')!;
    const first = Math.min(...[...outlet.querySelectorAll('*')].filter((el) => !el.children.length && !el.closest('.outlet > :not(.view-shown)') && el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().height > 0).map((el) => el.getBoundingClientRect().top));
    return { pill: document.querySelector('.nav')!.getBoundingClientRect().bottom, first };
  });
  expect(result.first).toBeGreaterThanOrEqual(result.pill);
});

for (const look of ['crimson', 'afterglow']) {
  test(`${look}: the banner's dots and a bigger sound button stay level, side by side`, async ({ page }) => {
    await openApp(page, `look=${look}`, { width: 1280, height: 720 }, '.hero .trailer-sound { width: 48px !important; height: 48px !important; }');
    await page.locator('.home .hero .hero-dots').waitFor();
    await page.locator('.hero .trailer-sound').evaluate((el: HTMLElement) => (el.hidden = false));
    const dots = (await page.locator('.hero .hero-dots').boundingBox())!;
    const sound = (await page.locator('.hero .trailer-sound').boundingBox())!;
    expect(Math.abs(dots.y + dots.height / 2 - (sound.y + sound.height / 2)), 'level').toBeLessThanOrEqual(1);
    expect(dots.x + dots.width, 'side by side').toBeLessThanOrEqual(sound.x);
  });

  test(`${look}: Up next beside the banner stays below the top pill`, async ({ page }) => {
    // The cinematic banner with the floating pill at the top, on a short window: the list of picks scrolls inside its panel.
    const nav = encodeURIComponent(JSON.stringify({ position: 'dock', place: 'top' }));
    await openApp(page, `look=${look}&set.theme.layout=${nav}`, { width: 1280, height: 560 });
    await page.locator('.home .hero').waitFor();
    await page.locator('.home').evaluate((el) => el.classList.add('hero-next'));
    const queue = (await page.locator('.hero .hero-queue').boundingBox())!;
    const pill = (await page.locator('.nav').boundingBox())!;
    expect(queue.y, 'below the pill').toBeGreaterThanOrEqual(pill.y + pill.height);
  });
}
