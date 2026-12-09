/**
 * The Glass Look's live glass stays cheap where it moves: Settings' drifting light and shine run on the
 * compositor (drift.ts, glass.css), and sampling what's behind the glass (glass-sample.ts) never holds the page
 * for more than one surface at a time.
 */
import { expect, test, type Page } from '@playwright/test';

async function openApp(page: Page, query: string): Promise<void> {
  // A test machine's few cores would turn Reduce visual effects on by itself (auto-effects.ts), and with it the glass.
  await page.addInitScript(() => Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 16 }));
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.evaluate(() => window.orbitTest.settled());
}

test('Glass Settings: the drifting light and the shine move without restyling the page', async ({ page }) => {
  await openApp(page, 'look=glass&room=settings&set.appearance=%7B%22motion%22%3A%22full%22%2C%22effects%22%3A%22full%22%7D');
  await expect(page.locator('.settings-drift')).toBeVisible();

  const seen = await page.evaluate(
    () =>
      new Promise<{ writes: number; glows: number; shine: string[] }>((resolve) => {
        let writes = 0;
        const drift = document.querySelector('.settings-drift')!;
        const watch = new MutationObserver((records) => (writes += records.length));
        watch.observe(drift, { attributes: true, subtree: true });
        setTimeout(() => {
          watch.disconnect();
          const glows = drift.getAnimations({ subtree: true }).filter((a) => a.playState === 'running').length;
          // What the shine's keyframes change: only translate, never top or left (a relayout and repaint every frame).
          const shine = document
            .getAnimations()
            .filter((a) => (a as CSSAnimation).animationName === 'settings-shine')
            .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p))));
          resolve({ writes, glows, shine: [...new Set(shine)] });
        }, 1000);
      }),
  );
  expect(seen.writes).toBe(0);
  expect(seen.glows).toBe(3);
  expect(seen.shine).toEqual(['translate']);
});

test('Glass: sampling behind the mood chips hit-tests one surface per task at most', async ({ page }) => {
  await openApp(page, 'look=glass&room=home&set.appearance=%7B%22effects%22%3A%22full%22%7D');
  await page.locator('.mood-chip').first().scrollIntoViewIfNeeded();
  // Counts the hit tests in each task: a timer set at a task's first one fires once that task is over.
  await page.evaluate(() => {
    const own = document.elementsFromPoint.bind(document);
    const stats = { most: 0, now: 0, waiting: false, total: 0 };
    (window as unknown as { hits: typeof stats }).hits = stats;
    document.elementsFromPoint = (x: number, y: number) => {
      stats.total += 1;
      stats.now += 1;
      stats.most = Math.max(stats.most, stats.now);
      if (!stats.waiting) {
        stats.waiting = true;
        setTimeout(() => {
          stats.now = 0;
          stats.waiting = false;
        }, 0);
      }
      return own(x, y);
    };
  });
  await page.locator('.outlet').evaluate((el) => el.scrollBy({ top: 120 }));
  await expect.poll(() => page.evaluate(() => (window as unknown as { hits: { total: number } }).hits.total)).toBeGreaterThan(60);
  await page.waitForTimeout(1000);
  // 15 points a surface (glass-sample.ts sampleUnder); all of Home's 16 in one task was 225.
  expect(await page.evaluate(() => (window as unknown as { hits: { most: number } }).hits.most)).toBeLessThanOrEqual(15);
});
