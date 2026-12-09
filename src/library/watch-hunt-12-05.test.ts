import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../catalog/titles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { continueWatching, episodeState, isWatched, loadWatch, recordProgress, removeHistory, setEpisodeWatched, watchRecord } = await import('./watch');

const ep = (number: number): Episode => ({ id: `tt7:1:${number}`, number, title: `Episode ${number}` });
const show: Title = { id: 'tt7', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [ep(1), ep(2), ep(3), ep(4), ep(5), ep(6)] }] };
const e = (n: number) => show.seasons![0]!.episodes[n - 1]!;

beforeEach(async () => {
  vi.restoreAllMocks();
  await loadWatch();
});

describe('finishing an episode when the one after it is already watched', () => {
  it("doesn't put the watched episode up next", () => {
    setEpisodeWatched(show, 1, e(5), true);
    recordProgress(show, { season: 1, episode: e(4) }, 1600, 1600);
    expect(watchRecord(show.id)?.next?.videoId).toBe(e(6).id);
    expect(episodeState(show, 1, e(5)).kind).toBe('watched');
    expect(continueWatching().find((c) => c.title.id === show.id)?.sub).toMatch(/E6\b/);
  });

  it('a rewatch still goes on to the next episode, watched or not', () => {
    for (const n of [1, 2, 3, 4, 5, 6]) setEpisodeWatched(show, 1, e(n), true);
    recordProgress(show, { season: 1, episode: e(2) }, 1600, 1600);
    expect(watchRecord(show.id)?.next?.videoId).toBe(e(3).id);
  });
});

describe('the last episode watched before the rest', () => {
  it("ticking only the finale doesn't mark the whole show watched", () => {
    setEpisodeWatched(show, 1, e(6), true);
    expect(isWatched(show)).toBe(false);
  });

  it("playing only the finale doesn't mark the whole show watched", () => {
    recordProgress(show, { season: 1, episode: e(6) }, 1600, 1600);
    expect(isWatched(show)).toBe(false);
  });

  it('finishing the finale after every other episode still does', () => {
    for (const n of [1, 2, 3, 4, 5]) setEpisodeWatched(show, 1, e(n), true);
    recordProgress(show, { season: 1, episode: e(6) }, 1600, 1600);
    expect(isWatched(show)).toBe(true);
  });
});

describe('removing one episode from History', () => {
  it('a finished show is no longer finished once its finale is removed', async () => {
    for (const n of [1, 2, 3, 4, 5, 6]) recordProgress(show, { season: 1, episode: e(n) }, 1600, 1600);
    expect(isWatched(show)).toBe(true);
    await removeHistory(show.id, [e(6).id]);
    expect(isWatched(show)).toBe(false);
    expect(watchRecord(show.id)?.next?.videoId).toBe(e(6).id);
  });

  it('up next moves back to the episode removed', async () => {
    for (const n of [1, 2, 3, 4, 5]) recordProgress(show, { season: 1, episode: e(n) }, 1600, 1600);
    expect(watchRecord(show.id)?.next?.videoId).toBe(e(6).id);
    await removeHistory(show.id, [e(5).id]);
    expect(watchRecord(show.id)?.next?.videoId).toBe(e(5).id);
  });
});

describe('a new episode of a show taken off Continue Watching while behind on it', () => {
  it('the card names the episode Play starts (the first not watched), not the newest one', async () => {
    const { loadMeta } = await import('../catalog/service');
    const { removeFromContinue, refreshNewEpisodes } = await import('./watch');
    const now = Date.now();
    const old = new Date(now - 60 * 24 * 3600_000).toISOString();
    const eps = [1, 2, 3, 4, 5, 6, 7].map((n): Episode => ({ id: `tt8:1:${n}`, number: n, title: `Episode ${n}`, released: n === 7 ? new Date(now - 3600_000).toISOString() : old }));
    const behind: Title = { id: 'tt8', type: 'series', name: 'Behind', genres: [], origins: [], seasons: [{ number: 1, episodes: eps }] };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 10 * 24 * 3600_000);
    for (const n of [1, 2, 3]) recordProgress(behind, { season: 1, episode: eps[n - 1]! }, 1600, 1600);
    recordProgress(behind, { season: 1, episode: eps[3]! }, 400, 1600);
    removeFromContinue(behind.id);
    clock.mockRestore();
    vi.mocked(loadMeta).mockResolvedValue(behind);
    await refreshNewEpisodes(now);
    const card = continueWatching(now).find((c) => c.title.id === behind.id);
    expect(card?.sub).toMatch(/E4\b/);
  });
});
