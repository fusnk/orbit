/**
 * Rows of cards scroll sideways when grabbed with the left mouse button and dragged, as a touch screen's do:
 * the row follows the pointer, a flick carries it on and it comes to rest with a card on the row's start line.
 * Only rows (pages keep the wheel), only the mouse (touch scrolls natively) and only past a small movement, so
 * a plain click on a card still opens it, and a drag never does.
 *
 * One listener waits for a press; the rest is added for that press only and taken away after it, so an idle
 * window runs nothing.
 */
import { VIEW_HIDDEN, VIEW_SHOWN } from '../app/router';
import { clamp, scrollRange } from '../app/glide';
import { reducedMotion } from '../theme/appearance';

/** The rows that drag: poster and landscape rows, the cast and the title page's videos and pictures. */
const ROWS = '.rail-track, .cast-row, .media-row';
/** Presses that are someone typing, sliding or choosing, not grabbing the row. */
const NOT_A_GRAB = 'input, textarea, select, [contenteditable]:not([contenteditable="false"]), .slider, [role="slider"]';
/** Moves within this (the --space-2 token) are still a click. */
const THRESHOLD_TOKEN = '--space-2';
/** How fast a flick slows down (pixels a millisecond, each millisecond). */
const FRICTION = 0.004;
/** Only the last moves count toward a flick's speed: a pause before letting go means no flick. */
const VELOCITY_WINDOW_MS = 80;
/** The glide to rest: quick for a small correction, longer for a flick, never long. */
const MIN_GLIDE_MS = 280;
const MAX_GLIDE_MS = 620;

interface Sample {
  x: number;
  t: number;
}

/** The pointer's speed along x (pixels a millisecond) over its last moves; 0 when it had stopped before `now`. */
export function releaseVelocity(samples: readonly Sample[], now: number): number {
  const recent = samples.filter((s) => now - s.t <= VELOCITY_WINDOW_MS);
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const dt = last.t - first.t;
  return dt > 0 ? (last.x - first.x) / dt : 0;
}

/** How far a flick at `velocity` (pointer pixels a millisecond) carries the row's scroll position on. */
export function flickDistance(velocity: number): number {
  // The row moves against the pointer: dragging right scrolls back toward the start.
  return -(velocity * Math.abs(velocity)) / (2 * FRICTION);
}

/** The resting place nearest `wanted` among the card stops and the row's two ends, within `range`. */
export function restingPlace(wanted: number, stops: readonly number[], range: readonly [number, number]): number {
  const at = clamp(wanted, range);
  let best = at;
  let bestGap = Infinity;
  for (const stop of [...stops.map((s) => clamp(s, range)), range[0], range[1]]) {
    const gap = Math.abs(stop - at);
    if (gap < bestGap) {
      best = stop;
      bestGap = gap;
    }
  }
  return best;
}

/** How long the glide to rest takes for `distance` pixels. */
export function glideDuration(distance: number): number {
  return Math.max(MIN_GLIDE_MS, Math.min(MAX_GLIDE_MS, 260 + Math.abs(distance) * 0.45));
}

/** Where each card's start meets the row's start line (its scroll padding), as scroll positions. */
function cardStops(row: HTMLElement, rtl: boolean): number[] {
  const box = row.getBoundingClientRect();
  const style = getComputedStyle(row);
  const pad = parseFloat(rtl ? style.scrollPaddingRight : style.scrollPaddingLeft) || 0;
  const line = rtl ? box.right - row.clientLeft - pad : box.left + row.clientLeft + pad;
  const stops: number[] = [];
  for (const card of row.children) {
    const r = card.getBoundingClientRect();
    if (r.width) stops.push(row.scrollLeft + (rtl ? r.right : r.left) - line);
  }
  return stops;
}

interface Press {
  row: HTMLElement;
  pointerId: number;
  startX: number;
  startY: number;
  startScroll: number;
  threshold: number;
  dragging: boolean;
  samples: Sample[];
}

let press: Press | null = null;
/** The row whose click the browser sends after a drag's release: that isn't a click on a card in it. */
let swallowClick: HTMLElement | null = null;
let glideFrame = 0;

function stopGlide(): void {
  if (glideFrame) cancelAnimationFrame(glideFrame);
  glideFrame = 0;
}

/** Eases `row` to `target` (a cubic ease-out, so it leaves at speed and settles softly). */
function glideTo(row: HTMLElement, target: number): void {
  stopGlide();
  const start = row.scrollLeft;
  const distance = target - start;
  if (Math.abs(distance) < 0.5) return;
  if (reducedMotion()) {
    row.scrollLeft = target;
    return;
  }
  const began = performance.now();
  const duration = glideDuration(distance);
  const step = (now: number) => {
    if (!row.isConnected) {
      glideFrame = 0;
      return;
    }
    const t = Math.min(1, (now - began) / duration);
    row.scrollLeft = start + distance * (1 - (1 - t) ** 3);
    glideFrame = t < 1 ? requestAnimationFrame(step) : 0;
  };
  glideFrame = requestAnimationFrame(step);
}

function onMove(event: PointerEvent): void {
  const p = press;
  if (!p || event.pointerId !== p.pointerId) return;
  // The button came up where we didn't hear it: never left holding the row.
  if (!(event.buttons & 1)) {
    end(false);
    return;
  }
  const dx = event.clientX - p.startX;
  if (!p.dragging) {
    const dy = event.clientY - p.startY;
    if (Math.abs(dx) < p.threshold && Math.abs(dy) < p.threshold) return;
    // Up or down first: not a grab of the row (and the page has the wheel for that).
    if (Math.abs(dy) >= Math.abs(dx)) {
      release();
      return;
    }
    p.dragging = true;
    swallowClick = p.row;
    // Captured, the row has the pointer: the card under it loses its hover (no lift, no details) until the release.
    try {
      p.row.setPointerCapture(p.pointerId);
    } catch {
      // The pointer is already gone; the next move or the release ends the press.
    }
    p.row.classList.add('drag-scrolling');
    window.getSelection()?.removeAllRanges();
  }
  // 1:1 with the pointer from where it was pressed, so the threshold doesn't leave the row behind it.
  p.row.scrollLeft = p.startScroll - dx;
  const now = event.timeStamp;
  p.samples.push({ x: event.clientX, t: now });
  while (p.samples.length > 2 && now - p.samples[0]!.t > VELOCITY_WINDOW_MS) p.samples.shift();
}

function onUp(event: PointerEvent): void {
  if (press && event.pointerId === press.pointerId) end(true, event.timeStamp, true);
}

/** Ends the press; a drag comes to rest on a card (carried on by a flick when `fling`). */
function end(fling: boolean, now = performance.now(), released = false): void {
  const p = press;
  if (!p) return;
  release(released);
  if (!p.dragging) return;
  const rtl = getComputedStyle(p.row).direction === 'rtl';
  const range = scrollRange({ scroll: p.row.scrollWidth, client: p.row.clientWidth }, rtl);
  const carry = fling && !reducedMotion() ? flickDistance(releaseVelocity(p.samples, now)) : 0;
  glideTo(p.row, restingPlace(p.row.scrollLeft + carry, cardStops(p.row, rtl), range));
}

/** Lets go of the row and stops listening for this press (`released`: the button is up). */
function release(released = false): void {
  const p = press;
  if (!p) return;
  press = null;
  p.row.classList.remove('drag-scrolling');
  if (p.row.hasPointerCapture(p.pointerId)) p.row.releasePointerCapture(p.pointerId);
  document.removeEventListener('pointermove', onMove, true);
  document.removeEventListener('pointerup', onUp, true);
  document.removeEventListener('pointercancel', onCancel, true);
  document.removeEventListener('keydown', onKey, true);
  document.removeEventListener('dragstart', onDragStart, true);
  window.removeEventListener('blur', onCancel);
  p.row.removeEventListener('lostpointercapture', onCancel);
  if (!swallowClick) return;
  // The click that follows the button coming up is still to come; one after it is a new click. Let go of by
  // Escape or another window, the button is still down: its click comes when it does come up.
  document.removeEventListener('pointerup', clearSoon, true);
  if (released) clearSoon();
  else document.addEventListener('pointerup', clearSoon, { capture: true, once: true });
}

function clearSoon(): void {
  window.setTimeout(() => (swallowClick = null), 0);
}

function onCancel(event: Event): void {
  end(false);
  // A cancelled pointer sends no click to swallow.
  if (event.type === 'pointercancel') swallowClick = null;
}

function onKey(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !press?.dragging) return;
  // Lets go of the row; this Escape isn't also Back.
  event.preventDefault();
  event.stopImmediatePropagation();
  end(false);
}

/** A picture or a link dragged out of the row would take the pointer from it. */
function onDragStart(event: DragEvent): void {
  if (press && event.target instanceof Node && press.row.contains(event.target)) event.preventDefault();
}

function onDown(event: PointerEvent): void {
  // A new press, the wheel or a key stops a glide where it is.
  stopGlide();
  if (press) end(false);
  swallowClick = null;
  if (event.button !== 0 || event.pointerType !== 'mouse' || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey) return;
  if (!(event.target instanceof Element) || event.target.closest(NOT_A_GRAB)) return;
  const row = event.target.closest<HTMLElement>(ROWS);
  if (!row || row.scrollWidth - row.clientWidth < 1) return;
  const threshold = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(THRESHOLD_TOKEN)) || 8;
  press = { row, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, startScroll: row.scrollLeft, threshold, dragging: false, samples: [{ x: event.clientX, t: event.timeStamp }] };
  document.addEventListener('pointermove', onMove, true);
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('pointercancel', onCancel, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('dragstart', onDragStart, true);
  window.addEventListener('blur', onCancel);
  row.addEventListener('lostpointercapture', onCancel);
}

function onClick(event: MouseEvent): void {
  // Only the release's own click, on the row: a click elsewhere meanwhile, or one from the keys (Enter on a card,
  // `detail` 0) after a drag let go of in another window, is still a click.
  if (!swallowClick || !event.detail || !(event.target instanceof Node) || !swallowClick.contains(event.target)) return;
  swallowClick = null;
  event.preventDefault();
  event.stopImmediatePropagation();
}

/** Turns on dragging rows with the mouse (once, at startup). */
export function installDragScroll(): void {
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('click', onClick, true);
  for (const type of ['wheel', 'keydown'] as const) document.addEventListener(type, stopGlide, { capture: true, passive: true });
  // A page change: the row it was on is going. (Neither bubbles; capture still sees them on their way to the view.)
  for (const type of [VIEW_HIDDEN, VIEW_SHOWN])
    document.addEventListener(
      type,
      () => {
        stopGlide();
        release();
      },
      { capture: true },
    );
}
