/**
 * Review 12-09, group `home`: the Home builder, Release Radar, Liquid glass ink and a few labels.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready)).toBe(true);
}

// Reset after the Dashboard preset kept the layout to restore in `resetArrangement`, but the button dropped it
// before saving, so "Restore previous layout" went away and the Home before the preset was lost.
test('Home rows: Reset after Use Dashboard still offers Restore previous layout, and it brings back the Home before', async ({ page }) => {
  await open(page, 'room=settings&set.settings.show-all=true');
  await page.locator('.settings-nav-item[data-category="home-library"]').click();
  await page.evaluate(() => window.orbitTest.settled(4000));
  const look = () => page.locator('.home-row-item', { hasText: 'Trending This Week' }).locator('.home-row-look');
  // The person's own Home: Trending at half width.
  await look().click();
  await page.getByRole('menuitemradio', { name: 'Half width' }).click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(look()).toHaveText('Posters · Half width');

  const restore = page.getByRole('button', { name: 'Restore previous layout' });
  await expect(restore).toHaveCount(0);
  await page.getByRole('button', { name: 'Use Dashboard' }).click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(restore).toBeVisible();

  await page.locator('.home-rows-section .addons-heading').getByRole('button', { name: 'Reset' }).click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(restore).toBeVisible();
  await expect(look()).toHaveText('Posters');

  await restore.click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(look()).toHaveText('Posters · Half width');
  await expect(restore).toHaveCount(0);
});

// A Home builder change that couldn't be saved toasted "Couldn't save", then at once "Home now uses the Dashboard
// layout" over it, and the builder drew the unsaved layout (Restore offered) though Home and a restart didn't have it.
test("Home rows: Use Dashboard that can't be saved says so, and the builder keeps the saved layout", async ({ page }) => {
  await open(page, 'room=settings&set.settings.show-all=true&fail.settings_set:home.layout=storage');
  await page.locator('.settings-nav-item[data-category="home-library"]').click();
  await page.evaluate(() => window.orbitTest.settled(4000));
  await page.getByRole('button', { name: 'Use Dashboard' }).click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(page.locator('.toast').filter({ visible: true })).toHaveText(['Couldn’t save that setting.']);
  await expect(page.getByRole('button', { name: 'Restore previous layout' })).toHaveCount(0);
});

// The Radar chose its action from every lookup it remembered, so after For you + All found no TMDB, Episodes showed a
// bare "Connect TMDB" button about films it doesn't show, and no "nothing coming up" message (a failed films lookup
// left an error and Try again the same way).
test('Release Radar: Episodes says nothing about films without TMDB, and says when nothing is coming', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  // No episode dates either (the followed shows' details don't come), so nothing is coming up.
  await open(page, 'room=library&no-tmdb&fail.addon_request:/meta/=null');
  await page.locator('.library-tabs .segment').filter({ hasText: /Release Radar/ }).click();
  await page.evaluate(() => window.orbitTest.settled());
  const radar = page.locator('.outlet .calendar.radar');
  // For you + All: the films line and its one action.
  await expect(radar.locator('.radar-note').first()).toHaveText('Connect TMDB to see film release dates (Settings → Accounts & Services).');
  await expect(radar.locator('.radar-note-actions')).toHaveCount(1);
  const episodes = radar.locator('.calendar-filters .segment[data-focus-id="calendar-show-episodes"]');
  await episodes.click();
  await page.evaluate(() => window.orbitTest.settled());
  await expect(episodes).toHaveAttribute('aria-pressed', 'true');
  await expect(radar.locator('.radar-note-actions')).toHaveCount(0);
  await expect(radar.locator('.radar-note')).toHaveText(['Nothing coming up yet. Follow shows and save films to My Library, and their new episodes and release dates show up here.']);
});

// Liquid glass set `--color-muted` / `--color-faint`, which nothing reads (Orbit's are `--color-text-muted` /
// `--color-text-faint`): on a light theme's glass turned dark over dark art (white ink), hints, dates and meta lines
// kept the theme's dark greys, about 2.3:1 on the dark glass.
test("Liquid glass: a light theme's glass turned dark gives muted and faint text the glass's second ink", async ({ page }) => {
  const light = { id: 'mine-0000abcd', name: 'Light glass', colors: { bg: '#f5f2ee', panel: '#ebe6e0', raised: '#e3ddd6', text: '#1a1715', muted: '#5c554f', faint: '#665e57', danger: '#c9373c', accent: '#e04349' }, fonts: 'inter', style: 'glass' };
  await page.setViewportSize({ width: 1280, height: 800 });
  // A test machine's few cores would turn Reduce visual effects on by itself (auto-effects.ts), and the glass with it.
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 }));
  const set = (value: unknown) => encodeURIComponent(JSON.stringify(value));
  await open(page, `room=settings&look=glass&set.appearance=${set({ effects: 'full' })}&set.theme.mine=${set([light])}&theme=${light.id}`);
  await page.evaluate(() => window.orbitTest.settled());
  expect(await page.evaluate(() => [document.documentElement.dataset.liquid, document.documentElement.dataset.theme])).toEqual(['on', 'light']);
  const inks = await page.locator('.settings-pane').evaluate((pane) => {
    // Each colour as the page resolves it, inside the pane: the glass's inks and the text tokens.
    const probe = (color: string) => {
      const el = document.createElement('span');
      el.style.color = color;
      pane.append(el);
      const resolved = getComputedStyle(el).color;
      el.remove();
      return resolved;
    };
    const read = () => ({ ink2: probe('var(--lg-ink-2)'), muted: probe('var(--color-text-muted)'), faint: probe('var(--color-text-faint)'), hint: getComputedStyle(pane.querySelector('.setting-hint')!).color });
    const own = pane.dataset.glassInk;
    // Over light Settings the glass stays light; what the sampler does over dark art (glass-sample.ts), set at once.
    const dark = read();
    pane.dataset.glassInk = 'light';
    const flipped = read();
    if (own) pane.dataset.glassInk = own;
    return { own, dark, flipped };
  });
  // Light glass, dark ink: the theme's own muted and faint, made for light surfaces.
  expect(inks.own).toBe('dark');
  expect(inks.dark).toEqual({ ink2: inks.dark.ink2, muted: 'rgb(92, 85, 79)', faint: 'rgb(102, 94, 87)', hint: 'rgb(102, 94, 87)' });
  // Dark glass, white ink: the glass's second ink.
  expect(inks.flipped).toEqual({ ink2: 'rgba(235, 235, 245, 0.64)', muted: 'rgba(235, 235, 245, 0.64)', faint: 'rgba(235, 235, 245, 0.64)', hint: 'rgba(235, 235, 245, 0.64)' });
});

// With a range of years picked on the sliders, the Released button beside them still read "Any time" and wasn't on.
for (const [range, label] of [
  [{ yearFrom: 1990, yearTo: 2005 }, 'Released: 1990–2005'],
  [{ yearFrom: 1990 }, 'Released: Since 1990'],
  [{ yearTo: 2005 }, 'Released: Up to 2005'],
] as const) {
  test(`Discover filters: the Released button says the years picked (${label})`, async ({ page }) => {
    test.setTimeout(60_000); // Discover and a grid: slow on a busy machine
    await page.setViewportSize({ width: 1280, height: 4000 });
    await open(page, `room=explore&set.explore.filters=${encodeURIComponent(JSON.stringify(range))}`);
    await page.locator('.outlet [data-section^="themes"] .see-all-tile').filter({ visible: true }).first().click();
    await page.evaluate(() => window.orbitTest.settled());
    await page.locator('.filter-toggle').filter({ visible: true }).click();
    const released = page.locator('.filter-menu').filter({ visible: true }).filter({ has: page.locator('.filter-value') }).and(page.locator('[aria-label^="Released:"]'));
    await expect(released).toHaveAttribute('aria-label', label);
    await expect(released).toHaveClass(/\bon\b/);
  });
}
