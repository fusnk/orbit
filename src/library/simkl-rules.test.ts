import { describe, expect, it } from 'vitest';
import type { Progress } from './watch';
import { simklIdentity, simklItems, simklKey } from './simkl-rules';

const row = (titleId: string, season: number | null, episode: number | null, watched = true): Progress => ({
  videoId: season === null ? titleId : `${titleId}:${season}:${episode}`, titleId, season, episode, position: 0, duration: 0, watched, updatedAt: 0,
});

describe('Simkl ids', () => {
  it('match by stable ids only, never an addon’s own', () => {
    expect(simklIdentity('tt0903747')).toBe('tt0903747');
    expect(simklIdentity('tmdb:1396')).toBe('tmdb:1396');
    expect(simklIdentity('kitsu:anime:12')).toBe('kitsu:12');
    expect(simklIdentity('mal:21')).toBe('mal:21');
    for (const id of ['yt:abc', 'local:file', 'tmdb:0', 'tt', 'kitsu:', 'jellyfin:abc']) expect(simklIdentity(id)).toBeNull();
  });
});

describe('what a title sends to Simkl', () => {
  // Kitsu and MAL addons send their titles typed "anime", not "series": their episodes never reached Simkl.
  it('an anime typed anime sends its watched episodes, as a series does', () => {
    expect(simklItems({ id: 'kitsu:42', type: 'anime' }, [row('kitsu:42', 1, 3)], false)).toEqual([{ id: simklIdentity('kitsu:42'), season: 1, episode: 3 }]);
  });

  it('a watched film is sent once, an unwatched one not at all', () => {
    expect(simklItems({ id: 'tt0133093', type: 'movie' }, [row('tt0133093', null, null)], false)).toEqual([{ id: 'tt0133093', season: null, episode: null }]);
    expect(simklItems({ id: 'tt0133093', type: 'movie' }, [row('tt0133093', null, null, false)], false)).toEqual([]);
  });

  it('a series sends each watched episode, not specials or other titles’ rows', () => {
    const rows = [row('tt1', 1, 1), row('tt1', 1, 2, false), row('tt1', 0, 1), row('tt1', 2, 3), row('tt2', 1, 1)];
    expect(simklItems({ id: 'tt1', type: 'series' }, rows, false).map(simklKey)).toEqual(['tt1:1:1', 'tt1:2:3']);
  });

  it('nothing while watch history is paused', () => {
    expect(simklItems({ id: 'tt1', type: 'series' }, [row('tt1', 1, 1)], true)).toEqual([]);
  });
});
