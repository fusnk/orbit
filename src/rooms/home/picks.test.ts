import { describe, expect, it } from 'vitest';
import { customQuery, genresFor, PICK_LABELS, pickPlan, PICKS, pillText, claimer, THEMES, themesOfDay } from './picks';

describe('picks', () => {
  it('names every pick and asks for something for each', () => {
    for (const pick of PICKS) {
      expect(PICK_LABELS[pick]).toBe(`homerows.pick.${pick}`);
      const plan = pickPlan(pick);
      expect('award' in plan || ('queries' in plan ? plan.queries : [plan.query]).every((q) => q.kind === 'discover')).toBe(true);
    }
  });

  it('asks Wikidata for award winners and TMDB for the rest', () => {
    expect(pickPlan('emmy-dramas')).toEqual({ award: 'emmys' });
    expect(pickPlan('limited-series')).toEqual({ query: { kind: 'discover', media: 'tv', sort: 'popularity.desc', filters: { withKeywords: '11162', voteCountGte: 150 } } });
    expect(pickPlan('nineties')).toMatchObject({ query: { media: 'movie', sort: 'vote_count.desc', filters: { releaseDateGte: '1990-01-01', releaseDateLte: '1999-12-31' } } });
  });
});

describe('award pills', () => {
  it('says how many times when more than once, else the year', () => {
    expect(pillText('Emmy', { year: 2015, wins: 4 })).toBe('Emmy ×4');
    expect(pillText('Oscar', { year: 1995, wins: 1 })).toBe('Oscar 1995');
    expect(pillText('Palme d’Or', { year: 0, wins: 1 })).toBe('Palme d’Or');
  });
});

describe('built rows', () => {
  it('turns what was picked into TMDB filters', () => {
    expect(customQuery({ media: 'tv', genre: 'comedy', decade: 1990, minRating: 7 })).toEqual({
      kind: 'discover',
      media: 'tv',
      sort: 'popularity.desc',
      filters: { withGenres: '35', releaseDateGte: '1990-01-01', releaseDateLte: '1999-12-31', voteAverageGte: 7, voteCountGte: 50 },
    });
    // TV's genre ids differ from films' (Sci-fi is "Sci-Fi & Fantasy"); best rated asks for more votes.
    expect(customQuery({ media: 'tv', genre: 'scifi', sort: 'rated' })).toMatchObject({ sort: 'vote_average.desc', filters: { withGenres: '10765', voteCountGte: 300 } });
    expect(customQuery({ media: 'movie', sort: 'rated' }).filters).toEqual({ voteCountGte: 1000 });
  });

  it('offers only the genres TMDB has for shows', () => {
    expect(genresFor('tv')).not.toContain('horror');
    expect(genresFor('movie')).toContain('horror');
  });
});

describe('themed rows', () => {
  it('each asks TMDB for its theme in films and shows alike, by checked keyword ids', () => {
    for (const theme of THEMES) {
      const plan = pickPlan(theme);
      expect('queries' in plan, theme).toBe(true);
      if ('queries' in plan) expect(plan.queries.map((q) => q.media).sort(), theme).toEqual(['movie', 'tv']);
    }
    const plan = pickPlan('end-times');
    expect('queries' in plan && plan.queries.every((q) => q.filters?.withKeywords === '4458|4565')).toBe(true);
  });

  it('has plain genre-pair rows too, each genre id on its own (a comma: both genres)', () => {
    for (const theme of ['action-adventure', 'crime-mystery', 'scifi-fantasy', 'family-night'] as const) {
      const plan = pickPlan(theme);
      expect('queries' in plan && plan.queries.every((q) => !String(q.filters?.withGenres ?? '').includes('|')), theme).toBe(true);
    }
  });

  it("puts every theme in a day's order, the same all day and another the next", () => {
    const monday = new Date(2026, 10, 16, 9).getTime();
    const day = themesOfDay(monday);
    expect([...day].sort()).toEqual([...THEMES].sort());
    expect(themesOfDay(monday + 10 * 3_600_000), 'later the same day').toEqual(day);
    expect(themesOfDay(monday + 24 * 3_600_000), 'the next day').not.toEqual(day);
  });

  it('a title shows in one themed row only: the first to load keeps it', () => {
    const claim = claimer(1);
    const a = [{ id: 'tt1' }, { id: 'tt2' }, { id: 'tt3' }];
    const b = [{ id: 'tt2' }, { id: 'tt4' }];
    expect(claim('a', a).map((t) => t.id)).toEqual(['tt1', 'tt2', 'tt3']);
    expect(claim('b', b).map((t) => t.id)).toEqual(['tt4']);
    // A row drawn again (Discover rebuilds its sections) gets its own titles back, not nothing.
    expect(claim('a', a).map((t) => t.id)).toEqual(['tt1', 'tt2', 'tt3']);
  });

  it('a row left too thin after that is dropped rather than shown half empty', () => {
    const claim = claimer(3);
    claim('x', [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
    expect(claim('y', [{ id: 'a' }, { id: 'b' }, { id: 'd' }, { id: 'e' }]), 'two left of four').toEqual([]);
    // What a dropped row didn't keep is still free for the next.
    expect(claim('z', [{ id: 'd' }, { id: 'e' }, { id: 'f' }]).map((t) => t.id)).toEqual(['d', 'e', 'f']);
  });
});
