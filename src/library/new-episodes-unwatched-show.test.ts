import { describe, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../catalog/titles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { loadMeta } = await import('../catalog/service');
const { continueWatching, importWatch, loadWatch, newEpisodeCount, recordProgress, refreshNewEpisodes, removeFromContinue } = await import('./watch');
const { followedSeries } = await import('./alerts');

const DAY = 24 * 60 * 60 * 1000;
const ep = (id: string, number: number, released: string): Episode => ({ id: `${id}:26:${number}`, number, title: `Episode ${number}`, released });
const show = (id: string, now: number): Title => ({
  id,
  type: 'series',
  name: id,
  genres: [],
  origins: [],
  seasons: [{ number: 26, episodes: [ep(id, 5, new Date(now - 7 * DAY).toISOString()), ep(id, 6, new Date(now - DAY).toISOString())] }],
});

describe('a show with nothing watched of it', () => {
  it('does not come back to Continue Watching, or the bell, each time an episode airs', async () => {
    await loadWatch();
    const now = Date.now();
    // What a Stremio pull leaves of a show Stremio took out of Continue Watching with no episode
    // Orbit can read as watched (Law & Order on 11-13): a record, but no episode watched or started.
    const ghost = show('tt0098844', now);
    importWatch(ghost, [], { next: null, completed: false }, now - 7 * DAY + 1000);
    vi.mocked(loadMeta).mockResolvedValue(ghost);
    await refreshNewEpisodes(now);

    expect(newEpisodeCount(ghost.id)).toBe(0);
    expect(continueWatching(now).some((entry) => entry.title.id === ghost.id)).toBe(false);
    expect(followedSeries('watching', []).some((title) => title.id === ghost.id)).toBe(false);
  });

  it('nor once taken out of Continue Watching after ten minutes of one episode', async () => {
    await loadWatch();
    const now = Date.now();
    const glanced = show('tt7', now);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 7 * DAY + 1000);
    recordProgress(glanced, { season: 26, episode: glanced.seasons![0]!.episodes[0]! }, 600, 2700);
    removeFromContinue(glanced.id);
    clock.mockRestore();
    vi.mocked(loadMeta).mockResolvedValue(glanced);
    await refreshNewEpisodes(now);

    expect(continueWatching(now).some((entry) => entry.title.id === glanced.id)).toBe(false);
  });

  it('a show with an episode watched still does', async () => {
    await loadWatch();
    const now = Date.now();
    const followed = show('tt9', now);
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 7 * DAY + 1000);
    recordProgress(followed, { season: 26, episode: followed.seasons![0]!.episodes[0]! }, 2700, 2700);
    clock.mockRestore();
    vi.mocked(loadMeta).mockResolvedValue(followed);
    await refreshNewEpisodes(now);

    expect(newEpisodeCount(followed.id)).toBe(1);
    expect(continueWatching(now).some((entry) => entry.title.id === followed.id)).toBe(true);
    expect(followedSeries('watching', []).some((title) => title.id === followed.id)).toBe(true);
  });
});
