/**
 * Hover info: resting the mouse on a poster for a moment shows a small panel
 * beside it with the title's rating, year, runtime, genres and overview.
 * Mouse only (keyboard and controller users have the title page a press
 * away); off in Settings → Appearance → Details on hover.
 */
import { VIEW_SHOWN } from '../app/router';
import { h } from '../lib/dom';
import { settings } from '../lib/ipc';
import { isRtl } from '../i18n';
import { reducedMotion } from '../theme/appearance';
import { loadMeta } from '../catalog/service';
import type { Title } from '../catalog/titles';
import { titleMeta } from './cards';
import { drawPreview, previewWanted } from './hover-preview';

export const HOVER_INFO_KEY = 'browse.hover-info';
const DELAY_MS = 550;
const GAP = 12;

let enabled = true;
void settings
  .get(HOVER_INFO_KEY)
  .then((v) => (enabled = v !== false))
  .catch(() => {});

export function setHoverInfo(on: boolean): void {
  enabled = on;
  if (!on) hide();
}

let panel: HTMLElement | undefined;
let timer: number | undefined;
/** The card the panel (or its pending timer) belongs to. */
let owner: HTMLElement | undefined;
/** Watches for the owner leaving the page while the panel shows. */
let removal: MutationObserver | undefined;

function hide(): void {
  window.clearTimeout(timer);
  timer = undefined;
  removal?.disconnect();
  removal = undefined;
  panel?.remove();
  panel = undefined;
  owner = undefined;
}

function show(card: HTMLElement, title: Title): void {
  hide();
  if (!card.isConnected) return;
  owner = card;
  draw(card, title);
  // A card that is removed or re-rendered under a resting mouse never gets a
  // pointerleave (rows refreshing, the router swapping the page out), so the
  // panel would stay behind on its own.
  removal = new MutationObserver(() => {
    if (!card.isConnected) hide();
  });
  removal.observe(document.body, { childList: true, subtree: true });
  // Some rows (Letterboxd, TMDB) carry just a name and year: the full details fill the panel in.
  if (!title.description) {
    const shown = panel;
    void loadMeta(title.type, title.id)
      .then((full) => {
        if (full && panel === shown && card.isConnected) draw(card, { ...title, ...full, name: title.name });
      })
      .catch(() => {});
  }
}

function draw(card: HTMLElement, title: Title): void {
  panel?.remove();
  // The Crimson theme: the card grows into a preview over itself (hover-preview.ts), which the mouse can move onto.
  if (previewWanted()) {
    panel = drawPreview(card, title, hide);
    panel.addEventListener('pointerleave', (event) => {
      if (!(event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) hide();
    });
    return;
  }
  const meta = titleMeta(title);
  panel = h(
    'div',
    { class: 'hover-info', role: 'tooltip' },
    h('span', { class: 'hover-info-title' }, title.name),
    meta.length ? h('div', { class: 'hover-info-meta' }, ...meta) : '',
    title.description ? h('p', { class: 'hover-info-desc' }, title.description) : '',
  );
  document.body.append(panel);
  // Beside the poster, after it in reading order when there's room, else on the other side; kept inside the window.
  const rect = card.getBoundingClientRect();
  // Its drawn size: wider on a 1440p screen and up (styles.css).
  const { height, width } = panel.getBoundingClientRect();
  const fitsRight = rect.right + GAP + width <= innerWidth - 8;
  const right = isRtl() ? fitsRight && rect.left - GAP - width < 8 : fitsRight;
  const left = right ? rect.right + GAP : Math.max(8, rect.left - GAP - width);
  // A menu floating along the bottom of the window (the dock placed at the bottom) isn't covered either.
  const nav = document.querySelector('.nav')?.getBoundingClientRect();
  const floor = nav && nav.height && nav.top > innerHeight / 2 && nav.left < left + width && nav.right > left ? nav.top : innerHeight;
  const top = Math.min(Math.max(8, rect.top), floor - height - 8);
  panel.style.setProperty('--x', `${left}px`);
  panel.style.setProperty('--y', `${top}px`);
}

/** Shows `title`'s details beside `card` while the mouse rests on it. */
export function withHoverInfo<T extends HTMLElement>(card: T, title: Title): T {
  card.addEventListener('pointerenter', (event) => {
    // Read by the app's tooltip (tooltips.ts): with the panel or preview coming, the card's name bubble stays away;
    // both showed at once, overlapping.
    card.dataset.hoverInfo = enabled ? 'on' : 'off';
    if (!enabled || event.pointerType !== 'mouse') return;
    hide();
    owner = card;
    timer = window.setTimeout(() => show(card, title), DELAY_MS);
  });
  // Onto the preview drawn over the card isn't leaving it.
  card.addEventListener('pointerleave', (event) => {
    if (panel && event.relatedTarget instanceof Node && panel.contains(event.relatedTarget)) return;
    hide();
  });
  card.addEventListener('pointerdown', hide);
  return card;
}

// Anything that moves the page or leaves it takes the panel away.
document.addEventListener('scroll', hide, { capture: true, passive: true });
// Crimson's preview sits over the page, outside anything that scrolls, so a wheel turned over it
// scrolled nothing and the page stopped dead under a resting mouse. The wheel takes it away and
// scrolls what's under it instead.
document.addEventListener(
  'wheel',
  (event) => {
    if (!panel || !(event.target instanceof Node) || !panel.contains(event.target)) return;
    hide();
    aim = undefined;
    // Ctrl+wheel zooms, not scrolls.
    if (!event.ctrlKey) scrollUnder(event);
    followSpin();
  },
  { capture: true, passive: true },
);

/**
 * The browser picks what a turn of the wheel scrolls once, at its first notch: over the preview, nothing. So the
 * rest of that turn scrolled nothing either, the preview gone or not (the page moved one notch, then stopped until
 * the wheel rested). Until it rests, Orbit scrolls for each notch itself (and holds the browser's own back, so a
 * notch the browser does take isn't scrolled twice).
 */
function followSpin(): void {
  window.clearTimeout(spinTimer);
  spinTimer = window.setTimeout(endSpin, SPIN_REST_MS);
  document.addEventListener('wheel', spinNotch, { capture: true, passive: false });
}
let spinTimer: number | undefined;
/** How long the wheel rests before the browser takes a turn of it afresh. */
const SPIN_REST_MS = 500;
function spinNotch(event: WheelEvent): void {
  followSpin();
  if (event.ctrlKey) return;
  event.preventDefault();
  scrollUnder(event);
}
function endSpin(): void {
  window.clearTimeout(spinTimer);
  spinTimer = undefined;
  aim = undefined;
  document.removeEventListener('wheel', spinNotch, { capture: true });
}

/**
 * Scrolls whatever scrolls under the wheel's spot, as the wheel would have: smoothly (unless motion is reduced),
 * Shift+wheel sideways, and on to the next thing out when the nearest is already at its end that way.
 */
function scrollUnder(event: WheelEvent): void {
  const line = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 40 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? innerHeight : 1;
  // Shift turns the wheel sideways (the browser does so itself only for a wheel that isn't over something else).
  const sideways = event.shiftKey && !event.deltaX;
  const top = sideways ? 0 : event.deltaY * line;
  const left = (sideways ? event.deltaY : event.deltaX) * line;
  for (let el = document.elementFromPoint(event.clientX, event.clientY); el; el = el.parentElement) {
    const style = getComputedStyle(el);
    const down = !!top && /(auto|scroll)/.test(style.overflowY) && canScroll(el.scrollTop, top, 0, el.scrollHeight - el.clientHeight);
    const wide = el.scrollWidth - el.clientWidth;
    // Right to left, scrollLeft runs from 0 at the start down to minus the width.
    const across = !!left && /(auto|scroll)/.test(style.overflowX) && (style.direction === 'rtl' ? canScroll(el.scrollLeft, left, -wide, 0) : canScroll(el.scrollLeft, left, 0, wide));
    if (down || across) {
      // Mid-glide, a notch adds to where the glide is headed: a new glide from where it is now would drop the rest.
      const from = aim?.el === el ? aim : { top: el.scrollTop, left: el.scrollLeft };
      const to = {
        top: down ? clamp(from.top + top, 0, el.scrollHeight - el.clientHeight) : from.top,
        left: !across ? from.left : style.direction === 'rtl' ? clamp(from.left + left, -wide, 0) : clamp(from.left + left, 0, wide),
      };
      aim = { el, ...to };
      el.scrollTo({ ...to, behavior: reducedMotion() ? 'instant' : 'smooth' });
      return;
    }
  }
}
/** Where the glide `scrollUnder` last started is headed, for the turn of the wheel it belongs to. */
let aim: { el: Element; top: number; left: number } | undefined;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Whether `at` can move by `delta` within [min, max] (a pixel's slack for fractional scroll positions). */
const canScroll = (at: number, delta: number, min: number, max: number) => max - min > 1 && (delta > 0 ? at < max - 1 : at > min + 1);
window.addEventListener('blur', hide);
document.addEventListener('keydown', hide, { capture: true });
// VIEW_SHOWN doesn't bubble, but capture still sees it on its way to the view.
document.addEventListener(VIEW_SHOWN, hide, { capture: true });
// Focus moving elsewhere (a menu opening, a page focusing its first control) means attention left the card.
document.addEventListener(
  'focusin',
  (event) => {
    if (owner && !(event.target instanceof Node && (owner.contains(event.target) || panel?.contains(event.target)))) hide();
  },
  { capture: true },
);
