/**
 * Seasonal touches (Settings → Appearance → Little extras): a small glyph by
 * the title bar's wordmark (a bat from 15 to 31 October, a leaf through
 * November for Thanksgiving, a snowflake through December), drawn in the
 * season's colour, and `data-season` on the root so the artwork glow on Home
 * and title pages warms up (styles.css `.ambient`). The glyph and glow stand
 * still. Reduce visual effects hides both (fun.css, styles.css). The date is
 * looked at again every hour, so a session left open across the 1st still changes.
 *
 * Through the Christmas season, with Christmas snow on too, `data-snow` on the
 * root lets slow snow fall over the pages (three fixed layers of dots, moved
 * 30 times a second, and not at all while hidden) and puts a little snow on top
 * of the cards (fun.css). Never in the player or the picture viewer; the falling
 * snow stops with Reduce motion, and both go with Reduce visual effects.
 */
import { t } from '../i18n';
import { seasonOn, type Season } from '../lib/fun';
import { FUN_CHANGED, funPrefs } from './fun-settings';
import './fun.css';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HOUR_MS = 60 * 60 * 1000;

const GLYPHS: Record<Season, { path: string; filled: boolean; viewBox: string }> = {
  halloween: {
    path: 'M12 8.5c.6-.9 1-1.3 1.6-1.3l.4 1.3c1.7-1.9 4.3-2.6 7.5-2.1-1 .8-1.6 1.9-1.6 3.4-1.4-.4-2.6 0-3.4 1-.9-.8-2-.9-3 .2-.6.6-1 1.4-1.5 2.6-.5-1.2-.9-2-1.5-2.6-1-1.1-2.1-1-3-.2-.8-1-2-1.4-3.4-1 0-1.5-.6-2.6-1.6-3.4 3.2-.5 5.8.2 7.5 2.1l.4-1.3c.6 0 1 .4 1.6 1.3z',
    filled: true,
    // Cropped to the wings, so the bat isn't lost in empty space.
    viewBox: '2 5 20 10',
  },
  thanksgiving: {
    // An autumn leaf and its midrib, drawn in the snowflake's line (side veins blur at title-bar size).
    path: 'M5 19C5 10.5 10.5 4.5 19.5 4.5C19.5 13.5 13.5 19 5 19ZM5 19L13.5 10.5',
    filled: false,
    viewBox: '0 0 24 24',
  },
  christmas: {
    // Six arms, each with a small V two-thirds of the way out.
    path: 'M12 12L12 3M10 4.4L12 6.4L14 4.4M12 12L19.8 7.5M17.6 6.5L16.8 9.2L19.6 9.9M12 12L19.8 16.5M19.6 14.1L16.8 14.8L17.6 17.5M12 12L12 21M14 19.6L12 17.6L10 19.6M12 12L4.2 16.5M6.4 17.5L7.2 14.8L4.4 14.1M12 12L4.2 7.5M4.4 9.9L7.2 9.2L6.4 6.5',
    filled: false,
    viewBox: '0 0 24 24',
  },
};

/** The season shown now: none with Seasonal touches off. */
export const seasonNow = (): Season | null => (funPrefs().seasonal ? seasonOn(new Date()) : null);

/** Fired on `document` when the season shown changes (the date moved on, or the switch). */
export const SEASON_CHANGED = 'orbit:season-changed';

/** Keeps the seasonal glyph inside `wordmark`, and the root's `data-season`, in step with the date and the switch. */
export function installSeasonal(wordmark: HTMLElement): void {
  let shown: Season | null = null;
  const sync = () => {
    const season = seasonNow();
    syncSnow(season);
    if (season === shown) return;
    shown = season;
    wordmark.querySelector('.seasonal-mark')?.remove();
    if (season) {
      wordmark.append(seasonGlyph(season));
      document.documentElement.dataset['season'] = season;
    } else delete document.documentElement.dataset['season'];
    document.dispatchEvent(new Event(SEASON_CHANGED));
  };
  sync();
  document.addEventListener(FUN_CHANGED, sync);
  window.setInterval(sync, HOUR_MS);
}

/**
 * The season's glyph (decoration: screen readers skip it). By the wordmark it
 * has its greeting as a tooltip; `tooltip: false` leaves it out where the
 * glyph sits inside text, whose own wording it would otherwise join.
 */
export function seasonGlyph(season: Season, tooltip = true): SVGSVGElement {
  const { path, filled, viewBox } = GLYPHS[season];
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', `seasonal-mark ${season}${filled ? ' filled' : ''}`);
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  // A tooltip for the curious; the wordmark's own label (Home) is what's announced.
  const title = document.createElementNS(SVG_NS, 'title');
  title.textContent = t(season === 'halloween' ? 'fun.seasonal.halloween' : season === 'thanksgiving' ? 'fun.seasonal.thanksgiving' : 'fun.seasonal.winter');
  const shape = document.createElementNS(SVG_NS, 'path');
  shape.setAttribute('d', path);
  svg.append(...(tooltip ? [title] : []), shape);
  return svg;
}

/** The falling snow's layer: one for the window, however many wordmarks keep the season. */
let snowfall: HTMLElement | null = null;

/**
 * Each depth: its tile (as fun.css draws it, px), seconds to fall one tile, seconds per sway each way, and a
 * head start so the three don't sway together. Far flakes are small, faint and slow; near ones a little quicker.
 */
const SNOW_DEPTHS = [
  { name: 'far', tile: 190, fall: 19, sway: 7, start: 0 },
  { name: 'mid', tile: 290, fall: 21, sway: 9, start: 3 },
  { name: 'near', tile: 430, fall: 23, sway: 11, start: 6 },
] as const;
/** How far the snow sways each way (px): --space-3. */
const SNOW_SWAY = 12;
/** Frames a second. Slow snow moves well under a pixel a frame at this rate; the screen's own rate (300 Hz on a gaming monitor) only cost GPU. */
const SNOW_FPS = 30;

/** Shows the Christmas snow, or takes it away, as the season and its switch say. */
function syncSnow(season: Season | null): void {
  const root = document.documentElement;
  if (season !== 'christmas' || !funPrefs().snow) {
    delete root.dataset['snow'];
    return;
  }
  root.dataset['snow'] = '';
  if (snowfall?.isConnected) return;
  snowfall = document.createElement('div');
  snowfall.className = 'snowfall';
  snowfall.setAttribute('aria-hidden', 'true');
  const layers = SNOW_DEPTHS.map((depth) => {
    const layer = document.createElement('div');
    layer.className = `snow-layer ${depth.name}`;
    return layer;
  });
  snowfall.append(...layers);
  document.body.append(snowfall);
  driveSnow(layers);
}

/** Windows' own animation setting; looked up only once there is snow (module load runs in tests without a window). */
let reducedMotion: MediaQueryList | null = null;

/** Whether the snow shows (the same conditions as fun.css's `.snowfall { display: block }`), and the page can be seen. */
function snowShowing(): boolean {
  const root = document.documentElement;
  return (
    'snow' in root.dataset &&
    !document.hidden &&
    // Ambient mode over the page, or the window hidden or not in front (window-activity.ts): held still, not moved.
    !root.hasAttribute('data-page-unseen') &&
    !root.classList.contains('player-open') &&
    !root.classList.contains('art-view-open') &&
    root.dataset['motion'] !== 'reduce' &&
    root.dataset['effects'] !== 'reduced' &&
    !reducedMotion?.matches
  );
}

/** Moves the layers SNOW_FPS times a second while the snow shows, and not at all otherwise (no timer runs). */
function driveSnow(layers: HTMLElement[]): void {
  reducedMotion ??= matchMedia('(prefers-reduced-motion: reduce)');
  let timer = 0;
  const step = () => {
    const seconds = performance.now() / 1000;
    SNOW_DEPTHS.forEach((depth, i) => {
      const t = seconds + depth.start;
      const y = ((t / depth.fall) % 1) * depth.tile;
      const x = SNOW_SWAY * Math.sin((Math.PI * t) / depth.sway);
      layers[i]!.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
    });
  };
  const sync = () => {
    const showing = snowShowing();
    if (showing && !timer) {
      step();
      timer = window.setInterval(step, 1000 / SNOW_FPS);
    } else if (!showing && timer) {
      window.clearInterval(timer);
      timer = 0;
    }
  };
  sync();
  new MutationObserver(sync).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-snow', 'data-motion', 'data-effects', 'data-page-unseen'] });
  document.addEventListener('visibilitychange', sync);
  reducedMotion.addEventListener('change', sync);
}
