/**
 * Appearance settings under each theme style (crimson.css, afterglow.css, glass.css): a style dresses the
 * app but must not undo what the person picked, or turn unreadable on light colours of their own.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
}

const set = (key: string, value: unknown) => `set.${key}=${encodeURIComponent(JSON.stringify(value))}`;

/** WCAG contrast of two `rgb(…)` colours. */
function contrast(a: string, b: string): number {
  const lum = (rgb: string) => {
    const [r, g, bl] = rgb.match(/[\d.]+/g)!.slice(0, 3).map((n) => {
      const c = Number(n) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

// A light theme of the person's own, made from the Crimson preset in Theme Studio (its style comes along).
const PALE = { id: 'mine-0a0b0c0d', name: 'Pale', fonts: 'inter', style: 'crimson', colors: { bg: '#f4f1ec', panel: '#ffffff', raised: '#ebe6df', text: '#1b1714', muted: '#5d554e', faint: '#8a8178', danger: '#c62828', accent: '#c8102e' } };

test('crimson style on light colours: the current page stays readable once the bar turns solid', async ({ page }) => {
  // Movies: long enough to scroll the bar solid in a 1080p window (My Library, without a banner, may not be).
  await openApp(page, ['room=movies', set('theme.mine', [PALE]), set('theme', PALE.id), set('theme.layout', { position: 'top', side: 'start', align: 'start' })].join('&'));
  await page.locator('.outlet').evaluate((el) => {
    el.scrollTop = 600;
    el.dispatchEvent(new Event('scroll'));
  });
  await expect(page.locator('.outlet.scrolled')).toHaveCount(1);
  const colors = await page.evaluate(() => ({
    text: getComputedStyle(document.querySelector('.nav-item.active')!).color,
    bar: getComputedStyle(document.querySelector('.titlebar')!).backgroundColor,
  }));
  expect(contrast(colors.text, colors.bar), JSON.stringify(colors)).toBeGreaterThan(4.5);
});

for (const theme of ['crimson', 'afterglow', 'glass', 'light']) {
  test(`Orbit Arc with the ${theme} theme marks the current page with a soft pill in the theme's own text colour`, async ({ page }) => {
    await openApp(page, `look=arc&theme=${theme}`);
    const pill = await page.locator('.ab-tab.active').evaluate((el) => {
      const probe = document.body.appendChild(document.createElement('span'));
      probe.style.color = 'var(--color-text)';
      const text = getComputedStyle(probe).color;
      probe.remove();
      return { background: getComputedStyle(el).backgroundColor, color: getComputedStyle(el).color, weight: getComputedStyle(el).fontWeight, text };
    });
    // The design: a 14% wash of the text colour behind the bold word, whatever the theme's accent.
    expect(pill.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(pill.color).toBe(pill.text);
    expect(pill.weight).toBe('700');
  });
}

for (const corners of ['sharp', 'classic', 'round'] as const) {
  test(`landscape cards follow the Corners setting (${corners})`, async ({ page }) => {
    await openApp(page, `room=home&${set('appearance', { rowStyle: 'landscape', corners })}`);
    const radius = await page
      .locator('.landscape-card .frame')
      .first()
      .evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
    // Square-ish strips of art: sharp and classic as before (4px, 8px), round visibly rounder.
    expect(radius).toBe({ sharp: 4, classic: 8, round: 14 }[corners]);
  });
}

for (const [motion, os, lifts] of [
  ['reduce', 'no-preference', false],
  ['full', 'reduce', true],
  ['system', 'reduce', false],
] as const) {
  test(`profile tiles follow Motion: ${motion} (system asks for ${os})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: os });
    await openApp(page, `room=settings&${set('appearance', { motion })}`);
    await page.evaluate(async () => {
      const { openProfileSwitcher } = (await import('/src/rooms/profiles/picker.ts' as string)) as typeof import('../../src/rooms/profiles/picker');
      void openProfileSwitcher();
    });
    const tile = page.locator('.who.overlay .who-tile').first();
    await tile.hover();
    expect((await tile.evaluate((el) => getComputedStyle(el).transform)) !== 'none').toBe(lifts);
  });
}

test('Settings: choosing or removing a wallpaper keeps the keyboard focus on its row', async ({ page }) => {
  await page.goto('/tests/ui/app.html?room=settings&set.settings.show-all=true');
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  const control = page.locator('.wallpaper-control:has(input[accept^="image/"])');
  await control.locator('button').first().focus();
  // A PNG's first bytes are all Rust checks; the picker's answer is handed over as the system's file dialog would.
  await control.locator('input[type="file"]').evaluate((input: HTMLInputElement) => {
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])], 'wall.png', { type: 'image/png' }));
    input.files = files.files;
    input.dispatchEvent(new Event('change'));
  });
  await expect(control.locator('button.danger')).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.closest('.wallpaper-control') !== null)).toBe(true);
  await control.locator('button.danger').focus();
  await page.keyboard.press('Enter');
  await expect(control.locator('button.danger')).toHaveCount(0);
  await expect(control.locator('button').first()).toBeFocused();
});

// One of the person's own themes saved from Theme Studio, carrying its Type & finish and its menu.
const NIGHT_RAIL = {
  id: 'mine-0e0f1a1b',
  name: 'Night Rail',
  fonts: 'inter',
  colors: { bg: '#0b0d12', panel: '#141821', raised: '#1c2230', text: '#f2f4f8', muted: '#a7afbf', faint: '#6b7385', danger: '#ff5c5c', accent: '#33c3ff' },
  appearance: { tint: false, glow: 'strong', corners: 'sharp', posterSize: 'large', heroStyle: 'split', detailBackground: 'normal' },
  layout: { position: 'rail', side: 'start', align: 'center', place: 'bottom', items: [] },
};

test('Settings: choosing a theme of your own shows the menu and Type & finish it brings, and keeps focus on its card', async ({ page }) => {
  await openApp(page, ['room=settings', 'set.settings.show-all=true', set('theme.mine', [NIGHT_RAIL])].join('&'));
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  const value = (label: string) => page.locator('.settings-pane .setting-row[data-compact]', { has: page.locator('.setting-label', { hasText: new RegExp(`^${label}$`) }) }).locator('.setting-value-text');
  await expect(value('Where the menu lives')).toHaveText('Arc bar');
  await page.locator('.my-themes .theme-card', { hasText: 'Night Rail' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.dataset.nav === 'rail');
  // The rows further down the page say what's on screen now, not what was there before the theme.
  await expect(value('Where the menu lives')).not.toHaveText('Arc bar');
  await expect(value('Background glow from artwork')).not.toHaveText('Normal');
  await expect(value('Home banner')).not.toHaveText('Card');
  await expect(value('Corners')).not.toHaveText('Classic');
  await expect(page.locator('.my-themes .theme-card', { hasText: 'Night Rail' })).toBeFocused();
});

test('Settings: rows a theme choice drew over let go of the app-wide events they listened to', async ({ page }) => {
  await openApp(page, 'room=settings&set.settings.show-all=true');
  await page.locator('.settings-nav-item[data-category="appearance"]').click();
  const cdp = await page.context().newCDPSession(page);
  const listening = async (type: string) => {
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'document' });
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId! });
    return listeners.filter((listener) => listener.type === type).length;
  };
  const before = await listening('orbit:seekbar-shown');
  // Each choice draws the Colours section again, with a new "Player colour" row; no seek bar changes meanwhile.
  const presets = page.locator('.themes .theme-grid[role="group"] .theme-card');
  for (let i = 1; i <= 6; i++) {
    await presets.nth(i).click();
    await expect(presets.nth(i)).toHaveAttribute('aria-pressed', 'true');
  }
  // The row on the page, and at most the one drawn over last (it was still on the page when the new one was made).
  expect(await listening('orbit:seekbar-shown')).toBeLessThanOrEqual(before + 1);
});

// The Glass Look's bar goes with its layout, not its colours: picking another theme, dark or light, used to bring
// back the plain tinted pill (the bar's rules asked for the Glass theme's style). It's Orbit Arc's bar in clear glass
// (glass.css): a faint tint, a thin edge and a 2px blur over a page that runs on under it.
for (const theme of ['glass', 'crimson', 'light']) {
  test(`Glass Look with the ${theme} theme keeps the clear glass bar`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await openApp(page, `look=glass&theme=${theme}&${set('appearance', { effects: 'full' })}&room=home`);
    const bar = await page.evaluate(() => {
      const header = document.querySelector('#app > .titlebar')!;
      const capsule = getComputedStyle(header.querySelector('.ab-capsule')!);
      const item = getComputedStyle(header.querySelector('.ab-tab:not(.active)')!);
      return {
        arc: header.classList.contains('arc-bar'),
        floats: getComputedStyle(header).position === 'absolute',
        glass: /blur/.test(capsule.backdropFilter) && !/url/.test(capsule.backdropFilter),
        ink: item.color,
      };
    });
    expect(bar.arc).toBe(true);
    expect(bar.floats).toBe(true);
    expect(bar.glass).toBe(true);
    // White over a light page wouldn't read: there the names take the theme's text colour.
    if (theme === 'light') expect(bar.ink).not.toMatch(/^rgba?\(255, 255, 255/);
  });
}

// The lens (glass-lens.ts): in Chromium the floating glass bends what's behind at its rim. It's an SVG filter the
// surface's backdrop-filter points at, sized to it; Reduce visual effects takes it away with the blur. The top bar
// has none (clear glass, glass.css): only the banner plate here.
test('Glass Look: the banner plate looks through the lens, the bar does not, and Reduce visual effects takes it away', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openApp(page, `look=glass&${set('appearance', { effects: 'full' })}&room=home`);
  const lensed = () =>
    page.evaluate(() => {
      const element = document.querySelector<HTMLElement>('.home .hero-content')!;
      const id = /#([\w-]+)/.exec(getComputedStyle(element).backdropFilter)?.[1];
      const lens = id ? document.getElementById(id) : null;
      const bar = document.querySelector<HTMLElement>('#app > .titlebar .ab-capsule')!;
      return { on: element.dataset.glassLens === 'on', map: !!lens?.querySelector('feImage[href^="data:image/png"]'), bends: !!lens?.querySelector('feDisplacementMap'), barLens: /url/.test(getComputedStyle(bar).backdropFilter) };
    });
  await expect.poll(lensed).toEqual({ on: true, map: true, bends: true, barLens: false });
  await page.evaluate(() => (document.documentElement.dataset.effects = 'reduced'));
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('[data-glass-lens]').length)).toBe(0);
});

// The lens looks only in what was added for new surfaces (a search of the whole page on every change cost Discover's
// page loads a few ms each frame): one that comes nested in a new part of the page, or that a new part brings in
// later, still gets its lens.
test('Glass Look: a glass button that comes inside something new still gets the lens', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openApp(page, `look=glass&${set('appearance', { effects: 'full' })}&room=home`);
  await page.evaluate(() => {
    const box = document.createElement('div');
    box.className = 'lens-probe';
    box.style.cssText = 'position:fixed;left:40px;top:300px;z-index:50';
    const inner = document.createElement('div');
    const button = document.createElement('button');
    button.className = 'button glass';
    button.id = 'probe-a';
    button.textContent = 'A';
    inner.append(button);
    box.append(inner);
    document.body.append(box);
  });
  const on = (id: string) => page.evaluate((id) => document.getElementById(id)?.dataset.glassLens ?? null, id);
  await expect.poll(() => on('probe-a')).toBe('on');
  await page.evaluate(() => {
    const more = document.createElement('section');
    const button = document.createElement('button');
    button.className = 'button glass';
    button.id = 'probe-b';
    button.textContent = 'B';
    more.append(button);
    document.querySelector('.lens-probe')!.append(more);
  });
  await expect.poll(() => on('probe-b')).toBe('on');
});

// The liquid bar floats over the page, so the page shows under it, but the bar isn't inside the scroller: after
// clicking Home in the bar, a wheel turned with the pointer still on it scrolled nothing, and Home seemed stuck.
test('Glass Look: a wheel turned over the floating bar scrolls the page under it', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await openApp(page, `look=glass&${set('appearance', { effects: 'full' })}&room=home`);
  const scrolled = () => page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.outlet')].find((el) => el.checkVisibility({ visibilityProperty: true }))!.scrollTop);
  await page.locator('.titlebar [data-room="home"]').hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(scrolled).toBeGreaterThan(200);
  // The wordmark's side of the bar too.
  const before = await scrolled();
  const wordmark = await page.locator('.titlebar [data-bar="home"]').boundingBox();
  await page.mouse.move(wordmark!.x + wordmark!.width / 2, wordmark!.y + wordmark!.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(scrolled).toBeGreaterThan(before + 200);
});
