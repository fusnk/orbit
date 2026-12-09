/**
 * Release review 12-09, cards: the Crimson hover preview, the cards' corner marks and quick actions.
 */
import { expect, test } from '@playwright/test';

async function open(page: import('@playwright/test').Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

// Save on Crimson's preview read My Library right after toggling it and turned the answer round, so it
// showed "+" once saved and a check once removed (and kept the old name), inviting a second press that undid it.
test("Crimson preview: Save shows the title's new state after each press", async ({ page }) => {
  await open(page, 'look=crimson&room=movies');
  const card = page.locator('.outlet > .view-shown .card').filter({ visible: true }).nth(1);
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  const save = page.locator('.hover-preview .hp-round:not(.hp-play):not(.hp-open)');
  await expect(save).toBeVisible();
  const before = (await save.getAttribute('aria-pressed')) === 'true';
  for (const saved of [!before, before]) {
    await save.click();
    await expect(save).toHaveAttribute('aria-pressed', String(saved));
    const label = saved ? 'Remove from My Library' : 'Add to My Library';
    await expect(save).toHaveAttribute('aria-label', label);
    // The app's tooltip holds the title while the button is pointed at (components/tooltips.ts).
    expect(await save.evaluate((el) => el.getAttribute('title') ?? el.dataset.tipTitle)).toBe(label);
    // The check icon once saved, the plus once not (icons.ts).
    await expect(save.locator('svg path')).toHaveAttribute('d', saved ? 'm5 12.5 4.5 4.5L19 7.5' : 'M12 5v14M5 12h14');
  }
});

/** A watched poster on Movies, its Watched check, and the opacities of the check and the scores along its bottom. */
async function watchedCard(page: import('@playwright/test').Page) {
  const card = page.locator('.outlet > .view-shown .poster-card.is-watched').filter({ visible: true }).first();
  await card.scrollIntoViewIfNeeded();
  const marks = () =>
    card.evaluate((el) => ({
      check: getComputedStyle(el.querySelector('.watched-mark')!).opacity,
      scores: getComputedStyle(el.querySelector('.frame > .poster-scores')!).opacity,
      scoresShown: getComputedStyle(el.querySelector('.frame > .poster-scores')!).display !== 'none',
      ring: el.matches(':focus-visible'),
      hover: el.matches(':hover'),
    }));
  return { card, marks };
}

// The quick actions take the Watched check's corner while they show. The check was hidden on every pointed-at or
// focused card even where they never show (turned off, or a screen with no hover such as a TV with a remote).
test('with quick actions off, a focused or pointed-at card keeps its Watched check', async ({ page }) => {
  await open(page, `room=movies&set.appearance=${encodeURIComponent('{"cardActions":false}')}`);
  const { card, marks } = await watchedCard(page);
  await card.focus();
  await page.waitForTimeout(300);
  expect(await marks()).toMatchObject({ ring: true, check: '1' });
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(300);
  expect(await marks()).toMatchObject({ hover: true, check: '1' });
});

test('on a screen with no hover, the focused card keeps its Watched check', async ({ browser }) => {
  const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await open(page, 'room=movies');
  expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
  const { card, marks } = await watchedCard(page);
  await card.focus();
  await page.waitForTimeout(300);
  expect(await marks()).toMatchObject({ ring: true, check: '1' });
  await context.close();
});

// With them on, they cover the corner only: the scores along a poster's bottom stay.
test('with quick actions showing, the Watched check makes room and the scores along the bottom stay', async ({ page }) => {
  await open(page, 'room=movies');
  const { card, marks } = await watchedCard(page);
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(300);
  expect(await marks()).toMatchObject({ hover: true, check: '0', scores: '1', scoresShown: true });
});

test("with quick actions showing, a landscape card's score chip still makes room in the corner", async ({ page }) => {
  await open(page, `room=movies&set.appearance=${encodeURIComponent('{"rowStyle":"landscape"}')}`);
  const card = page.locator('.outlet > .view-shown .landscape-card:has(.corner-stack > .poster-scores)').filter({ visible: true }).first();
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.waitForTimeout(300);
  expect(await card.evaluate((el) => [el.matches(':hover'), getComputedStyle(el.querySelector('.corner-stack > .poster-scores')!).opacity])).toEqual([true, '0']);
});

// A badge pack changed in Settings redrew only the badges in the page: the title page left for Settings is out of it
// (the router keeps only the main pages), so on coming Back it still had the gone pack's pictures (revoked) or none.
test('a badge pack removed in Settings is gone from the title page on coming Back', async ({ page }) => {
  const pack = { from: 'test-pack.json', json: JSON.stringify({ name: 'Test pack', badges: { '4k': 'https://badges.example/4k.png', hdr10: 'https://badges.example/hdr10.png' } }) };
  await open(page, `title=${encodeURIComponent('The Last Harbor')}&set.appearance.badge-pack=${encodeURIComponent(JSON.stringify(pack))}`);
  const badges = page.locator('.outlet > .view-shown .quality-badges').filter({ visible: true }).first();
  await expect(badges.locator('img.pack-badge')).toHaveCount(2);
  await page.evaluate(() => window.orbitTest.go('settings'));
  // The title page is out of the document while Settings shows.
  await expect(page.locator('.quality-badges')).toHaveCount(0);
  // The app's own copy of the module (Vite may load it with a version query).
  await page.evaluate(async () => {
    const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/lib/badge-pack.ts')) ?? '/src/lib/badge-pack.ts';
    await ((await import(url)) as typeof import('../../src/lib/badge-pack')).clearBadgePack();
  });
  await page.locator('.titlebar :is(.back-button, .ab-back, [data-action="back"])').filter({ visible: true }).first().click();
  await expect(badges.locator('span.quality-badge', { hasText: '4K' })).toBeVisible();
  await expect(page.locator('.outlet img.pack-badge')).toHaveCount(0);
});

// A spotlight card's Play pill said Play or Resume as it was when drawn: Discover's and Home's rows are kept, not drawn
// again, so after playing from it the pill still said Play for a film now part way (and Resume for one finished).
test("a spotlight card's Play pill follows watching after it's drawn", async ({ page }) => {
  await open(page, 'room=home');
  const labels = await page.evaluate(async () => {
    // The app's own copies of the modules (Vite may load them with a version query).
    const url = (path: string) => performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes(path)) ?? path;
    const { spotlightCard } = await import(url('/src/components/cards.ts'));
    const { recordProgress } = (await import(url('/src/library/watch.ts'))) as { recordProgress: (title: unknown, episode: undefined, position: number, duration: number) => void };
    const data = window.orbitTest.data;
    const draw = (name: string) => (spotlightCard as (t: unknown, a: () => void, b: () => void) => HTMLElement)(data.byName(name), () => {}, () => {});
    const label = (card: HTMLElement) => card.querySelector('.spotlight-pill.play')!.textContent;
    const started = draw('Summer of the Comet');
    const finished = draw('Neon Meridian');
    // One in the page (a kept row), one in a page away, shown again later.
    document.body.append(started);
    const away = document.createElement('div');
    away.append(finished);
    const drawn = [label(started), label(finished)];
    recordProgress(data.byName('Summer of the Comet')!, undefined, 600, 3600);
    recordProgress(data.byName('Neon Meridian')!, undefined, 3600, 3600);
    const inPage = label(started);
    document.body.append(away);
    away.dispatchEvent(new CustomEvent('orbit:view-shown'));
    return [...drawn, inPage, label(finished)];
  });
  expect(labels).toEqual(['Play', 'Resume', 'Resume', 'Play']);
});

// A full-size picture that failed to load left the viewer blank (the picture shows only once loaded), with nothing to say so.
test("the image viewer says when a picture couldn't load, and not for the next one that does", async ({ page }) => {
  await open(page, 'room=home');
  const good = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="teal"/></svg>');
  await page.evaluate(async (images) => {
    const url = performance.getEntriesByType('resource').map((r) => r.name).find((n) => n.includes('/src/components/image-viewer.ts')) ?? '/src/components/image-viewer.ts';
    const { openImageViewer } = (await import(url)) as typeof import('../../src/components/image-viewer');
    openImageViewer(images, 0, 'Backdrops');
  }, ['data:image/png;base64,AAAA', good]);
  const failed = page.locator('.image-viewer .image-viewer-failed');
  await expect(failed).toBeVisible();
  await expect(failed).toHaveText('Couldn’t load this picture');
  await page.locator('.image-viewer .image-viewer-button.step').last().click();
  await expect(page.locator('.image-viewer-img.loaded')).toBeVisible();
  await expect(failed).toBeHidden();
});
