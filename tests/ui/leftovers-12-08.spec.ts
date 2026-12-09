/**
 * Open finds from the 12-07 hunts, the Looks stress test, the keyboard audit and the 12-08 showcase run,
 * each fixed with a test that failed before its fix.
 */
import { expect, test, type Page } from '@playwright/test';

const LOOKS = ['arc', 'crimson', 'premiere', 'glass', 'afterglow'] as const;

async function app(page: Page, query = ''): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
}

/** The alpha of a panel's solid colour, under any sheen gradient laid over it. */
const plateAlpha = (page: Page) =>
  page.locator('.player-panel:not([hidden])').evaluate((el) => {
    const s = getComputedStyle(el);
    const colours = [s.backgroundColor, ...(s.backgroundImage.match(/rgba?\([^)]*\)/g) ?? [])];
    // The plate is the last layer: the colour (or a gradient's solid stop under the sheen).
    const solid = s.backgroundColor !== 'rgba(0, 0, 0, 0)' ? s.backgroundColor : colours.at(-1)!;
    const m = /rgba?\(([^)]*)\)/.exec(solid)!;
    const parts = m[1]!.split(/[ ,/]+/).filter(Boolean);
    return parts.length > 3 ? Number(parts[3]) : 1;
  });

// Showcase 12-08: the player's Source menu let the title, the timeline's knob and the picture show through it.
for (const look of LOOKS) {
  for (const preset of ['stage', 'bar'] as const) {
    test(`${look} ${preset}: the Source menu is solid, nothing shows through it`, async ({ page }) => {
      await app(page, `look=${look}&set.player.layout=${JSON.stringify({ preset })}`);
      await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
      await expect(page.locator('.player.started')).toBeVisible();
      if (preset === 'stage') await page.locator('.stage-pills .source-chip').click();
      else {
        await page.keyboard.press('c');
        await page.locator('.player-panel:not([hidden]) [data-focus-id="hub-source"]').click();
      }
      await expect(page.locator('.player-panel:not([hidden]) .source-resolution').first()).toBeVisible();
      expect(await plateAlpha(page)).toBe(1);
    });
  }
}

// Showcase 12-08: picking a Look in first-run setup then offered "Restore my previous setup" on a brand-new install.
test('first-run setup: picking a Look offers no "Restore my previous setup"', async ({ page }) => {
  await app(page, 'fresh');
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.locator('.look-card', { hasText: 'Crimson' }).click();
  await expect(page.locator('.look-card[aria-pressed="true"]')).toContainText('Crimson');
  await page.waitForTimeout(300);
  await expect(page.locator('.looks-restore')).toHaveCount(0);
  // Settings → Appearance still has it, for after setup.
  expect(await page.evaluate(() => window.orbitTest.settings.get('appearance.look-backup'))).toBeTruthy();
});

// Showcase 12-08: typing "stats" in the command palette found nothing; Stats (and History) live in My Library.
for (const [query, tab] of [['stats', 'Stats'], ['history', 'History']] as const) {
  test(`the palette finds My Library's ${tab} by name and opens it`, async ({ page }) => {
    await app(page, 'room=home');
    await page.keyboard.press('Control+k');
    await page.locator('.palette-input').fill(query);
    const first = page.locator('.palette-item').first();
    await expect(first).toContainText(tab);
    await expect(first).toContainText('My Library');
    await page.keyboard.press('Enter');
    await expect(page.locator('.discover-bar-row [aria-pressed="true"]').filter({ visible: true })).toContainText(tab);
  });
}

// Showcase 12-08: in the side menu, Search's tooltip ("Search /") sat over the item above it, covering its name.
for (const [setup, layout] of [['side menu', { position: 'sidebar', side: 'start', align: 'center' }], ['rail', { position: 'rail', side: 'start', align: 'center' }]] as const) {
  for (const lang of ['en', 'ar']) {
    test(`${setup} (${lang}): a menu item's tooltip sits beside it, over no other item`, async ({ page }) => {
      await page.setViewportSize({ width: 900, height: 600 });
      await app(page, `look=arc&lang=${lang}&set.theme.layout=${encodeURIComponent(JSON.stringify(layout))}`);
      const item = page.locator('.nav-item[data-room="search"]').filter({ visible: true }).first();
      const box = (await item.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      const tip = page.locator('.app-tip:not([hidden])');
      await expect(tip).toBeVisible();
      const t = (await tip.boundingBox())!;
      const others = await page.locator('.nav-item').filter({ visible: true }).evaluateAll((els) => els.filter((el) => (el as HTMLElement).dataset.room !== 'search').map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
      const crossed = others.filter((r) => t.x < r.right && r.left < t.x + t.width && t.y < r.bottom && r.top < t.y + t.height);
      expect(crossed).toEqual([]);
      expect(Math.abs(t.y + t.height / 2 - (box.y + box.height / 2)), 'level with its item').toBeLessThanOrEqual(1);
    });
  }
}

// Showcase 12-08: Top 10's "1" sat under its poster like the wider numerals, only its flag showing.
for (const look of LOOKS) {
  for (const [w, h] of [[900, 600], [2560, 1440]] as const) {
    test(`${look} ${w}: Top 10's 1 stands beside its poster, not under it`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await app(page, `look=${look}`);
      const card = page.locator('.ranked-card').first();
      await card.scrollIntoViewIfNeeded();
      const [rank, frame] = await card.evaluate((el) => [el.querySelector('.rank')!.getBoundingClientRect().right, el.querySelector('.ranked-frame')!.getBoundingClientRect().left]);
      expect(frame).toBeGreaterThanOrEqual(rank!);
      // The others still tuck under theirs.
      const [r2, f2] = await page.locator('.ranked-card').nth(1).evaluate((el) => [el.querySelector('.rank')!.getBoundingClientRect().right, el.querySelector('.ranked-frame')!.getBoundingClientRect().left]);
      expect(f2).toBeLessThan(r2!);
    });
  }
}

// Looks stress 12-07 #6: on light themes the Showcase title page's dark art ended in a hard line on the light page.
for (const look of ['afterglow', 'premiere'] as const) {
  test(`${look} light: the Showcase hero's art fades out below its foot, not in a hard line`, async ({ page }) => {
    await page.setViewportSize({ width: 2560, height: 1440 });
    await app(page, `look=${look}&theme=light&room=home&title=Blackwater County`);
    const [heroBottom, mediaBottom, drawn] = await page.locator('.detail.showcase .detail-hero').evaluate((hero) => {
      const media = hero.querySelector('.sc-hero-media')!;
      const margin = parseFloat(getComputedStyle(hero).overflowClipMargin) || 0;
      return [hero.getBoundingClientRect().bottom, media.getBoundingClientRect().bottom, hero.getBoundingClientRect().bottom + margin];
    });
    expect(mediaBottom - heroBottom, 'the fade runs past the foot').toBeGreaterThanOrEqual(40);
    expect(drawn, 'and is drawn there').toBeGreaterThanOrEqual(mediaBottom);
  });
}

// Looks stress 12-07 #7: light themes, full-width banner (Crimson, Afterglow): white Details and + on a white tint
// over the banner's light wash.
for (const look of LOOKS) {
  test(`${look} light: the banner's Details sits on a plate its white words read on`, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 600 });
    await app(page, `look=${look}&theme=light`);
    const details = page.locator('.hero .hero-details').filter({ visible: true }).first();
    if (!(await details.count())) return; // Arc's banner leads with Add to My Library.
    const bg = await details.evaluate((el) => getComputedStyle(el).backgroundColor);
    const [r, g, b, a] = /rgba?\(([^)]*)\)/.exec(bg)![1]!.split(',').map(Number);
    const cinematic = look === 'crimson' || look === 'afterglow';
    // On the wash: a dark plate. Inset banners (dark to the edge): the white tint as before.
    if (cinematic) expect(r! + g! + b! < 60 && a! >= 0.45, bg).toBe(true);
    else expect(r! + g! + b!, bg).toBeGreaterThan(700);
  });
}

// Hunt 12-07b: a spotlight card's Play pill said Play for a film left part way (Play resumes it).
test('a spotlight card says Resume for a film left part way, Play otherwise', async ({ page }) => {
  await app(page, 'room=home');
  const labels = await page.evaluate(async () => {
    const { spotlightCard } = await import('/src/components/cards.ts' as string);
    const data = window.orbitTest.data;
    const pill = (name: string) => (spotlightCard as (t: unknown, a: () => void, b: () => void) => HTMLElement)(data.byName(name), () => {}, () => {}).querySelector('.spotlight-pill.play')!.textContent;
    return [pill('Neon Meridian'), pill('Summer of the Comet')];
  });
  expect(labels).toEqual(['Resume', 'Play']);
});

// Hunt 12-07b: picking the episode already playing in the player's Episodes menu loaded it all over again.
test("the player's Episodes menu: the episode playing only closes the menu", async ({ page }) => {
  await app(page, 'room=home');
  await page.evaluate(() => window.orbitTest.openPlayer('Blackwater County'));
  await expect(page.locator('.player.started')).toBeVisible();
  // Playing it again paused it and started over finding a source (player_set_paused, the play settings read).
  // The fixture keeps only the last 500 calls: those after a marked one are counted.
  const since = () =>
    page.evaluate(() => {
      const calls = window.orbitTest.calls;
      return calls.slice(calls.lastIndexOf((window as unknown as { mark: (typeof calls)[number] }).mark) + 1).filter(([cmd, args]) => cmd === 'player_open' || cmd === 'player_set_paused' || (cmd === 'settings_get' && (args as { key: string }).key === 'playback.play')).length;
    });
  await page.locator('.player-button[aria-label="Episodes"], .stage-pills [aria-label="Episodes"]').filter({ visible: true }).first().click();
  await page.waitForTimeout(1000);
  await page.evaluate(() => ((window as unknown as { mark: unknown }).mark = window.orbitTest.calls.at(-1)));
  await page.locator('.player-panel:not([hidden]) .episode-row[aria-current="true"]').click();
  await expect(page.locator('.player-panel:not([hidden])')).toHaveCount(0);
  await page.waitForTimeout(2000);
  expect(await since()).toBe(0);
  await expect(page.locator('.player.started')).toBeVisible();
});

/** The contrast of an element's text on what's painted under it: every background up to the first solid one,
 *  laid over each other on a canvas, so oklab/color-mix colours and see-through layers count as drawn. */
const keyContrast = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true })!;
    const layers: string[] = [];
    for (let e: Element | null = el; e; e = e.parentElement) {
      const bg = getComputedStyle(e).backgroundColor;
      cx.clearRect(0, 0, 1, 1);
      cx.fillStyle = bg;
      cx.fillRect(0, 0, 1, 1);
      const alpha = cx.getImageData(0, 0, 1, 1).data[3]!;
      if (alpha) layers.push(bg);
      if (alpha === 255) break;
    }
    const paint = (colours: string[]) => {
      cx.fillStyle = '#000';
      cx.fillRect(0, 0, 1, 1);
      for (const c of colours) {
        cx.fillStyle = c;
        cx.fillRect(0, 0, 1, 1);
      }
      const [r, g, b] = cx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
    };
    const under = layers.reverse();
    const [a, b] = [paint([...under, getComputedStyle(el).color]), paint(under)];
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });

// Keyboard audit #16: the palette's keycaps (12px) were muted or faint text on the raised cap: 3.5-4.4:1 in light
// themes, on the tinted row in focus, and in Premiere's blue.
for (const look of LOOKS) {
  for (const theme of ['dark', 'light'] as const) {
    test(`${look} ${theme}: the palette's keycaps read at 4.5:1`, async ({ page }) => {
      await app(page, `look=${look}${theme === 'light' ? '&theme=light' : ''}`);
      await page.keyboard.press('Control+k');
      await expect(page.locator('.palette-item.active')).toBeVisible();
      for (const selector of ['.palette-item.active kbd', '.palette-item:not(.active) .palette-item-keys kbd', '.palette-footer kbd']) {
        expect(await keyContrast(page, selector), selector).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
}

// Looks stress #13: Glass at the smallest window (960x600) showed one settings category above the fold.
test('glass at 960x600: Settings shows at least three categories without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 960, height: 600 });
  await app(page, 'look=glass&room=settings');
  await expect(page.locator('.settings-nav-item').first()).toBeVisible();
  const shown = await page.locator('.settings-sidebar-scroll').evaluate((box) => {
    const edge = box.getBoundingClientRect().bottom;
    return [...box.querySelectorAll('.settings-nav-item')].filter((item) => item.getBoundingClientRect().bottom <= edge).length;
  });
  expect(shown).toBeGreaterThanOrEqual(3);
  // One search, beside the category's title.
  await expect(page.locator('.settings-search:visible')).toHaveCount(1);
});

test('glass at 2560x1440: the search pill stays in the sidebar', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await app(page, 'look=glass&room=settings');
  await expect(page.locator('.settings-search.settings-search-side')).toBeVisible();
  await expect(page.locator('.settings-head .settings-search')).toBeHidden();
});

// Hunt 12-07b: a row dragged in a scrolled box (the groups column scrolls on its own, sticky beside the page) dropped
// in the wrong place: the drop was measured from where the rows were when the drag began, moved by the page's
// scroll, so a column scrolled mid-drag (or a page scrolled under the sticky column) put it rows away.
test('Edit groups: a group dragged while its column scrolls lands under the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 360 });
  await app(page, 'room=live');
  await page.locator('[data-focus-id="groups:edit"]').click();
  const column = page.locator('.live-groups');
  const items = column.locator('.live-item');
  expect(await items.count()).toBeGreaterThan(4);
  expect(await column.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const names = () => items.evaluateAll((rows) => rows.map((r) => r.textContent?.trim() ?? ''));
  const before = await names();
  // Hold the first group's grip, then scroll the column so the 4th row sits where the 2nd did, and let go over it.
  const grip = (await items.nth(0).locator('.live-grip').boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  const rowTop = async (i: number) => (await items.nth(i).boundingBox())!.y;
  const shift = (await rowTop(3)) - (await rowTop(1));
  await column.evaluate((el, by) => (el.scrollTop += by), shift);
  const target = (await items.nth(3).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, target.y + target.height * 0.75, { steps: 4 });
  await page.mouse.up();
  // Dropped below the 4th row's middle: it's 4th now.
  await expect.poll(names).toEqual([before[1], before[2], before[3], before[0], ...before.slice(4)]);
});
