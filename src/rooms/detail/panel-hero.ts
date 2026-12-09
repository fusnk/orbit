/**
 * The Panel title page's top (Settings → Appearance → Title page; the Crimson
 * Look's own): the title set in a sheet over its blurred art. A wide picture
 * (or the trailer) with the logo, a slim progress line, Play and round
 * buttons on it; under it two columns: on the start side the facts, the
 * tagline and what Play starts (the episode up next, with its synopsis), on
 * the end side the cast, genres and who made it. The data and actions are the
 * Showcase hero's (index.ts passes the same parts in).
 */
import { mediaBadge } from '../../components/media-badge';
import { QUALITY_KEYS } from '../../lib/badge-pack';
import { runtimeMinutes } from '../../catalog/runtime';
import { displayYear, episodic, runtimeLabel, type Title } from '../../catalog/titles';
import { ageRatingSlot } from '../../components/age-rating';
import { icon } from '../../components/icons';
import { ratingBadge } from '../../components/rating-badge';
import { networkLogo } from '../../components/title-logo';
import { formatList, joinList, t, tn } from '../../i18n';
import { h } from '../../lib/dom';
import { inLibrary } from '../../library/library';
import { hiddenFor } from '../../library/spoilers';
import { episodeState, isWatched, minutesLeft, movieProgress } from '../../library/watch';
import { startsOver } from '../../library/resume-mode';
import { appearance } from '../../theme/appearance';
import { primaryAction, resumeProgress, type ShowcaseHeroParts } from './showcase-hero';
import { nextEpisode, nothingAired, playIcon } from './title-actions';

/** How many names the Cast line lists before "more". */
const CAST_SHOWN = 3;

export interface PanelHeroParts extends ShowcaseHeroParts {
  /** Scrolls to the full Cast & Crew row ("more" after the names). */
  onCast(): void;
}

/** Part-way through what Play starts: how far, and the minutes left, else null (also when Resume is set to "Start over"). */
export function resumeState(title: Title): { progress: number; left: number } | null {
  if (startsOver()) return null;
  const total = runtimeMinutes(title.runtime);
  if (!episodic(title)) {
    const progress = movieProgress(title);
    return progress > 0 ? { progress, left: minutesLeft(title.id) ?? Math.round((1 - progress) * total) } : null;
  }
  const ref = nextEpisode(title);
  const progress = ref ? resumeProgress(title, ref) : null;
  if (!ref || progress === null) return null;
  return { progress, left: minutesLeft(ref.episode.id) ?? Math.round((1 - progress) * total) };
}

/** The hero's children, ready for `replaceChildren`. */
export function panelHero(p: PanelHeroParts): (Node | string)[] {
  const { title } = p;
  const isSeries = episodic(title);
  const action = primaryAction(title);
  const resume = resumeState(title);

  const play = h(
    'button',
    { class: 'button large primary pn-play', 'data-autofocus': true, 'data-focus-id': 'play', disabled: (title.type !== 'movie' && p.loading) || nothingAired(title) },
    playIcon(title),
    // Part-way, just "Resume": the slim line above says how far.
    h('span', { class: 'pn-play-label' }, resume ? t('titles.actions.resume') : action.label),
  );
  play.addEventListener('click', p.onPlay);

  const saved = inLibrary(title.id);
  const libraryLabel = saved ? t('titles.actions.remove-library') : t('titles.actions.add-library');
  const library = h('button', { class: 'button glass icon-only pn-round', title: libraryLabel, 'aria-label': libraryLabel, 'aria-pressed': String(saved), 'data-focus-id': 'library' }, icon(saved ? 'check' : 'plus'));
  library.addEventListener('click', p.onLibrary);

  const trailer = title.trailers?.length ? h('button', { class: 'button glass icon-only pn-round', title: t('titles.detail.trailer'), 'aria-label': t('titles.detail.trailer'), 'data-focus-id': 'trailer' }, icon('film')) : '';
  if (trailer) trailer.addEventListener('click', p.onTrailer);

  const more = h('button', { class: 'button glass icon-only pn-round', title: t('titles.detail.more-actions'), 'aria-label': t('titles.detail.more-actions'), 'aria-haspopup': 'menu', 'data-focus-id': 'more' }, icon('more'));
  more.addEventListener('click', () => p.onMore(more));

  // The roundness of the buttons comes from the page's corners setting; the sheet keeps Crimson's sharp edges.
  const progress = resume
    ? h(
        'div',
        { class: 'pn-progress' },
        h('span', { class: 'pn-progress-track', 'aria-hidden': 'true' }, h('span', { class: 'pn-progress-fill' })),
        h('span', { class: 'pn-progress-label' }, t('titles.detail.min-left', { minutes: Math.max(1, resume.left) })),
      )
    : '';
  if (progress) progress.style.setProperty('--progress', String(resume!.progress));

  const stage = h(
    'div',
    { class: 'pn-stage' },
    h('div', { class: 'sc-hero-media pn-media', 'aria-hidden': 'true' }, p.art, ...p.trailerMedia, h('div', { class: 'detail-shade' })),
    h(
      'div',
      { class: 'pn-stage-body' },
      p.extras?.logos.length ? h('span', { class: 'title-logos' }, ...p.extras.logos.map(networkLogo)) : '',
      p.heading,
      progress,
      h('div', { class: 'hero-actions pn-actions' }, play, h('span', { class: 'pn-round-group' }, p.playOn, library, p.download, trailer, more)),
    ),
    p.trailerButton,
  );

  return [stage, h('div', { class: 'pn-about' }, aboutStart(p), aboutEnd(p, isSeries))];
}

/** Facts, the tagline, and what Play starts: the episode up next with its synopsis, or the film's. */
function aboutStart(p: PanelHeroParts): HTMLElement {
  const { title, extras } = p;
  const isSeries = episodic(title);
  const facts: (HTMLElement | string)[] = [];
  if (title.year?.trim()) facts.push(h('span', { class: 'pn-fact' }, displayYear(title.year.trim())));
  const seasons = (title.seasons ?? []).filter((s) => s.number > 0).length;
  if (isSeries && seasons) facts.push(h('span', { class: 'pn-fact' }, tn('browse.hero.seasons', seasons)));
  else if (title.runtime?.trim()) facts.push(h('span', { class: 'pn-fact', dir: 'auto' }, runtimeLabel(title.runtime.trim()) ?? ''));
  if (p.quality.length) facts.push(h('span', { class: 'quality-badges', title: t('titles.detail.quality-hint') }, ...p.quality.map((badge) => mediaBadge(QUALITY_KEYS[badge], badge, 'quality-badge'))));
  facts.push(ageRatingSlot(title, { dot: false, urgent: true }));
  if (title.rating) facts.push(ratingBadge('imdb', title.rating));
  if (extras?.tmdb) facts.push(ratingBadge('tmdb', extras.tmdb.toFixed(1), t('titles.detail.tmdb-average')));
  if (isWatched(title)) facts.push(h('span', { class: 'watched-pill' }, icon('check'), t('titles.common.watched')));

  const tagline = appearance().taglines && extras?.tagline?.trim() ? h('p', { class: 'pn-tagline', dir: 'auto' }, extras.tagline.trim()) : '';

  // A show: the episode Play starts, named, with its own synopsis (when spoilers allow it, see index.ts).
  const ref = isSeries && !p.loading ? nextEpisode(title) : undefined;
  const description = extras?.overview ?? title.description;
  // The spoiler settings (library/spoilers.ts) decide, as on the episode's own row.
  const hide = ref ? hiddenFor(episodeState(title, ref.season, ref.episode).kind) : undefined;
  const episodeText = ref && !hide!.description ? ref.episode.overview : undefined;
  const story = ref
    ? h(
        'div',
        { class: 'pn-story' },
        h(
          'h2',
          { class: 'pn-episode' },
          h('span', { class: 'pn-episode-code' }, t('titles.common.episode-code', { season: ref.season, episode: ref.episode.number })),
          ref.episode.title && !hide!.title ? h('span', { class: 'pn-episode-name', dir: 'auto' }, ref.episode.title) : '',
        ),
        episodeText || description ? h('p', { class: 'pn-desc', dir: 'auto' }, episodeText || description || '') : '',
      )
    : description
      ? h('div', { class: 'pn-story' }, h('p', { class: 'pn-desc', dir: 'auto' }, description))
      : '';

  return h('div', { class: 'pn-about-start' }, h('div', { class: 'hero-meta pn-facts' }, ...facts), tagline, story, p.progress, p.myRating);
}

/** Cast (a few, then "more"), Genres (each opens its catalog), and who made it. */
function aboutEnd(p: PanelHeroParts, isSeries: boolean): HTMLElement {
  const { title, extras } = p;
  const lines: HTMLElement[] = [];
  const cast = title.cast ?? [];
  if (cast.length) {
    const moreCast = h('button', { class: 'pn-link pn-more', 'data-focus-id': 'cast-more' }, t('panel.more'));
    moreCast.addEventListener('click', p.onCast);
    // The list is in the interface's language (its separators, its "and"), so it takes the page's direction; each name
    // is isolated (formatList) so a Latin one keeps its place in Arabic. dir=auto on the whole list read its first
    // name and laid the Arabic list out left to right: "و" landed on the wrong side and names ran together.
    lines.push(line(t('titles.detail.cast'), cast.length > CAST_SHOWN ? joinList([h('span', {}, formatList(cast.slice(0, CAST_SHOWN))), moreCast]) : h('span', {}, formatList(cast))));
  }
  // TMDB's names once known, so they match Details (translated where the interface isn't English).
  const genres = extras?.facts?.genres.length ? extras.facts.genres : title.genres;
  if (genres.length) {
    const links = genres.map((genre) => {
      const link = h('button', { class: 'pn-link', dir: 'auto' }, genre);
      link.addEventListener('click', () => p.onGenre(genre));
      return link;
    });
    lines.push(line(t('titles.detail.genres'), ...joinList(links)));
  }
  const credit = isSeries ? title.writer : title.director;
  if (credit?.length) lines.push(line(isSeries ? t('titles.detail.created-by') : t('titles.detail.director'), h('span', {}, formatList(credit))));
  return h('dl', { class: 'pn-about-end' }, ...lines);
}

function line(label: string, ...value: (Node | string | (Node | string)[])[]): HTMLElement {
  return h('div', { class: 'pn-line' }, h('dt', {}, label), h('dd', {}, ...value.flat()));
}
