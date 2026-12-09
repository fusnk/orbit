/** Helpers for the Bar, Pills and Reel players' layout tests (bar-player, pills-player, reel-player). */
import { expect, type Page } from '@playwright/test';

export async function openStyle(page: Page, preset: 'bar' | 'pills' | 'reel', options: { title?: string; lang?: string } = {}): Promise<void> {
  const query = new URLSearchParams({ look: 'arc', 'set.player.layout': JSON.stringify({ preset }) });
  if (options.lang) query.set('lang', options.lang);
  await page.goto(`/tests/ui/app.html?${query}`);
  await page.waitForFunction(() => 'orbitTest' in window);
  await page.evaluate(() => window.orbitTest.ready);
  await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' });
  await page.evaluate((name) => window.orbitTest.openPlayer(name), options.title ?? 'Blackwater County');
  await expect(page.locator(`.player.started[data-layout="${preset}"]`)).toBeVisible();
}

export type Box = { x: number; y: number; width: number; height: number };
export const box = async (page: Page, selector: string): Promise<Box> => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`${selector} isn't laid out`);
  return found;
};

/** Pairs of drawn controls whose boxes cross (none may). */
export const overlaps = (page: Page) =>
  page.locator('.player-ui').evaluate((ui) => {
    const parts = [...ui.querySelectorAll<HTMLElement>('.player-top button, .player-top .player-title, .player-top .player-episode-full, .player-bottom button, .seek, .player-time, .cinema-elapsed, .style-duration, .player-bottom .player-title, .player-bottom .player-episode-full')].filter(
      (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0 && !el.closest('.cinema-panel, .cinema-tabs'),
    );
    const name = (el: HTMLElement) => el.getAttribute('aria-label') || el.className;
    const found: string[] = [];
    for (const [i, a] of parts.entries())
      for (const b of parts.slice(i + 1)) {
        if (a.contains(b) || b.contains(a)) continue;
        const r = a.getBoundingClientRect();
        const s = b.getBoundingClientRect();
        if (r.left < s.right - 0.5 && s.left < r.right - 0.5 && r.top < s.bottom - 0.5 && s.top < r.bottom - 0.5) found.push(`${name(a)} × ${name(b)}`);
      }
    return found;
  });

/** The accessible names of the controls Tab stops on, in order (the timeline as "seek"). */
export const tabStops = (page: Page) =>
  page.locator('.player-ui').evaluate((ui) =>
    [...ui.querySelectorAll<HTMLElement>('.player-top button, .player-top input, .player-bottom button, .player-bottom input, .player-bottom .seek')]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }) && el.tabIndex >= 0 && el.getBoundingClientRect().width > 0)
      .map((el) => (el.classList.contains('seek') ? 'seek' : el.getAttribute('aria-label') || el.textContent?.trim() || el.className)),
  );
