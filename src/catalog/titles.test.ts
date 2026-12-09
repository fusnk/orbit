import { describe, expect, it, vi } from 'vitest';
import { ManifestSchema, MetaResponseSchema, parseWith } from '../addons/schema';
import type { UsableAddon } from '../addons/types';
import { browsableCatalogs, catalogName, displayYear, fromPreview, keptYear, yearSpan, episodeAfter, episodeBefore, episodeReleased, fallbackHue, fromDetail, genreLine, isShowType, metaValues, railTitle, runtimeLabel, seasonsFrom, showKind, upcomingRelease, type Episode, type Title } from './titles';

vi.mock('../lib/ipc', () => ({ settings: { get: async () => null, set: async () => {} } }));

describe('showKind', () => {
  it('counts an anime addon\'s "anime" titles as TV shows, and nothing else as either', () => {
    expect(showKind('movie')).toBe('movie');
    expect(showKind('series')).toBe('series');
    expect(showKind('anime')).toBe('series');
    expect(isShowType('anime')).toBe(true);
    expect(showKind('channel')).toBeNull();
    expect(showKind('tv')).toBeNull();
  });
});

describe('displayYear', () => {
  it('shows ranges with a dash and running shows as ongoing', () => {
    expect(displayYear('2026-')).toBe('2026–present');
    expect(displayYear('2008-2013')).toBe('2008–2013');
    expect(displayYear('2005–2013')).toBe('2005–2013');
    expect(displayYear('2010')).toBe('2010');
    expect(displayYear(undefined)).toBeUndefined();
  });
});

describe('a running show\'s year', () => {
  it('is kept without words, so it reads in the language Orbit is in when shown', () => {
    expect(keptYear('2026-')).toBe('2026–');
    expect(keptYear('2008-2013')).toBe('2008–2013');
    expect(keptYear('2010')).toBe('2010');
    expect(fromPreview({ id: 'tt1', type: 'series', name: 'Show', releaseInfo: '2005-' } as never, []).year).toBe('2005–');
    expect(displayYear('2026–')).toBe('2026–present');
  });

  it('kept in words before (another language), still reads as a year, and is shown in today\'s language', () => {
    expect(yearSpan('seit 2005')).toEqual({ from: 2005, running: true });
    expect(yearSpan('2005–present')).toEqual({ from: 2005, running: true });
    expect(yearSpan('2005 — н. в.')).toEqual({ from: 2005, running: true });
    expect(yearSpan('2008–2013')).toEqual({ from: 2008, to: 2013, running: false });
    expect(yearSpan('2010')).toEqual({ from: 2010, running: false });
    expect(yearSpan('')).toBeUndefined();
    expect(displayYear('seit 2005')).toBe('2005–present');
    // A show from 2005 with a 1999 "episode" (a fake date) is still caught.
    expect(episodeReleased('1999-04-01', 'seit 2005')).toBeUndefined();
  });

  it('shows in German as German, and back', { timeout: 60_000 }, async () => {
    const { setLanguage } = await import('../i18n');
    await setLanguage('de').catch(() => {});
    try {
      expect(displayYear(keptYear('2005-'))).toBe('seit 2005');
    } finally {
      await setLanguage('en').catch(() => {});
    }
    expect(displayYear('seit 2005')).toBe('2005–present');
  });
});

describe('trailers', () => {
  it('keeps YouTube ids only, trailers first, without repeats', () => {
    const { meta } = parseWith(MetaResponseSchema, {
      meta: {
        id: 'tt1',
        type: 'movie',
        name: 'X',
        trailers: [
          { source: 'teaser00001', type: 'Teaser' },
          { source: 'trailer0001', type: 'Trailer' },
          { source: 'https://evil.example/x', type: 'Trailer' },
        ],
        trailerStreams: [{ ytId: 'trailer0001' }, { ytId: 'stream00001' }, { ytId: '--exec=calc' }],
      },
    });
    expect(fromDetail(meta!, []).trailers).toEqual(['trailer0001', 'stream00001', 'teaser00001']);
    expect(fromDetail({ ...meta!, trailers: undefined, trailerStreams: undefined }, []).trailers).toBeUndefined();
  });

  // An anime addon's film (typed anime, no episodes) has known, empty seasons, which is how its menu offers Mark as
  // watched (a show is marked by its episodes); a plain film keeps none.
  it('gives an anime film empty seasons, not none', () => {
    const anime = parseWith(MetaResponseSchema, { meta: { id: 'kitsu:7', type: 'anime', name: 'A Film' } })!.meta!;
    expect(fromDetail(anime, []).seasons).toEqual([]);
    const film = parseWith(MetaResponseSchema, { meta: { id: 'tt7', type: 'movie', name: 'B' } })!.meta!;
    expect(fromDetail(film, []).seasons).toBeUndefined();
  });
});

describe('seasonsFrom', () => {
  const now = new Date('2026-09-29T00:00:00Z');

  it('groups episodes by season, specials last, sorted by episode', () => {
    const seasons = seasonsFrom(
      [
        { id: 'a', season: 1, episode: 2, title: 'Two' },
        { id: 'b', season: 0, episode: 1, title: 'Special' },
        { id: 'c', season: 1, episode: 1, title: 'One' },
        { id: 'd', season: 2, episode: 1, title: '' },
        { id: 'e', title: 'Trailer' },
      ],
      now,
    );
    expect(seasons.map((s) => s.number)).toEqual([1, 2, 0]);
    expect(seasons[0]!.episodes.map((e) => e.title)).toEqual(['One', 'Two']);
    expect(seasons[1]!.episodes[0]!.title).toBe('Episode 1');
  });

  it('labels episodes that have not aired yet', () => {
    const [season] = seasonsFrom(
      [
        { id: 'past', season: 1, episode: 1, released: '2026-01-10T00:00:00Z' },
        { id: 'future', season: 1, episode: 2, released: '2026-11-04T00:00:00Z' },
      ],
      now,
    );
    expect(season!.episodes[0]!.airs).toBeUndefined();
    expect(season!.episodes[1]!.airs).toBe('Airs Wed, Nov 4');
  });

  it('lists an episode an addon repeats once, keeping what each copy knows', () => {
    const [season] = seasonsFrom(
      [
        { id: 'ex:1:1', season: 1, episode: 1 },
        { id: 'ex:1:1', season: 1, episode: 1, title: 'Pilot', thumbnail: 'https://img.example/1.jpg' },
        { id: 'ex:1:2', season: 1, episode: 2, title: 'Two', overview: 'What happens.' },
        { id: 'ex:1:2b', season: 1, episode: 2, title: 'two', released: '2026-01-10T00:00:00Z' },
      ],
      now,
    );
    expect(season!.episodes).toHaveLength(2);
    expect(season!.episodes[0]).toMatchObject({ id: 'ex:1:1', title: 'Pilot', thumbnail: 'https://img.example/1.jpg' });
    // The richer copy's id stands; the other fills in what it lacks.
    expect(season!.episodes[1]).toMatchObject({ id: 'ex:1:2', title: 'Two', overview: 'What happens.', released: '2026-01-10T00:00:00Z' });
  });

  it('keeps two different videos under one number (parts of an episode)', () => {
    const [season] = seasonsFrom(
      [
        { id: 'ex:1:5a', season: 1, episode: 5, title: 'Finale (Part 1)' },
        { id: 'ex:1:5b', season: 1, episode: 5, title: 'Finale (Part 2)' },
      ],
      now,
    );
    expect(season!.episodes.map((e) => e.id)).toEqual(['ex:1:5a', 'ex:1:5b']);
  });

  it('dedupes the same way whatever order the copies come in', () => {
    const copies = [
      { id: 'ex:2:1', season: 2, episode: 1 },
      { id: 'ex:2:1', season: 2, episode: 1, title: 'Return', overview: 'Back.' },
    ];
    expect(seasonsFrom(copies, now)).toEqual(seasonsFrom([...copies].reverse(), now));
  });
});

describe('catalog helpers', () => {
  const addon = (catalogs: object[]): UsableAddon => ({
    key: 'cinemeta',
    manifest: parseWith(ManifestSchema, { id: 'c', version: '3.0.0', name: 'Cinemeta', types: ['movie', 'series'], resources: ['catalog'], catalogs }),
    displayHost: 'v3-cinemeta.strem.io',
    enabled: true,
    installedAt: 0,
    urlReadable: true,
    builtIn: true,
    owned: false,
    shared: false,
    sharedBy: null,
  });

  it('names rails after the catalog and its type', () => {
    expect(railTitle({ type: 'series', id: 'top', name: 'Popular', extra: [] })).toBe('Popular TV Shows');
    expect(railTitle({ type: 'movie', id: 'year', name: 'New', extra: [] })).toBe('New Movies');
    expect(railTitle({ type: 'movie', id: 'imdbRating', name: 'Featured', extra: [] })).toBe('Featured Movies');
    expect(railTitle({ type: 'channel', id: 'x', name: 'Live', extra: [] })).toBe('Live');
    expect(railTitle({ type: 'movie', id: 'open-films', name: 'Open Films', extra: [] })).toBe('Open Films');
  });

  it("puts Cinemeta's English catalog names in the app's language, and leaves other addons' names alone", { timeout: 60_000 }, async () => {
    expect(catalogName({ id: 'top', name: 'Popular' })).toBe('Popular');
    const { setLanguage } = await import('../i18n');
    await setLanguage('ar').catch(() => {});
    try {
      expect(catalogName({ id: 'top', name: 'Popular' })).not.toBe('Popular');
      expect(railTitle({ type: 'series', id: 'top', name: 'Popular', extra: [] })).not.toMatch(/[A-Za-z]/);
      // Whole phrases, not glued words: the row still says it's TV shows, and reads grammatically.
      expect(railTitle({ type: 'series', id: 'top', name: 'Popular', extra: [] })).toBe('مسلسلات شائعة');
      expect(railTitle({ type: 'movie', id: 'year', name: 'New', extra: [] })).toBe('أفلام جديدة');
      expect(railTitle({ type: 'series', id: 'imdbRating', name: 'Featured', extra: [] })).toBe('مسلسلات مميزة');
      // Another addon's "top" with its own one-word name still gets the type glued on.
      expect(railTitle({ type: 'movie', id: 'top', name: 'Trending', extra: [] })).toBe('أفلام Trending');
      expect(catalogName({ id: 'year', name: 'New' })).not.toBe('New');
      expect(catalogName({ id: 'imdbRating', name: 'Featured' })).not.toBe('Featured');
      // Another addon's "top" with a name of its own keeps it.
      expect(catalogName({ id: 'top', name: 'Trending' })).toBe('Trending');
    } finally {
      await setLanguage('en').catch(() => {});
    }
  });

  it('keeps catalogs that need no input and fills a required genre option', () => {
    const refs = browsableCatalogs([
      addon([
        { type: 'movie', id: 'top', name: 'Popular', extra: [{ name: 'genre' }, { name: 'search' }] },
        { type: 'movie', id: 'year', name: 'New', extra: [{ name: 'genre', isRequired: true, options: ['2026', '2025'] }] },
        { type: 'series', id: 'last-videos', extra: [{ name: 'lastVideosIds', isRequired: true }] },
      ]),
    ]);
    expect(refs.map((r) => [r.catalog.id, r.extra])).toEqual([
      ['top', []],
      ['year', [['genre', '2026']]],
    ]);
  });

  it('gives each title a stable fallback hue', () => {
    expect(fallbackHue('tt0944947')).toBe(fallbackHue('tt0944947'));
    expect(fallbackHue('tt0944947')).toBeGreaterThanOrEqual(0);
    expect(fallbackHue('tt0944947')).toBeLessThan(360);
  });
});

describe('episodeAfter', () => {
  const ep = (number: number, airs?: string): Episode => ({ id: `tt1:x:${number}`, number, title: `E${number}`, ...(airs ? { airs } : {}) });
  const show: Title = {
    id: 'tt1',
    type: 'series',
    name: 'Show',
    genres: [],
    origins: [],
    seasons: [
      { number: 1, episodes: [ep(1), ep(2)] },
      { number: 2, episodes: [ep(1), ep(2, 'Airs Dec 1')] },
      { number: 0, episodes: [ep(1)] },
    ],
  };

  it('moves to the next episode, then across seasons', () => {
    expect(episodeAfter(show, 1, 1)).toMatchObject({ season: 1, episode: { number: 2 } });
    expect(episodeAfter(show, 1, 2)).toMatchObject({ season: 2, episode: { number: 1 } });
  });

  it('stops before unaired episodes and specials', () => {
    expect(episodeAfter(show, 2, 1)).toBeUndefined();
    expect(episodeAfter(show, 0, 1)).toBeUndefined();
  });

  it('goes back across seasons, and not before the first', () => {
    expect(episodeBefore(show, 2, 1)).toMatchObject({ season: 1, episode: { number: 2 } });
    expect(episodeBefore(show, 1, 1)).toBeUndefined();
    expect(episodeBefore(show, 0, 1)).toBeUndefined();
  });

  it('goes on from the part playing when two parts share an episode number', () => {
    const part = (id: string, title: string): Episode => ({ id, number: 5, title });
    const twoParts: Title = { ...show, seasons: [{ number: 1, episodes: [ep(4), part('p1', 'Finale, Part 1'), part('p2', 'Finale, Part 2'), ep(6)] }] };
    expect(episodeAfter(twoParts, 1, 5, 'p1')?.episode.id).toBe('p2');
    // Not Part 2 again: Next Up would play the same episode over and over.
    expect(episodeAfter(twoParts, 1, 5, 'p2')?.episode.id).toBe('tt1:x:6');
    expect(episodeBefore(twoParts, 1, 5, 'p2')?.episode.id).toBe('p1');
    expect(episodeBefore(twoParts, 1, 5, 'p1')?.episode.id).toBe('tt1:x:4');
  });
});

describe('metaValues', () => {
  const base: Title = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] };

  it('keeps only the parts a title has, so separators never dangle', () => {
    expect(metaValues({ ...base, year: '2010', runtime: '15 min', genres: ['Animation', 'Fantasy'] })).toEqual(['2010', '15 min', 'Animation, Fantasy']);
    expect(metaValues({ ...base, runtime: '15 min' })).toEqual(['15 min']);
    expect(metaValues(base)).toEqual([]);
  });

  it('treats blank values from an addon as missing', () => {
    expect(metaValues({ ...base, year: ' ', runtime: '', genres: ['  ', 'Drama', ''] })).toEqual(['Drama']);
    expect(metaValues({ ...base, year: '2010', genres: [' '] })).toEqual(['2010']);
  });

  it("writes the runtime as the title page does, not in the addon's own words", { timeout: 60_000 }, async () => {
    expect(metaValues({ ...base, year: '2010', runtime: '2h 22min' })).toEqual(['2010', '142 min']);
    const { setLanguage } = await import('../i18n');
    await setLanguage('de').catch(() => {});
    try {
      expect(metaValues({ ...base, runtime: '142 min' })).toEqual([runtimeLabel('142 min')]);
      expect(runtimeLabel('142 min')).not.toBe('142 min');
    } finally {
      await setLanguage('en').catch(() => {});
    }
  });

  it('leaves out genres when asked, and lists at most three', () => {
    expect(metaValues({ ...base, year: '2010', genres: ['Drama'] }, { genres: false })).toEqual(['2010']);
    expect(genreLine({ ...base, genres: ['A', 'B', 'C', 'D'] })).toBe('A, B, C');
  });
});

describe('runtimeLabel', () => {
  it('writes a readable runtime in the interface’s words, and keeps the addon’s text otherwise', () => {
    expect(runtimeLabel('111 min')).toBe('111 min');
    expect(runtimeLabel('2h 22min')).toBe('142 min');
    expect(runtimeLabel('45')).toBe('45 min');
    expect(runtimeLabel('two hours')).toBe('two hours');
    expect(runtimeLabel(undefined)).toBeUndefined();
  });
});

describe('implausible runtimes', () => {
  const runtimeOf = (meta: Record<string, unknown>) => fromDetail(parseWith(MetaResponseSchema, { meta: { id: 'tt1', name: 'X', ...meta } })!.meta!, []).runtime;

  // Cinemeta lists some long dramas at a minute or two (Fringe "2 min", Twin Peaks "1 min"): shown as fact, and
  // "Ends at" was worked out from it.
  it("drops a live-action show's runtime under 5 minutes as unknown", () => {
    expect(runtimeOf({ type: 'series', runtime: '2 min', genres: ['Drama', 'Mystery'] })).toBeUndefined();
    expect(runtimeOf({ type: 'series', runtime: '1 min' })).toBeUndefined();
  });

  it('keeps short animation, short films and ordinary episode lengths', () => {
    expect(runtimeOf({ type: 'series', runtime: '3 min', genres: ['Animation', 'Comedy'] })).toBe('3 min');
    expect(runtimeOf({ type: 'anime', runtime: '2 min' })).toBe('2 min');
    expect(runtimeOf({ type: 'movie', runtime: '2 min', genres: ['Short'] })).toBe('2 min');
    expect(runtimeOf({ type: 'series', runtime: '45 min', genres: ['Drama'] })).toBe('45 min');
    expect(runtimeOf({ type: 'series', runtime: 'about an hour' })).toBe('about an hour');
  });
});

describe('upcomingRelease', () => {
  const now = Date.parse('2026-10-14T12:00:00Z');
  it('gives a future release date, and nothing once it is out', () => {
    expect(upcomingRelease({ released: '2026-12-18T00:00:00.000Z' }, now)).toBe(Date.parse('2026-12-18T00:00:00Z'));
    expect(upcomingRelease({ released: '2026-10-14' }, now)).toBeNull();
    expect(upcomingRelease({ released: '2025-01-01' }, now)).toBeNull();
  });

  it('says soon for a later year without a date, and ignores ranges and junk', () => {
    expect(upcomingRelease({ year: '2027' }, now)).toBe('soon');
    expect(upcomingRelease({ year: '2026' }, now)).toBeNull();
    expect(upcomingRelease({ year: '2027–' }, now)).toBeNull();
    expect(upcomingRelease({ released: 'soon', year: undefined }, now)).toBeNull();
  });
});

describe('an episode’s date as shown', () => {
  it('leaves out a date from before the show began, as Cinemeta gives every episode of some shows', () => {
    // The Office (2005–2013): Cinemeta lists all of season 3 as 31 January 2001.
    expect(episodeReleased('2001-01-31T22:00:00.000Z', '2005–2013')).toBeUndefined();
    expect(episodeReleased('2006-09-21T00:00:00.000Z', '2005–2013')).toBe('2006-09-21T00:00:00.000Z');
    // A pilot shown the year before its series, and shows with no year known, keep theirs.
    expect(episodeReleased('2004-12-01T00:00:00.000Z', '2005–2013')).toBe('2004-12-01T00:00:00.000Z');
    expect(episodeReleased('2001-01-31T22:00:00.000Z', undefined)).toBe('2001-01-31T22:00:00.000Z');
    expect(episodeReleased(undefined, '2005–2013')).toBeUndefined();
  });
});

describe('an episode’s key on a title page', () => {
  it('is its season and number, with which part for a second part under the same number', async () => {
    const { episodeKey } = await import('./titles');
    const seasons = [{ number: 4, episodes: [{ id: 'a', number: 1, title: 'One' }, { id: 'b', number: 2, title: 'Two (1)' }, { id: 'c', number: 2, title: 'Two (2)' }] }] as never;
    expect(episodeKey(seasons, 4, { id: 'a', number: 1 })).toBe('4-1');
    expect(episodeKey(seasons, 4, { id: 'b', number: 2 })).toBe('4-2');
    expect(episodeKey(seasons, 4, { id: 'c', number: 2 })).toBe('4-2-2');
    // Not among the seasons it knows: season and number.
    expect(episodeKey(undefined, 1, { id: 'x', number: 3 })).toBe('1-3');
  });
});
