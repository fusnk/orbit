/**
 * The launch ident (Settings → Appearance → Little extras → Launch
 * animation). A ball of thick glass swells out of the dark in front of the
 * Orbit mark, squares into a tile and clears, leaving the mark; the wordmark
 * slides in beside it, then it all fades away, about 3 s in all. Where WebGL2
 * isn't there (the glass is ray-traced on the GPU, glass-reveal.ts) the ring
 * draws itself instead, the moon swings into place and the wordmark settles,
 * about 1.7 s. It sits over the app while startup carries on underneath, so
 * it never delays anything.
 *
 * Shown once per launch (a reload, e.g. after changing language, doesn't
 * replay it), never under Reduce motion, and never over the player. Any key
 * or click ends it at once. It's decoration, so it's hidden from screen
 * readers and takes no focus.
 */
import { h } from '../lib/dom';
import { reducedMotion } from '../theme/appearance';
import { funPrefs } from './fun-settings';
import { createLogoRevealRenderer, LOGO_REVEAL_LENGTH, paintMark, readColour, type LogoRevealRenderer } from './glass-reveal';
import { brandMark } from './titlebar';
import './fun.css';

/** sessionStorage outlives a reload of the window but not a restart of the app. */
const SHOWN_KEY = 'orbit.intro-shown';
/** The drawn ident's own animations (fun.css), before it fades. */
const HOLD_MS = 1450;
/** The glass, from the dark to the mark at rest. */
const GLASS_MS = 2300;
/** The wordmark's slide in after the glass has cleared, and a beat to read it. */
const GLASS_HOLD_MS = 800;
const FADE_MS = 260;
const SKIP_FADE_MS = 120;
/** The mark's box in CSS pixels; the viewBox of brandMark is 226 × 214. */
const MARK_WIDTH = 96;
const MARK_HEIGHT = Math.round((MARK_WIDTH * 214) / 226);

type Ident = { overlay: HTMLElement; hold: number; start: () => void; stop: () => void };

export function playLaunchIntro(overPlayer: () => boolean): void {
  if (!funPrefs().intro || reducedMotion() || overPlayer() || shownThisLaunch()) return;

  const ident = glassIdent() ?? drawnIdent();
  const { overlay } = ident;
  document.body.append(overlay);
  ident.start();

  let ended = false;
  const end = (fade: number) => {
    if (ended) return;
    ended = true;
    window.clearTimeout(timer);
    window.clearInterval(watch);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pointerdown', onPointer, true);
    overlay.classList.add('leaving');
    window.setTimeout(() => {
      ident.stop();
      overlay.remove();
    }, fade);
  };
  // The key or click that skips does only that; shortcuts with a modifier (Alt+F4…) still pass.
  const onKey = (event: KeyboardEvent) => {
    if (!event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
    }
    end(SKIP_FADE_MS);
  };
  const onPointer = (event: PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    end(SKIP_FADE_MS);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pointerdown', onPointer, true);
  const timer = window.setTimeout(() => end(FADE_MS), ident.hold);
  // Should anything open the player meanwhile, it isn't kept waiting behind the ident.
  const watch = window.setInterval(() => {
    if (overPlayer()) end(0);
  }, 100);
}

/** The ring draws itself, the moon swings in and the wordmark settles (fun.css). */
function drawnIdent(): Ident {
  const mark = brandMark('launch-intro-mark');
  // A path length of 100 lets the CSS draw the ring with one dash.
  mark.querySelector('.wordmark-ring')?.setAttribute('pathLength', '100');
  const overlay = h('div', { class: 'launch-intro', 'aria-hidden': 'true' }, h('div', { class: 'launch-intro-ident' }, mark, h('span', { class: 'launch-intro-word' }, 'orbit')));
  return { overlay, hold: HOLD_MS, start: () => {}, stop: () => {} };
}

/**
 * The glass reveal over the mark, or null where WebGL2 isn't available. The mark is a canvas the page lays out
 * like the drawn one, in a square stage the glass covers; the glass draws it (bent) until it lands, then steps
 * aside for it.
 */
function glassIdent(): Ident | null {
  const glass = h('canvas', { class: 'launch-intro-glass' });
  let renderer: LogoRevealRenderer;
  try {
    renderer = createLogoRevealRenderer(glass);
  } catch {
    return null;
  }
  const mark = h('canvas', { class: 'launch-intro-glass-mark' });
  const word = h('span', { class: 'launch-intro-word' }, 'orbit');
  // The glass is drawn over a square around the mark only (a whole screen of ray tracing would be wasted work).
  const stage = h('div', { class: 'launch-intro-stage' }, mark, glass);
  const overlay = h('div', { class: 'launch-intro glass', 'aria-hidden': 'true' }, h('div', { class: 'launch-intro-ident' }, stage, word));

  let frame = 0;
  let begun = 0;
  let alive = true;

  const land = () => {
    overlay.dataset.state = 'ended';
  };

  const tick = (now: number) => {
    frame = 0;
    if (!alive) return;
    begun ||= now;
    const moment = Math.min((now - begun) / GLASS_MS, 1);
    renderer.draw(moment * LOGO_REVEAL_LENGTH);
    if (moment >= 1) land();
    else frame = requestAnimationFrame(tick);
  };

  const start = () => {
    try {
      const style = getComputedStyle(overlay);
      drawMark(mark, style);
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2, renderer.limit / Math.max(width, height, 1));
      const backdrop = readColour(style.backgroundColor);
      renderer.resize(width, height, ratio);
      renderer.setTaps(5);
      renderer.setStage({ backdrop, dark: luminance(backdrop) < 0.5, thickness: 1 });
      const pictures = paintMark(stage, mark, glass.width, glass.height, 2.5, renderer.limit);
      renderer.setMark(pictures.sharp);
      renderer.setStill(pictures.still, pictures.layout);
      renderer.draw(0);
      frame = requestAnimationFrame(tick);
    } catch {
      // Whatever went wrong, the mark simply shows.
      land();
    }
  };

  const stop = () => {
    alive = false;
    cancelAnimationFrame(frame);
    renderer.dispose();
  };

  glass.addEventListener('webglcontextlost', land);
  return { overlay, hold: GLASS_MS + GLASS_HOLD_MS, start, stop };
}

/** The Orbit mark (brandMark's ring and moon) in the theme's colours, sharp at this screen's resolution. */
function drawMark(canvas: HTMLCanvasElement, style: CSSStyleDeclaration): void {
  const ratio = Math.min(window.devicePixelRatio || 1, 3) * 2;
  canvas.width = Math.round(MARK_WIDTH * ratio);
  canvas.height = Math.round(MARK_HEIGHT * ratio);
  const pen = canvas.getContext('2d');
  if (!pen) throw new Error('The launch ident could not draw its mark.');
  // brandMark's viewBox: -96 -118 226 214.
  pen.scale(canvas.width / 226, canvas.height / 214);
  pen.translate(96, 118);
  pen.lineWidth = 35;
  pen.strokeStyle = style.getPropertyValue('--color-text').trim() || '#f4f2ef';
  pen.beginPath();
  pen.arc(0, 0, 78.5, 0, Math.PI * 2);
  pen.stroke();
  pen.fillStyle = style.getPropertyValue('--color-accent').trim() || '#ffa443';
  pen.beginPath();
  pen.arc(102, -90, 28, 0, Math.PI * 2);
  pen.fill();
}

function luminance([r, g, b, a]: readonly number[]): number {
  return a ? (0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0)) / a : 0;
}

function shownThisLaunch(): boolean {
  try {
    if (sessionStorage.getItem(SHOWN_KEY)) return true;
    sessionStorage.setItem(SHOWN_KEY, '1');
  } catch {
    // Without storage it may show again after a reload; that's all.
  }
  return false;
}
