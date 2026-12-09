import { describe, expect, it } from 'vitest';
import { LETTERBOXD_CSV_HEADER, letterboxdCsv, letterboxdDate, letterboxdExportFilms, type LetterboxdExportFilm } from './letterboxd-export';

const day = (iso: string) => new Date(`${iso}T20:00:00`).getTime();
const movie = (id: string, name: string, year?: string) => ({ id, type: 'movie', name, year });

describe('Letterboxd export', () => {
  it('lists watched movies with their stars and day, and films only rated', () => {
    const history = {
      titles: [
        { title: movie('tt0111161', 'The Shawshank Redemption', '1994'), completed: true, updatedAt: day('2026-10-20') },
        { title: movie('tt0068646', 'The Godfather', '1972'), completed: false, updatedAt: day('2026-10-21') },
        { title: { id: 'tt0903747', type: 'series', name: 'Breaking Bad', year: '2008–2013' }, completed: true, updatedAt: day('2026-10-22') },
        { title: movie('local:abc', 'home video.mkv'), completed: true, updatedAt: day('2026-10-22') },
      ],
      progress: [
        { videoId: 'tt0111161', titleId: 'tt0111161', watched: true, updatedAt: day('2026-10-19') },
        // Half watched: not a diary entry, and not rated either.
        { videoId: 'tt0068646', titleId: 'tt0068646', watched: false, updatedAt: day('2026-10-21') },
      ],
    };
    const ratings: [string, { rating: number | null }][] = [
      ['tt0111161', { rating: 4.5 }],
      ['tt0903747', { rating: 5 }],
      ['tt0110912', { rating: 3 }],
      ['tt0133093', { rating: null }],
      ['tt0468569', { rating: 4 }],
    ];
    const types: Record<string, string> = { tt0903747: 'series', tt0468569: 'series' };
    const films = letterboxdExportFilms(history, ratings, (id) => types[id]);
    expect(films).toEqual([
      { imdbId: 'tt0111161', name: 'The Shawshank Redemption', year: '1994', rating: 4.5, watchedAt: day('2026-10-19') },
      { imdbId: 'tt0110912', name: '', year: '', rating: 3, watchedAt: null },
    ]);
  });

  it('writes the CSV Letterboxd imports, matched by IMDb id', () => {
    const films: LetterboxdExportFilm[] = [
      { imdbId: 'tt0190332', name: 'Crouching Tiger, Hidden Dragon', year: '2000', rating: 4, watchedAt: day('2026-01-05') },
      { imdbId: 'tt0062622', name: '2001: A "Space" Odyssey', year: '1968', rating: null, watchedAt: day('2026-02-01') },
      { imdbId: 'tt0110912', name: 'Pulp\nFiction', year: '', rating: 3.5, watchedAt: null },
    ];
    expect(letterboxdCsv(films)).toEqual([
      [LETTERBOXD_CSV_HEADER, 'tt0190332,"Crouching Tiger, Hidden Dragon",2000,4,2026-01-05', 'tt0062622,2001: A “Space” Odyssey,1968,,2026-02-01', 'tt0110912,Pulp Fiction,,3.5,', ''].join('\n'),
    ]);
  });

  it('splits a long history into files Letterboxd takes, each with the header', () => {
    const films = Array.from({ length: 30 }, (_, i): LetterboxdExportFilm => ({ imdbId: `tt${1000000 + i}`, name: `Film ${i}`, year: '2020', rating: 3, watchedAt: day('2026-03-03') }));
    const parts = letterboxdCsv(films, 400);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) {
      expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(400);
      expect(part.startsWith(`${LETTERBOXD_CSV_HEADER}\n`)).toBe(true);
    }
    expect(parts.flatMap((p) => p.trim().split('\n').slice(1))).toHaveLength(30);
  });

  it('has nothing to save when nothing is watched or rated', () => {
    expect(letterboxdCsv([])).toEqual([]);
  });

  it('dates entries on the local day they were watched', () => {
    expect(letterboxdDate(new Date(2026, 9, 27, 23, 59).getTime())).toBe('2026-10-27');
    expect(letterboxdDate(new Date(2026, 0, 3, 0, 1).getTime())).toBe('2026-01-03');
  });
});
