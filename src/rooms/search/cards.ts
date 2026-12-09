/**
 * Search's own cards: the big "Trending now" spotlights, the top result and
 * people. Text sits on artwork behind a dark shade, so it stays white on
 * every theme; everything else uses theme tokens (search.css).
 */
import { limited } from '../../catalog/parental';
import { loadMeta } from '../../catalog/service';
import { tmdbRating, type PersonHit } from '../../catalog/tmdb';
import { displayYear, fallbackHue, isShowType, type Title } from '../../catalog/titles';
import { artImage, backdropImage, titleMeta, withHue } from '../../components/cards';
import { icon } from '../../components/icons';
import { ratingBadge } from '../../components/rating-badge';
import { glowIfDark } from '../../components/title-logo';
import { formatDecimal, formatList, locale, t } from '../../i18n';
import { h } from '../../lib/dom';
import { appearance } from '../../theme/appearance';

/** TMDB's score with TMDB's mark (a score always names its site), when a TMDB list has shown the title and it has no IMDb rating to show instead. */
function tmdbScore(title: Title): HTMLElement | '' {
  const score = tmdbRating(title.id);
  if (title.rating?.trim() || score === undefined) return '';
  return ratingBadge('tmdb', String(score), t('search.score', { score: formatDecimal(score) }));
}

/**
 * The title's name, replaced by its logo once the logo has loaded (when
 * Settings shows logos). TMDB's lists carry no logos, so the title's
 * details are asked for one. The name stays for screen readers.
 */
function nameOrLogo(title: Title, className: string): HTMLElement {
  const name = h('span', { class: `${className} search-name` }, h('span', { class: 'search-name-text' }, title.name));
  if (!appearance().logos) return name;
  const show = (url: string | undefined) => {
    if (!url?.startsWith('https://')) return;
    const logo = h('img', { class: 'search-logo', src: url, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
    glowIfDark(logo, url);
    logo.addEventListener('load', () => name.classList.add('has-logo'), { once: true });
    logo.addEventListener('error', () => logo.remove(), { once: true });
    name.append(logo);
  };
  if (title.logo) show(title.logo);
  else if (/^tt\d+$/.test(title.id)) void loadMeta(title.type, title.id).then((full) => show(full?.logo), () => undefined);
  return name;
}

const kindLabel = (title: Title) => t(isShowType(title.type) ? 'search.kind.series' : 'search.kind.movie');

/** A large trending card: artwork, rank, logo or name, kind · year · rating. */
export function spotlightCard(title: Title, rank: number, onOpen: () => void): HTMLElement {
  const card = withHue(
    h(
      'button',
      { class: 'search-spot', 'data-focus-id': `spot:${title.id}`, 'aria-label': t('search.spotlight.label', { rank, name: title.name }) },
      h('span', { class: 'search-spot-art', 'aria-hidden': 'true' }, backdropImage(title, 'art')),
      h('span', { class: 'search-spot-shade', 'aria-hidden': 'true' }),
      h('span', { class: 'search-spot-rank', 'aria-hidden': 'true' }, String(rank)),
      h(
        'span',
        { class: 'search-spot-text', 'aria-hidden': 'true' },
        nameOrLogo(title, 'search-spot-name'),
        h('span', { class: 'search-spot-meta' }, h('span', {}, kindLabel(title)), title.year ? h('span', {}, displayYear(title.year)) : '', tmdbScore(title)),
      ),
    ),
    fallbackHue(title.name),
  );
  card.addEventListener('click', onOpen);
  return card;
}

export function spotlightSkeleton(): HTMLElement {
  return h('div', { class: 'skeleton search-spot-skeleton', 'aria-hidden': 'true' });
}

export interface TopResultActions {
  eyebrow: string;
  play(): void;
  open(): void;
  playLabel: string;
}

/** How long the best match waits unseen for its picture before showing without it. */
const ART_WAIT_MS = 900;

/** The best match, large: artwork, logo or name, details, overview, Play and Details. */
export function topResultCard(title: Title, actions: TopResultActions): HTMLElement {
  const play = h('button', { class: 'button large primary' }, icon('play', { filled: true }), actions.playLabel);
  play.addEventListener('click', actions.play);
  const details = h('button', { class: 'button large glass' }, icon('info'), t('browse.hero.details'));
  details.addEventListener('click', actions.open);
  const facts = titleMeta(title, { genres: true });
  const meta = [h('span', {}, kindLabel(title)), facts.length ? h('span', { class: 'meta-dot', 'aria-hidden': 'true' }, '·') : '', ...facts];
  const art = backdropImage(title, 'art', true);
  const card = h(
    'section',
    // No artwork at all (some addons send none): a short card in the title's hue, as Trending's cards are, not a tall black slab.
    { class: art ? 'search-top' : 'search-top artless', 'aria-label': actions.eyebrow },
    h('div', { class: 'search-top-art', 'aria-hidden': 'true' }, art),
    h('div', { class: 'search-top-shade', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'search-top-text' },
      h('span', { class: 'search-top-eyebrow' }, icon('star', { filled: true }), actions.eyebrow),
      h('h2', { class: 'search-top-title' }, nameOrLogo(title, 'search-top-name')),
      h('div', { class: 'search-top-meta' }, ...meta, tmdbScore(title)),
      title.description ? h('p', { class: 'search-top-desc' }, title.description) : '',
      h('div', { class: 'hero-actions' }, play, details),
    ),
  );
  withHue(card, fallbackHue(title.name));
  if (art) {
    // A picture that never comes (an addon's dead link): artImage's own listener, which runs first, has taken it
    // away by now (or hidden it, offline) unless it's trying its fallback.
    art.addEventListener('error', () => {
      if (!art.isConnected || art.hidden) card.classList.add('artless');
    });
    // Hidden offline, it shows again once back online: the card takes its full height again.
    art.addEventListener('load', () => card.classList.remove('artless'));
    // The same picture, blurred and dim, under the words' side: on a wide window the art (never wider than 2.2:1)
    // leaves that side bare, and at 2560 it was 40% of the card in flat black.
    const ambient = () => {
      if (art.naturalWidth) card.style.setProperty('--top-ambient', `url(${JSON.stringify(art.currentSrc || art.src)})`);
    };
    if (art.complete) ambient();
    art.addEventListener('load', ambient);
  }
  // Until its picture comes the card waits unseen, then shows whole: drawn at once it was a black slab for a
  // moment on every search, darker than the page around it. A picture that's slow or fails doesn't hold it up long.
  // Only a picture really to hand skips the wait: one shown before this session is marked loaded up front
  // (artImage) even when the browser has let go of it, and the slab came back.
  if (art && !(art.complete && art.naturalWidth)) {
    card.classList.add('art-waiting');
    const show = () => card.classList.remove('art-waiting');
    art.addEventListener('load', show, { once: true });
    art.addEventListener('error', show, { once: true });
    window.setTimeout(show, ART_WAIT_MS);
  }
  // The whole card opens the title for the mouse; keyboard users have the buttons.
  card.addEventListener('click', (event) => {
    if (!(event.target instanceof Element && event.target.closest('button'))) actions.open();
  });
  return card;
}

/** A person: round photo (or initials), name, and a few titles they're known for. */
export function personCard(person: PersonHit, onOpen: () => void): HTMLElement {
  const words = person.name.split(/\s+/);
  const initials = [words[0], words.length > 1 ? words.at(-1) : undefined].map((word) => word?.[0]?.toLocaleUpperCase(locale()) ?? '').join('');
  const photo = withHue(h('span', { class: 'search-person-photo', 'aria-hidden': 'true' }, h('span', { class: 'search-person-initials' }, initials)), fallbackHue(person.name));
  if (person.photo) photo.append(artImage(person.photo, 'art'));
  // Only names come with a person found by search, so a profile with a content limit can't have them checked: none are
  // shown there ("known for" listed R-rated films on a Kids profile). Their page lists the ones it may watch.
  const known = limited() ? '' : formatList(person.knownFor);
  const card = h(
    'button',
    { class: 'search-person', 'data-focus-id': `person:${person.id}`, title: known ? `${person.name} · ${known}` : person.name },
    photo,
    h('span', { class: 'search-person-name' }, person.name),
    known ? h('span', { class: 'search-person-known' }, known) : '',
  );
  card.addEventListener('click', onOpen);
  return card;
}
