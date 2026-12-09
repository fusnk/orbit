/**
 * Picks: Home rows chosen by hand rather than by an addon ("Emmy-winning
 * dramas", "Based on a true story"), and rows the person builds from TMDB's
 * filters (Settings → Home rows → Add a row → Build your own). Kept pure so
 * what each one asks for is testable; row-render.ts loads them.
 */
import type { MessageKey } from '../../i18n';
import { GENRES, type GenreKey } from '../../catalog/explore';
import type { Award, TmdbSourceRequest } from '../../catalog/tmdb';
import { seededShuffle } from './hero-mix';

/**
 * Themed rows: a mood or a kind of story with a human name ("End Times", "Trust Nobody"), each one TMDB discover
 * query. Discover shows them all, in an order that changes each day; Home can add any of them.
 */
export const THEMES = ['end-times', 'trust-nobody', 'root-for-villains', 'laugh-out-loud', 'perfect-heist', 'time-twisters', 'killer-hunt', 'survive-this', 'growing-up', 'served-cold', 'machines-wake', 'edge-of-seat', 'action-adventure', 'crime-mystery', 'scifi-fantasy', 'family-night'] as const;
export type ThemeId = (typeof THEMES)[number];

export const PICKS = ['emmy-dramas', 'best-picture', 'palme-dor', 'top-rated-shows', 'limited-series', 'true-story', 'k-dramas', 'nineties', 'hbo', 'a24', ...THEMES] as const;
export type PickId = (typeof PICKS)[number];

/** Where a pick's titles come from: an award's winners (Wikidata, as Discover's "Browse by award"), or a TMDB discover query. */
export type PickPlan = { award: Award } | { query: TmdbSourceRequest } | { queries: TmdbSourceRequest[] };

/** TMDB ids the picks use: keywords (each checked against themoviedb.org/keyword/<id>), a network and a studio. */
const KEYWORD = {
  miniseries: 11162,
  trueStory: 9672,
  postApocalyptic: 4458,
  dystopia: 4565,
  spy: 470,
  antihero: 2095,
  heist: 10051,
  timeTravel: 4379,
  serialKiller: 10714,
  survival: 10349,
  comingOfAge: 10683,
  revenge: 9748,
  ai: 310,
} as const;
/** TMDB's genre ids for films, and for shows (TV has no Thriller: Crime stands in). One id each: a "See all" grid's
    own genre filter is added to it with a comma, which an "any of" list would muddle. */
const FILM_GENRE = { action: 28, adventure: 12, comedy: 35, crime: 80, family: 10751, fantasy: 14, mystery: 9648, sciFi: 878, thriller: 53 } as const;
const TV_GENRE = { actionAdventure: 10759, comedy: 35, crime: 80, family: 10751, mystery: 9648, sciFiFantasy: 10765 } as const;
const NETWORK = { hbo: 49 } as const;
const COMPANY = { a24: 41077 } as const;

const discover = (media: 'movie' | 'tv', filters: Record<string, string | number>, sort = 'popularity.desc'): PickPlan => ({ query: { kind: 'discover', media, sort, filters } });

/** A theme in films and shows alike, its row mixing the two (as "Trust Nobody" holds Homeland and Zero Dark Thirty). */
const both = (film: Record<string, string | number>, tv: Record<string, string | number>): PickPlan => ({
  queries: [
    { kind: 'discover', media: 'movie', sort: 'popularity.desc', filters: film },
    { kind: 'discover', media: 'tv', sort: 'popularity.desc', filters: tv },
  ],
});
/** The same keyword for films and shows; shows get fewer votes, so they need fewer to count. */
const keyword = (ids: string, filmVotes: number, tvVotes: number): PickPlan => both({ withKeywords: ids, voteCountGte: filmVotes }, { withKeywords: ids, voteCountGte: tvVotes });

export function pickPlan(pick: PickId): PickPlan {
  switch (pick) {
    case 'emmy-dramas':
      return { award: 'emmys' };
    case 'best-picture':
      return { award: 'oscars' };
    case 'palme-dor':
      return { award: 'cannes' };
    case 'top-rated-shows':
      // Enough votes that the average means something (shows get fewer than films).
      return discover('tv', { voteCountGte: 1500 }, 'vote_average.desc');
    case 'limited-series':
      return discover('tv', { withKeywords: `${KEYWORD.miniseries}`, voteCountGte: 150 });
    case 'true-story':
      return discover('movie', { withKeywords: `${KEYWORD.trueStory}`, voteCountGte: 500 });
    case 'k-dramas':
      return discover('tv', { withOriginalLanguage: 'ko', withGenres: '18', voteCountGte: 100 });
    case 'nineties':
      // The decade's best known, not its most popular today.
      return discover('movie', { releaseDateGte: '1990-01-01', releaseDateLte: '1999-12-31', voteCountGte: 3000 }, 'vote_count.desc');
    case 'hbo':
      return discover('tv', { withNetworks: `${NETWORK.hbo}`, voteCountGte: 100 });
    case 'a24':
      return discover('movie', { withCompanies: `${COMPANY.a24}`, voteCountGte: 300 });
    // Themes, in films and shows. Vote counts keep each row to titles people have heard of; `|` is TMDB's "any of".
    case 'end-times':
      return keyword(`${KEYWORD.postApocalyptic}|${KEYWORD.dystopia}`, 300, 100);
    case 'trust-nobody':
      return both({ withKeywords: `${KEYWORD.spy}`, withGenres: `${FILM_GENRE.thriller}`, voteCountGte: 200 }, { withKeywords: `${KEYWORD.spy}`, voteCountGte: 100 });
    case 'root-for-villains':
      return keyword(`${KEYWORD.antihero}`, 500, 100);
    case 'laugh-out-loud':
      return both({ withGenres: `${FILM_GENRE.comedy}`, voteAverageGte: 7, voteCountGte: 1500 }, { withGenres: `${TV_GENRE.comedy}`, voteAverageGte: 7.5, voteCountGte: 500 });
    case 'perfect-heist':
      return keyword(`${KEYWORD.heist}`, 300, 50);
    case 'time-twisters':
      return keyword(`${KEYWORD.timeTravel}`, 300, 100);
    case 'killer-hunt':
      return keyword(`${KEYWORD.serialKiller}`, 500, 50);
    case 'survive-this':
      return keyword(`${KEYWORD.survival}`, 500, 100);
    case 'growing-up':
      return keyword(`${KEYWORD.comingOfAge}`, 500, 100);
    case 'served-cold':
      return keyword(`${KEYWORD.revenge}`, 500, 100);
    case 'machines-wake':
      return keyword(`${KEYWORD.ai}`, 200, 50);
    // Plain genre pairs, as a streaming service's rows ("Action & Adventure"): a comma asks for both genres at once.
    case 'action-adventure':
      return both({ withGenres: `${FILM_GENRE.action},${FILM_GENRE.adventure}`, voteCountGte: 1000 }, { withGenres: `${TV_GENRE.actionAdventure}`, voteCountGte: 300 });
    case 'crime-mystery':
      return both({ withGenres: `${FILM_GENRE.crime},${FILM_GENRE.mystery}`, voteCountGte: 500 }, { withGenres: `${TV_GENRE.crime},${TV_GENRE.mystery}`, voteCountGte: 200 });
    case 'scifi-fantasy':
      return both({ withGenres: `${FILM_GENRE.sciFi},${FILM_GENRE.fantasy}`, voteCountGte: 500 }, { withGenres: `${TV_GENRE.sciFiFantasy}`, voteCountGte: 300 });
    case 'family-night':
      return both({ withGenres: `${FILM_GENRE.family}`, voteCountGte: 1000 }, { withGenres: `${TV_GENRE.family}`, voteCountGte: 200 });
    case 'edge-of-seat':
      return both({ withGenres: `${FILM_GENRE.thriller}`, voteAverageGte: 7, voteCountGte: 2000 }, { withGenres: `${TV_GENRE.crime}`, voteAverageGte: 7.5, voteCountGte: 1000 });
  }
}

/** The day's number where the person is (local midnight to midnight). */
const localDay = (now: number) => Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000);

/** Every theme in the day's order: the same all day, another tomorrow, so no theme leads for long. */
export const themesOfDay = (now: number): ThemeId[] => seededShuffle(THEMES, Math.imul(localDay(now), 2654435761));

/** Fewer than this many titles left once others have taken theirs, and a themed row isn't worth showing. */
export const MIN_THEME_TITLES = 6;

/**
 * Shares titles out among a page's themed rows: each title shows in one only, the first row (`owner`) to load keeping
 * it. A row left with fewer than `min` drops out (an empty list) and takes nothing, so its titles stay free. A row
 * drawn again (the page rebuilds its sections) gets its own titles back.
 */
export function claimer(min = MIN_THEME_TITLES): <T extends { id: string }>(owner: string, titles: readonly T[]) => T[] {
  const takenBy = new Map<string, string>();
  return (owner, titles) => {
    const free = titles.filter((title) => (takenBy.get(title.id) ?? owner) === owner);
    if (free.length < min) return [];
    for (const title of free) takenBy.set(title.id, owner);
    return free;
  };
}

export const PICK_LABELS: Record<PickId, MessageKey> = {
  'emmy-dramas': 'homerows.pick.emmy-dramas',
  'best-picture': 'homerows.pick.best-picture',
  'palme-dor': 'homerows.pick.palme-dor',
  'top-rated-shows': 'homerows.pick.top-rated-shows',
  'limited-series': 'homerows.pick.limited-series',
  'true-story': 'homerows.pick.true-story',
  'k-dramas': 'homerows.pick.k-dramas',
  nineties: 'homerows.pick.nineties',
  hbo: 'homerows.pick.hbo',
  a24: 'homerows.pick.a24',
  'end-times': 'homerows.pick.end-times',
  'trust-nobody': 'homerows.pick.trust-nobody',
  'root-for-villains': 'homerows.pick.root-for-villains',
  'laugh-out-loud': 'homerows.pick.laugh-out-loud',
  'perfect-heist': 'homerows.pick.perfect-heist',
  'time-twisters': 'homerows.pick.time-twisters',
  'killer-hunt': 'homerows.pick.killer-hunt',
  'survive-this': 'homerows.pick.survive-this',
  'growing-up': 'homerows.pick.growing-up',
  'served-cold': 'homerows.pick.served-cold',
  'machines-wake': 'homerows.pick.machines-wake',
  'edge-of-seat': 'homerows.pick.edge-of-seat',
  'action-adventure': 'homerows.pick.action-adventure',
  'crime-mystery': 'homerows.pick.crime-mystery',
  'scifi-fantasy': 'homerows.pick.scifi-fantasy',
  'family-night': 'homerows.pick.family-night',
};

/** "Mix up my Home": the picks it slides in between the rows, in this order (pressed again, it adds only what's new). */
export const MIX_PICKS: readonly PickId[] = ['emmy-dramas', 'true-story', 'limited-series', 'best-picture', 'edge-of-seat', 'laugh-out-loud', 'end-times'];

/** The pick "Mix up my Home" adds as a spotlight row (wide stills with logos), so Home's rhythm changes once. */
export const MIX_SPOTLIGHT: PickId = 'edge-of-seat';

// ── Award pills ──────────────────────────────────────────────────────────

/** The award each award pick's pill names ("Emmy"). */
export const PILL_LABELS: Partial<Record<Award, MessageKey>> = {
  emmys: 'homerows.pill.emmys',
  oscars: 'homerows.pill.oscars',
  cannes: 'homerows.pill.cannes',
};

export interface AwardWin {
  year: number;
  wins: number;
}

/**
 * The pill on an award row's card: how many times it won when more than
 * once ("Emmy ×4"), else the year ("Oscar 1995"), else
 * just the award. The award's name is already in the person's language.
 */
export function pillText(award: string, win: AwardWin): string {
  if (win.wins > 1) return `${award} ×${win.wins}`;
  return win.year > 0 ? `${award} ${win.year}` : award;
}

// ── Build your own ───────────────────────────────────────────────────────

export const DECADES = [1960, 1970, 1980, 1990, 2000, 2010, 2020] as const;
export const MIN_RATINGS = [6, 7, 8] as const;

export interface CustomRow {
  media: 'movie' | 'tv';
  genre?: GenreKey | undefined;
  decade?: (typeof DECADES)[number] | undefined;
  minRating?: (typeof MIN_RATINGS)[number] | undefined;
  /** 'rated': best rated first; otherwise most popular first. */
  sort?: 'rated' | undefined;
}

/** The genres TMDB has for movies or for shows (shows have no Horror, say). */
export const genresFor = (media: CustomRow['media']): GenreKey[] => GENRES.filter((g) => (media === 'movie' ? g.movie : g.tv) !== null).map((g) => g.key);

/** What a row the person built asks TMDB for. */
export function customQuery(row: CustomRow): TmdbSourceRequest {
  const filters: Record<string, string | number> = {};
  const genre = row.genre ? GENRES.find((g) => g.key === row.genre) : undefined;
  const id = genre ? (row.media === 'movie' ? genre.movie : genre.tv) : null;
  if (id !== null) filters.withGenres = `${id}`;
  if (row.decade) {
    filters.releaseDateGte = `${row.decade}-01-01`;
    filters.releaseDateLte = `${row.decade + 9}-12-31`;
  }
  if (row.minRating) filters.voteAverageGte = row.minRating;
  // A few votes keep one-review titles out; best rated needs more for its order to mean anything.
  filters.voteCountGte = row.sort === 'rated' ? (row.media === 'movie' ? 1000 : 300) : 50;
  return { kind: 'discover', media: row.media, sort: row.sort === 'rated' ? 'vote_average.desc' : 'popularity.desc', filters };
}
