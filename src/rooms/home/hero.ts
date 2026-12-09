import { warmTarget } from '../detail/warm';
import { pageUnseen } from '../../app/window-activity';
import { t, tn } from '../../i18n';
import { loadMeta } from '../../catalog/service';
import { displayYear, fallbackHue, genreLine, isShowType, type Title } from '../../catalog/titles';
import { ageRatingSlot } from '../../components/age-rating';
import { whereToWatchSlot } from '../../components/where-to-watch';
import { backdropImage, titleMeta } from '../../components/cards';
import { preferPlainBackdrop } from '../../components/plain-backdrop';
import { icon } from '../../components/icons';
import { scrollFade } from '../../components/scroll-fade';
import { findLogo, logoImage } from '../../components/title-logo';
import { artHue } from '../../lib/art-hue';
import { cardGlowHeld } from './card-glow';
import { h } from '../../lib/dom';
import { isShown } from '../../lib/shown';
import { DEFAULT_AMBIENT_HUE, setAmbientHue } from '../../theme/ambient';
import { appearance, reducedMotion } from '../../theme/appearance';
import { createHeroTrailer } from '../detail/hero-trailer';
import { honourOf } from './extras';
import { BANNER_TRAILER_KEY } from '../detail/trailer-settings';

const ROTATE_MS = 8000;
/** How often the time a slide has been shown is counted. */
const TICK_MS = 250;
/** Gives each banner's list of picks its own heading id. */
let heroCount = 0;

interface HeroActions {
  primaryLabel(title: Title): string;
  play(title: Title): void;
  details(title: Title): void;
  inLibrary(title: Title): boolean;
  /** Where the title stands in its popular list (1 = top). */
  rank(title: Title): number | undefined;
  /** Why a title that isn't ranked is featured ("Because you watched Ronin"), shown in place of the rank. */
  reason?(title: Title): string | undefined;
  /** Resolves once saved (or rolled back). */
  toggleLibrary(title: Title): Promise<unknown>;
  /** Badges for the banner's "what's next" form (Home builder): the picture quality, when known. The age rating has its own badge. */
  badges(title: Title): string[];
  /** Whether title logos are shown (Settings → Library & Metadata). */
  logos(): boolean;
}

/** What another page (Discover) adds to the banner. */
export interface HeroExtras {
  /** The eyebrow badge's text, in place of the title's rank or "Trending". */
  eyebrow?(title: Title, index: number, count: number): string;
  /** More buttons after My Library (e.g. thumbs up and down), given the title shown. */
  actions?(current: () => Title): HTMLElement[];
  /** Called each time a title is shown, so those buttons can follow it. */
  onShow?(title: Title): void;
  /** The slide to start on. */
  start?: number;
}

const dot = () => h('span', { class: 'meta-dot', 'aria-hidden': 'true' }, '·');

/** A show's seasons, specials left out; 0 when its details aren't known. */
const seasonCount = (title: Title): number => title.seasons?.filter((season) => season.number > 0).length ?? 0;

/**
 * The Spotlight banner's line of facts: "Show · Drama · 2019 · 3 seasons",
 * then the age rating once it's known. Blanks are left out, so no
 * separator dangles.
 */
function factsLine(title: Title): (Node | string)[] {
  const kind = title.type === 'movie' ? t('search.kind.movie') : isShowType(title.type) ? t('search.kind.series') : '';
  const seasons = seasonCount(title);
  const words = [kind, title.genres[0], displayYear(title.year), seasons ? tn('browse.hero.seasons', seasons) : ''].map((word) => word?.trim() ?? '').filter(Boolean);
  const parts: (Node | string)[] = words.flatMap((word, i) => (i ? [dot(), h('span', {}, word)] : [h('span', {}, word)]));
  parts.push(ageRatingSlot(title, { dot: parts.length > 0, urgent: true }), whereToWatchSlot(title));
  return parts;
}

/** The hero frame while catalogs load: a skeleton of the text block. */
export function heroSkeleton(): HTMLElement {
  return h(
    'section',
    { class: 'hero', 'aria-busy': 'true', 'aria-label': t('browse.hero.featured'), 'data-nav-banner': true },
    h(
      'div',
      { class: 'hero-content hero-skeleton', 'aria-hidden': 'true' },
      h('div', { class: 'skeleton eyebrow-bar' }),
      h('div', { class: 'skeleton title-bar' }),
      h('div', { class: 'skeleton meta-bar' }),
      h('div', { class: 'skeleton desc-bar' }),
      h('div', { class: 'hero-actions' }, h('div', { class: 'skeleton pill' }), h('div', { class: 'skeleton pill' })),
    ),
  );
}

/**
 * Rotating featured banner. Crossfades after 8 s on screen, the count
 * paused while hovered or while it holds keyboard focus (so it never changes
 * under the user), while the title's trailer plays (Settings → Video) or the
 * page is out of sight (app/window-activity.ts), and not at all with reduced
 * motion. Its artwork hue drives the page's ambient glow. The Arc bar's banner
 * puts its dots under the card (home.css).
 */
/** "Winner of 4 Emmys" from a title's full details (its catalog entry rarely has the awards line); null when it won neither. */
async function honourText(title: Title): Promise<string | null> {
  const honour = honourOf(title.awards) ?? honourOf((await loadMeta(title.type, title.id).catch(() => null))?.awards);
  return honour ? tn(honour.award === 'oscars' ? 'homerows.hero.oscars' : 'homerows.hero.emmys', honour.count) : null;
}

export function createHero(items: Title[], actions: HeroActions, extras: HeroExtras = {}): HTMLElement {
  let index = 0;
  /** How long the slide has been on screen and watchable, toward ROTATE_MS. */
  let elapsed = 0;
  const hues = new Map<string, number>();
  const slides = items.map((title, i) => backdropImage(title, 'hero-art', i === 0, true));
  const badge = h('span', { class: 'hero-badge' });
  const nameText = h('span', { class: 'hero-name' });
  const name = h('h1', { class: 'hero-title' }, nameText);
  const meta = h('div', { class: 'hero-meta' });
  // The Spotlight style's line in place of `meta` (home.css shows one or the other).
  const facts = h('div', { class: 'hero-meta hero-facts' });
  const qualities = h('span', { class: 'hero-badges' });
  const logos = new Map<string, HTMLImageElement>();
  const description = h('p', { class: 'hero-desc' });
  // "Winner of 4 Emmys" under the title's facts, for the featured title when it won.
  const honour = h('span', { class: 'hero-honour', hidden: true });
  const trailer = createHeroTrailer({ setting: BANNER_TRAILER_KEY, className: 'hero-trailer' });
  trailer.button.dataset.navAxis = 'horizontal';

  const play = h('button', { class: 'button large primary', 'data-autofocus': true });
  const details = h('button', { class: 'button large glass hero-details' }, icon('info'), t('browse.hero.details'));
  const library = h('button', { class: 'button large glass icon-only hero-library' });
  play.addEventListener('click', () => actions.play(items[index]!));
  details.addEventListener('click', () => actions.details(items[index]!));
  // Rested on, the title page it opens is readied (as a card's is): the details, TMDB's text, the banner picture.
  warmTarget(details, () => items[index]);
  warmTarget(name, () => (document.documentElement.dataset.nav === 'arc' ? items[index] : undefined));
  // The Arc bar's banner has no Details button (home.css): its title or logo opens the title page instead.
  name.addEventListener('click', () => {
    if (document.documentElement.dataset.nav === 'arc') actions.details(items[index]!);
  });
  library.addEventListener('click', () => {
    void actions.toggleLibrary(items[index]!).then(renderLibrary);
    renderLibrary();
  });

  // The Carousel's peeking slides show their title when clicked (the dots do the same for the keyboard).
  slides.forEach((slide, i) => {
    if (!slide) return;
    slide.addEventListener('click', () => {
      if (appearance().heroStyle === 'carousel' && !slide.classList.contains('active')) show(i);
    });
  });

  // TMDB's backdrop without the title painted in, where the addon's has it (components/plain-backdrop.ts).
  items.forEach((title, i) => {
    const slide = slides[i];
    if (slide) preferPlainBackdrop(slide, title, true);
  });

  const dots = items.map((title, i) => {
    const dot = h('button', { class: 'hero-dot', title: title.name, 'aria-label': t('browse.hero.show', { name: title.name }), 'data-nav-axis': 'horizontal' });
    dot.addEventListener('click', () => show(i));
    return dot;
  });

  // "Show what's next" (Home builder): the featured titles as a list beside the text, in place of the dots.
  // Hidden otherwise (home.css), and its lazy artwork isn't fetched while it is.
  const upNext = items.map((title, i) => {
    const button = h(
      'button',
      { class: 'hero-queue-item', 'aria-label': t('browse.hero.show', { name: title.name }), 'data-focus-id': `hero-queue:${title.id}` },
      h('span', { class: 'hero-queue-num', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
      h('span', { class: 'hero-queue-thumb' }, h('span', { class: 'hero-queue-thumb-name', dir: 'auto', 'aria-hidden': 'true' }, title.name), backdropImage(title, 'art')),
      h('span', { class: 'hero-queue-text' }, h('span', { class: 'hero-queue-name', dir: 'auto' }, title.name), title.year ? h('span', { class: 'hero-queue-year' }, displayYear(title.year)) : ''),
    );
    button.addEventListener('click', () => show(i));
    return button;
  });

  // Scrolls on its own when the picks don't all fit beside the banner (data-nav-scroller: see spatial.ts).
  // Fades at its top or bottom where more picks are scrolled out of it, rather than cutting one in half.
  const queue = scrollFade(h('div', { class: 'hero-queue-list', 'data-nav-scroller': true }, ...upNext), 'y');
  const queueId = `hero-queue-${++heroCount}`;

  const hero = h(
    'section',
    { class: 'hero', 'aria-roledescription': t('browse.hero.carousel'), 'aria-label': t('browse.hero.featured'), 'data-nav-banner': true },
    // One layer for the picture, so a banner that fades into the page can fade it as a whole (home.css).
    // The art and trailer in a frame of their own: on the card banner it stops a pixel inside the banner's edge (home.css).
    h('div', { class: 'hero-media' }, h('div', { class: 'hero-art-frame' }, ...slides, ...trailer.media), h('div', { class: 'hero-shade title-shade', 'aria-hidden': 'true' })),
    h(
      'div',
      { class: 'hero-content' },
      h('div', { class: 'hero-eyebrow' }, badge),
      name,
      meta,
      facts,
      honour,
      description,
      h('div', { class: 'hero-actions' }, play, details, library, ...(extras.actions?.(() => items[index]!) ?? [])),
    ),
    items.length > 1 ? h('div', { class: 'hero-queue', role: 'group', 'aria-labelledby': `${queueId}-head` }, h('h2', { class: 'hero-queue-head', id: `${queueId}-head` }, t('homerows.hero.next')), queue) : '',
    // The dots and the speaker: one row in the Cinematic banner, so each sits beside the other whatever its
    // size; the other banners place each on its own (home.css). The list of picks and the dots never show
    // together, so moving the dots after it leaves the Tab order as it was.
    h('div', { class: 'hero-controls' }, items.length > 1 ? h('div', { class: 'hero-dots' }, ...dots) : '', trailer.button),
  );

  function renderLibrary(): void {
    const on = actions.inLibrary(items[index]!);
    const label = on ? t('browse.hero.remove-library') : t('browse.hero.add-library');
    library.title = label;
    library.setAttribute('aria-label', label);
    // The words show only in the Arc bar's banner (home.css); elsewhere it's the icon alone.
    library.replaceChildren(icon(on ? 'check' : 'plus'), h('span', { class: 'hero-library-label', 'aria-hidden': 'true' }, label));
  }

  /**
   * The title's logo in place of its name, when it has one (looked up for the
   * featured title only, and dropped if the slide has moved on meanwhile). The
   * name stays in the heading for screen readers, and comes back if the logo fails.
   */
  function renderLogo(title: Title): void {
    name.querySelector('.hero-logo')?.remove();
    name.classList.remove('has-logo');
    if (!actions.logos()) return;
    const known = logos.get(title.id);
    if (known) return placeLogo(known);
    void findLogo(title).then((src) => {
      if (!src || items[index] !== title || logos.has(title.id)) return;
      const img = logoImage(src, 'hero-logo', true);
      img.addEventListener('load', () => name.classList.toggle('has-logo', items[index] === title));
      img.addEventListener('error', () => {
        logos.delete(title.id);
        img.remove();
        if (items[index] === title) name.classList.remove('has-logo');
      });
      logos.set(title.id, img);
      placeLogo(img);
    });
  }

  /** Kept once loaded, so coming round again swaps straight to it, without the name showing for a moment. */
  function placeLogo(logo: HTMLImageElement): void {
    name.classList.toggle('has-logo', logo.complete && logo.naturalWidth > 0);
    name.append(logo);
  }

  /**
   * Spotlight's facts. A show from a catalog rarely says how many seasons it
   * has, so its details (cached; the trailer and logo look them up too) fill
   * that in, only while Spotlight is the style and the slide hasn't moved on.
   */
  function renderFacts(title: Title): void {
    facts.replaceChildren(...factsLine(title));
    if (appearance().heroStyle !== 'spotlight' || title.type !== 'series' || seasonCount(title)) return;
    void loadMeta(title.type, title.id)
      .then((full) => {
        if (full?.seasons && items[index] === title) facts.replaceChildren(...factsLine({ ...title, seasons: full.seasons }));
      })
      .catch(() => {});
  }

  /** Scrolls the list of picks (only it, never the page) so the one shown is in view. */
  function revealInQueue(item: HTMLElement | undefined): void {
    if (!item || !queue.clientHeight) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    const to = top < queue.scrollTop ? top : bottom > queue.scrollTop + queue.clientHeight ? bottom - queue.clientHeight : null;
    if (to !== null) queue.scrollTo({ top: to, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  /** The page's ambient glow follows the featured artwork. */
  function applyHue(title: Title): void {
    const hue = hues.get(title.id) ?? fallbackHue(title.id);
    // The router re-applies the page's data-hue whenever Home is shown again.
    const page = hero.closest<HTMLElement>('.home');
    if (page) page.dataset.hue = String(hue);
    // A card the pointer rests on has the glow meanwhile (card-glow.ts); it hands it back when it leaves.
    if (isShown(hero) && !cardGlowHeld()) setAmbientHue(hue);
  }

  function show(i: number): void {
    index = (i + items.length) % items.length;
    const title = items[index]!;
    // The Carousel banner shows the slides either side of this one peeking in at the edges (home.css).
    const after = items.length > 1 ? (index + 1) % items.length : -1;
    const before = items.length > 2 ? (index - 1 + items.length) % items.length : -1;
    slides.forEach((slide, j) => {
      if (!slide) return;
      slide.classList.toggle('active', j === index);
      slide.classList.toggle('next', j === after);
      slide.classList.toggle('prev', j === before);
    });
    dots.forEach((dot, j) => dot.setAttribute('aria-current', String(j === index)));
    upNext.forEach((item, j) => item.setAttribute('aria-current', String(j === index)));
    elapsed = 0;
    revealInQueue(upNext[index]);
    const rank = actions.rank(title);
    const reason = actions.reason?.(title);
    // A chart place gets the Arc bar's banner's trend arrow (home.css); a reason ("On your watchlist") doesn't.
    badge.classList.toggle('ranked', !extras.eyebrow && !reason);
    badge.textContent = extras.eyebrow
      ? extras.eyebrow(title, index, items.length)
      : reason
        ? reason
        : rank
        ? t(title.type === 'movie' ? 'browse.hero.rank-movies' : 'browse.hero.rank-shows', { rank })
        : t('browse.hero.trending');
    nameText.textContent = title.name;
    renderLogo(title);
    qualities.replaceChildren(...actions.badges(title).map((text) => h('span', { class: 'hero-quality' }, text)));
    // "IMDb 7.2 · 2026 · 118 min · R | Thriller, Mystery": the facts, then a thin rule, then the genres, quieter.
    const known = titleMeta(title, { genres: false });
    const genres = genreLine(title);
    const genreParts = genres ? [h('span', { class: 'hero-meta-rule', 'aria-hidden': 'true' }), h('span', { class: 'hero-genres', dir: 'auto' }, genres)] : [];
    meta.replaceChildren(...known, ageRatingSlot(title, { dot: known.length > 0, urgent: true }), ...(known.length ? genreParts : genreParts.slice(1)), whereToWatchSlot(title), qualities);
    renderFacts(title);
    description.textContent = title.description ?? '';
    honour.hidden = true;
    void honourText(title).then((text) => {
      if (!text || items[index] !== title) return;
      honour.replaceChildren(icon('award'), h('span', {}, text));
      honour.hidden = false;
    });
    play.replaceChildren(icon('play', { filled: true }), actions.primaryLabel(title));
    renderLibrary();
    extras.onShow?.(title);
    applyHue(title);
    // Catalog entries don't name trailers: the title's details (cached) are looked up once its delay is over.
    trailer.start(title.id, async () => title.trailers?.[0] ?? (await loadMeta(title.type, title.id).catch(() => null))?.trailers?.[0]);
    // Fetch and decode the next slide's art now, so the crossfade doesn't stall on it.
    const upcoming = slides[(index + 1) % slides.length];
    if (upcoming) {
      upcoming.loading = 'eager';
      void upcoming.decode().catch(() => {});
    }
  }
  show(extras.start ?? 0);
  // The list has no size until the banner is on the page and the window is wide enough to show it.
  new ResizeObserver(() => revealInQueue(upNext[index])).observe(queue);

  // Sample each backdrop's hue once; black-and-white art keeps the warm default.
  for (const title of items) {
    if (!title.background) continue;
    void artHue(title.background).then((hue) => {
      hues.set(title.id, hue ?? DEFAULT_AMBIENT_HUE);
      if (items[index] === title) applyHue(title);
    });
  }

  if (!reducedMotion() && items.length > 1) {
    const timer = setInterval(() => {
      // Taken out of Home's banner slot (Home loading again after a failure): this banner is gone for good,
      // and the timer would otherwise keep it, its artwork and its trailer for the rest of the session.
      if (!hero.parentNode) {
        clearInterval(timer);
        trailer.stop();
        return;
      }
      // Not while nobody can see it (another page, or the window minimised or in the tray) or is looking (another window has focus, or ambient mode covers it).
      if (pageUnseen() || !isShown(hero) || hero.matches(':hover') || hero.contains(document.activeElement) || trailer.busy()) return;
      elapsed += TICK_MS;
      if (elapsed >= ROTATE_MS) return show(index + 1);
    }, TICK_MS);
  }
  return hero;
}
