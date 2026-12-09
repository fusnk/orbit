/**
 * The Showcase title page's hero (Settings → Appearance → Title page): the
 * art across the whole window behind the title bar, the logo, a meta row
 * (ratings, year, runtime, when it would end, age rating), the synopsis, one
 * context-aware Play button, then Trailer and round buttons. The data and
 * actions are the Classic hero's (index.ts passes them in).
 */
import { mediaBadge } from '../../components/media-badge';
import { QUALITY_KEYS } from '../../lib/badge-pack';
import { networkLogo } from '../../components/title-logo';
import type { TitleExtras } from '../../catalog/extras';
import { runtimeMinutes } from '../../catalog/runtime';
import { displayYear, episodic, runtimeLabel, type Episode, type Title } from '../../catalog/titles';
import { ageRatingSlot } from '../../components/age-rating';
import { whereToWatchSlot } from '../../components/where-to-watch';
import { icon } from '../../components/icons';
import { ratingBadge } from '../../components/rating-badge';
import { formatList, t } from '../../i18n';
import { formatClock } from '../../lib/clock';
import { h } from '../../lib/dom';
import { inLibrary } from '../../library/library';
import { episodeState, isWatched, minutesLeft, movieProgress, resumingVideoId, watchRecord } from '../../library/watch';
import type { QualityBadge } from '../../lib/quality-badges';
import { startsOver } from '../../library/resume-mode';
import { FINALE_LABEL, finales } from './finales';
import { nextEpisode, nothingAired, primaryLabel, waitingLabel, playIcon } from './title-actions';
import { taglineLine } from './tagline';

/** How often "Ends at" catches up with the clock. */
const ENDS_TICK_MS = 30_000;

// "2h 22min" as well as "142 min" (parseInt read the former as 2).
const minutes = runtimeMinutes;

/**
 * How far into an episode Play resumes, 0 to 1: one part way, or one watched and being watched
 * again (Continue Watching resumes that one too). Null when Play starts it from the beginning.
 */
export function resumeProgress(title: Title, ref: { season: number; episode: Episode }): number | null {
  const state = episodeState(title, ref.season, ref.episode);
  if (state.kind === 'in-progress') return state.progress;
  if (state.kind !== 'watched' || ref.episode.id !== resumingVideoId(title.id)) return null;
  const row = watchRecord(title.id)?.rows.find((r) => r.videoId === ref.episode.id);
  return row && row.duration > 0 ? row.position / row.duration : null;
}

/**
 * The Play button's words: what it does, and a quieter line under it when there's more to say. With Resume set to
 * "Start over" the player starts from the beginning: no "N min left" of where it stopped (Play says "Play" then).
 */
export function primaryAction(title: Title): { label: string; sub?: string | undefined } {
  const left = (id: string, progress: number) => {
    if (startsOver()) return undefined;
    const n = leftOf(title, id, progress);
    return n ? t('titles.detail.min-left', { minutes: Math.max(1, n) }) : undefined;
  };
  if (!episodic(title)) {
    const progress = movieProgress(title);
    return progress > 0 ? { label: primaryLabel(title), sub: left(title.id, progress) } : { label: t('titles.actions.play') };
  }
  // A show known only from a catalog or Continue Watching (no episode list, as Tonight's are after a restart):
  // what Continue Watching keeps of it says where it continues, as Play's label does (title-actions `previewLabel`).
  if (!title.seasons) {
    const resuming = resumingVideoId(title.id);
    const n = resuming === undefined || startsOver() ? undefined : minutesLeft(resuming);
    return { label: primaryLabel(title), sub: n ? t('titles.detail.min-left', { minutes: Math.max(1, n) }) : undefined };
  }
  const ref = nextEpisode(title);
  if (!ref) return { label: nothingAired(title) ? waitingLabel(title) : t('titles.actions.play') };
  const code = { season: ref.season, episode: ref.episode.number };
  const state = episodeState(title, ref.season, ref.episode);
  // The episode Play starts says if it's a finale, as its row does ("Up next · Season finale").
  const kind = finales(title).get(`${ref.season}:${ref.episode.number}`);
  const withFinale = (line: string | undefined) => (kind ? [line, t(FINALE_LABEL[kind])].filter(Boolean).join(' · ') : line);
  const resuming = resumeProgress(title, ref);
  if (resuming !== null) return { label: primaryLabel(title), sub: withFinale(left(ref.episode.id, resuming)) };
  const started = state.kind === 'up-next' || (title.seasons ?? []).some((s) => s.episodes.some((e) => episodeState(title, s.number, e).kind === 'watched'));
  return started ? { label: t('titles.actions.play-episode', code), sub: withFinale(t('titles.detail.up-next')) } : { label: t('showcase.start-episode', code) };
}

/**
 * Minutes of watching Play would start: what's left of the movie, or of the episode up next (a show's runtime is its
 * episodes'). The whole of it with Resume set to "Start over" (Tonight's time filter and "Ends at" go by this).
 * None while Play waits for an episode to come out (caught up, or nothing aired yet).
 */
export function minutesToWatch(title: Title): number {
  if (nothingAired(title)) return 0;
  if (startsOver()) return minutes(title.runtime);
  if (!episodic(title)) {
    const progress = movieProgress(title);
    return progress > 0 ? leftOf(title, title.id, progress) : minutes(title.runtime);
  }
  // No episode list (see `primaryAction`): what's left of the episode Continue Watching resumes.
  if (!title.seasons) {
    const resuming = resumingVideoId(title.id);
    return (resuming === undefined ? undefined : minutesLeft(resuming)) ?? minutes(title.runtime);
  }
  const ref = nextEpisode(title);
  const resuming = ref ? resumeProgress(title, ref) : null;
  return ref && resuming !== null ? leftOf(title, ref.episode.id, resuming) : minutes(title.runtime);
}

/**
 * Minutes left of the movie or episode `id`, part-way (`progress`): of the file it stopped in, as
 * Continue Watching says it, else the title's runtime scaled (an episode's file often runs longer
 * than the show's listed runtime). 0 when neither is known.
 */
function leftOf(title: Title, id: string, progress: number): number {
  return minutesLeft(id) ?? Math.round((1 - progress) * minutes(title.runtime));
}

/**
 * Minutes left of `refs` (a season, an arc): its aired episodes not watched yet, less what's played of one
 * in progress. From the show's runtime, which is its episodes' typical length; 0 when that isn't known.
 */
export function minutesLeftOf(title: Title, refs: readonly { season: number; episode: Episode }[]): number {
  const total = minutes(title.runtime);
  if (!total) return 0;
  let left = 0;
  for (const ref of refs) {
    const state = episodeState(title, ref.season, ref.episode);
    if (state.kind === 'watched' || state.kind === 'unaired') continue;
    // One in progress counts what's left of its own file, as Continue Watching and Play say it (`leftOf`):
    // episode files often run longer than the listed runtime, and the row said "23 min left" beside "29m left".
    left += state.kind === 'in-progress' ? leftOf(title, ref.episode.id, state.progress) : total;
  }
  return Math.round(left);
}

/**
 * How far into a show the profile is, once started: its aired episodes (not specials) watched, how many
 * are left, and the minutes those take (0 when the runtime isn't known). Null when what's left is all in
 * one season, as the Episodes heading says that already.
 */
export function showLeft(title: Title): { share: number; episodes: number; minutes: number } | null {
  const aired = (title.seasons ?? []).filter((s) => s.number > 0).flatMap((s) => s.episodes.map((episode) => ({ season: s.number, episode }))).filter((ref) => episodeState(title, ref.season, ref.episode).kind !== 'unaired');
  const unwatched = aired.filter((ref) => episodeState(title, ref.season, ref.episode).kind !== 'watched');
  const watched = aired.length - unwatched.length;
  if (!watched || new Set(unwatched.map((ref) => ref.season)).size < 2) return null;
  return { share: watched / aired.length, episodes: unwatched.length, minutes: minutesLeftOf(title, aired) };
}

/** "1 h 44 min", "2 h" or "52 min". */
export function durationLabel(total: number): string {
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (!hours) return t('titles.detail.runtime-minutes', { minutes: rest });
  return rest ? t('titles.detail.hours-minutes', { hours, minutes: rest }) : t('titles.detail.hours', { hours });
}

/** "Ends at 11:32 PM": now plus `minutes`, in the local time format. */
export function endsAt(now: Date, minutes: number): string {
  const end = new Date(now.getTime() + minutes * 60_000);
  return t('showcase.ends-at', { time: formatClock(end) });
}

/** The "Ends at" line, kept in step with the clock while it's on the page (the Classic hero's too, as `className`). */
export function endsAtLine(minutes: number, className = 'sc-meta-item sc-ends'): HTMLElement {
  const line = h('span', { class: className, title: t('showcase.ends-at-hint') }, endsAt(new Date(), minutes));
  // Held weakly: the timer only stops at its next tick, and holding the line kept a title page that
  // was closed (or redrawn) alive with all its artwork for up to that long. Out of the page it only
  // waits: a title page kept behind another view (a person, the player) shows it again on Back.
  const ref = new WeakRef(line);
  const timer = window.setInterval(() => {
    const el = ref.deref();
    if (!el) return window.clearInterval(timer);
    if (el.isConnected) el.textContent = endsAt(new Date(), minutes);
  }, ENDS_TICK_MS);
  return line;
}

export interface ShowcaseHeroParts {
  title: Title;
  /** The episode list is still loading (a show can't start yet). */
  loading: boolean;
  extras: TitleExtras | null;
  quality: QualityBadge[];
  /** A movie's quality badges are still being looked up: their line keeps its room meanwhile. */
  qualityPending?: boolean;
  /** The trailer behind the art, and its speaker button (hero-trailer.ts). */
  trailerMedia: readonly HTMLElement[];
  trailerButton: HTMLElement;
  /** Your own rating (my-rating.ts), kept across redraws. */
  myRating: HTMLElement;
  /** A started show's progress (index.ts `showProgress`), under the synopsis. */
  progress: HTMLElement | '';
  /** The Download button, made compact. */
  download: HTMLElement | '';
  /** "Play on…" another device (Orbit Connect); hidden while there's none to play on. */
  playOn: HTMLElement;
  /** The art and the title's heading, as the Classic hero makes them. */
  art: HTMLElement | '';
  heading: HTMLElement;
  onPlay(): void;
  onTrailer(): void;
  onLibrary(): void;
  onMore(anchor: HTMLElement): void;
  onGenre(genre: string): void;
}

/** The hero's children, ready for `replaceChildren`. */
export function showcaseHero(p: ShowcaseHeroParts): (Node | string)[] {
  const { title } = p;
  const isSeries = episodic(title);
  const action = primaryAction(title);

  const play = h(
    'button',
    { class: 'button large primary sc-play', 'data-autofocus': true, 'data-focus-id': 'play', disabled: (title.type !== 'movie' && p.loading) || nothingAired(title) },
    playIcon(title),
    h('span', { class: 'sc-play-text' }, h('span', { class: 'sc-play-label' }, action.label), action.sub ? h('span', { class: 'sc-play-sub' }, action.sub) : ''),
  );
  play.addEventListener('click', p.onPlay);

  // Trailers come with the full details, so the pill waits for them.
  const trailer = title.trailers?.length ? h('button', { class: 'button large glass sc-pill', 'data-focus-id': 'trailer' }, icon('play'), t('titles.detail.trailer')) : '';
  if (trailer) trailer.addEventListener('click', p.onTrailer);

  const saved = inLibrary(title.id);
  const libraryLabel = saved ? t('titles.actions.remove-library') : t('titles.actions.add-library');
  const library = h('button', { class: 'button large glass icon-only sc-round', title: libraryLabel, 'aria-label': libraryLabel, 'aria-pressed': String(saved), 'data-focus-id': 'library' }, icon(saved ? 'check' : 'plus'));
  library.addEventListener('click', p.onLibrary);

  const more = h('button', { class: 'button large glass icon-only sc-round', title: t('titles.detail.more-actions'), 'aria-label': t('titles.detail.more-actions'), 'aria-haspopup': 'menu', 'data-focus-id': 'more' }, icon('more'));
  more.addEventListener('click', () => p.onMore(more));

  const credit = isSeries ? title.writer : title.director;
  const description = p.extras?.overview ?? title.description;
  // TMDB's names once known, so they match Details (translated where the interface isn't English).
  const genres = p.extras?.facts?.genres.length ? p.extras.facts.genres : title.genres;
  return [
    h('div', { class: 'sc-hero-media', 'aria-hidden': 'true' }, p.art, ...p.trailerMedia, h('div', { class: 'detail-shade' })),
    h(
      'div',
      { class: 'detail-content' },
      h(
        'div',
        { class: 'detail-main' },
        p.extras?.logos.length
          ? h('span', { class: 'title-logos' }, ...p.extras.logos.map(networkLogo))
          : '',
        p.heading,
        taglineLine(p.extras),
        metaRow(p),
        genres.length
          ? h(
              'div',
              { class: 'genre-chips' },
              ...genres.map((genre) => {
                const chip = h('button', { class: 'genre-chip', dir: 'auto' }, genre);
                chip.addEventListener('click', () => p.onGenre(genre));
                return chip;
              }),
            )
          : '',
        description ? h('p', { class: 'detail-desc sc-desc' }, description) : '',
        p.progress,
        h('div', { class: 'hero-actions sc-actions' }, play, trailer, h('span', { class: 'sc-round-group' }, p.playOn, library, p.download, more)),
        p.myRating,
      ),
      credit?.length || title.cast?.length
        ? h(
            'dl',
            { class: 'detail-credits' },
            title.cast?.length ? h('div', {}, h('dt', {}, t('titles.detail.starring')), h('dd', {}, formatList(title.cast.slice(0, 4)))) : '',
            credit?.length ? h('div', {}, h('dt', {}, isSeries ? t('titles.detail.created-by') : t('titles.detail.director')), h('dd', {}, formatList(credit))) : '',
          )
        : '',
    ),
    p.trailerButton,
  ];
}

/** ★ IMDb · TMDB · Letterboxd · year · runtime · ends at · age rating · quality, each when known. */
function metaRow(p: ShowcaseHeroParts): HTMLElement {
  const { title, extras } = p;
  const items: HTMLElement[] = [];
  if (title.rating) items.push(ratingBadge('imdb', title.rating));
  if (extras?.tmdb) items.push(ratingBadge('tmdb', extras.tmdb.toFixed(1), t('titles.detail.tmdb-average')));
  if (extras?.letterboxd) items.push(ratingBadge('letterboxd', extras.letterboxd.toFixed(1), t('titles.detail.letterboxd-average')));
  if (title.year?.trim()) items.push(h('span', { class: 'sc-meta-item' }, displayYear(title.year.trim())));
  if (title.runtime?.trim()) items.push(h('span', { class: 'sc-meta-item' }, icon('clock'), h('span', { dir: 'auto' }, runtimeLabel(title.runtime.trim()) ?? '')));
  const watchMinutes = minutesToWatch(title);
  if (watchMinutes > 0 && !p.loading) items.push(endsAtLine(watchMinutes));
  const dot = () => h('span', { class: 'meta-dot', 'aria-hidden': 'true' }, '·');
  // Still being looked up: an unseen badge holds the line they'll take (a line of their own, detail.css), so the
  // overview and Play under it don't move down when they come.
  const pending = () => h('span', { class: 'quality-badges quality-pending', 'aria-hidden': 'true' }, mediaBadge(QUALITY_KEYS['4K'], '4K', 'quality-badge'));
  const quality = p.quality.length ? [h('span', { class: 'quality-badges', title: t('titles.detail.quality-hint') }, ...p.quality.map((badge) => mediaBadge(QUALITY_KEYS[badge], badge, 'quality-badge')))] : p.qualityPending ? [pending()] : [];
  const row = h('div', { class: 'hero-meta sc-meta' }, ...items.flatMap((item, i) => (i ? [dot(), item] : [item])), ageRatingSlot(title, { dot: items.length > 0, urgent: true }), whereToWatchSlot(title), ...quality);
  if (isWatched(title)) row.append(h('span', { class: 'watched-pill' }, icon('check'), t('titles.common.watched')));
  return row;
}
