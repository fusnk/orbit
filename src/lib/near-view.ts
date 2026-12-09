/**
 * "Near the screen" for pages drawn in the router's outlet. Pages scroll
 * inside the outlet (main.ts), not the window, and an IntersectionObserver
 * watching the window is clipped by the outlet's edge: its margin reached no
 * further than what was already on screen. So rows and pictures meant to load
 * a screen ahead only started once they were in view (on an Android TV, seconds
 * of empty cards per row). Watching the outlet itself lets the margin work.
 */

let scrollRoot: Element | null = null;

/** The element pages scroll in; set once by main.ts. */
export function setScrollRoot(el: Element): void {
  scrollRoot = el;
  el.addEventListener('scroll', heardScroll, { passive: true });
}

/** Whether `el` is inside the outlet pages scroll in. */
export function inScrollRoot(el: Element): boolean {
  return !!scrollRoot?.contains(el);
}

/**
 * A fast scroll down a long page: the outlet going faster than FLY_SCREENS screens a second (reading pace is under
 * one; a held wheel runs about two). Pictures are asked for
 * once it slows (`whenLanded`) rather than for every card it goes by: a flick down Discover asked for, and then
 * cancelled, a thousand pictures, and an art host that sees that many cancelled downloads drops the connection
 * (every picture on it failing at once), while those still waiting held up the ones on screen.
 */
const FLY_SCREENS = 1.5;
/** How long a scroll is measured over (wheel notches come up to this far apart), and how long a pause lands it. */
const FLY_WINDOW_MS = 300;
const LAND_AFTER_MS = 250;
let flying = false;
let lastScroll: { at: number; top: number }[] = [];
let landTimer: ReturnType<typeof setTimeout> | undefined;
const onLand = new Set<() => void>();

let samplePending = false;
let lastSpeed = { at: 0, screens: 0 };
function heardScroll(): void {
  // Read once a frame, when the frame lays out anyway: read on every scroll event, the position made the browser
  // lay out the page early (a quarter of a second over a 3 s flick down a long grid).
  if (samplePending) return;
  samplePending = true;
  requestAnimationFrame(sampleScroll);
}

function sampleScroll(): void {
  samplePending = false;
  if (!scrollRoot) return;
  const now = performance.now();
  const top = scrollRoot.scrollTop;
  lastScroll = lastScroll.filter((sample) => now - sample.at <= FLY_WINDOW_MS);
  const first = lastScroll[0];
  lastScroll.push({ at: now, top });
  if (!first) return;
  const speed = (Math.abs(top - first.top) / Math.max(now - first.at, 16)) * 1000; // px a second
  const screens = speed / Math.max(scrollRoot.clientHeight, 1);
  // Over a few frames only, a scroll's first notch reads faster than it goes: kept once it's measured over 100 ms.
  if (now - first.at >= 100) lastSpeed = { at: now, screens };
  if (screens <= FLY_SCREENS) return;
  // Lands LAND_AFTER_MS after the last fast moment, not at the first slower one: a scroll hovering about the line
  // landed and took off again over and over, asking for pictures and cancelling them each time.
  flying = true;
  clearTimeout(landTimer);
  landTimer = setTimeout(land, LAND_AFTER_MS);
}

function land(): void {
  clearTimeout(landTimer);
  lastScroll = [];
  if (!flying) return;
  flying = false;
  const waiting = [...onLand];
  onLand.clear();
  for (const run of waiting) run();
}

/** How fast the outlet scrolled at its last sample, in screens a second: 0 once it has been still FLY_WINDOW_MS. */
export function scrollSpeed(): number {
  return performance.now() - lastSpeed.at > FLY_WINDOW_MS ? 0 : lastSpeed.screens;
}

/** Whether the outlet is in a fast flick now. */
export function isFlying(): boolean {
  return flying;
}

/** Runs `run` once the flick in progress slows or stops (at once when there's none). */
export function whenLanded(run: () => void): void {
  if (!flying) return run();
  onLand.add(run);
}

/**
 * An observer whose `rootMargin` reaches past the outlet's edge. Elements
 * outside the outlet (drawers, overlays) are never reported as intersecting:
 * use `whenNear` for those that may be.
 */
export function nearObserver(callback: IntersectionObserverCallback, rootMargin: string, scrollMargin?: string): IntersectionObserver {
  return new IntersectionObserver(callback, { root: scrollRoot, rootMargin, ...(scrollMargin ? { scrollMargin } : {}) });
}

/** Runs `run` once `el` comes within `rootMargin` of the screen, inside the outlet or not. */
export function whenNear(el: Element, rootMargin: string, run: () => void): void {
  const observers: IntersectionObserver[] = [];
  let done = false;
  const seen: IntersectionObserverCallback = (entries) => {
    if (done || !entries.some((entry) => entry.isIntersecting)) return;
    done = true;
    for (const observer of observers) observer.disconnect();
    run();
  };
  // The window as well, for elements outside the outlet.
  observers.push(new IntersectionObserver(seen, { rootMargin }));
  if (scrollRoot) observers.push(nearObserver(seen, rootMargin));
  for (const observer of observers) observer.observe(el);
}
