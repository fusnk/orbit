/**
 * The light that drifts behind Settings in the Glass Look: three soft glows
 * over the Look's own field for the cards' live blur to catch (glass.css).
 * One point walks the window at random, a new heading every 1.5-3 s and at
 * the edges, and a spring follows it; the glows sit at that point scaled by
 * 1, 0.7 and 1.2 (`--drift-x` / `--drift-y` on the layer).
 *
 * It only moves while it's seen: Settings on screen in the Glass Look, the
 * window not hidden, and neither Reduce motion nor Reduce visual effects on
 * (nor the system's reduced motion). Otherwise it stops where it is, or sits
 * at the middle if it never moved; whatever starts or ends one of those starts
 * it again.
 *
 * The walk is planned ahead (30 s at a time, a point every 100 ms) and each
 * glow, a picture drawn once, follows it as a transform animation, which the
 * compositor runs on its own: nothing is restyled or repainted per frame.
 */

/** Pixels per millisecond along the walk. */
const SPEED = 0.1;
/** How far from the window's edge the walk turns. */
const PADDING = 20;
const STIFFNESS = 100;
const DAMPING = 30;

export interface DriftState {
  /** Where the walk is. */
  x: number;
  y: number;
  /** Its heading, in px per ms. */
  vx: number;
  vy: number;
  /** When it last turned (ms). */
  turned: number;
  /** Where the glows are (they follow the walk on a spring) and how fast they're going. */
  sx: number;
  sy: number;
  svx: number;
  svy: number;
}

/** A heading at a random angle, between half and all of SPEED. */
function heading(random: () => number): { vx: number; vy: number } {
  const angle = random() * Math.PI * 2;
  const magnitude = SPEED * (0.5 + random() * 0.5);
  return { vx: Math.cos(angle) * magnitude, vy: Math.sin(angle) * magnitude };
}

/** A walk starting in the middle of a `width` × `height` window. */
export function startDrift(width: number, height: number, now: number, random: () => number = Math.random): DriftState {
  const x = width / 2;
  const y = height / 2;
  return { x, y, ...heading(random), turned: now, sx: x, sy: y, svx: 0, svy: 0 };
}

/** Moves the walk on by one frame (`dt` ms, at `now`) in a `width` × `height` window, and the glows after it. */
export function stepDrift(s: DriftState, dt: number, now: number, width: number, height: number, random: () => number = Math.random): DriftState {
  let { vx, vy, turned } = s;
  if (now - turned > 1500 + random() * 1500) {
    ({ vx, vy } = heading(random));
    turned = now;
  }
  let x = s.x + vx * dt;
  let y = s.y + vy * dt;
  // At an edge: any new heading, and back inside.
  if (x < PADDING || x > width - PADDING || y < PADDING || y > height - PADDING) {
    ({ vx, vy } = heading(random));
    turned = now;
    x = Math.max(PADDING, Math.min(width - PADDING, x));
    y = Math.max(PADDING, Math.min(height - PADDING, y));
  }
  // The spring, in seconds; a long frame (a stall) counts as a short one so it doesn't overshoot.
  const t = Math.min(dt, 50) / 1000;
  const ax = -STIFFNESS * (s.sx - x) - DAMPING * s.svx;
  const ay = -STIFFNESS * (s.sy - y) - DAMPING * s.svy;
  const svx = s.svx + ax * t;
  const svy = s.svy + ay * t;
  return { x, y, vx, vy, turned, sx: s.sx + svx * t, sy: s.sy + svy * t, svx, svy };
}

/** How far apart the planned points are (ms); the compositor eases between them. */
export const PLAN_STEP = 100;
/** How much of the walk is planned at once (ms). */
export const PLAN_LENGTH = 30_000;
/** The physics' own frame (ms), as the walk ran when it was stepped every frame. */
const SIM_STEP = 16;

/** The glows: where each sits relative to the walk's point (×1, ×0.7, ×1.2). */
export const GLOW_FACTORS = [1, 0.7, 1.2] as const;
/** Each glow is drawn once at this radius (px) and scaled to its size (glass.css --drift-glow). */
export const GLOW_RADIUS = 600;

/**
 * The walk's next `length` ms as points `step` ms apart (the first is where it is now), and where it ends.
 * The same physics as stepping it every frame: it's simulated at SIM_STEP and sampled.
 */
export function planDrift(s: DriftState, now: number, width: number, height: number, length = PLAN_LENGTH, step = PLAN_STEP, random: () => number = Math.random): { points: { x: number; y: number }[]; states: DriftState[]; end: DriftState; endTime: number } {
  const points = [{ x: s.sx, y: s.sy }];
  const states = [s];
  let state = s;
  let t = now;
  let next = step;
  for (let elapsed = SIM_STEP; elapsed <= length + 1e-9; elapsed += SIM_STEP) {
    t += SIM_STEP;
    state = stepDrift(state, SIM_STEP, t, width, height, random);
    if (elapsed + 1e-9 >= next) {
      points.push({ x: state.sx, y: state.sy });
      states.push(state);
      next += step;
    }
  }
  return { points, states, end: state, endTime: t };
}

/**
 * One glow at a point, as a transform of a glow drawn at GLOW_RADIUS centred on 0,0. The old glows were
 * `radial-gradient(circle at x y, colour 0%, transparent 50%)` over the whole window, so each faded out at half
 * the distance from its point to the window's farthest corner: the scale keeps that size.
 */
export function glowTransform(x: number, y: number, width: number, height: number): string {
  const farthest = Math.hypot(Math.max(x, width - x), Math.max(y, height - y));
  const scale = farthest / 2 / GLOW_RADIUS;
  return `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(4)})`;
}

let layer: HTMLElement | null = null;
let glows: HTMLElement[] = [];
let state: DriftState | null = null;
let animations: Animation[] = [];
let planned: { states: DriftState[]; size: string } | null = null;
/** The window size the glows were last placed or planned for. */
let placedFor = '';
let resizeTimer = 0;
const sizeNow = () => `${window.innerWidth}x${window.innerHeight}`;

/** Whether the glows should move now. */
function moving(el: HTMLElement): boolean {
  const root = document.documentElement;
  return (
    !document.hidden &&
    root.dataset.themeStyle === 'glass' &&
    root.dataset.motion !== 'reduce' &&
    root.dataset.effects !== 'reduced' &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    !!document.querySelector('.outlet > .settings') &&
    getComputedStyle(el).display !== 'none'
  );
}

/** Puts the glows where a state has them, standing still. */
function place(s: DriftState): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  placedFor = sizeNow();
  glows.forEach((glow, index) => {
    const f = GLOW_FACTORS[index]!;
    glow.style.transform = glowTransform(s.sx * f, s.sy * f, width, height);
  });
}

/** The walk as it is this moment (the running plan's nearest point, heading and spring), so a stop or a new plan carries on from there. */
function current(): DriftState | null {
  const running = animations[0];
  if (!running || !planned) return state;
  const elapsed = Number(running.currentTime ?? 0);
  return planned.states[Math.min(planned.states.length - 1, Math.max(0, Math.round(elapsed / PLAN_STEP)))]!;
}

function stop(): void {
  if (!animations.length) return;
  state = current();
  for (const animation of animations) animation.cancel();
  animations = [];
  planned = null;
  if (state) place(state);
}

/**
 * Plans the next stretch of the walk and hands it to the compositor: one transform animation per glow, so the
 * page does no work per frame (the old walk repainted three window-sized gradients every frame, and every live
 * glass card over them with it). When a stretch ends the next is planned from where it ended.
 */
function plan(): void {
  const el = layer;
  if (!el || !state) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const now = performance.now();
  const { points, states, end } = planDrift(state, now, width, height);
  const size = sizeNow();
  placedFor = size;
  for (const animation of animations) animation.cancel();
  animations = glows.map((glow, index) => {
    const f = GLOW_FACTORS[index]!;
    const keyframes = points.map((point) => ({ transform: glowTransform(point.x * f, point.y * f, width, height) }));
    return glow.animate(keyframes, { duration: PLAN_LENGTH, easing: 'linear', fill: 'forwards' });
  });
  planned = { states, size };
  const first = animations[0];
  if (first)
    first.onfinish = () => {
      if (animations[0] !== first) return;
      state = end;
      animations = [];
      planned = null;
      place(end);
      // Carries on only while it should still move (whatever stopped it may have gone unseen meanwhile).
      wake();
    };
}

/** Starts the glows moving if they should, or stops them where they are if they shouldn't. */
function wake(): void {
  const el = layer;
  if (!el) return;
  if (!moving(el)) {
    stop();
    // Standing still, the glows are still sized to the window.
    if (state && placedFor !== sizeNow()) place(state);
    return;
  }
  if (animations.length && planned?.size === sizeNow()) return;
  // A new window size: carry on from where they are, inside the new edges.
  if (animations.length) state = current();
  state ??= startDrift(window.innerWidth, window.innerHeight, performance.now());
  plan();
}

/**
 * Puts the drifting light just above the page's backdrop (once) and starts
 * it. Settings calls this each time it's shown; leaving Settings, hiding the
 * window or turning motion off stops it where it is.
 */
export function startSettingsDrift(): void {
  if (!layer) {
    const ambient = document.querySelector('.ambient');
    if (!ambient) return;
    layer = document.createElement('div');
    layer.className = 'settings-drift';
    layer.setAttribute('aria-hidden', 'true');
    // The three glows, each drawn once and moved by the compositor (glass.css).
    glows = [0, 1, 2].map(() => document.createElement('span'));
    layer.append(...glows);
    ambient.after(layer);
    // Until it first moves, the glows sit in the middle.
    state = startDrift(window.innerWidth, window.innerHeight, performance.now());
    place(state);
    document.addEventListener('visibilitychange', wake);
    matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', wake);
    // A resize plans the walk again for the new size once the window has stopped changing, not on every step of a drag.
    addEventListener(
      'resize',
      () => {
        clearTimeout(resizeTimer);
        resizeTimer = window.setTimeout(wake, 200);
      },
      { passive: true },
    );
    new MutationObserver(wake).observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion', 'data-effects', 'data-theme-style', 'data-theme', 'data-true-black', 'data-wallpaper', 'class'] });
    // Leaving Settings (or coming back) changes the page under the outlet: only then is it checked again.
    const outlet = document.querySelector('#app > .outlet');
    if (outlet) new MutationObserver(wake).observe(outlet, { childList: true });
  }
  wake();
}
