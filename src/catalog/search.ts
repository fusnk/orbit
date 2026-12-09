/** Search across every addon catalog that supports it. */
import type { UsableAddon } from '../addons/types';
import { yearSpan, type CatalogRef, type Title } from './titles';

/** Movies and TV shows; "anime" is an anime addon's TV show (see `isShowType`). */
const SEARCH_TYPES = new Set(['movie', 'series', 'anime']);

/**
 * Catalogs that accept a `search` extra and need nothing else to be supplied.
 * Several catalogs of one addon may search the same index (e.g. per type),
 * so each is queried with its own type.
 */
export function searchableCatalogs(addons: readonly UsableAddon[]): CatalogRef[] {
  return addons.flatMap((addon) =>
    addon.manifest.catalogs
      .filter((catalog) => SEARCH_TYPES.has(catalog.type) && catalog.extra.some((e) => e.name === 'search'))
      .filter((catalog) => catalog.extra.every((e) => !e.isRequired || e.name === 'search'))
      .map((catalog) => ({ addon, catalog, extra: [] as [string, string][] })),
  );
}

/**
 * Merges result lists (already in the user's addon order) by id — IMDb ids
 * for Cinemeta-style addons — keeping the first addon's copy and noting every
 * addon that returned it. The lists are taken turn about, each one's first
 * title, then each one's second: an addon's list is in its own order of
 * relevance, and Cinemeta answers films and shows in two lists, so laying them
 * end to end put every film it found, however obscure, before every show.
 */
export function mergeResults(lists: readonly Title[][]): Title[] {
  const merged = new Map<string, Title>();
  for (const list of lists) {
    for (const title of list) {
      const existing = merged.get(title.id);
      if (!existing) merged.set(title.id, { ...title, origins: [...title.origins] });
      else {
        for (const origin of title.origins) {
          if (!existing.origins.some((o) => o.key === origin.key)) existing.origins.push(origin);
        }
        existing.popularity ??= title.popularity;
      }
    }
  }
  // Each title where its list first gets to it, taking turns.
  const order = new Map<string, number>();
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let at = 0; at < longest; at++) {
    for (const list of lists) {
      const id = list[at]?.id;
      if (id !== undefined && !order.has(id)) order.set(id, order.size);
    }
  }
  return [...merged.values()].sort((a, b) => order.get(a.id)! - order.get(b.id)!);
}

export const MAX_RECENT = 8;

/** Recent searches as stored in settings; anything malformed is dropped. */
export function parseRecent(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((q): q is string => typeof q === 'string' && q.trim() !== '').slice(0, MAX_RECENT);
}

/** Puts `query` first, dropping an earlier copy (ignoring case) and the oldest past the limit. */
export function addRecent(recent: readonly string[], query: string): string[] {
  const q = query.trim();
  if (!q) return [...recent];
  return [q, ...recent.filter((r) => r.toLowerCase() !== q.toLowerCase())].slice(0, MAX_RECENT);
}

/**
 * One Search page's recent searches, loaded from `saved` (the setting and its
 * key) and saved with `save`. A change made before the list has loaded waits
 * for it: otherwise the load would replace the list and the save drop the change.
 */
export function recentSearches(saved: Promise<{ key: string; value: unknown }>, save: (key: string, list: string[]) => Promise<unknown>) {
  let list: string[] = [];
  const loaded = saved.then(({ key, value }) => {
    list = parseRecent(value);
    return key;
  });
  async function change(next: (current: string[]) => string[]): Promise<void> {
    const key = await loaded;
    list = next(list);
    await save(key, list);
  }
  return {
    get list(): readonly string[] {
      return list;
    },
    loaded: loaded.then(() => {}),
    add: (query: string) => change((current) => addRecent(current, query)),
    set: (next: string[]) => change(() => next),
  };
}

/**
 * Lowercase, without accents or punctuation, for comparing titles to a query.
 * Only Latin and Greek letters lose their accents: in other scripts the marks
 * are part of the word (Japanese ガ is not カ, Hindi vowel signs are letters),
 * and Korean syllables are put back together after NFD splits them.
 */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/([\p{Script=Latin}\p{Script=Greek}])\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
}

/** Leading articles a title may or may not be searched with ("The Matrix" as "matrix"). */
const ARTICLE = /^(?:the|a|an) /;
const withoutArticle = (text: string) => text.replace(ARTICLE, '');
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/**
 * How well `name` matches `query` (both normalized), best first:
 * 0 exact, 1 exact but for a leading "The/A/An", 2 starts with the query (2.5 when
 * its last word runs on into a longer one: "office" is Office Space before Officer
 * Black Belt), 3 has the query as a whole phrase, 4 has all its words in any order,
 * 5 not really.
 */
function tierOf(name: string, query: string): number {
  if (!query) return 5;
  if (name === query) return 0;
  const bareName = withoutArticle(name);
  const bareQuery = withoutArticle(query);
  if (bareName === bareQuery) return 1;
  if (name.startsWith(`${query} `) || bareName.startsWith(`${bareQuery} `)) return 2;
  if (name.startsWith(query) || bareName.startsWith(bareQuery)) return 2.5;
  if (` ${name} `.includes(` ${query} `) || ` ${name} `.includes(` ${bareQuery} `)) return 3;
  // Chinese, Japanese and Thai don't put spaces between words, so a word can only be found inside the name.
  if (UNSPACED.test(query) && name.includes(query)) return 3;
  const words = new Set(name.split(' '));
  return bareQuery.split(' ').every((word) => words.has(word)) ? 4 : 5;
}

/**
 * A year at the start or end of a query ("dune 2021", "2021 dune"), and the
 * rest of it. Only plausible release years count, and only beside other
 * words: "2012" alone is a title, as is "Blade Runner 2049".
 */
export function queryYear(query: string, thisYear = new Date().getFullYear()): { rest: string; year: string } | null {
  const q = normalize(query);
  const match = /^(.+) (\d{4})$/.exec(q) ?? /^(\d{4}) (.+)$/.exec(q);
  if (!match) return null;
  const [rest, year] = /^\d{4}$/.test(match[2]!) ? [match[1]!, match[2]!] : [match[2]!, match[1]!];
  const n = Number(year);
  return n >= 1900 && n <= thisYear + 2 ? { rest, year } : null;
}

/**
 * A looser query to try once when a search finds nothing: without a year
 * ("dune 2021" as "dune"), else without accents and punctuation ("Amélie!"
 * as "amelie"). Null when it would be the same search again.
 */
export function lenientQuery(query: string, thisYear?: number): string | null {
  const loose = queryYear(query, thisYear)?.rest ?? normalize(query);
  return loose && loose !== query.trim().toLowerCase() ? loose : null;
}

/**
 * `search(query)`, and when it finds nothing, one more try with a looser
 * query (`lenientQuery`), ranked by what was typed so a year still counts.
 * Only once, so a search never floods the addons; and not when every addon
 * failed (offline, all timing out), which would only wait out the same
 * failure a second time.
 */
export async function searchLeniently<R extends { titles: readonly unknown[]; allFailed: boolean }>(query: string, search: (words: string, rankAs: string) => Promise<R>): Promise<R> {
  const found = await search(query, query);
  const loose = found.titles.length || found.allFailed ? null : lenientQuery(query);
  if (!loose) return found;
  const again = await search(loose, query);
  return again.titles.length ? again : found;
}

/**
 * Number words and Roman numerals as digits, so "gladiator 2" names Gladiator II
 * and "dune part 2" Dune: Part Two. Not "one", "I", "V" or "X", which are mostly
 * words or letters ("One Piece", "I, Tonya", "Batman v Superman", "X-Men"). Only
 * tried as well as the words as typed: "sev" is still the start of "Seven".
 */
const NUMERALS: Readonly<Record<string, string>> = { two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', ii: '2', iii: '3', iv: '4', vi: '6', vii: '7', viii: '8', ix: '9' };
const withDigits = (text: string) => text.replace(/\S+/g, (word) => NUMERALS[word] ?? word);

/** How well a title's name matches the query (see `tierOf`); a year in the query, and numbers as digits, are tried both ways. */
export function matchTier(name: string, query: string, thisYear?: number): number {
  const n = normalize(name);
  const q = normalize(query);
  const split = queryYear(query, thisYear);
  return Math.min(tierOf(n, q), tierOf(withDigits(n), withDigits(q)), split ? Math.min(tierOf(n, split.rest), tierOf(withDigits(n), withDigits(split.rest))) : 5);
}

/** An exact name counts as this much more watched (as a power of ten: about 1.6 times) when a row is put in order. */
const EXACT_EDGE = 0.2;
/** What a title counts as when nothing in its list says how watched anything is (an addon that gives no popularity). */
const UNKNOWN_POPULARITY = 0.1;

/**
 * Each title's popularity, or the best guess at it from its own addon's list
 * (an addon lists its answers best first): no more than the least watched
 * title listed before it. A list where nothing is known to be watched at all
 * (an addon that gives no popularity) counts all its titles alike.
 */
function estimatedPopularity(titles: readonly (Pick<Title, 'type' | 'origins'> & { popularity?: number | undefined })[]): number[] {
  const lists = new Map<string, number[]>();
  titles.forEach((title, index) => {
    const key = `${title.origins[0]?.key ?? ''}|${title.type}`;
    lists.set(key, [...(lists.get(key) ?? []), index]);
  });
  const estimate = titles.map(() => UNKNOWN_POPULARITY);
  for (const indexes of lists.values()) {
    if (!indexes.some((i) => titles[i]!.popularity)) continue;
    let floor: number | undefined;
    for (const i of indexes) {
      const popularity = titles[i]!.popularity;
      if (popularity !== undefined) floor = Math.min(floor ?? popularity, popularity);
      estimate[i] = popularity ?? floor ?? UNKNOWN_POPULARITY;
    }
  }
  return estimate;
}

/**
 * Orders merged results for the Search page: the first is the Top result, and
 * the rest, by type, its Movies and TV Shows rows.
 *
 * Addons only order their own lists, and Cinemeta answers films and shows in
 * two, with no rating or popularity in either; how watched each title is comes
 * from its meta (`withPopularity`). So in each row: titles whose name starts
 * with the query, then those that have its words somewhere, then those that
 * match only on some other name; within the first two, the person's own
 * (watched or saved) first, then the most watched, an exact name counting a
 * little more ("dune" is Dune, Dune: Part Two, then the 1984 Dune, not every
 * obscure film called Dune before the sequel); else the addons' own order.
 * The Top result is a title named just what was typed, with or without "The",
 * whenever there is one: the person's own, else the most watched ("severance"
 * is the show, not the 2006 film; "it" is It, not It's Always Sunny in
 * Philadelphia). A year in the query ("dune 2021") puts that year's matches
 * first; a title the whole query names ("Space: 1999") is still the Top result.
 */
export function rankResults<T extends Pick<Title, 'name' | 'year' | 'type' | 'origins'> & { popularity?: number | undefined }>(titles: readonly T[], query: string, thisYear?: number, mine: (title: T) => boolean = () => false): T[] {
  const q = normalize(query);
  if (!q || !titles.length) return [...titles];
  const year = queryYear(query, thisYear)?.year;
  const watched = estimatedPopularity(titles);
  const ranked = titles.map((title, index) => {
    const tier = matchTier(title.name, query, thisYear);
    const exact = tier <= 1;
    return {
      title,
      index,
      tier,
      exact,
      // Named by the query as typed, year and all.
      whole: exact && tierOf(normalize(title.name), q) <= 1,
      // Only a title that matches the words gets the year's boost.
      boosted: !!year && tier < 5 && String(yearSpan(title.year)?.from) === year,
      band: tier <= 2.5 ? 0 : tier < 5 ? 1 : 2,
      score: Math.log10(Math.max(watched[index]!, 1e-4)) + (exact ? EXACT_EDGE : 0),
      own: tier <= 2.5 && mine(title),
    };
  });
  type Ranked = (typeof ranked)[number];
  const inRow = (a: Ranked, b: Ranked) =>
    Number(b.boosted) - Number(a.boosted) ||
    a.band - b.band ||
    Number(b.own) - Number(a.own) ||
    // Titles that match only on another name keep the addons' order.
    (a.band < 2 ? b.score - a.score || a.tier - b.tier : 0) ||
    a.index - b.index;
  const asTop = (a: Ranked, b: Ranked) => Number(b.whole) - Number(a.whole) || Number(b.boosted) - Number(a.boosted) || Number(b.own && b.exact) - Number(a.own && a.exact) || Number(b.exact) - Number(a.exact) || inRow(a, b);
  ranked.sort(inRow);
  const top = ranked.reduce((best, r) => (asTop(r, best) < 0 ? r : best), ranked[0]!);
  return [top, ...ranked.filter((r) => r !== top)].map((r) => r.title);
}

/** How many results get their popularity looked up, best matching first, and how long a search waits for it at most. */
export const POPULARITY_LOOKUPS = 12;
export const POPULARITY_WAIT_MS = 1500;

/**
 * `titles` with the popularity `load` finds for the ones that could lead
 * (`rankResults` needs it to put films and shows in one order): the first
 * matching ones, in the addons' turn-about order, and every title named just
 * what was typed, wherever its addon listed it. A meta that has none counts as
 * 0 (Cinemeta gives it for everything watched). What hasn't come within
 * `waitMs` (a slow or failing addon) is left unknown and estimated instead;
 * the search isn't held up for it.
 */
export async function withPopularity<T extends Pick<Title, 'name' | 'popularity'>>(titles: readonly T[], query: string, load: (title: T) => Promise<number | undefined>, waitMs = POPULARITY_WAIT_MS): Promise<T[]> {
  const tiers = titles.map((title) => (title.popularity === undefined ? matchTier(title.name, query) : 5));
  const first = titles.filter((_, i) => tiers[i]! < 5).slice(0, POPULARITY_LOOKUPS);
  const wanted = [...new Set([...first, ...titles.filter((_, i) => tiers[i]! <= 1)])];
  if (!wanted.length) return [...titles];
  const found = new Map<T, number>();
  const lookups = wanted.map((title) =>
    load(title).then(
      (popularity) => void found.set(title, popularity ?? 0),
      () => undefined,
    ),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.all(lookups), new Promise<void>((resolve) => (timer = setTimeout(resolve, waitMs)))]);
  clearTimeout(timer);
  return titles.map((title) => (found.has(title) ? { ...title, popularity: found.get(title) } : title));
}
