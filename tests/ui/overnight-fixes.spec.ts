/**
 * The overnight hunt's Obvious issues of 2026-11-26: what each fix keeps true.
 */
import { expect, test, type Page } from '@playwright/test';

async function open(page: Page, query: string): Promise<void> {
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  expect(await page.evaluate(() => window.orbitTest.ready), 'the page settles').toBe(true);
}

// "dex" led with Bloodhounds: TMDB has someone called Dex, so the search was read as "titles with Dex", and only a
// title named exactly "dex" made it give way. A title that starts with what was typed (Dexter) now leads.
test('a search that starts a title’s name finds the title, not the titles of someone with that one name', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, 'room=search');
  // Someone named exactly "Blackwater" (as the person called Dex), in another title's cast.
  await page.evaluate(() => window.orbitTest.data.byName('The Last Harbor')!.cast.push('Blackwater'));
  const input = page.locator('.outlet .search-box input');
  await input.focus();
  await input.press('Enter');
  await input.fill('blackwater');
  await input.press('Enter');
  await page.evaluate(() => window.orbitTest.settled());
  await expect(page.locator('.outlet .search-top')).toContainText('Blackwater County');
});

// Dexter: Resurrection, every aired episode watched and E5 out tomorrow, said "Play S1 · E1": Play would start the show
// again. Caught up, Play says what's next and when, and waits for it.
for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow']) {
  test(`${look}: a show caught up with more still to come doesn’t offer to start again`, async ({ page }) => {
    await open(page, `look=${look}&title=The Long Game`);
    await page.evaluate(async () => {
      const { loadMeta } = (await import('/src/catalog/service.ts' as string)) as typeof import('../../src/catalog/service');
      const watch = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
      const title = (await loadMeta('series', window.orbitTest.data.byName('The Long Game')!.id))!;
      const aired = title.seasons!.flatMap((s) => s.episodes.filter((e) => !e.airs).map((episode) => ({ season: s.number, episode })));
      watch.setEpisodesWatched(title, aired, true);
      await window.orbitTest.go('home');
      await window.orbitTest.openTitle('The Long Game');
    });
    const play = page.locator('[data-focus-id="play"]').filter({ visible: true }).first();
    await expect(play).toContainText(/Caught up · S1 · E\d+ · Airs /);
    await expect(play).not.toContainText('E1 ');
    await expect(play).toBeDisabled();
  });
}

// The bell's New episodes led with Dexter: Resurrection S2 · E4, E3 and E2, already watched, each with Play.
test('the bell doesn’t list episodes watched since they were announced', async ({ page }) => {
  await open(page, 'room=movies');
  const eps = await page.evaluate(() => {
    const show = window.orbitTest.data.byName('Blackwater County')!;
    return show.videos!.filter((v) => v.season > 0 && Date.parse(v.released) < Date.now()).slice(-3).map((v) => ({ id: show.id, name: show.name, season: v.season, episode: { id: v.id, number: v.episode, title: v.title } }));
  });
  const items = eps.map((e, i) => ({ videoId: e.episode.id, titleId: e.id, show: e.name, season: e.season, episode: e.episode.number, title: e.episode.title, airedAt: Date.now() - (i + 1) * 3_600_000, read: i === 0 }));
  await open(page, `room=movies&set.alerts.seen.main=${encodeURIComponent(JSON.stringify({ checkedAt: Date.now(), items, follows: {} }))}`);
  await page.evaluate(async (eps) => {
    const { setEpisodesWatched } = (await import('/src/library/watch.ts' as string)) as typeof import('../../src/library/watch');
    const { loadMeta } = (await import('/src/catalog/service.ts' as string)) as typeof import('../../src/catalog/service');
    const title = (await loadMeta('series', eps[0]!.id))!;
    // The first two (one of them already read in the bell) are watched; the last isn't.
    setEpisodesWatched(title, eps.slice(0, 2).map((e) => ({ season: e.season, episode: e.episode as never })), true);
  }, eps);
  await page.locator('[data-bar="alerts"]').filter({ visible: true }).first().click();
  await expect(page.locator('.alerts-item')).toHaveCount(1);
  await expect(page.locator('.alerts-item')).toHaveAttribute('data-video', eps[2]!.episode.id);
});

// Trailers burn in big words of their own ("THIS THANKSGIVING", a whole search page, a title card), and they read
// clearly behind the banner's title and buttons. The trailer now fades out toward the text's side, so the text
// sits on the banner's dark. A trailer that is all white shows how much of it reaches the text.
async function brightnessBehindText(page: import('@playwright/test').Page, video: string, text: string): Promise<number> {
  await expect(page.locator(video).filter({ visible: true }).first()).toHaveClass(/playing/, { timeout: 20_000 });
  await page.waitForTimeout(1500);
  const box = (await page.locator(text).filter({ visible: true }).first().boundingBox())!;
  // The text's end, where the trailer's own words began behind it.
  const width = Math.min(box.width, 160);
  const shot = await page.screenshot({ clip: { x: box.x + box.width - width, y: box.y, width, height: box.height } });
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    const g = canvas.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const { data } = g.getImageData(0, 0, img.width, img.height);
    // The median: the text's own white letters are a minority of the box.
    const values: number[] = [];
    for (let i = 0; i < data.length; i += 4) values.push(0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!);
    values.sort((a, b) => a - b);
    return values[Math.floor(values.length / 2)]!;
  }, shot.toString('base64'));
}

const WHITE = 'trailer=/tests/ui/trailer-white.webm&set.appearance={"effects":"full"}';
for (const look of ['arc', 'crimson', 'premiere', 'glass', 'afterglow']) {
  test(`${look}: a trailer doesn’t play behind the banner’s text`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await open(page, `room=home&look=${look}&${WHITE}&set.video.banner-trailers=true`);
    // Measured: 11 to 22 now (the banner's dark), 29 to 96 before (the white trailer through the shade).
    expect(await brightnessBehindText(page, 'video.hero-trailer', '.outlet .home .hero-desc')).toBeLessThan(28);
  });

  test(`${look}: a trailer doesn’t play behind the title page’s text`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await open(page, `look=${look}&title=The Last Harbor&${WHITE}&set.video.hero-trailer=true`);
    // Measured: 12 to 26 now, 57 to 103 before.
    expect(await brightnessBehindText(page, 'video.detail-trailer', '.outlet .detail-hero .detail-title')).toBeLessThan(28);
  });
}

// Home had two rows of the same service logos ("Your services", then "Browse by service"), and "Only on Netflix"
// repeated "Popular on Netflix" title for title. "Browse by service" now offers only the services not picked.
test('“Only on…” offers the services that don’t already have a row on Home', async ({ page }) => {
  await open(page, 'room=home&set.streaming.services=["netflix","prime"]');
  const tiles = page.locator('.outlet .only-on-row .only-on-tile');
  await expect(tiles.first()).toBeAttached({ timeout: 15_000 });
  const offered = await tiles.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset['service']));
  expect(offered).not.toContain('netflix');
  expect(offered).not.toContain('prime');
  expect(offered.length).toBeGreaterThan(0);
  await expect(page.locator('.outlet .rail-heading').filter({ hasText: /^Only on Netflix$/ })).toHaveCount(0);
});
