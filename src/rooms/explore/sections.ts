/**
 * Discover's sections below the banner. Each builds its element when it
 * scrolls near (index.ts), so opening the page doesn't send every request
 * at once; rows show skeletons while loading and hide themselves when empty.
 * Every title list goes through the profile's content limit where it's
 * loaded (catalog/tmdb.ts, or `allowedTitles` here) and leaves out titles
 * marked Not interested.
 */
import type { RoomContext } from '../../app/router';
import { AWARD_TILES, countryOfDay, GENRE_LABELS, genreOf, GENRES, LANGUAGES, LETTERBOXD_TOP, serviceGenre, yearsAgo, type GenreKey } from '../../catalog/explore';
import { letterboxdListPage, type LetterboxdListRef } from '../../catalog/letterboxd';
import { allowedTitles, limited } from '../../catalog/parental';
import { regionName, streamingRegion } from '../../catalog/streaming';
import { seasonalList, seasonalQuery, whatsNewQuery, type DiscoverQuery, type WhatsNewId } from '../../catalog/whats-new';
import { favouriteActor, genrePairOfDay, interleave, recommendable } from '../../catalog/taste';
import { awardPage, castFor, genreArt, servicePage, streamingServices, tmdbList, tmdbSourcePage, type Award, type StreamingService } from '../../catalog/tmdb';
import { PICK_LABELS, pickPlan, themesOfDay, type ThemeId } from '../home/picks';
import type { Title } from '../../catalog/titles';
import { asyncRail, rail, spotlightCard } from '../../components/cards';
import { icon } from '../../components/icons';
import { language, locale, t, tn, type MessageKey } from '../../i18n';
import { h } from '../../lib/dom';
import { customCollections, loadCollections } from '../../library/collections';
import { lastWatchedAt, tasteWatched } from '../../library/watch';
import { collectionsRail } from '../collections/overview';
import { openSurprise } from '../discover/surprise';
import { createServicePage } from '../streaming/service';
import type { DiscoverSpec } from './filters';
import { createGridPage, type GridSource, type Kind, type PageLoader } from './grid';
import { createQueuePage } from './queue';
import { browseTile } from './tiles';
import { visible } from './state';
import { titleCard } from '../title-card';

export interface SectionDeps {
  ctx: RoomContext;
  play(title: Title): void;
  openDetail(title: Title): void;
  /** A poster card's menu, with "Not interested". */
  menu(card: HTMLElement, title: Title): HTMLElement;
  /** Discover's genres the person watches most, most first. */
  favourites: GenreKey[];
  /** The picked streaming services (with names and logos) and their country. */
  services(): Promise<{ services: StreamingService[]; region: string }>;
  /** The Discovery Queue's titles. */
  queue(): Promise<Title[]>;
  /** Titles like the person's thumbs-up and recent watching, not yet seen or saved ("We think you'll love this"). */
  forYou(): Promise<Title[]>;
  /** Shares titles out among the themed rows, so each shows in one only (picks.ts `claimer`). */
  claim<T extends { id: string }>(owner: string, titles: readonly T[]): T[];
  now: number;
}

const languageNames = new Intl.DisplayNames([locale()], { type: 'language' });
const languageName = (code: string) => languageNames.of(code) ?? code;

/** A query on TMDB's discover, for movies or shows; its grid can be filtered further (filters.ts). */
const discoverSpec = (filters: DiscoverSpec['filters'], sort: DiscoverSpec['sort'] = () => 'popularity.desc'): DiscoverSpec => ({ filters, sort });

/** Pages of TMDB's discover, for movies or shows. */
const discoverPage =
  (spec: DiscoverSpec): PageLoader =>
  (kind, page) =>
    tmdbSourcePage({ kind: 'discover', media: kind === 'movie' ? 'movie' : 'tv', sort: spec.sort(kind), filters: spec.filters(kind) }, page);

/** A discover query's pages and the query itself, for a filterable grid. */
const discoverGrid = (spec: DiscoverSpec) => ({ load: discoverPage(spec), discover: spec });

/** A row of posters with "View all" opening `grid` (when given). */
function row(deps: SectionDeps, options: { title: string; sub?: string | undefined; tag?: string; load: () => Promise<Title[]>; grid?: GridSource | undefined }): HTMLElement {
  const { grid } = options;
  const rail = asyncRail({
    title: options.title,
    source: options.tag ?? options.sub,
    onSeeAll: grid ? () => deps.ctx.open(createGridPage(grid, deps.ctx)) : undefined,
    go: deps.ctx.go,
    load: async () => visible(await options.load()).map((title) => titleCard(title, () => deps.openDetail(title), {}, (card) => deps.menu(card, title))),
  });
  // A source's name (Letterboxd) reads as a tag; a subtitle as a quiet line.
  rail.querySelector('.rail-source')?.classList.add(options.tag ? 'explore-tag' : 'explore-sub');
  return rail;
}

/** A row of tiles under a heading (genres, languages, awards). */
/** A row of tiles, with the scroll arrows every rail has (they run off the edge on most windows). */
function tileRow(title: string, tiles: HTMLElement[]): HTMLElement {
  return rail({ title, cards: tiles, variant: 'genres' });
}

const both: readonly Kind[] = ['movie', 'series'];

export function genreGrid(key: GenreKey): GridSource {
  const genre = genreOf(key);
  const name = t(GENRE_LABELS[key]);
  return {
    title: name,
    eyebrow: t('explore.genres.title'),
    intro: t('explore.genre.intro', { genre: name }),
    kinds: genre.tv === null ? ['movie'] : both,
    ...discoverGrid(discoverSpec((kind) => ({ withGenres: String(kind === 'movie' ? genre.movie : genre.tv), voteCountGte: 20 }))),
  };
}

function awardGrid(award: (typeof AWARD_TILES)[number]): GridSource {
  const name = `${t(award.name)} · ${t(award.category)}`;
  return { title: name, eyebrow: t('explore.awards.title'), intro: t('explore.award.intro', { award: name }), kinds: [award.key === 'emmys' ? 'series' : 'movie'], load: (_kind, page) => awardPage(award.key, page) };
}

const genres = (deps: SectionDeps): HTMLElement => {
  const tiles = GENRES.map((genre) => browseTile({ name: t(GENRE_LABELS[genre.key]), hue: genre.hue, onOpen: () => deps.ctx.open(createGridPage(genreGrid(genre.key), deps.ctx)) }));
  // The collage fills in once TMDB answers; until then (or without art) the tiles are tinted.
  // Under a content limit they stay tinted: the art is of popular films, which the limit hasn't checked.
  if (!limited()) {
    void genreArt(GENRES.map((g) => g.movie))
      .then((art) => GENRES.forEach((genre, i) => tiles[i]!.setArt(art?.get(genre.movie) ?? [])))
      .catch((err: unknown) => console.warn('Could not load genre artwork', err));
  }
  return tileRow(
    t('explore.genres.title'),
    tiles.map((tile) => tile.element),
  );
};

const languages = (deps: SectionDeps): HTMLElement =>
  tileRow(
    t('explore.languages.title'),
    LANGUAGES.map((lang) => {
      const name = languageName(lang.code);
      const grid: GridSource = {
        title: name,
        eyebrow: t('explore.languages.title'),
        intro: t('explore.language.intro', { language: name }),
        kinds: both,
        ...discoverGrid(discoverSpec(() => ({ withOriginalLanguage: lang.code, voteCountGte: 20 }))),
      };
      // The language's own name sits faintly behind, unless it's the same word.
      return browseTile({ name, native: lang.native.toLowerCase() === name.toLowerCase() ? undefined : lang.native, hue: lang.hue, variant: 'language', onOpen: () => deps.ctx.open(createGridPage(grid, deps.ctx)) }).element;
    }),
  );

const awards = (deps: SectionDeps): HTMLElement =>
  tileRow(
    t('explore.awards.title'),
    AWARD_TILES.map((award) => browseTile({ name: t(award.name), sub: t(award.category), hue: award.hue, variant: 'award', onOpen: () => deps.ctx.open(createGridPage(awardGrid(award), deps.ctx)) }).element),
  );

const awardRow = (deps: SectionDeps, award: Award = 'oscars'): HTMLElement => {
  const tile = AWARD_TILES.find((a) => a.key === award)!;
  return row(deps, { title: t('explore.award-winning.title'), sub: t('explore.award-winning.sub'), load: async () => (await awardPage(award, 1))?.titles ?? [], grid: awardGrid(tile) });
};

/** Highest rated, with enough votes that the average means something (fewer for shows, which get fewer). */
const topRatedFilters = (kind: Kind, extra: Record<string, string | number> = {}) => ({ voteCountGte: kind === 'movie' ? 2500 : 500, ...extra });

const topRated = (deps: SectionDeps): HTMLElement => {
  const grid = discoverGrid(discoverSpec(topRatedFilters, () => 'vote_average.desc'));
  return row(deps, { title: t('explore.top-rated.title'), sub: t('explore.top-rated.sub'), load: async () => (await grid.load('movie', 1))?.titles ?? [], grid: { title: t('explore.top-rated.title'), kinds: both, ...grid } });
};

const topGenre = (deps: SectionDeps): HTMLElement | null => {
  const key = deps.favourites[0];
  if (!key) return null;
  const genre = genreOf(key);
  const title = t('explore.top-genre.title', { genre: t(GENRE_LABELS[key]) });
  const grid = discoverGrid(discoverSpec((kind) => topRatedFilters(kind, { withGenres: String(kind === 'movie' ? genre.movie : genre.tv), voteCountGte: kind === 'movie' ? 800 : 200 }), () => 'vote_average.desc'));
  return row(deps, { title, sub: t('explore.top-genre.sub'), load: async () => (await grid.load('movie', 1))?.titles ?? [], grid: { title, kinds: genre.tv === null ? ['movie'] : both, ...grid } });
};

const country = (deps: SectionDeps): HTMLElement => {
  const code = countryOfDay(language(), deps.now);
  const title = t('explore.country.title', { country: regionName(code) });
  const grid = discoverGrid(discoverSpec(() => ({ withOriginCountry: code, voteCountGte: 50 })));
  return row(deps, { title, sub: t('explore.country.sub'), load: async () => (await grid.load('movie', 1))?.titles ?? [], grid: { title, eyebrow: t('explore.country.sub'), kinds: both, ...grid } });
};

/** Up to this many services get a row. */
const MAX_SERVICE_ROWS = 3;

const services = async (deps: SectionDeps): Promise<HTMLElement | null> => {
  const { services, region } = await deps.services();
  if (!services.length) return null;
  // The favourite genre the service's pages can filter by, for each kind.
  const genreFor = (kind: Kind) => deps.favourites.map((key) => serviceGenre(key, kind)).find((g) => g !== undefined);
  const genre = genreFor('movie');
  return h(
    'div',
    { class: 'explore-stack' },
    ...services.slice(0, MAX_SERVICE_ROWS).map((service) =>
      asyncRailFor(deps, t('explore.services.title', { service: service.name }), genre ? t('explore.services.sub') : undefined, async () => {
        const pages = await Promise.allSettled([servicePage(service.key, region, 'movie', genre, 1), servicePage(service.key, region, 'series', genreFor('series'), 1)]);
        if (pages.every((p) => p.status === 'rejected')) throw (pages[0] as PromiseRejectedResult).reason;
        return interleave(pages.map((p) => (p.status === 'fulfilled' ? (p.value?.titles ?? []) : [])));
      }, () => deps.ctx.open(createServicePage(service, region, deps.ctx))),
    ),
  );
};

/** A poster row whose "View all" opens another page. */
function asyncRailFor(deps: SectionDeps, title: string, sub: string | undefined, load: () => Promise<Title[]>, seeAll: () => void): HTMLElement {
  const rail = asyncRail({ title, source: sub, onSeeAll: seeAll, go: deps.ctx.go, load: async () => visible(await load()).map((t) => titleCard(t, () => deps.openDetail(t), {}, (card) => deps.menu(card, t))) });
  rail.querySelector('.rail-source')?.classList.add('explore-sub');
  return rail;
}

const genreMix = (deps: SectionDeps): HTMLElement | null => {
  const pair = genrePairOfDay(deps.favourites, deps.now);
  if (!pair) return null;
  const [first, second] = pair.map(genreOf);
  const title = t('explore.mix.title', { first: t(GENRE_LABELS[first!.key]), second: t(GENRE_LABELS[second!.key]) });
  // Comma: titles in both genres.
  const grid = discoverGrid(discoverSpec(() => ({ withGenres: `${first!.movie},${second!.movie}`, voteCountGte: 200 })));
  return row(deps, { title, sub: t('explore.mix.sub'), load: async () => (await grid.load('movie', 1))?.titles ?? [], grid: { title, kinds: ['movie'], ...grid } });
};

/** Watched titles whose casts are looked up (two TMDB requests each). */
const MAX_CAST_LOOKUPS = 8;

const actor = async (deps: SectionDeps): Promise<HTMLElement | null> => {
  const watched = tasteWatched()
    .filter(recommendable)
    .slice(0, MAX_CAST_LOOKUPS);
  const casts = await Promise.all(watched.map((title) => castFor(title).catch(() => null)));
  const favourite = favouriteActor(casts.filter((cast) => cast !== null));
  if (!favourite) return null;
  const load: PageLoader = async (_kind, page) => {
    const result = await tmdbSourcePage({ kind: 'person', id: favourite.id, media: 'movie', sort: 'vote_average.desc', filters: { voteCountGte: 200 } }, page);
    return result && { ...result, titles: result.titles.filter((title) => !lastWatchedAt(title.id)) };
  };
  const sub = t('explore.actor.sub', { name: favourite.name });
  return row(deps, { title: t('explore.actor.title'), sub, load: async () => (await load('movie', 1))?.titles ?? [], grid: { title: favourite.name, eyebrow: t('explore.actor.title'), kinds: ['movie'], load } });
};

const gems = (deps: SectionDeps): HTMLElement => {
  const grid = discoverGrid(discoverSpec((kind) => ({ voteAverageGte: 7.5, voteCountGte: kind === 'movie' ? 80 : 40, voteCountLte: kind === 'movie' ? 600 : 250 }), () => 'vote_average.desc'));
  return row(deps, { title: t('explore.gems.title'), sub: t('explore.gems.sub'), load: async () => (await grid.load('movie', 1))?.titles ?? [], grid: { title: t('explore.gems.title'), kinds: both, ...grid } });
};

const critics = (deps: SectionDeps): HTMLElement => {
  const since = yearsAgo(deps.now, 2);
  const grid = discoverGrid(discoverSpec((kind) => ({ releaseDateGte: since, voteAverageGte: 7.2, voteCountGte: kind === 'movie' ? 300 : 100 }), () => 'vote_average.desc'));
  return row(deps, { title: t('explore.critics.title'), sub: t('explore.critics.sub'), load: async () => (await grid.load('movie', 1))?.titles ?? [], grid: { title: t('explore.critics.title'), kinds: both, ...grid } });
};

/** Today here, not in UTC (a day off in the evening or morning, depending on the zone). */
const localDay = (now: number) => new Date(now - new Date(now).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

/** A row of one TMDB discover query (one kind), its "See all" a filterable grid of it. */
function queryRow(deps: SectionDeps, query: DiscoverQuery, title: string, sub: string): HTMLElement {
  const kind: Kind = query.media === 'movie' ? 'movie' : 'series';
  const grid = discoverGrid(discoverSpec(() => query.filters, () => query.sort));
  return row(deps, { title, sub, load: async () => (await grid.load(kind, 1))?.titles ?? [], grid: { title, eyebrow: sub, kinds: [kind], ...grid } });
}

const WHATS_NEW_TEXT: Record<WhatsNewId, [MessageKey, MessageKey]> = {
  'in-cinemas': ['pages.new.in-cinemas', 'pages.new.in-cinemas-sub'],
  'new-to-stream': ['pages.new.new-to-stream', 'pages.new.new-to-stream-sub'],
  'airing-week': ['pages.new.airing-week', 'pages.new.airing-week-sub'],
  upcoming: ['pages.new.upcoming', 'pages.new.upcoming-sub'],
};

/** "In cinemas now", "New to stream", "Airing this week" and "Upcoming", in the person's country (Settings → streaming region). */
const whatsNew =
  (id: WhatsNewId) =>
  async (deps: SectionDeps): Promise<HTMLElement> => {
    const region = await streamingRegion().catch(() => 'US');
    const [title, sub] = WHATS_NEW_TEXT[id];
    return queryRow(deps, whatsNewQuery(id, localDay(deps.now), region), t(title), t(sub, { country: regionName(region) }));
  };

/** The time of year's list: Halloween in October, Christmas in December, else films based on a true story. */
const seasonal = (deps: SectionDeps): HTMLElement => {
  const list = seasonalList(new Date(deps.now));
  return queryRow(deps, seasonalQuery(list, 'movie'), t(list.title), t(list.sub));
};

/** A public Letterboxd list as a row; "View all" pages through it. */
export function letterboxdRow(deps: SectionDeps, list: LetterboxdListRef, title: string): HTMLElement {
  const page = (n: number) => letterboxdListPage(list, n, allowedTitles);
  const load: PageLoader = (_kind, n) => page(n);
  return row(deps, { title, tag: t('explore.letterboxd-tag'), load: async () => (await page(1)).titles, grid: { title, eyebrow: t('explore.letterboxd-tag'), kinds: ['movie'], load } });
}

const surprise = (deps: SectionDeps): HTMLElement => {
  const pick = (kind: 'movie' | 'series', label: string) => {
    const button = h('button', { class: 'button glass' }, icon('shuffle'), label);
    button.addEventListener('click', () => openSurprise(kind, { play: deps.play, openDetail: deps.openDetail }));
    return button;
  };
  return h(
    'section',
    { class: 'explore-strip', 'aria-label': t('explore.surprise.label') },
    h('div', { class: 'explore-strip-text' }, h('h2', { class: 'rail-heading' }, t('explore.surprise.title')), h('p', { class: 'muted' }, t('explore.surprise.body'))),
    h('div', { class: 'explore-strip-actions' }, pick('movie', t('explore.surprise.movie')), pick('series', t('explore.surprise.series'))),
  );
};

/** One of the queue's fanned posters. One that doesn't load stays as a plain card in the fan, not a broken-image icon. */
function queuePoster(src: string): HTMLElement {
  const img = h('img', { class: 'explore-queue-poster', src, alt: '', loading: 'lazy', decoding: 'async' });
  img.addEventListener('error', () => img.replaceWith(h('span', { class: 'explore-queue-poster' })), { once: true });
  return img;
}

const queue = async (deps: SectionDeps): Promise<HTMLElement> => {
  const titles = await deps.queue();
  const open = h('button', { class: 'button primary explore-queue-open', disabled: !titles.length }, t('explore.queue.open'), icon('chevronRight'));
  open.addEventListener('click', () => deps.ctx.open(createQueuePage(titles, deps.ctx)));
  const art = titles.slice(0, 3).flatMap((title) => (title.poster ? [queuePoster(title.poster)] : []));
  return h(
    'section',
    { class: 'explore-strip explore-queue-strip', 'aria-label': t('explore.queue.title') },
    art.length ? h('div', { class: 'explore-queue-posters', 'aria-hidden': 'true' }, ...art) : '',
    h(
      'div',
      { class: 'explore-strip-text' },
      h('h2', { class: 'rail-heading' }, t('explore.queue.title')),
      h('p', { class: 'muted' }, titles.length ? `${tn('explore.queue.ready', titles.length)} · ${t('explore.queue.body')}` : t('explore.queue.empty')),
    ),
    h('div', { class: 'explore-strip-actions' }, open),
  );
};

const collections = async (deps: SectionDeps): Promise<HTMLElement> => {
  await loadCollections();
  return collectionsRail({ title: t('explore.collections.title'), collections: customCollections(), style: 'poster', ctx: deps.ctx });
};

const forYou = (deps: SectionDeps): HTMLElement =>
  row(deps, { title: t('explore.for-you.title'), load: () => deps.forYou() });

/** Themed rows a section holds: Discover's sixteen themes, in the day's order, in four runs between other sections. */
export const THEMES_PER_SECTION = 4;

type ThemeFetch = { theme: ThemeId; kinds: Kind[]; grid: ReturnType<typeof discoverGrid>; result: PromiseSettledResult<Title[]> };

/** A theme's queries (films and shows), for its row and its "See all" grid (a tab for each); null for a pick that isn't one. */
function themeQuery(theme: ThemeId): { kinds: Kind[]; grid: ReturnType<typeof discoverGrid> } | null {
  const plan = pickPlan(theme);
  const queries = 'queries' in plan ? plan.queries : 'query' in plan ? [plan.query] : [];
  const byKind = new Map(queries.map((query) => [query.media === 'movie' ? ('movie' as Kind) : ('series' as Kind), query]));
  if (!byKind.size) return null;
  return {
    kinds: [...byKind.keys()],
    grid: discoverGrid(discoverSpec((kind) => byKind.get(kind)?.filters ?? {}, (kind) => byKind.get(kind)?.sort ?? 'popularity.desc')),
  };
}

/** Titles a themed row holds at most (its two lists woven together); "See all" has the rest. */
const THEME_ROW_SIZE = 20;

/**
 * A theme's first page of each kind, woven together, so its row mixes films and shows. One kind failing leaves the
 * other's titles (as the services rows do); only both failing fails the row.
 */
async function themeTitles(kinds: readonly Kind[], grid: ReturnType<typeof discoverGrid>): Promise<Title[]> {
  const pages = await Promise.allSettled(kinds.map((kind) => grid.load(kind, 1)));
  if (pages.every((page) => page.status === 'rejected')) throw (pages[0] as PromiseRejectedResult).reason;
  return visible(interleave(pages.map((page) => (page.status === 'fulfilled' ? (page.value?.titles ?? []) : [])), undefined, THEME_ROW_SIZE));
}

/**
 * A themed row from its first answer: the titles no row above it took, and "See all" its whole query as a grid.
 * Retry (after a failure) asks again. A spotlight row is wide stills with logos and Play / Details. The row's title
 * stands alone, as a streaming service's do; the line about the theme heads its "See all" page.
 */
function themeRow(deps: SectionDeps, fetched: ThemeFetch, spotlight: boolean): HTMLElement {
  const { theme, kinds, grid } = fetched;
  const title = t(PICK_LABELS[theme]);
  const hint = t(`${PICK_LABELS[theme]}.hint` as MessageKey);
  let first: PromiseSettledResult<Title[]> | null = fetched.result;
  const load = async () => {
    const answer = first;
    first = null;
    if (answer?.status === 'rejected') throw answer.reason;
    return answer ? answer.value : deps.claim(theme, await themeTitles(kinds, grid));
  };
  const page = { title, eyebrow: hint, kinds: [...kinds], ...grid };
  if (!spotlight) return row(deps, { title, load, grid: page });
  return spotlightRail(deps, title, load, () => deps.ctx.open(createGridPage(page, deps.ctx)));
}

/** A row of spotlight cards (wide stills with logos, Play and Details). */
function spotlightRail(deps: SectionDeps, title: string, load: () => Promise<Title[]>, onSeeAll?: () => void): HTMLElement {
  return asyncRail({
    title,
    variant: 'spotlight',
    onSeeAll,
    go: deps.ctx.go,
    load: async () => (await load()).map((found) => deps.menu(spotlightCard(found, () => deps.openDetail(found), () => deps.play(found)), found)),
  });
}

/**
 * A run of themed rows. Their first pages are fetched together and shared out in the order the rows show (so
 * which row keeps a title doesn't depend on which answered first); rows left too thin drop out, and the second
 * row still standing is drawn as the spotlight, so a dropped row never takes the wide one with it.
 */
const themes =
  (part: number) =>
  async (deps: SectionDeps): Promise<HTMLElement | null> => {
    const mine = themesOfDay(deps.now).slice(part * THEMES_PER_SECTION, (part + 1) * THEMES_PER_SECTION);
    const queries = mine.flatMap((theme) => {
      const query = themeQuery(theme);
      return query ? [{ theme, ...query }] : [];
    });
    const answers = await Promise.allSettled(queries.map(({ kinds, grid }) => themeTitles(kinds, grid)));
    const fetched: ThemeFetch[] = queries.map((query, i) => {
      const answer = answers[i]!;
      // A failed row stays (its box says why, once for all of them); a loaded one keeps what's still free.
      return { ...query, result: answer.status === 'rejected' ? answer : { status: 'fulfilled', value: deps.claim(query.theme, answer.value) } };
    });
    const kept = fetched.filter((f) => f.result.status === 'rejected' || f.result.value.length > 0);
    const spotlightAt = kept.filter((f) => f.result.status === 'fulfilled')[1];
    const rows = kept.map((f) => themeRow(deps, f, f === spotlightAt));
    return rows.length ? h('div', { class: 'explore-stack' }, ...rows) : null;
  };

/**
 * "Everyone's talking about this": what's trending today, films and shows (the banner leads with this week's), as
 * wide stills with their logos and Play / Details. Titles the person has started, and ones without wide art, are
 * left to other rows; the themed rows don't repeat what it shows.
 */
const talkedAbout = (deps: SectionDeps): HTMLElement =>
  spotlightRail(deps, t('explore.talked-about.title'), async () => {
    const [films, shows] = await Promise.all([tmdbList('movies-today'), tmdbList('series-today')]);
    const fresh = interleave([films ?? [], shows ?? []]).filter((title) => title.background && !lastWatchedAt(title.id));
    return deps.claim('talked-about', visible(fresh));
  });

/** Most-known services first; the person's own picks lead. */
const MAX_PLATFORMS = 12;

/** "Browse by platform": the streaming services in the person's country, their logos from TMDB, each opening its page. */
const platforms = async (deps: SectionDeps): Promise<HTMLElement | null> => {
  const { services: picked, region } = await deps.services();
  // The services offered in the person's country (a US-only one would open an empty page elsewhere).
  const all = await streamingServices(region).catch(() => null);
  const shown = [...picked, ...(all ?? []).filter((s) => !picked.some((p) => p.key === s.key))].slice(0, MAX_PLATFORMS);
  if (shown.length < 2) return null;
  return tileRow(
    t('explore.platforms.title'),
    shown.map((service) => {
      const tile = h(
        'button',
        { class: 'platform-tile', 'data-focus-id': `platform:${service.key}`, 'aria-label': service.name },
        h('span', { class: 'platform-logo', 'aria-hidden': 'true' }, service.logo ? platformLogo(service.logo, service.name) : initialOf(service.name)),
        h('span', { class: 'platform-name', 'aria-hidden': 'true' }, service.name),
      );
      tile.addEventListener('click', () => deps.ctx.open(createServicePage(service, region, deps.ctx)));
      return tile;
    }),
  );
};

/** A service's name's first letter or digit, standing in for its logo. */
const initialOf = (name: string) => name.match(/[\p{L}\p{N}]/u)?.[0] ?? '';

/** A service's logo; one that doesn't load leaves its initial rather than a broken image or an empty plate. */
function platformLogo(src: string, name: string): HTMLElement {
  const img = h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.replaceWith(initialOf(name)), { once: true });
  return img;
}

/** Discover's sections by id (the banner is index.ts's), each needing TMDB or not. */
export const SECTION_BUILDERS: Record<string, { tmdb: boolean; label: () => string; build(deps: SectionDeps): HTMLElement | null | Promise<HTMLElement | null> }> = {
  'for-you': { tmdb: true, label: () => t('explore.for-you.title'), build: forYou },
  'themes-1': { tmdb: true, label: () => t('explore.themes.label', { n: '1' }), build: themes(0) },
  'themes-2': { tmdb: true, label: () => t('explore.themes.label', { n: '2' }), build: themes(1) },
  'themes-3': { tmdb: true, label: () => t('explore.themes.label', { n: '3' }), build: themes(2) },
  'themes-4': { tmdb: true, label: () => t('explore.themes.label', { n: '4' }), build: themes(3) },
  'talked-about': { tmdb: true, label: () => t('explore.talked-about.title'), build: talkedAbout },
  platforms: { tmdb: true, label: () => t('explore.platforms.title'), build: platforms },
  surprise: { tmdb: false, label: () => t('explore.surprise.label'), build: surprise },
  queue: { tmdb: true, label: () => t('explore.queue.title'), build: queue },
  genres: { tmdb: true, label: () => t('explore.genres.title'), build: genres },
  'top-rated': { tmdb: true, label: () => t('explore.top-rated.title'), build: topRated },
  languages: { tmdb: true, label: () => t('explore.languages.title'), build: languages },
  'award-winning': { tmdb: true, label: () => t('explore.award-winning.title'), build: (deps) => awardRow(deps) },
  awards: { tmdb: true, label: () => t('explore.awards.title'), build: awards },
  'top-genre': { tmdb: true, label: () => t('explore.top-genre.label'), build: topGenre },
  country: { tmdb: true, label: () => t('explore.country.label'), build: country },
  services: { tmdb: true, label: () => t('explore.services.label'), build: services },
  'genre-mix': { tmdb: true, label: () => t('explore.mix.label'), build: genreMix },
  actor: { tmdb: true, label: () => t('explore.actor.title'), build: actor },
  gems: { tmdb: true, label: () => t('explore.gems.title'), build: gems },
  critics: { tmdb: true, label: () => t('explore.critics.title'), build: critics },
  'in-cinemas': { tmdb: true, label: () => t('pages.new.in-cinemas'), build: whatsNew('in-cinemas') },
  'new-to-stream': { tmdb: true, label: () => t('pages.new.new-to-stream'), build: whatsNew('new-to-stream') },
  'airing-week': { tmdb: true, label: () => t('pages.new.airing-week'), build: whatsNew('airing-week') },
  upcoming: { tmdb: true, label: () => t('pages.new.upcoming'), build: whatsNew('upcoming') },
  seasonal: { tmdb: true, label: () => t('pages.seasonal.label'), build: seasonal },
  collections: { tmdb: false, label: () => t('explore.collections.title'), build: collections },
  'letterboxd-top': { tmdb: false, label: () => t('explore.letterboxd-top.title'), build: (deps) => letterboxdRow(deps, LETTERBOXD_TOP, t('explore.letterboxd-top.title')) },
};
