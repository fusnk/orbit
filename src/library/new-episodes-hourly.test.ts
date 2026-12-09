import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../catalog/titles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { loadMeta } = await import('../catalog/service');
const { continueWatching, loadWatch, newEpisodeCount, NEW_EPISODE_EVERY_MS, onWatchChange, recordProgress, startNewEpisodeChecks } = await import('./watch');

const DAY = 24 * 60 * 60 * 1000;
const ep = (number: number, released?: string): Episode => ({ id: `tt8:1:${number}`, number, title: `Episode ${number}`, ...(released ? { released } : {}) });

afterEach(() => vi.useRealTimers());

describe('new episodes while Orbit stays open', () => {
  it('an episode airing hours after start-up comes to Continue Watching without a restart, and quiet checks redraw nothing', async () => {
    await loadWatch();
    const start = Date.now();
    const airs = new Date(start + 3 * 60 * 60_000).toISOString();
    const show: Title = { id: 'tt8', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [ep(1, new Date(start - 7 * DAY).toISOString()), ep(2, airs)] }] };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start - DAY);
    recordProgress(show, { season: 1, episode: ep(1) }, 1500, 1500);
    clock.mockRestore();
    vi.mocked(loadMeta).mockResolvedValue(show);

    vi.useFakeTimers({ now: start });
    await startNewEpisodeChecks();
    expect(newEpisodeCount(show.id)).toBe(0);

    // The next hour's check finds nothing new: nothing is redrawn.
    let redraws = 0;
    const stop = onWatchChange(() => redraws++);
    await vi.advanceTimersByTimeAsync(NEW_EPISODE_EVERY_MS);
    expect(redraws).toBe(0);

    // Episode 2 airs three hours in; within the hour after, it's in Continue Watching.
    await vi.advanceTimersByTimeAsync(3 * NEW_EPISODE_EVERY_MS);
    stop();
    expect(newEpisodeCount(show.id)).toBe(1);
    expect(continueWatching().find((entry) => entry.title.id === show.id)?.sub).toContain('E2');
  });
});
