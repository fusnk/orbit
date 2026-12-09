import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('./parental', () => ({ allowedTitles: <T>(titles: T[]) => Promise.resolve(titles) }));

import { invoke } from '@tauri-apps/api/core';
import { castFor, recommendationsFor, titleCollection, TMDB_CHANGED, tmdbRating, withImdbId } from './tmdb';

const mocked = vi.mocked(invoke);
const movie = (n: number) => ({ id: `tt${n}`, type: 'movie' as const });
const answer = (n: number, rating = 7) => [{ imdbId: `tt${n}`, kind: 'movie', name: `Film ${n}`, poster: null, background: null, year: null, overview: null, rating }];

beforeEach(() => mocked.mockReset());

describe('recommendationsFor', () => {
  it('keeps only the latest titles asked for, so a long session does not hold every title page’s answer', async () => {
    mocked.mockResolvedValue([]);
    // 100 is the cache's size; the first title has been pushed out by the 101st.
    for (let n = 1; n <= 101; n++) await recommendationsFor(movie(n));
    expect(mocked).toHaveBeenCalledTimes(101);
    await recommendationsFor(movie(101));
    expect(mocked).toHaveBeenCalledTimes(101);
    await recommendationsFor(movie(1));
    expect(mocked).toHaveBeenCalledTimes(102);
  });

  it('asks again after an answer without a TMDB token, so a token saved later fills the row', async () => {
    mocked.mockResolvedValueOnce(null).mockResolvedValue(answer(3_000_001));
    expect(await recommendationsFor(movie(3_000_000))).toBeNull();
    expect((await recommendationsFor(movie(3_000_000)))?.map((t) => t.id)).toEqual(['tt3000001']);
    expect(mocked).toHaveBeenCalledTimes(2);
  });

  it('is asked for again once a TMDB token is saved or removed', async () => {
    // Heard on the document (tests run without a page: a bare event target stands in for it).
    vi.stubGlobal('document', new EventTarget());
    mocked.mockResolvedValue(answer(3_000_011));
    await recommendationsFor(movie(3_000_010));
    await recommendationsFor(movie(3_000_010));
    expect(mocked).toHaveBeenCalledTimes(1);
    document.dispatchEvent(new Event(TMDB_CHANGED));
    await recommendationsFor(movie(3_000_010));
    expect(mocked).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe('tmdbRating', () => {
  it('forgets the titles seen least recently past its limit', async () => {
    mocked.mockImplementation((cmd, args) => Promise.resolve(cmd === 'tmdb_recommendations' ? answer(Number((args as { imdbId: string }).imdbId.slice(2)) + 100_000) : null));
    await recommendationsFor(movie(1_000_001));
    expect(tmdbRating('tt1100001')).toBe(7);
    // 5000 more titles seen push the first one out.
    for (let n = 1; n <= 5000; n++) await recommendationsFor(movie(2_000_000 + n));
    expect(tmdbRating('tt1100001')).toBeUndefined();
    expect(tmdbRating('tt2105000')).toBe(7);
  });
});

describe('withImdbId', () => {
  const found = (imdbId: string, kind: 'movie' | 'series') => [{ imdbId, kind, name: 'Crystal Lake', poster: null, background: null, year: null, overview: null }];

  it('looks up a TMDB addon show under its IMDb id, so its page gets cast, ratings and More like this', async () => {
    mocked.mockImplementation((cmd, args) => Promise.resolve(cmd === 'tmdb_title_by_id' && (args as { id: number }).id === 61889 ? found('tt8000001', 'series') : null));
    expect(await withImdbId({ id: 'tmdb:61889', type: 'series' })).toEqual({ id: 'tt8000001', type: 'series' });
    expect(mocked).toHaveBeenCalledWith('tmdb_title_by_id', { id: 61889, kind: 'series' });
  });

  it("takes a TMDB addon film's IMDb id from its default video without asking TMDB", async () => {
    expect(await withImdbId({ id: 'tmdb:603', type: 'movie', defaultVideoId: 'tt0133093' })).toMatchObject({ id: 'tt0133093' });
    expect(mocked).not.toHaveBeenCalled();
  });

  it('leaves IMDb titles, other ids and titles TMDB can’t place as they are', async () => {
    mocked.mockResolvedValue([]);
    for (const title of [{ id: 'tt0133093', type: 'movie' }, { id: 'kitsu:1', type: 'series' }, { id: 'tmdb:5', type: 'channel' }, { id: 'tmdb:404', type: 'movie' }]) expect(await withImdbId(title)).toBe(title);
    expect(mocked).toHaveBeenCalledTimes(1);
  });

  it("gives a TMDB addon show's recommendations, by its IMDb id", async () => {
    mocked.mockImplementation((cmd, args) =>
      Promise.resolve(cmd === 'tmdb_title_by_id' ? found('tt8000003', 'series') : cmd === 'tmdb_recommendations' && (args as { imdbId: string }).imdbId === 'tt8000003' ? answer(42) : null),
    );
    expect((await recommendationsFor({ id: 'tmdb:1399', type: 'series' }))?.map((t) => t.id)).toEqual(['tt42']);
  });

  it("finds a TMDB addon show's cast by its IMDb id", async () => {
    mocked.mockImplementation((cmd, args) =>
      Promise.resolve(cmd === 'tmdb_title_by_id' ? found('tt8000004', 'series') : cmd === 'tmdb_cast' && (args as { imdbId: string }).imdbId === 'tt8000004' ? [] : null),
    );
    expect(await castFor({ id: 'tmdb:1400', type: 'series' })).toEqual([]);
  });

  it("finds a TMDB addon film's franchise by its IMDb id", async () => {
    mocked.mockImplementation((cmd, args) => Promise.resolve(cmd === 'tmdb_title_by_id' ? found('tt0241527', 'movie') : cmd === 'tmdb_title_collection' ? { franchise: (args as { imdbId: string }).imdbId === 'tt0241527' ? null : undefined } : null));
    expect(await titleCollection({ id: 'tmdb:671', type: 'movie' })).toBeUndefined();
    expect(mocked).toHaveBeenCalledWith('tmdb_title_collection', { imdbId: 'tt0241527' });
  });

  it('asks TMDB once per title, and again after a failure', async () => {
    mocked.mockRejectedValueOnce('offline').mockResolvedValue(found('tt8000002', 'series'));
    expect(await withImdbId({ id: 'tmdb:777', type: 'series' })).toMatchObject({ id: 'tmdb:777' });
    expect(await withImdbId({ id: 'tmdb:777', type: 'series' })).toMatchObject({ id: 'tt8000002' });
    expect(await withImdbId({ id: 'tmdb:777', type: 'series' })).toMatchObject({ id: 'tt8000002' });
    expect(mocked).toHaveBeenCalledTimes(2);
  });

  it('asks again after an answer without a TMDB token, so a token saved later finds the IMDb id', async () => {
    mocked.mockResolvedValueOnce(null).mockResolvedValue(found('tt8000005', 'series'));
    expect(await withImdbId({ id: 'tmdb:778', type: 'series' })).toMatchObject({ id: 'tmdb:778' });
    expect(await withImdbId({ id: 'tmdb:778', type: 'series' })).toMatchObject({ id: 'tt8000005' });
    expect(mocked).toHaveBeenCalledTimes(2);
  });

  it('keeps a title TMDB answered it doesn’t know', async () => {
    mocked.mockResolvedValue([]);
    expect(await withImdbId({ id: 'tmdb:779', type: 'series' })).toMatchObject({ id: 'tmdb:779' });
    expect(await withImdbId({ id: 'tmdb:779', type: 'series' })).toMatchObject({ id: 'tmdb:779' });
    expect(mocked).toHaveBeenCalledTimes(1);
  });
});
