import { locale, t } from '../i18n';
import { stars } from '../catalog/letterboxd';
import { guardCard, settleCards } from '../catalog/parental';
import { displayYear, isNewRelease, metaValues, upcomingRelease, type Title } from '../catalog/titles';
import { h } from '../lib/dom';
import { classify, errorText, fixButton, isOffline, retryWhenOnline, rowErrorHidden } from './state-message';
import { errorCode } from '../lib/user-error';
import { withHoverInfo } from './hover-info';
import { ratingBadge } from './rating-badge';
import { scrollFade, scrollRow } from './scroll-fade';
import { onWatchChange, resumingVideoId, type ContinueEntry } from '../library/watch';
import { startsOver } from '../library/resume-mode';
import { icon } from './icons';
import { splitTopTen } from '../lib/top-ten';
import { cornerStack } from './corner-stack';
import { markWatched } from './watched-marks';
import { VIEW_SHOWN } from '../app/router';
import { withQuickActions } from './card-actions';
import { findLogo, knownLogo, logoImage, markFaintLogo } from './title-logo';
import { appearance } from '../theme/appearance';
import { isAndroid } from '../lib/platform';
import { inScrollRoot, isFlying, nearObserver, scrollSpeed, whenLanded } from '../lib/near-view';
import { rpdbPoster } from '../catalog/rpdb';
import { describeScores, scoresFor, scoresOverlay } from './poster-scores';
import { fullSizeArt } from '../lib/full-size-art';
import { cardBackdropSrcset } from '../lib/card-backdrop';

/**
 * Remote artwork. It fades in once loaded; if it fails the fallback underneath
 * shows instead of a broken-image icon (see `artFailed`). A picture already
 * shown once is drawn at once: a row redrawn on coming back (Continue Watching
 * after the player) faded every card in from blank again.
 */
export function artImage(src: string, className: string, eager = false, fallback?: string): HTMLImageElement {
  const img = h('img', { class: shownArt.has(src) ? `${className} loaded` : className, src, alt: '', decoding: 'async', loading: eager ? 'eager' : 'lazy' });
  img.addEventListener(
    'load',
    () => {
      img.classList.add('loaded');
      rememberShown(img.getAttribute('src') ?? src);
    },
    { once: true },
  );
  img.addEventListener('error', () => {
    // A full-size picture that didn't come: its usual size before giving up (`backdropImage`).
    if (fallback && img.getAttribute('src') !== fallback && navigator.onLine) return void (img.src = fallback);
    artFailed(img);
  });
  // Shown once, but not to hand now (the browser let go of it, or a card's `srcset` picked another size): it
  // fades in when it comes, rather than being drawn "loaded" while still blank and popping in. By the next frame
  // one still in memory is complete.
  if (shownArt.has(src))
    requestAnimationFrame(() => {
      if (!img.complete || !img.naturalWidth) img.classList.remove('loaded');
    });
  if (!eager && className.split(' ').includes('art')) loadAhead(img);
  return img;
}

/** Pictures that have loaded this session (most recent last), so a redrawn card shows its art without fading in again. */
const shownArt = new Set<string>();
const MAX_SHOWN_ART = 3000;
function rememberShown(src: string): void {
  shownArt.delete(src);
  shownArt.add(src);
  if (shownArt.size > MAX_SHOWN_ART) shownArt.delete(shownArt.values().next().value!);
}

/**
 * A lazy picture is asked for once it's within a screen of view in the outlet.
 * The browser's own lazy loading watches only the window, which the outlet
 * clips (lib/near-view.ts), so the next screen's pictures waited until they
 * were on screen: on a TV, seconds of empty cards per row; on the desktop, a
 * Home scrolled a screen down showed about one card in seven still blank and
 * fading in. The scroll margin reaches past a rail's own edge, to the next few
 * cards along. Outside the outlet the browser's lazy loading stays as it was.
 */
let ahead: IntersectionObserver | null = null;
function loadAhead(img: HTMLImageElement): void {
  ahead ??= nearObserver(
    (entries) => {
      for (const entry of entries) {
        const picture = entry.target as HTMLImageElement;
        if (entry.isIntersecting) fitSizes(picture, entry.boundingClientRect.width);
        if (entry.isIntersecting) inReach.add(picture);
        else inReach.delete(picture);
        if (entry.isIntersecting) {
          if (isFlying()) holdForLanding(picture);
          else {
            takeBack(picture);
            picture.loading = 'eager';
          }
        } else if (picture.loading === 'eager' && !picture.complete) letGo(picture);
      }
    },
    '100% 0px',
    '0px 50%',
  );
  // Drawn during a fast flick (a grid's next page): not asked for until it slows, unless already in memory.
  const src = img.getAttribute('src');
  if (isFlying() && src && !shownArt.has(src)) holdForLanding(img);
  watchUntilIn(ahead, img);
}

/**
 * Pictures that came near during a fast flick, without their address (`letGo`) until it slows: then those still
 * near (or outside the outlet) are asked for, and the rest wait for their card to come near again.
 */
const heldForLanding = new Set<HTMLImageElement>();
function holdForLanding(img: HTMLImageElement): void {
  letGo(img);
  // Again when it comes near (it may not have been on the page when first held).
  watchWhileHeld(img);
  if (heldForLanding.has(img)) return;
  heldForLanding.add(img);
  if (heldForLanding.size === 1) whenLanded(landed);
}
function landed(): void {
  const held = [...heldForLanding];
  heldForLanding.clear();
  for (const img of held) unwatchHeld(img);
  for (const img of held) {
    if (!img.isConnected) {
      // Drawn but not on the page yet (a card made during the flick, put in just after): the same once it is.
      if (letGoOf.has(img)) requestAnimationFrame(() => (img.isConnected ? settleHeld(img) : undefined));
      continue;
    }
    settleHeld(img);
  }
}
/**
 * A held picture whose card stays on screen DWELL_MS while the grid still moves (a steady scroll rather than a
 * flick) is asked for then: cards a person can look at fill as they go by, and only those flown past in a blink
 * wait. On screen means in the outlet's view itself, not the margin ahead.
 */
const DWELL_MS = 120;
/**
 * Only a scroll slower than this counts as one a person can look at (a held wheel runs about 1.5 screens a second).
 * In a flick a card can stay on screen a quarter of a second: counted then, a flick down a 4K grid asked for 1,200
 * pictures on the way, which held up the ones where it landed (a fifth of them still empty 5 s after it stopped).
 */
const DWELL_SCREENS = 2.5;
let onScreen: IntersectionObserver | null = null;
const heldOn = new Map<Element, Set<HTMLImageElement>>();
const dwellTimers = new Map<Element, ReturnType<typeof setTimeout>>();
function holderOf(img: HTMLImageElement): Element {
  return img.closest('.card') ?? img;
}
function watchWhileHeld(img: HTMLImageElement): void {
  if (!img.isConnected || !inScrollRoot(img)) return;
  onScreen ??= nearObserver((entries) => {
    for (const entry of entries) {
      const el = entry.target;
      clearTimeout(dwellTimers.get(el));
      dwellTimers.delete(el);
      if (entry.isIntersecting) dwellTimers.set(el, setTimeout(() => dwelt(el), DWELL_MS));
    }
  }, '0px');
  const el = holderOf(img);
  let imgs = heldOn.get(el);
  if (!imgs) {
    heldOn.set(el, (imgs = new Set()));
    onScreen.observe(el);
  }
  imgs.add(img);
}
function dwelt(el: Element): void {
  dwellTimers.delete(el);
  // Still going fast: looked at again a moment later, while it stays on screen (the observer clears this when not).
  if (scrollSpeed() > DWELL_SCREENS) return void dwellTimers.set(el, setTimeout(() => dwelt(el), DWELL_MS));
  for (const held of [...(heldOn.get(el) ?? [])]) {
    if (!heldForLanding.has(held)) continue;
    heldForLanding.delete(held);
    unwatchHeld(held);
    takeBack(held);
    held.loading = 'eager';
  }
}
function unwatchHeld(img: HTMLImageElement): void {
  const el = holderOf(img);
  const imgs = heldOn.get(el);
  if (!imgs) return;
  imgs.delete(img);
  if (imgs.size) return;
  heldOn.delete(el);
  clearTimeout(dwellTimers.get(el));
  dwellTimers.delete(el);
  onScreen?.unobserve(el);
}

/** What the observers watching pictures last saw near (a picture, or a logo's card): asked of them rather than
 *  measured again, so one held now is let go of by the same observer once it's out of reach. */
const inReach = new WeakSet<Element>();
function settleHeld(img: HTMLImageElement): void {
  if (isFlying()) return holdForLanding(img);
  const watched = img.classList.contains('landscape-logo-img') ? img.closest('.card') : img;
  // Outside the outlet the observers never see it: the browser's own lazy loading looks after it.
  if (inScrollRoot(img) && !(watched && inReach.has(watched))) return;
  takeBack(img);
  if (inScrollRoot(img)) img.loading = 'eager';
}

/**
 * Keeps `img` watched by `observer` until it has come, then stops: on a long grid (a thousand cards on Discover)
 * every picture still watched costs the observer work on each scrolled frame. Until then the observer lets go of
 * it when it passes out of reach (`letGo`), so it keeps watching.
 */
function watchUntilIn(observer: IntersectionObserver, img: HTMLImageElement): void {
  observer.observe(img);
  const settle = () => {
    if (!img.hasAttribute('src')) return;
    observer.unobserve(img);
    img.removeEventListener('load', settle);
    img.removeEventListener('error', settle);
  };
  img.addEventListener('load', settle);
  img.addEventListener('error', settle);
}

/**
 * Pictures asked for and then scrolled past before they came, put back until they're near again. A fast flick
 * down a long grid asked for every picture it went by (each came within a screen of view on the way): over a
 * thousand on Discover, all still downloading when the scroll stopped, so the cards on screen waited behind them,
 * blank for many seconds. Taking the address away cancels the download; it goes back when the card comes near.
 */
const letGoOf = new WeakMap<HTMLImageElement, { src: string; srcset: string | null; sizes: string | null }>();
export function letGo(img: HTMLImageElement): void {
  const src = img.getAttribute('src');
  if (src === null || letGoOf.has(img)) return;
  letGoOf.set(img, { src, srcset: img.getAttribute('srcset'), sizes: img.getAttribute('sizes') });
  // With no address the picture fires neither load nor error (and nothing is shown, as it wasn't).
  img.removeAttribute('srcset');
  img.removeAttribute('sizes');
  img.removeAttribute('src');
}
/**
 * A picture with sizes to choose from (`sizedBackdrop`) is told the width it's drawn at, as its observer measured it
 * coming near: `sizes` set when it was made is a guess for every card of its kind (480 px, the widest a grid's column
 * goes), and at 150 % that asked for 720 screen pixels, so a 236 px card on a 4K screen took Cinemeta's 1920 px
 * backdrop over its 480 px one and a steady scroll downloaded 150 MB in 6 s.
 */
function fitSizes(img: HTMLImageElement, width: number): void {
  if (width < 1) return;
  const sizes = `${Math.ceil(width)}px`;
  const kept = letGoOf.get(img);
  if (kept) {
    if (kept.srcset !== null) kept.sizes = sizes;
  } else if (img.hasAttribute('srcset') && img.getAttribute('sizes') !== sizes) img.setAttribute('sizes', sizes);
}

export function takeBack(img: HTMLImageElement): void {
  const kept = letGoOf.get(img);
  if (!kept) return;
  letGoOf.delete(img);
  if (kept.sizes !== null) img.setAttribute('sizes', kept.sizes);
  if (kept.srcset !== null) img.setAttribute('srcset', kept.srcset);
  img.setAttribute('src', kept.src);
}

/**
 * A title's poster: RPDB's when that's the poster provider (catalog/rpdb.ts),
 * falling back to the addon's poster if RPDB has none or fails, so the card
 * shows Orbit's own scores again.
 */
function posterArt(title: Title): HTMLImageElement | '' {
  const rpdb = rpdbPoster(title);
  if (!rpdb) return title.poster ? artImage(title.poster, 'art') : '';
  const img = h('img', { class: 'art rpdb-art', src: rpdb, alt: '', decoding: 'async', loading: 'lazy' });
  loadAhead(img);
  img.addEventListener('load', () => img.classList.add('loaded'));
  img.addEventListener('error', () => {
    if (title.poster && img.classList.contains('rpdb-art')) {
      img.classList.remove('rpdb-art');
      img.src = title.poster;
    } else artFailed(img);
  });
  return img;
}

/** Pictures that failed while offline, asked for again once the connection is back. */
const waitingArt = new Set<HTMLImageElement>();
const MAX_WAITING_ART = 1000;

/**
 * A picture that didn't load. Offline it stays (hidden, so the fallback shows) and is asked for again when the
 * connection comes back, since nothing redraws the hero or Continue Watching then. Otherwise (a 404, a dead
 * CDN) it's removed for good.
 */
const ART_RETRIES_MS = [1500, 5000];
const artRetries = new WeakMap<HTMLImageElement, number>();
function artFailed(img: HTMLImageElement): void {
  if (navigator.onLine) {
    // Online, it's tried again twice before it's given up: an art host that drops its connection fails every
    // picture on it at once, and those cards stayed black for good. A real 404 fails again and goes.
    const tries = artRetries.get(img) ?? 0;
    const wait = ART_RETRIES_MS[tries];
    if (wait === undefined) return img.remove();
    artRetries.set(img, tries + 1);
    // Hidden meanwhile, so the card's fallback (its name) shows; back once it comes.
    img.hidden = true;
    img.addEventListener('load', () => (img.hidden = false), { once: true });
    setTimeout(() => {
      const src = img.getAttribute('src');
      if (!img.isConnected || src === null) return;
      // A hidden lazy picture is never asked for. Setting src, even unchanged, asks for it again.
      img.loading = 'eager';
      img.src = src;
    }, wait);
    return;
  }
  img.hidden = true;
  if (waitingArt.size >= MAX_WAITING_ART) for (const old of waitingArt) if (!old.isConnected) waitingArt.delete(old);
  if (waitingArt.size < MAX_WAITING_ART) waitingArt.add(img);
}

if (typeof window !== 'undefined')
  window.addEventListener('online', () => {
    for (const img of waitingArt) {
      if (!img.isConnected) continue;
      img.hidden = false;
      // Setting src, even unchanged, asks for the picture again.
      img.src = img.getAttribute('src') ?? '';
    }
    waitingArt.clear();
  });

/**
 * A card's backdrop at the size it's shown: the browser picks the smallest of its host's sizes that's sharp for
 * `sizes` (the card's width) on this screen. A card a few hundred pixels across decoded the 1280 px TMDB picture
 * (0.9 MP each, a hundred on Discover's spotlight rows), which made scrolling stutter; Cinemeta's are 1920 px and
 * about 600 KB, so a steady scroll down a 4K grid downloaded 110 MB in 6 s and no card on screen filled before it
 * had gone by.
 */
export function sizedBackdrop(img: HTMLImageElement | '', sizes: string): void {
  // Android's interface scale is CSS zoom, which `sizes` doesn't see: it would pick a picture too small there.
  const kept = img ? letGoOf.get(img) : undefined;
  const srcset = img && !isAndroid ? cardBackdropSrcset(kept?.src ?? img.getAttribute('src') ?? '') : '';
  if (!img || !srcset) return;
  // `sizes` is the widest this kind of card is drawn; while still lazy the browser takes the width it's laid out at
  // (auto) instead, and once near its observer gives that width (`fitSizes`).
  const fitted = `auto, ${sizes}`;
  // One held back during a fast flick (`holdForLanding`) gets its sizes when it's asked for.
  if (kept) Object.assign(kept, { srcset, sizes: fitted });
  else {
    img.srcset = srcset;
    img.sizes = fitted;
  }
  // A smaller size that didn't come: the full-size one, as before, rather than no picture (runs before artImage's own).
  img.addEventListener(
    'error',
    (event) => {
      if (!img.hasAttribute('srcset')) return;
      event.stopImmediatePropagation();
      img.removeAttribute('srcset');
      img.removeAttribute('sizes');
    },
    { capture: true },
  );
}

/** Landscape art for a title, or its poster blurred into a backdrop when it has none. */
/** A title's backdrop; `wide` for one drawn across the window (a banner), full size on a big screen (full-size-art.ts). */
export function backdropImage(title: Title, className: string, eager = false, wide = false): HTMLImageElement | '' {
  if (title.background) {
    const src = wide ? fullSizeArt(title.background) : title.background;
    return artImage(src, className, eager, src === title.background ? undefined : title.background);
  }
  return title.poster ? artImage(title.poster, `${className} art-blurred`, eager) : '';
}

/** Sets the artwork hue used by glows and art placeholders (CSSOM, so CSP-safe). */
export function withHue<T extends HTMLElement>(el: T, hue: number): T {
  el.style.setProperty('--hue', String(hue));
  return el;
}

const dot = () => h('span', { class: 'meta-dot', 'aria-hidden': 'true' }, '·');

/** "IMDb 7.4 · 2010 · 15 min · Animation, Fantasy" — missing fields are left out; `genres: false` drops the genres. */
export function titleMeta(title: Title, options: { genres?: boolean } = {}): (Node | string)[] {
  const parts: (Node | string)[] = [];
  const rating = title.rating?.trim();
  if (rating) parts.push(ratingBadge('imdb', rating));
  for (const value of metaValues(title, options)) {
    if (parts.length) parts.push(dot());
    // Each value keeps its own direction: an addon's English "111 min" in an Arabic line stays in order.
    parts.push(h('span', { dir: 'auto' }, value));
  }
  return parts;
}

/**
 * What a page adds to a title's card, in either shape.
 * `badge`: a short label in the artwork's corner, in place of "New".
 * `rating`: the person's own rating from elsewhere (e.g. Letterboxd stars), shown under the card.
 * `ownRating`: their stars in Orbit (library/ratings.ts), shown there in Orbit's colour.
 */
export interface CardOptions {
  watched?: boolean;
  progress?: number;
  badge?: string;
  rating?: string;
  ownRating?: number;
}

export function posterCard(title: Title, onOpen: () => void, options: CardOptions = {}): HTMLElement {
  const frame = h(
    'span',
    { class: 'frame poster-frame' },
    // Visible until the artwork loads, and permanently if there is none. Hidden from screen readers: the card's own text names it.
    h('span', { class: 'no-art', 'aria-hidden': 'true' }, h('span', { class: 'no-art-title' }, title.name), h('span', { class: 'no-art-label' }, t('browse.cards.no-artwork'))),
    posterArt(title),
  );
  frameMarks(frame, title, options, 'poster-progress');
  const scores = scoresFor(title);
  frame.append(scoresOverlay(scores));
  const card = h(
    'button',
    // Lets focus find the same card again after its row or grid redraws (router.ts, library).
    { class: 'card poster-card', title: title.name, 'data-focus-id': `poster:${title.id}` },
    frame,
    cardText(title, options),
  );
  describeScores(card, scores);
  return finishCard(card, title, onOpen, options);
}

/** The watched check, progress bar and corner badge ("New", or "Recently added" on a logo card, when nothing else claims the corner). */
function frameMarks(frame: HTMLElement, title: Title, options: CardOptions, progressClass: string, recent = false): void {
  if (options.watched) cornerStack(frame).append(h('span', { class: 'watched-mark', role: 'img', 'aria-label': t('browse.cards.watched'), title: t('browse.cards.watched') }, icon('check')));
  if (options.progress) frame.append(progressBar(options.progress, progressClass));
  const coming = options.badge ? null : upcomingRelease(title);
  if (options.badge) frame.append(h('span', { class: 'poster-badge page-tag' }, options.badge));
  // Not out yet: said, but the card opens as usual (an addon may have it already).
  else if (coming !== null) frame.append(h('span', { class: 'poster-badge coming-tag' }, coming === 'soon' ? t('pages.coming.soon') : t('pages.coming.on', { date: comingDate(coming) })));
  else if (isNewRelease(title)) frame.append(recent ? h('span', { class: 'poster-badge new-tag', title: t('explore.new-tag-label') }, t('browse.cards.recently-added')) : newTag());
}

let comingDates: Intl.DateTimeFormat | null = null;
/** "Dec 18": release dates are calendar days kept as UTC midnight. */
const comingDate = (at: number) => (comingDates ??= new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric', timeZone: 'UTC' })).format(at);

/** The name, then year and genre (the artwork already says whether it's a film or a show) and any ratings. Logo cards say year and genre only to screen readers (styles.css). */
function cardText(title: Title, options: CardOptions): HTMLElement {
  const sub = [displayYear(title.year), title.genres[0]].filter(Boolean).join(' · ');
  return h(
    'span',
    { class: 'card-text' },
    h('span', { class: 'card-title' }, title.name),
    h(
      'span',
      { class: 'card-sub' },
      sub ? h('span', { class: 'card-meta' }, sub) : '',
      options.rating ? h('span', { class: 'card-rating' }, options.rating) : '',
      options.ownRating ? ownStars(options.ownRating) : '',
    ),
  );
}

/** Their own stars: read as "Your rating: 3.5", not as star characters. */
function ownStars(rating: number): HTMLElement {
  const label = t('ratings.card', { rating: rating.toLocaleString(locale(), { maximumFractionDigits: 1 }) });
  return h('span', { class: 'card-rating mine', role: 'img', 'aria-label': label, title: label }, stars(rating));
}

/** The title each browsing card stands for: rooms/detail/warm.ts readies its page while the card is hovered or focused. */
const cardTitles = new WeakMap<Element, Title>();
export const titleOfCard = (card: Element): Title | undefined => cardTitles.get(card);

function finishCard(card: HTMLElement, title: Title, onOpen: () => void, options: CardOptions): HTMLElement {
  card.addEventListener('click', onOpen);
  cardTitles.set(card, title);
  // A card that already says Watched (My Library's Watched tab) doesn't need it twice.
  if (!options.watched) markWatched(card, title);
  withQuickActions(card, title);
  // Hidden unless the profile's content limit allows the title.
  return guardCard(withHoverInfo(card, title), title);
}

/** "New" on a poster released in the last 30 days (only when its release date is known). */
export function newTag(): HTMLElement {
  return h('span', { class: 'poster-badge new-tag', title: t('explore.new-tag-label') }, t('explore.new-tag'));
}

function progressBar(progress: number, className: string): HTMLElement {
  const bar = h('span', { class: className }, h('span', { class: 'progress-fill' }));
  bar.style.setProperty('--progress', String(progress));
  return bar;
}

/** The play button's icon in its lit colours, crossfaded over the resting one (styles.css .still-play). */
function litPlayIcon(): SVGSVGElement {
  const lit = icon('play', { filled: true });
  lit.classList.add('still-play-lit');
  return lit;
}

export function continueCard(entry: ContinueEntry, onPlay: () => void): HTMLElement {
  const frame = h(
    'span',
    { class: 'frame still-frame' },
    entry.still ? artImage(entry.still, 'art') : backdropImage(entry.title, 'art'),
    // No landscape art: the blurred poster fills the frame, and the poster itself sits on top, sharp.
    !entry.still && !entry.title.background && entry.title.poster ? artImage(entry.title.poster, 'art still-poster') : '',
    h('span', { class: 'still-shade' }),
    entry.badge ? h('span', { class: 'still-badge' }, entry.badge) : '',
    h('span', { class: 'still-play', 'aria-hidden': 'true' }, icon('play', { filled: true }), litPlayIcon()),
    entry.left ? h('span', { class: 'still-left' }, entry.left) : '',
    // Empty for a next episode not started yet: its card keeps the track the rest of the row shows along its foot,
    // where it read as sticking out past them.
    progressBar(Math.max(0, entry.progress), 'still-progress'),
  );
  const card = h(
    'button',
    { class: 'card continue-card', 'data-focus-id': `continue:${entry.title.id}`, 'aria-label': entry.left || entry.badge ? t('browse.cards.resume-detail', { name: entry.title.name, detail: (entry.left || entry.badge)! }) : t('browse.cards.resume', { name: entry.title.name }) },
    frame,
    h('span', { class: 'card-text' }, h('span', { class: 'card-title large' }, entry.title.name), h('span', { class: 'card-sub' }, entry.sub)),
  );
  card.addEventListener('click', onPlay);
  return guardCard(card, entry.title);
}

/**
 * A card's logo, let go of (`letGo`) while its card is out of reach before the logo came, and asked for again when
 * the card comes near: as the backdrops are (`loadAhead`). Watched by its card, as a logo has no box of its own until
 * it shows. Without this a fast flick down Crimson's grid left every logo it went by downloading, so the backdrops on
 * screen when it stopped waited behind them, blank for seconds.
 */
let logoReach: IntersectionObserver | null = null;
const logoOf = new WeakMap<Element, HTMLImageElement>();
function keepWhileNear(card: Element, img: HTMLImageElement): void {
  logoReach ??= nearObserver(
    (entries) => {
      for (const entry of entries) {
        const logo = logoOf.get(entry.target);
        if (!logo) continue;
        if (entry.isIntersecting) inReach.add(entry.target);
        else inReach.delete(entry.target);
        if (entry.isIntersecting) {
          if (isFlying()) holdForLanding(logo);
          else takeBack(logo);
        } else if (!logo.complete) letGo(logo);
      }
    },
    '100% 0px',
    '0px 50%',
  );
  logoOf.set(card, img);
  logoReach.observe(card);
  const settle = () => {
    if (!img.hasAttribute('src')) return;
    logoReach?.unobserve(card);
    logoOf.delete(card);
  };
  img.addEventListener('load', settle, { once: true });
  img.addEventListener('error', settle, { once: true });
}

/** Loads (or looks up) each card's logo once the card nears the screen, so a long rail or grid only asks for the ones seen. */
let nearScreen: IntersectionObserver[] | null = null;
const logoWhenNear = new WeakMap<Element, () => void>();
function onceNear(el: Element, run: () => void): void {
  const seen: IntersectionObserverCallback = (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      for (const observer of nearScreen!) observer.unobserve(entry.target);
      logoWhenNear.get(entry.target)?.();
      logoWhenNear.delete(entry.target);
    }
  };
  // The window, and the outlet pages scroll in (lib/near-view.ts); the scroll margin reaches past a rail's own edge.
  nearScreen ??= [new IntersectionObserver(seen, { rootMargin: '0px 400px' }), nearObserver(seen, '0px 400px', '0px 400px')];
  logoWhenNear.set(el, run);
  for (const observer of nearScreen) observer.observe(el);
}

/**
 * A logo card (Settings → Appearance → Card shape: Landscape): the title's
 * 16:9 backdrop under a shade that deepens towards the bottom, with its logo
 * set large on the bottom corner, or its name in the display face while
 * there's no logo (and with logos off). Nothing else is written on or under
 * it: name, year and genre are said only to screen readers, and a corner
 * badge ("New episode", "New season", "Recently added") is the one label.
 * Without a backdrop the poster, blurred, fills the frame with the poster
 * itself on top.
 *
 * `lookUpLogo`: when the title carries no logo, look one up (its full
 * details, cached) once the card nears the screen. Rails that always did
 * (Home's, a title page's More like this) ask for it; 'in-rail' asks only
 * when the card is in a rail by then (rooms/title-card.ts), so grids don't,
 * and scrolling a long one doesn't ask for every title's details.
 */
export function landscapeCard(title: Title, onOpen: () => void, options: CardOptions & { lookUpLogo?: boolean | 'in-rail'; stillSizes?: string } = {}): HTMLElement {
  const logo = h('span', { class: 'landscape-logo', 'aria-hidden': 'true' }, h('span', { class: 'landscape-logo-name' }, title.name));
  const still = backdropImage(title, 'art');
  // A rail card is 273 px (`--landscape-width`), a grid's column wider: up to about 480 px.
  sizedBackdrop(still, options.stillSizes ?? '480px');
  const frame = h(
    'span',
    { class: 'frame still-frame' },
    h('span', { class: 'no-art', 'aria-hidden': 'true' }),
    still,
    !title.background && title.poster ? artImage(title.poster, 'art still-poster') : '',
    h('span', { class: 'still-shade' }),
    logo,
  );
  frameMarks(frame, title, options, 'still-progress', true);
  const scores = scoresFor(title);
  // A logo card's score sits in the top corner, under a watched check (styles.css).
  const overlay = scoresOverlay(scores);
  if (overlay) cornerStack(frame).append(overlay);
  const card = h('button', { class: 'card landscape-card', title: title.name, 'data-focus-id': `poster:${title.id}` }, frame, cardText(title, options));
  describeScores(card, scores);
  const showLogo = (src: string) => {
    // Not the browser's lazy loading: the image stays hidden until it loads (styles.css), and a hidden lazy image never would.
    const img = logoImage(src, 'landscape-logo-img');
    img.addEventListener(
      'load',
      () => {
        card.classList.add('has-logo');
        // A logo that fades into the backdrop gets a deeper shade (not over a poster, which has its own blur).
        if (still instanceof HTMLImageElement && !still.classList.contains('art-blurred')) markFaintLogo(card, frame, still, img, src);
      },
      { once: true },
    );
    img.addEventListener(
      'error',
      () => {
        card.classList.remove('has-logo');
        img.remove();
      },
      { once: true },
    );
    // During a fast flick the logo waits, as the backdrops do, until it slows (taken back with its card near).
    if (isFlying()) holdForLanding(img);
    logo.append(img);
    keepWhileNear(card, img);
  };
  const known = knownLogo(title);
  if (known) onceNear(card, () => showLogo(known));
  else if (options.lookUpLogo)
    onceNear(card, () => {
      if (options.lookUpLogo === 'in-rail' && !card.closest('.rail-track')) return;
      void findLogo(title).then((src) => src && showLogo(src));
    });
  return finishCard(card, title, onOpen, options);
}

/** Placeholders shaped like a grid's cards in the card shape, while a page of them loads. */
export function gridSkeletons(count: number): HTMLElement[] {
  return Array.from({ length: count }, () => (appearance().rowStyle === 'landscape' ? landscapeSkeleton() : h('div', { class: 'poster-skeleton', 'aria-hidden': 'true' }, h('div', { class: 'skeleton poster-frame' }), h('div', { class: 'skeleton line' }))));
}

const landscapeSkeleton = () => h('div', { class: 'poster-skeleton landscape-skeleton', 'aria-hidden': 'true' }, h('div', { class: 'skeleton still-frame' }), h('div', { class: 'skeleton line short' }));

export function rankedCard(title: Title, rank: number, onOpen: () => void): HTMLElement {
  const frame = h('span', { class: 'frame ranked-frame' }, title.poster ? artImage(title.poster, 'art') : '', h('span', { class: 'ranked-title' }, title.name));
  // The rank badge some themes show in the corner (crimson.css); hidden otherwise. A watched check stacks under it.
  cornerStack(frame).append(h('span', { class: 'rank-badge', 'aria-hidden': 'true' }, t('browse.cards.top-badge', { rank })));
  const card = h(
    'button',
    // No title: the name shows whole on the poster, so a tooltip only repeated it over the next card.
    { class: 'card ranked-card', 'aria-label': t('browse.cards.ranked', { rank, name: title.name }), 'data-focus-id': `ranked:${title.id}` },
    h('span', { class: 'rank', 'aria-hidden': 'true', 'data-rank': String(rank) }, String(rank)),
    frame,
  );
  card.addEventListener('click', onOpen);
  cardTitles.set(card, title);
  markWatched(card, title);
  return guardCard(withHoverInfo(card, title), title);
}

export function genreTile(genre: { name: string; hue: number }, onOpen: () => void): HTMLElement {
  const tile = withHue(h('button', { class: 'genre-tile' }, h('span', { class: 'genre-name' }, genre.name)), genre.hue);
  tile.addEventListener('click', onOpen);
  return tile;
}

interface RailOptions {
  title: string;
  source?: string | undefined;
  onSeeAll?: (() => void) | undefined;
  variant?: string;
  /** Lets a failed row offer "Fix in Settings" when a saved sign-in or key (TMDB's) stopped working. */
  go?: ((room: string) => void) | undefined;
  /**
   * A heading in two parts, the lead-in small over the name ("Because you watched" / "The Office"), with a
   * small picture of what it's about before them. `title` still names the row (and reads the same).
   */
  lead?: { kicker: string; name: string; art?: string | undefined } | undefined;
}

/**
 * A Top 10 row's heading, with a leading "Top 10" in a span of its own so a
 * theme can set it apart (styles.css, data-theme-style); the text reads the
 * same. Headings that don't start that way stay one piece.
 */
function headingParts(options: RailOptions): (string | HTMLElement)[] {
  if (options.lead) return [h('span', { class: 'rail-heading-kicker' }, options.lead.kicker), ' ', h('span', { class: 'rail-heading-name' }, options.lead.name)];
  const top = options.variant === 'ranked' ? splitTopTen(options.title) : null;
  return top ? [h('span', { class: 'rail-heading-top' }, top[0]), ' ', h('span', { class: 'rail-heading-rest' }, top[1])] : [options.title];
}

function railShell(options: RailOptions, track: HTMLElement): HTMLElement {
  const scrollButton = (dir: 1 | -1) => {
    const button = h('button', { class: 'rail-scroll', title: dir > 0 ? t('browse.cards.scroll-right') : t('browse.cards.scroll-left'), tabindex: '-1' }, icon(dir > 0 ? 'chevronRight' : 'chevronLeft'));
    button.addEventListener('click', () => scrollRow(track, dir));
    return button;
  };
  const controls = h('div', { class: 'rail-controls' });
  if (options.onSeeAll) {
    const seeAll = h('button', { class: 'see-all', 'data-nav-axis': 'horizontal' }, t('browse.cards.see-all'));
    seeAll.addEventListener('click', options.onSeeAll);
    controls.append(seeAll);
  }
  controls.append(h('span', { class: 'rail-arrows', 'data-nav-skip': true }, scrollButton(-1), scrollButton(1)));

  return h(
    'section',
    // Back finds a card redrawn meanwhile in the same rail, not the same title in another (app/router.ts).
    { class: 'rail', 'data-focus-scope': `rail:${options.title}` },
    h(
      'div',
      { class: 'rail-header' },
      h(
        'div',
        { class: options.lead ? 'rail-titles rail-titles-lead' : 'rail-titles' },
        options.lead?.art ? h('span', { class: 'rail-lead-art', 'aria-hidden': 'true' }, artImage(options.lead.art, 'art')) : '',
        h('h2', { class: 'rail-heading' }, ...headingParts(options)),
        options.source ? h('span', { class: 'rail-source' }, options.source) : '',
      ),
      controls,
    ),
    track,
  );
}

/**
 * "See all" as the rail's last tile, shaped like its cards, so a remote or a
 * controller reaching the end of a row goes on to it instead of back up to
 * the heading's button. Only for rails with "See all" and something in them.
 */
function seeAllTile(options: RailOptions, cards: readonly HTMLElement[]): HTMLElement[] {
  const seeAll = options.onSeeAll;
  const first = cards[0];
  if (!seeAll || !first) return [];
  const shape = first.matches('.landscape-card, .continue-card') ? 'landscape' : first.matches('.ranked-card') ? 'ranked' : first.matches('.poster-card') ? 'poster' : null;
  if (!shape) return [];
  // Prefixed: a bare `poster` class picked up the detail page's `.poster` rule (width: 100%), which made the tile as wide as the row and, at 2:3, the row thousands of pixels tall.
  const tile = h(
    'button',
    { class: `see-all-tile see-all-${shape}`, 'aria-label': t('pages.see-all.label', { name: options.title }), 'data-focus-id': `see-all:${options.title}` },
    h('span', { class: 'see-all-tile-frame' }, h('span', { class: 'see-all-tile-icon', 'aria-hidden': 'true' }, icon('chevronRight')), h('span', { class: 'see-all-tile-text' }, t('browse.cards.see-all'))),
  );
  tile.addEventListener('click', seeAll);
  return [tile];
}

/**
 * A titled rail. The scroll arrows are a pointer convenience; keyboard and
 * controller users move along the rail with the arrow keys.
 */
export function rail(options: RailOptions & { cards: HTMLElement[] }): HTMLElement {
  return railShell(options, scrollFade(h('div', { class: `rail-track ${options.variant ?? ''}`.trim() }, ...options.cards, ...seeAllTile(options, options.cards))));
}

/** Rows folded into another row's error box (same page, same reason), rerun by its Retry. */
const failureGroups = new WeakMap<HTMLElement, Set<() => void>>();

/** A row already showing this failure (`group`: its error's code) on the same page (the view the outlet holds, or the whole document). */
function sameFailure(section: HTMLElement, group: string): HTMLElement | undefined {
  let view: HTMLElement = section;
  while (view.parentElement && !view.parentElement.classList.contains('outlet')) view = view.parentElement;
  return [...view.querySelectorAll<HTMLElement>('.rail-error[data-group]')].find((box) => box.dataset.group === group && !box.closest('.rail[hidden]'));
}

/**
 * Folds `section`'s row into `lead`'s box: the box speaks for every row now, so it drops its row's name and its
 * heading. It sits where the first of them is on the page (rows fail in any order): true when that's `section`,
 * which then shows the box, and the row that held it hides.
 */
function joinFailure(lead: HTMLElement, rerun: () => void, section: HTMLElement): boolean {
  let joined = failureGroups.get(lead);
  if (!joined) failureGroups.set(lead, (joined = new Set()));
  joined.add(rerun);
  const title = lead.querySelector('.rail-error-title');
  if (title) title.textContent = t('browse.cards.rows-failed');
  const detail = lead.querySelector('.muted');
  if (detail) detail.textContent = lead.dataset.reason ?? '';
  const holder = lead.closest<HTMLElement>('.rail');
  const moves = !!holder && !!(section.compareDocumentPosition(holder) & Node.DOCUMENT_POSITION_FOLLOWING);
  if (moves) holder.hidden = true;
  const header = (moves ? section : holder)?.querySelector<HTMLElement>(':scope > .rail-header');
  if (header) header.hidden = true;
  return moves;
}

/**
 * A rail whose cards load asynchronously. Shows skeletons shaped like the
 * final cards, hides itself if the catalog comes back empty (or, with `empty`,
 * says so: a row the person just asked for mustn't vanish without a word), and
 * on failure shows an inline error with Retry that doesn't affect other rails.
 */
export function asyncRail(options: RailOptions & { load: () => Promise<HTMLElement[]>; empty?: { title: string; detail?: string } | undefined }): HTMLElement {
  const track = scrollFade(h('div', { class: `rail-track ${options.variant ?? ''}`.trim(), 'aria-busy': 'true' }));
  const section = railShell(options, track);

  const header = section.querySelector<HTMLElement>(':scope > .rail-header');
  function run(): void {
    // Shown again for a row that stayed hidden while offline (or folded into another row's error).
    section.hidden = false;
    if (header) header.hidden = false;
    track.setAttribute('aria-busy', 'true');
    placeholders();
    options
      .load()
      // Rows wait briefly for the profile's content limit, so they don't shrink as ratings arrive.
      .then((cards) => settleCards(cards))
      .then((cards) => {
        const { empty } = options;
        if (!cards.length && empty) {
          const box = h('div', { class: 'rail-error rail-empty' }, h('span', { class: 'rail-error-title' }, empty.title), empty.detail ? h('span', { class: 'muted' }, empty.detail) : '');
          loaded(() => track.replaceChildren(box));
          return;
        }
        section.hidden = cards.length === 0;
        loaded(() => track.replaceChildren(...cards, ...seeAllTile(options, cards)));
      })
      .catch((err: unknown) => {
        const found = classify(err);
        if (rowErrorHidden(found)) {
          // The offline banner says it once for every row: this one stays empty until the connection is back.
          loaded(() => track.replaceChildren());
          section.hidden = true;
          retryWhenOnline(section, run);
          return;
        }
        const signedOut = found.cause === 'signed-out';
        // Offline, every rail fails together: "Other rails aren't affected" would be wrong.
        const reason = errorText(err);
        // Another row on this page already failed the same way (TMDB down takes all of TMDB's rows): this one joins
        // its box instead of repeating it, and comes back with its Retry.
        // Only a coded failure, whose words name the service (err.tmdb.unreachable: "Couldn't reach TMDB"): rows from
        // different addons timing out with the same plain words stay apart, each naming its row. Not a key TMDB stopped
        // accepting either: that box offers Settings, not Retry, so a row folded into it wouldn't come back.
        const code = signedOut ? null : errorCode(err);
        // The whole code, its details too: two servers failing with different statuses aren't the same failure.
        const group = code ? `${code.name}|${JSON.stringify(code.params)}` : null;
        const lead = group ? sameFailure(section, group) : undefined;
        if (lead) {
          // Moving the box (or hiding the row it was in) drops focus from its Try again, if it had it: it's given back.
          const focused = lead.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
          const holds = joinFailure(lead, run, section);
          loaded(() => (holds ? track.replaceChildren(lead) : track.replaceChildren()));
          focused?.focus({ preventScroll: true });
          section.hidden = !holds;
          return;
        }
        const retry = () => {
          const joined = failureGroups.get(box);
          failureGroups.delete(box);
          run();
          joined?.forEach((rerun) => rerun());
        };
        // Retry can't renew a key TMDB stopped accepting: Settings can (as `errorState` offers).
        let action: HTMLElement;
        if (signedOut && found.service && options.go) action = fixButton(found.service, options.go);
        else {
          action = h('button', { class: 'button' }, t('browse.search.retry'));
          action.addEventListener('click', retry);
        }
        const box = h('div', { class: 'rail-error', 'data-group': group ?? false, 'data-reason': reason }, h('span', { class: 'rail-error-title' }, t('browse.service.failed', { name: options.title })), h('span', { class: 'muted' }, isOffline() ? reason : t('browse.cards.rail-error', { reason })), action);
        loaded(() => track.replaceChildren(box));
        // The message, not the track: once a retry replaces it, a pending automatic one is dropped.
        // An expired sign-in won't fix itself, so it isn't retried on a timer.
        if (!signedOut) retryWhenOnline(box, retry);
      })
      .finally(() => track.removeAttribute('aria-busy'));
  }
  /**
   * Skeletons while the row loads. The row is a stop for the arrows meanwhile (spatial.ts `data-nav-stop`;
   * not for Tab), so holding Down waits there rather than skipping every row still loading.
   */
  function placeholders(): void {
    track.replaceChildren(...Array.from({ length: 8 }, () => skeletonCard(options.variant)));
    track.dataset.navStop = '';
    track.tabIndex = -1;
  }
  /** Fills the row; if it held focus while loading, focus goes on to its first card (or the Retry), where the ring was. */
  function loaded(fill: () => void): void {
    const focused = document.activeElement === track;
    delete track.dataset.navStop;
    track.removeAttribute('tabindex');
    fill();
    if (focused && !section.hidden) track.querySelector<HTMLElement>('button, a[href]')?.focus({ preventScroll: true });
  }
  run();
  return section;
}

/** Whether Play on a card picks up part way (a film or an episode left part way, unless Resume is Start over). */
const resumes = (title: Title): boolean => !startsOver() && resumingVideoId(title.id) !== undefined;
const playLabel = (title: Title): string => t(resumes(title) ? 'titles.actions.resume' : 'titles.actions.play');

/** Spotlight cards' Play pills and their titles: the rows they're in are kept (Discover, Home), not drawn again. */
const playPills = new WeakMap<HTMLElement, Title>();
let relabeling = false;

/** Says Resume or Play again on the pills in `root`, as watching (or the Resume setting) now has it. */
function relabel(root: ParentNode): void {
  for (const pill of root.querySelectorAll<HTMLElement>('.spotlight-pill.play')) {
    const title = playPills.get(pill);
    const label = pill.lastChild;
    if (title && label instanceof Text) label.data = playLabel(title);
  }
}

function relabelOnChange(): void {
  if (relabeling) return;
  relabeling = true;
  onWatchChange(() => relabel(document));
  // And a page shown again, for what changed while it was away (the Resume setting, in Settings). VIEW_SHOWN doesn't
  // bubble, but capture still sees it on its way to the view.
  document.addEventListener(VIEW_SHOWN, (event) => event.target instanceof Element && relabel(event.target), true);
}

/**
 * A spotlight card: a wide still with the title's logo low on the art and Play / Details pills under it, for the
 * one big row among smaller ones (Discover's themed rows, a Home row set to Spotlight). The card is a landscape card,
 * so focus, the menu, marks and Enter (its details) work as on every other; the pills are for the mouse, as the
 * quick buttons are (card-actions.ts), so the card stays one stop for the keyboard and a remote.
 */
export function spotlightCard(title: Title, onOpen: () => void, onPlay?: () => void): HTMLElement {
  // As wide as `.rail-track.spotlight` makes it (styles.css `--spotlight-width`).
  const card = landscapeCard(title, onOpen, { lookUpLogo: true, stillSizes: 'clamp(340px, 38vw, 720px)' });
  card.classList.add('spotlight-card');
  const pill = (className: string, label: string, glyph: SVGSVGElement | '', run?: () => void) => {
    // Not a <button>: the card is one, and buttons can't hold buttons.
    const el = h('span', { class: `spotlight-pill ${className}` }, glyph, label);
    if (run)
      el.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      });
    return el;
  };
  const playPill = () => {
    const el = pill('play', playLabel(title), icon('play'), onPlay);
    playPills.set(el, title);
    relabelOnChange();
    return el;
  };
  card.querySelector('.frame')?.append(
    h('span', { class: 'spotlight-actions', 'aria-hidden': 'true', 'data-nav-skip': true }, onPlay ? playPill() : '', pill('details', t('browse.hero.details'), '')),
  );
  return card;
}

/** A rail's placeholder: shaped by its variant, or by the card shape for rails of browsing cards ('posters' keeps posters). */
function skeletonCard(variant?: string): HTMLElement {
  if (variant === 'ranked') return h('div', { class: 'skeleton ranked-skeleton', 'aria-hidden': 'true' });
  if (variant === 'continue' || variant === 'spotlight' || (variant === undefined && appearance().rowStyle === 'landscape')) return landscapeSkeleton();
  return h('div', { class: 'poster-skeleton', 'aria-hidden': 'true' }, h('div', { class: 'skeleton poster-frame' }), h('div', { class: 'skeleton line' }), h('div', { class: 'skeleton line short' }));
}
