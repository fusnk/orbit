import { beforeEach, describe, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import type { Episode, Title } from '../catalog/titles';
import { loadMeta } from '../catalog/service';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const watch = await import('./watch');

const ep = (number: number): Episode => ({ id: `tt7:1:${number}`, number, title: `Episode ${number}` });
const show: Title = { id: 'tt7', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [1, 2, 3, 4, 5, 6, 7, 8].map(ep) }] };
const e = (n: number) => show.seasons![0]!.episodes[n - 1]!;
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined));
  vi.mocked(loadMeta).mockReset();
  await watch.loadWatch();
});

describe('removing an episode from History after a restart', () => {
  it('Up next moves back to it, though the saved title has no episode list', async () => {
    const now = Date.now();
    // As saved: the title without seasons (snapshots keep none), E1-E5 watched, E6 next.
    vi.mocked(invoke).mockImplementation(async (cmd: string) =>
      cmd === 'watch_list'
        ? {
            titles: [{ titleId: 'tt7', title: { meta: { id: 'tt7', type: 'series', name: 'Show' }, origins: [] }, next: { videoId: 'tt7:1:6', season: 1, episode: 6, title: 'Episode 6' }, completed: false, updatedAt: now - 1000 }],
            progress: [1, 2, 3, 4, 5].map((n) => ({ videoId: `tt7:1:${n}`, titleId: 'tt7', season: 1, episode: n, position: 1500, duration: 1600, watched: true, updatedAt: now - 2000 + n })),
          }
        : undefined,
    );
    vi.mocked(loadMeta).mockResolvedValue(show);
    await watch.loadWatch();
    expect(watch.watchRecord('tt7')?.next?.videoId).toBe('tt7:1:6');
    await watch.removeHistory('tt7', ['tt7:1:5']);
    await flush();
    expect(watch.watchRecord('tt7')?.next?.videoId).toBe('tt7:1:5');
  });
});

describe('ticking the episode that is playing', () => {
  it('stays watched: the next save does not make it part way again', () => {
    const saves = { saved: false };
    watch.recordPlayback(saves, show, { season: 1, episode: e(3) }, 600, 2400);
    watch.setEpisodeWatched(show, 1, e(3), true);
    watch.recordPlayback(saves, show, { season: 1, episode: e(3) }, 610, 2400);
    expect(watch.resumePosition(show, e(3))).toBe(0);
    expect(watch.continueWatching().find((c) => c.title.id === show.id)?.sub).toMatch(/E4\b/);
  });

  it('a new playback of an episode ticked before is a rewatch, and saves', () => {
    watch.setEpisodeWatched(show, 1, e(3), true);
    watch.recordPlayback({ saved: false }, show, { season: 1, episode: e(3) }, 600, 2400);
    expect(watch.resumePosition(show, e(3))).toBe(600);
  });
});

describe('ticking another episode while one is part way', () => {
  it('Continue Watching still resumes the part-way one, with its time left', async () => {
    watch.recordProgress(show, { season: 1, episode: e(5) }, 600, 2400);
    await new Promise((r) => setTimeout(r, 2));
    watch.setEpisodeWatched(show, 1, e(1), true);
    const card = watch.continueWatching().find((c) => c.title.id === show.id);
    expect(card?.sub).toMatch(/E5\b/);
    expect(card?.left).toBeTruthy();
    expect(watch.resumingVideoId(show.id)).toBe(e(5).id);
    expect(watch.cardProgress(show.id)?.progress).toBeCloseTo(0.25);
  });

  it('finishing an episode after one left part way still moves on', async () => {
    watch.recordProgress(show, { season: 1, episode: e(2) }, 600, 2400);
    await new Promise((r) => setTimeout(r, 2));
    watch.recordProgress(show, { season: 1, episode: e(4) }, 2400, 2400);
    expect(watch.resumingVideoId(show.id)).toBeUndefined();
    expect(watch.watchRecord(show.id)?.next?.videoId).toBe(e(5).id);
  });
});

describe('Remove from Continue Watching', () => {
  it("History still lists each episode when it was watched, not at the show's latest time", async () => {
    watch.recordProgress(show, { season: 1, episode: e(2) }, 600, 2400);
    const watchedAt = watch.watchRecord(show.id)!.rows.find((r) => r.videoId === e(2).id)!.updatedAt;
    await new Promise((r) => setTimeout(r, 5));
    watch.recordProgress(show, { season: 1, episode: e(5) }, 600, 2400);
    watch.removeFromContinue(show.id);
    const listed = watch.historyRows().find((h) => h.row.videoId === e(2).id);
    expect(listed?.row.position).toBe(600);
    expect(listed?.row.updatedAt).toBe(watchedAt);
    expect(watch.continueWatching().find((c) => c.title.id === show.id)).toBeUndefined();
  });
});

describe('an episode taken off Continue Watching, then marked', () => {
  it('marked unwatched later, it is not back in History at its old spot', () => {
    watch.recordProgress(show, { season: 1, episode: e(3) }, 1200, 2400);
    watch.removeFromContinue(show.id);
    expect(watch.historyRows().some((h) => h.row.videoId === e(3).id)).toBe(true);
    watch.setEpisodeWatched(show, 1, e(3), true);
    watch.setEpisodeWatched(show, 1, e(3), false);
    expect(watch.historyRows().some((h) => h.row.videoId === e(3).id)).toBe(false);
  });
});

// Stats lost the minutes of a film taken off Continue Watching, while History still listed it where it had got to.
describe('Stats after Remove from Continue Watching', () => {
  it('keeps the time History still lists', async () => {
    const { computeStats } = await import('./stats');
    const movie: Title = { id: 'tt10', type: 'movie', name: 'Movie', genres: [], origins: [] };
    watch.recordProgress(movie, undefined, 3000, 6000);
    const before = computeStats(watch.watchHistory({ kept: true }), 'all');
    expect(before.minutes).toBe(50);
    watch.removeFromContinue(movie.id);
    const after = computeStats(watch.watchHistory({ kept: true }), 'all');
    expect(after.minutes).toBe(50);
    expect(after.days).toBe(before.days);
    // My Library's "Started" filter agrees.
    expect(watch.hasStarted('tt10')).toBe(true);
    // What sync sends is untouched: there the film has nowhere to resume.
    expect(watch.watchHistory().progress.find((row) => row.titleId === 'tt10')?.position).toBe(0);
  });
});
