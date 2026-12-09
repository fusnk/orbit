/**
 * Search ranking against what Cinemeta really answered (fixtures/cinemeta-search.json,
 * recorded 2026-12-08): its film list and its show list for each query, with each
 * title's popularity as its own meta gives it. The Search page shows the first
 * ranked title as the Top result, then the rest as a Movies row and a TV Shows row.
 */
import { describe, expect, it } from 'vitest';
import recorded from './fixtures/cinemeta-search.json';
import { mergeResults, rankResults } from './search';
import type { Title } from './titles';

type Row = [id: string, name: string, year: string, popularity?: number | null, rating?: string | null];
const queries = recorded.queries as unknown as Record<string, { m: Row[]; s: Row[] }>;

const CINEMETA = { key: 'cinemeta', name: 'Cinemeta' };
const titleOf = (type: 'movie' | 'series', [id, name, year, popularity]: Row): Title => ({
  id,
  type,
  name,
  ...(year ? { year } : {}),
  // What Orbit has once the title's meta is loaded: a meta that has none counts as 0 (see withPopularity).
  // Past the first 6 of a list it wasn't recorded, so it's estimated.
  ...(popularity !== undefined ? { popularity: popularity ?? 0 } : {}),
  genres: [],
  origins: [CINEMETA],
});

/** The Search page for `query`: the Top result, then its Movies and TV Shows rows. */
function search(query: string, mine: (title: Title) => boolean = () => false) {
  const answer = queries[query];
  if (!answer) throw new Error(`No recorded answer for "${query}"`);
  // Cinemeta's film catalog comes before its show catalog in its manifest, as it's searched.
  const ranked = rankResults(mergeResults([answer.m.map((row) => titleOf('movie', row)), answer.s.map((row) => titleOf('series', row))]), query, 2026, mine);
  const [top, ...rest] = ranked;
  return { top: top?.id, movies: rest.filter((t) => t.type === 'movie').map((t) => t.id), shows: rest.filter((t) => t.type === 'series').map((t) => t.id) };
}

// The answer someone typing these means, as the Top result.
const TOP: Record<string, string | string[]> = {
  dune: 'tt1160419', // Dune (2021), not the 1984 film or Dune: Prophecy
  severance: 'tt11280740', // the show, not the 2006 film Cinemeta lists first among films
  'the office': 'tt0386676', // the US show
  office: 'tt0386676',
  dexter: 'tt0773262', // the show, not a 2025 short film called Dexter
  dex: 'tt0773262',
  sev: 'tt11280740',
  'breaking bad': 'tt0903747',
  'the bear': 'tt14452776', // the show, not the 1988 film
  avatar: 'tt0499549',
  batman: ['tt1877830', 'tt0096895', 'tt0059968'], // one of the Batmans named just that
  'spider-man': 'tt0145487',
  'star wars': ['tt0076759', 'tt0458290'],
  'game of thrones': 'tt0944947',
  friends: 'tt0108778',
  'the boys': 'tt1190634',
  house: 'tt0412142',
  lost: 'tt0411008',
  it: 'tt1396484', // not It's Always Sunny in Philadelphia, however watched
  up: 'tt1049413',
  her: 'tt1798709', // not Heroes or Hereditary
  alien: 'tt0078748',
  oppenheimer: 'tt15398776', // the 2023 film, not the 1980 miniseries
  'the last of us': 'tt3581920',
  succession: 'tt7660850',
  interstellar: 'tt0816692',
  joker: 'tt7286456',
  'john wick': 'tt2911666',
  matrix: 'tt0133093',
  shogun: ['tt2788316', 'tt0083069'],
  fallout: 'tt12637874',
  gladiator: 'tt0172495',
  wednesday: 'tt13443470',
  'stranger things': 'tt4574334',
  chernobyl: 'tt7366338',
  fargo: ['tt2802850', 'tt0116282'],
  sherlock: 'tt1475582',
  'squid game': 'tt10919420',
  '24': 'tt0285331',
  'dune 2021': 'tt1160419',
  'the office 2005': 'tt0386676',
  'dune part two': 'tt15239678',
  'gladiator 2': 'tt9218128', // Gladiator II
  'house of the dragon': 'tt11198330',
  'the godfather': 'tt0068646',
  heat: 'tt0113277',
  frozen: 'tt2294629',
  'top gun': 'tt0092099',
};

describe('search ranking on real Cinemeta answers', () => {
  it('has an expected Top result for every recorded query', () => {
    expect(Object.keys(TOP).sort()).toEqual(Object.keys(queries).sort());
  });

  for (const [query, want] of Object.entries(TOP)) {
    it(`"${query}" leads with the title it names`, () => {
      const wanted = Array.isArray(want) ? want : [want];
      expect(wanted).toContain(search(query).top);
    });
  }

  it('puts a well-known sequel right after its first film, ahead of obscure films with the bare name', () => {
    // Was 9th: Dune (1989), The Dune (2013) and every "Dune <word>" came first.
    expect(search('dune').movies.slice(0, 2)).toEqual(['tt15239678', 'tt0087182']);
    expect(search('gladiator').movies[0]).toBe('tt9218128');
    expect(search('the godfather').movies.slice(0, 2)).toEqual(['tt0071562', 'tt0099674']);
    expect(search('top gun').movies[0]).toBe('tt1745960');
    expect(search('frozen').movies[0]).toBe('tt4520988');
    expect(search('john wick').movies.slice(0, 3).sort()).toEqual(['tt10366206', 'tt4425200', 'tt6146586'].sort());
  });

  it('keeps the well-known films of a name near the front of its row', () => {
    const batman = search('batman');
    const front = [batman.top, ...batman.movies.slice(0, 4)];
    for (const id of ['tt1877830', 'tt0372784', 'tt0096895']) expect(front).toContain(id);
  });

  it('puts the show being watched first, even over a better-known match', () => {
    // A 2014 show called Severance that the person is watching.
    expect(search('severance', (t) => t.id === 'tt3476540').top).toBe('tt3476540');
    // Only a name the query gives whole: a longer one of theirs doesn't jump it.
    expect(search('severance', (t) => t.id === 'tt29455128').top).toBe('tt11280740');
  });

  it('leaves titles that only match on another name at the end of their row', () => {
    const dexter = search('dexter');
    expect(dexter.movies.indexOf('tt0057128')).toBeGreaterThan(dexter.movies.indexOf('tt0317350'));
    expect(search('game of thrones').shows.at(-1)).toBe('tt21073266');
  });
});
