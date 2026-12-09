import { describe, expect, it } from 'vitest';
import { ManifestSchema, parseWith } from '../addons/schema';
import type { UsableAddon } from '../addons/types';
import { addRecent, MAX_RECENT, matchTier, mergeResults, parseRecent, POPULARITY_LOOKUPS, queryYear, recentSearches, rankResults, searchableCatalogs, lenientQuery, searchLeniently, withPopularity } from './search';
import type { Title } from './titles';

const addon = (key: string, catalogs: object[]): UsableAddon => ({
  key,
  manifest: parseWith(ManifestSchema, { id: key, version: '1.0.0', name: key, types: ['movie', 'series'], resources: ['catalog'], catalogs }),
  displayHost: `${key}.example`,
  enabled: true,
  installedAt: 0,
  urlReadable: true,
  builtIn: false,
  owned: true,
  shared: false,
  sharedBy: null,
});

const title = (id: string, origin: string): Title => ({ id, type: 'movie', name: id, genres: [], origins: [{ key: origin, name: origin }] });
const named = (...names: string[]) => names.map((name, i) => ({ ...title(`id${i}`, 'a'), name }));

describe('searchableCatalogs', () => {
  it('keeps movie/series catalogs with a search extra and no other required input', () => {
    const refs = searchableCatalogs([
      addon('a', [
        { type: 'movie', id: 'top', extra: [{ name: 'search' }, { name: 'genre' }] },
        { type: 'series', id: 'search', extra: [{ name: 'search', isRequired: true }] },
        { type: 'movie', id: 'year', extra: [{ name: 'genre', isRequired: true }] },
        { type: 'movie', id: 'needs-both', extra: [{ name: 'search' }, { name: 'region', isRequired: true }] },
        { type: 'channel', id: 'tv', extra: [{ name: 'search' }] },
      ]),
    ]);
    expect(refs.map((r) => `${r.catalog.type}/${r.catalog.id}`)).toEqual(['movie/top', 'series/search']);
  });

  it('asks anime addons (Kitsu, MyAnimeList) too: their "anime" catalogs are TV shows', () => {
    const refs = searchableCatalogs([addon('kitsu', [{ type: 'anime', id: 'kitsu-anime-list', extra: [{ name: 'search', isRequired: true }] }])]);
    expect(refs.map((r) => `${r.catalog.type}/${r.catalog.id}`)).toEqual(['anime/kitsu-anime-list']);
  });
});

describe('mergeResults', () => {
  it('dedupes by id in addon order and records every source', () => {
    const merged = mergeResults([
      [title('tt1', 'cinemeta'), title('tt2', 'cinemeta')],
      [title('tt2', 'other'), title('tt3', 'other')],
    ]);
    expect(merged.map((t) => t.id)).toEqual(['tt1', 'tt2', 'tt3']);
    expect(merged[1]!.origins.map((o) => o.key)).toEqual(['cinemeta', 'other']);
  });

  // Cinemeta answers films and shows in two lists: end to end, its 20th film came before its first show.
  it('takes the lists turn about, so one list never buries the other', () => {
    const films = ['m1', 'm2', 'm3'].map((id) => title(id, 'cinemeta'));
    const shows = ['s1', 's2'].map((id) => ({ ...title(id, 'cinemeta'), type: 'series' }));
    expect(mergeResults([films, shows]).map((t) => t.id)).toEqual(['m1', 's1', 'm2', 's2', 'm3']);
  });

  it('keeps a popularity any copy of a title has', () => {
    const merged = mergeResults([[title('tt1', 'a')], [{ ...title('tt1', 'b'), popularity: 2 }]]);
    expect(merged[0]!.popularity).toBe(2);
  });
});

describe('recent searches', () => {
  it('drops malformed stored values', () => {
    expect(parseRecent('nope')).toEqual([]);
    expect(parseRecent(['dune', 3, '  ', null, 'alien'])).toEqual(['dune', 'alien']);
  });

  it('moves a repeated query to the front, ignoring case, and caps the list', () => {
    expect(addRecent(['dune', 'alien'], ' Alien ')).toEqual(['Alien', 'dune']);
    expect(addRecent(['dune'], '   ')).toEqual(['dune']);
    const full = Array.from({ length: MAX_RECENT }, (_, i) => `q${i}`);
    expect(addRecent(full, 'new')).toEqual(['new', ...full.slice(0, MAX_RECENT - 1)]);
  });

  it('keeps a search made before the saved list has loaded', async () => {
    let load!: (saved: { key: string; value: unknown }) => void;
    const saves: [string, string[]][] = [];
    const recent = recentSearches(new Promise((resolve) => (load = resolve)), async (key, list) => void saves.push([key, list]));
    const added = recent.add('new');
    load({ key: 'search.recent.p1', value: ['old'] });
    await added;
    expect(recent.list).toEqual(['new', 'old']);
    expect(saves).toEqual([['search.recent.p1', ['new', 'old']]]);
    await recent.set([]);
    expect(recent.list).toEqual([]);
    expect(saves.at(-1)).toEqual(['search.recent.p1', []]);
  });
});

describe('rankResults', () => {

  it('puts exact and prefix matches first, keeping addon order for the rest', () => {
    const ranked = rankResults(named('Interstellar', 'Santee', 'Sintel: The Making Of', 'Sintel', 'The Sintel Story'), 'sintel');
    expect(ranked.map((t) => t.name)).toEqual(['Sintel', 'Sintel: The Making Of', 'The Sintel Story', 'Interstellar', 'Santee']);
  });

  // Cinemeta's answer for "game of thr": four specials, then the show in its other list.
  it('puts the most watched of the titles the query starts first', () => {
    const titles = [
      { ...title('a', 'a'), name: 'Game of Thrones: The Last Watch', popularity: 0.09 },
      { ...title('b', 'a'), name: 'Game of Thrones: The IMAX Experience', popularity: 0.1 },
      { ...title('c', 'a'), name: 'Game of Thrones: A Day in the Life', popularity: 0.05 },
      { ...title('d', 'a'), name: 'Unaired Game of Thrones Prequel Pilot' },
      { ...title('e', 'a'), type: 'series', name: 'Game of Thrones', popularity: 6.48 },
    ];
    expect(rankResults(titles, 'game of thr').map((t) => t.id)).toEqual(['e', 'b', 'a', 'c', 'd']);
    expect(rankResults(titles, 'game of t')[0]?.id).toBe('e');
  });

  // "star": Cinemeta listed a reality show ahead of Star Trek, and it led as the top result.
  it('between names the query fits equally well, puts the more watched first', () => {
    const titles = [
      { ...title('a', 's'), type: 'series', name: 'Star Academy', popularity: 0.2 },
      { ...title('b', 's'), type: 'series', name: 'Star Trek', popularity: 1.6 },
      { ...title('c', 'a'), name: 'Star Wars: Episode IV - A New Hope', popularity: 1.1 },
    ];
    expect(rankResults(titles, 'star').map((t) => t.id)).toEqual(['b', 'c', 'a']);
  });

  it('puts a title named just what was typed first, however watched a longer one is', () => {
    // "it": It's Always Sunny in Philadelphia is watched fifty times as much as It.
    const titles = [
      { ...title('show', 's'), type: 'series', name: "It's Always Sunny in Philadelphia", popularity: 21.8 },
      { ...title('film', 'm'), name: 'It', popularity: 0.44 },
    ];
    expect(rankResults(titles, 'it').map((t) => t.id)).toEqual(['film', 'show']);
  });

  it("estimates a title's popularity from its own addon's list when its meta didn't say", () => {
    // Listed after a film watched 0.05, the unknown one counts as no more than that.
    const titles = [
      { ...title('a', 'a'), name: 'Blade Runner', popularity: 0.6 },
      { ...title('b', 'a'), name: 'Blade Runner: Black Out 2022', popularity: 0.05 },
      { ...title('c', 'a'), name: 'Blade Runner 2049' },
      { ...title('d', 'z'), name: 'Blade Runner Fan Edit', popularity: 0.1 },
    ];
    expect(rankResults(titles, 'blade run').map((t) => t.id)).toEqual(['a', 'd', 'b', 'c']);
    // An addon that gives no popularity at all: its titles aren't all counted as unwatched.
    const other = [{ ...title('x', 'q'), name: 'Blade Runner Live' }, ...titles.slice(0, 2)];
    expect(rankResults(other, 'blade run').map((t) => t.id)).toEqual(['a', 'x', 'b']);
  });

  it('puts a name that starts with the query as a word before one where it runs into a longer word', () => {
    const titles = [
      { ...title('a', 'a'), name: 'Officer Black Belt', rating: '6.9' },
      { ...title('b', 'a'), name: 'Office Space' },
      { ...title('c', 'a'), name: 'An Officer and a Gentleman', rating: '7.1' },
    ];
    expect(rankResults(titles, 'office').map((t) => t.id)).toEqual(['b', 'a', 'c']);
    // Typed part way, the word still being typed matches both alike.
    expect(rankResults(titles, 'offi')[0]?.id).toBe('a');
  });

  it('among names the query gives whole, puts the one the person watches or saved first', () => {
    const titles = [
      { ...title('tt1', 'a'), name: 'Office', rating: '6.1' },
      { ...title('tt2', 's'), name: 'Office Space' },
      { ...title('tt3', 's'), name: 'The Office', rating: '9.0' },
    ];
    const mine = (t: { id: string }) => t.id === 'tt3';
    expect(rankResults(titles, 'office', undefined, mine).map((t) => t.id)).toEqual(['tt3', 'tt1', 'tt2']);
    // Only a name the query gives whole leads: a longer one of theirs comes first after it.
    expect(rankResults(titles, 'office', undefined, (t) => t.id === 'tt2').map((t) => t.id)).toEqual(['tt1', 'tt2', 'tt3']);
  });

  it('among names the query starts, puts the one the person watches or saved first', () => {
    // "sev": Cinemeta's films come before its shows, so Seven and the 2006 film led the show being watched.
    const titles = [
      { ...title('tt0114369', 'm'), name: 'Seven', year: '1995' },
      { ...title('tt0047478', 'm'), name: 'Seven Samurai', year: '1954' },
      { ...title('tt0464196', 'm'), name: 'Severance', year: '2006' },
      { ...title('tt11280740', 'm'), type: 'series', name: 'Severance', year: '2022' },
    ];
    const watching = (t: { id: string }) => t.id === 'tt11280740';
    expect(rankResults(titles, 'sev', undefined, watching).map((t) => t.id)).toEqual(['tt11280740', 'tt0114369', 'tt0047478', 'tt0464196']);
    // Without it, the addons' order, taking their lists turn about (see search-real.test.ts for real popularity).
    expect(rankResults(titles, 'sev').map((t) => t.id)).toEqual(['tt0114369', 'tt0047478', 'tt0464196', 'tt11280740']);
  });

  // Every addon failing gave none, and taking the first of none broke the search.
  it('ranks no results as none', () => {
    expect(rankResults([], 'dune')).toEqual([]);
  });

  it('ignores case, accents and punctuation', () => {
    expect(rankResults(named('Other', 'Amélie'), 'amelie')[0]?.name).toBe('Amélie');
    expect(rankResults(named('Other', 'Spider-Man'), 'spider man')[0]?.name).toBe('Spider-Man');
  });

  it('ranks exact, then without a leading article, prefix, phrase and all words', () => {
    const ranked = rankResults(named('Knight and Day', 'Dark Night', 'The Dark Knight Rises', 'Batman: The Dark Knight', 'Knight Dark', 'The Dark Knight', 'Dark Knight'), 'dark knight');
    expect(ranked.map((t) => t.name)).toEqual(['Dark Knight', 'The Dark Knight', 'The Dark Knight Rises', 'Batman: The Dark Knight', 'Knight Dark', 'Knight and Day', 'Dark Night']);
    expect(matchTier('Matrix', 'the matrix')).toBe(1);
  });

  it('puts the year asked for first among matching titles', () => {
    const titles = [
      { ...title('a', 'a'), name: 'Dune', year: '1984' },
      { ...title('b', 'a'), name: 'Dune', year: '2021' },
      { ...title('c', 'a'), name: 'Other', year: '2021' },
    ];
    expect(rankResults(titles, 'dune 2021', 2026).map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(rankResults(titles, '2021 dune', 2026).map((t) => t.id)).toEqual(['b', 'a', 'c']);
  });

  it('keeps a title named by the whole query, year and all, above the year boost', () => {
    const titles = [
      { ...title('a', 'a'), name: 'Office Space', year: '1999' },
      { ...title('b', 'a'), name: 'Space: 1999', year: '1975' },
    ];
    expect(rankResults(titles, 'space 1999', 2026).map((t) => t.id)).toEqual(['b', 'a']);
  });

  it('only treats plausible years beside other words as a year', () => {
    expect(queryYear('dune 2021', 2026)).toEqual({ rest: 'dune', year: '2021' });
    expect(queryYear('2012', 2026)).toBeNull();
    expect(queryYear('Blade Runner 2049', 2026)).toBeNull();
    expect(matchTier('Blade Runner 2049', 'blade runner 2049', 2026)).toBe(0);
  });
});

describe('lenientQuery', () => {
  it('drops a year, or accents and punctuation', () => {
    expect(lenientQuery('Dune 2021', 2026)).toBe('dune');
    expect(lenientQuery('Amélie', 2026)).toBe('amelie');
    expect(lenientQuery('spider-man: no way home', 2026)).toBe('spider man no way home');
  });

  it('gives nothing when it would search the same again', () => {
    expect(lenientQuery('dune', 2026)).toBeNull();
    expect(lenientQuery('  Heat ', 2026)).toBeNull();
    expect(lenientQuery('!!!', 2026)).toBeNull();
  });
});

describe('searchLeniently', () => {
  it('tries a looser query once when nothing was found', async () => {
    const asked: string[] = [];
    const found = await searchLeniently('Amélie', async (words) => {
      asked.push(words);
      return { titles: words === 'amelie' ? ['hit'] : [], allFailed: false };
    });
    expect(asked).toEqual(['Amélie', 'amelie']);
    expect(found.titles).toEqual(['hit']);
  });

  it("doesn't ask again when every addon failed (offline, all timing out)", async () => {
    const asked: string[] = [];
    await searchLeniently('Amélie', async (words) => {
      asked.push(words);
      return { titles: [], allFailed: true };
    });
    expect(asked).toEqual(['Amélie']);
  });
});

describe('non-Latin searches', () => {
  it('keeps the marks that are part of a word in other scripts', () => {
    // Japanese voicing marks, Hindi vowel signs and Korean syllables aren't accents to drop.
    expect(lenientQuery('ガンダム', 2026)).toBeNull();
    expect(lenientQuery('दंगल', 2026)).toBeNull();
    expect(lenientQuery('기생충', 2026)).toBeNull();
    expect(lenientQuery('ガンダム 1979', 2026)).toBe('ガンダム');
    expect(lenientQuery('기생충 2019', 2026)).toBe('기생충');
  });

  it("doesn't match a different word that only differs by those marks", () => {
    // ガンダム (Gundam) and カンタム aren't the same title.
    expect(matchTier('カンタム', 'ガンダム')).toBe(5);
    expect(matchTier('ガンダム', 'ガンダム')).toBe(0);
  });
});

describe('searches in scripts written without spaces', () => {
  it('counts a title containing the words as a match', () => {
    // 巨人 is a word inside 進撃の巨人 (Attack on Titan), which a search for it should find before loose matches.
    expect(matchTier('進撃の巨人', '巨人')).toBe(3);
    const ranked = rankResults(named('Unrelated', '進撃の巨人', '巨人の星'), '巨人');
    expect(ranked.map((t) => t.name)).toEqual(['巨人の星', '進撃の巨人', 'Unrelated']);
  });
});

describe('numbers in names', () => {
  it('reads a number typed as digits as the word or Roman numeral in a name', () => {
    expect(matchTier('Gladiator II', 'gladiator 2')).toBe(0);
    expect(matchTier('Dune: Part Two', 'dune part 2')).toBe(0);
    expect(matchTier('Frozen II', 'frozen two')).toBe(0);
    expect(matchTier('Star Wars: Episode IV - A New Hope', 'star wars episode 4')).toBe(2);
  });

  it('leaves I, V and X alone, and still reads the words as typed', () => {
    expect(matchTier('Batman v Superman: Dawn of Justice', 'batman 5')).toBe(5);
    expect(matchTier('Seven', 'sev')).toBe(2.5);
    expect(matchTier('Rocky II', 'rocky i')).toBe(2.5);
  });
});

describe('withPopularity', () => {
  const lookups = (titles: Title[], query: string, answer: (t: Title) => Promise<number | undefined>, waitMs?: number) => {
    const asked: string[] = [];
    const done = withPopularity(titles, query, (t) => (asked.push(t.id), answer(t)), waitMs);
    return { asked, done };
  };

  it("looks up the first matching titles and every one named just what was typed, and counts a meta without it as 0", async () => {
    const titles = [...named('Dune', 'Woman in the Dunes', 'Dune: Part Two'), ...Array.from({ length: POPULARITY_LOOKUPS + 3 }, (_, i) => ({ ...title(`x${i}`, 'a'), name: `Dune Thing ${i}` })), { ...title('late', 'a'), name: 'Dune', year: '1989' }];
    const { asked, done } = lookups(titles, 'dune', async (t) => (t.id === 'id0' ? 2.07 : undefined));
    const found = await done;
    expect(asked).toHaveLength(POPULARITY_LOOKUPS + 1);
    expect(asked).not.toContain('id1');
    expect(asked).toContain('late');
    expect(found.find((t) => t.id === 'id0')?.popularity).toBe(2.07);
    expect(found.find((t) => t.id === 'late')?.popularity).toBe(0);
    expect(found.find((t) => t.id === 'x14')?.popularity).toBeUndefined();
  });

  it("doesn't hold the search up for a slow or failing addon", async () => {
    const titles = named('Dune', 'Dune: Part Two', 'Dune World');
    const { done } = lookups(titles, 'dune', (t) => (t.id === 'id0' ? Promise.resolve(2) : t.id === 'id1' ? Promise.reject(new Error('down')) : new Promise(() => {})), 20);
    const found = await done;
    expect(found.map((t) => t.popularity)).toEqual([2, undefined, undefined]);
  });

  it('asks nothing for a title whose popularity is already known', async () => {
    const { asked } = lookups([{ ...named('Dune')[0]!, popularity: 1 }], 'dune', async () => 3);
    expect(asked).toEqual([]);
  });
});
