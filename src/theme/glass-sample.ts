/**
 * The liquid glass (glass.css, "Liquid glass") adapts to what's behind each surface. For each one it samples the
 * page under it on a 5 × 3 grid, drops the two darkest and two brightest points and averages the rest, then:
 *
 * - picks the ink: in a light theme, light ink where the backdrop's luminance is under 0.5, kept within ±0.05 of
 *   that line so a surface never flickers at it (dark themes always use light ink). Neighbouring surfaces in one
 *   row (the banner's buttons, the mood chips) share one decision.
 * - sets the density (0 thin … 1 dense): 0.55 × how close the backdrop is to the ink's own brightness + 0.7 × its
 *   texture + 0.3 × its chroma, then raises it, never the ink's opacity, until the text holds its contrast over the
 *   brightest of the points it kept (4.5:1, 3:1 for the banner's big title).
 * - keeps 1 - 0.75 × chroma of the material's saturation (at least 0.45), so a vivid backdrop doesn't stain it.
 *
 * Pictures are read from a small copy (an <img> the page shows, or a CSS background picture); a gradient or a plain
 * fill reads as its colour. Where the backdrop can't be read (a playing video, an iframe, a picture from a host
 * that won't share its pixels) the ink comes from the theme and the tint is dense. It samples again when the page,
 * the theme or a surface's place changes, and remembers each kind of surface's last ink so the next start opens
 * in it.
 */
import { isShown } from '../lib/shown';

/** The surfaces that wear the liquid glass (glass.css). */
export const LIQUID_SURFACES = [
  '.button.glass',
  '.hover-info',
  '.home-spin',
  '.toast',
  '.menu',
  '.quick-panel',
  '.alerts-panel',
  '.palette',
  '.genre-panel',
  '.settings-reset-dialog',
  '.drawer',
  '.hero-queue',
  '.mood-chip',
  '.settings-profile',
  '.settings-search',
  '.settings-nav',
  '.settings-pane',
  '.home .hero-content',
].join(', ');

export type Rgb = readonly [number, number, number];

/** Rec. 601 luminance, 0..1. */
export const luma = ([r, g, b]: Rgb): number => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

/** How colourful, 0..1 (max − min channel). */
export const chroma = ([r, g, b]: Rgb): number => (Math.max(r, g, b) - Math.min(r, g, b)) / 255;

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

export type Backdrop = {
  /** The kept points' average. */
  average: Rgb;
  /** The brightest kept point and the darkest (for contrast). */
  brightest: Rgb;
  darkest: Rgb;
  luminance: number;
  /** Brightest point minus darkest, of all of them. */
  texture: number;
  chroma: number;
};

/** Summarises the grid's points (15, or fewer near the window's edge). */
export function summarise(points: readonly Rgb[]): Backdrop | null {
  if (!points.length) return null;
  const sorted = [...points].sort((a, b) => luma(a) - luma(b));
  const kept = sorted.length > 6 ? sorted.slice(2, -2) : sorted;
  const average = [0, 1, 2].map((channel) => kept.reduce((sum, point) => sum + point[channel]!, 0) / kept.length) as unknown as Rgb;
  return {
    average,
    brightest: kept[kept.length - 1]!,
    darkest: kept[0]!,
    luminance: luma(average),
    texture: luma(sorted[sorted.length - 1]!) - luma(sorted[0]!),
    chroma: kept.reduce((sum, point) => sum + chroma(point), 0) / kept.length,
  };
}

export type Ink = 'dark' | 'light';

/** Light text under 0.5 in a light theme, with ±0.05 of give around the line from the ink it has now. */
export function chooseInk(luminance: number, theme: 'light' | 'dark', current: Ink | null): Ink {
  if (theme === 'dark') return 'light';
  if (current === 'light') return luminance < 0.55 ? 'light' : 'dark';
  if (current === 'dark') return luminance < 0.45 ? 'light' : 'dark';
  return luminance < 0.5 ? 'light' : 'dark';
}

/** One state of the material (glass.css): its tint, thin and dense alpha, the filter's brightness, its ink. */
export type Material = { tint: Rgb; thin: number; dense: number; lift: number; ink: Rgb; inkAlpha: number };

export const MATERIALS: Record<'light-dark' | 'light-light' | 'dark', Material> = {
  'light-dark': { tint: [255, 255, 255], thin: 0.06, dense: 0.22, lift: 1.06, ink: [0, 0, 0], inkAlpha: 0.86 },
  'light-light': { tint: [16, 18, 22], thin: 0.1, dense: 0.3, lift: 0.85, ink: [255, 255, 255], inkAlpha: 0.94 },
  dark: { tint: [20, 20, 24], thin: 0.16, dense: 0.38, lift: 0.8, ink: [255, 255, 255], inkAlpha: 0.94 },
};

export const materialFor = (theme: 'light' | 'dark', ink: Ink): Material => (theme === 'dark' ? MATERIALS.dark : ink === 'light' ? MATERIALS['light-light'] : MATERIALS['light-dark']);

const linear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const relative = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
export const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [relative(a), relative(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
};
const over = (top: Rgb, alpha: number, bottom: Rgb): Rgb => [0, 1, 2].map((i) => top[i]! * alpha + bottom[i]! * (1 - alpha)) as unknown as Rgb;

/** What the glass shows at a point of the backdrop: the filter's brightness, then the tint. */
export function glassOver(point: Rgb, material: Material, alpha: number, scale: number): Rgb {
  const lift = 1 + (material.lift - 1) * Math.min(scale, 1);
  const lit = point.map((c) => clamp(c * lift, 0, 255)) as unknown as Rgb;
  return over(material.tint, alpha, lit);
}

/** Menus, panels and the hover card: their tint never goes under this (glass.css --lg-floor), scaled like the rest. */
export const FLOORED_SURFACES = '.menu, .quick-panel, .alerts-panel, .palette, .genre-panel, .settings-reset-dialog, .drawer, .hover-info';
export const PANEL_FLOOR = 0.6;

/** The tint's alpha at a density (glass.css --lg-alpha). */
export const alphaAt = (material: Material, density: number, scale: number, floor = 0): number =>
  Math.min(0.92, Math.max(floor * scale, (material.thin + (material.dense - material.thin) * density) * scale));

/** The ink's contrast on the glass over a point. */
export function inkContrast(point: Rgb, material: Material, density: number, scale: number, floor = 0): number {
  const glass = glassOver(point, material, alphaAt(material, density, scale, floor), scale);
  return contrast(over(material.ink, material.inkAlpha, glass), glass);
}

/**
 * The density for a backdrop: the formula, then raised (in steps, past 1 if it must) until the ink holds `target`
 * over both the brightest and the darkest of the kept points.
 */
export function densityFor(backdrop: Backdrop, material: Material, scale: number, target: number, floor = 0): number {
  const inkLuma = luma(material.ink);
  const closeness = 1 - Math.abs(backdrop.luminance - inkLuma);
  let density = clamp(0.55 * closeness + 0.7 * backdrop.texture + 0.3 * backdrop.chroma, 0, 1);
  const holds = (d: number) => Math.min(inkContrast(backdrop.brightest, material, d, scale, floor), inkContrast(backdrop.darkest, material, d, scale, floor)) >= target;
  // At a tint of 0 the person asked for no tint: their choice, nothing to raise.
  if (scale <= 0) return density;
  while (!holds(density) && alphaAt(material, density, scale, floor) < 0.92) density += 0.05;
  return Math.round(density * 100) / 100;
}

/** Saturation the material keeps over a vivid backdrop. */
export const saturationKept = (backdropChroma: number): number => Math.max(0.45, 1 - 0.75 * backdropChroma);

// ── Reading the page ──

/** Small copies of pictures, by address: null where the host won't share the pixels. */
const pictures = new Map<string, Promise<{ data: Uint8ClampedArray; width: number; height: number } | null>>();
const PICTURE_WIDTH = 48;

function readPicture(src: string): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> {
  let known = pictures.get(src);
  if (known) return known;
  known = new Promise((resolve) => {
    const probe = new Image();
    // Same-origin and blob: pictures read as they are; others only if their host sends CORS headers.
    if (!src.startsWith('blob:') && !src.startsWith('data:') && new URL(src, location.href).origin !== location.origin) probe.crossOrigin = 'anonymous';
    probe.referrerPolicy = 'no-referrer';
    probe.onload = () => {
      try {
        const width = PICTURE_WIDTH;
        const height = Math.max(1, Math.round((probe.naturalHeight / Math.max(1, probe.naturalWidth)) * width));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const pen = canvas.getContext('2d', { willReadFrequently: true });
        if (!pen) return resolve(null);
        pen.drawImage(probe, 0, 0, width, height);
        resolve({ data: pen.getImageData(0, 0, width, height).data, width, height });
      } catch {
        resolve(null);
      }
    };
    probe.onerror = () => resolve(null);
    probe.src = src;
  });
  if (pictures.size > 200) pictures.delete(pictures.keys().next().value!);
  pictures.set(src, known);
  return known;
}

let swatch: CanvasRenderingContext2D | null = null;

/** Any CSS colour (rgb(), oklab(), color-mix() as computed…) as RGBA, through a 1 × 1 canvas. */
function parseColour(value: string): [number, number, number, number] | null {
  if (!value || value === 'transparent' || value === 'rgba(0, 0, 0, 0)') return null;
  if (!swatch) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    swatch = canvas.getContext('2d', { willReadFrequently: true });
    if (!swatch) return null;
  }
  swatch.clearRect(0, 0, 1, 1);
  swatch.fillStyle = '#000';
  swatch.fillStyle = value;
  swatch.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, a = 0] = swatch.getImageData(0, 0, 1, 1).data;
  return a === 0 ? null : [r, g, b, a / 255];
}

/** The first url() in a background-image. */
const backgroundPicture = (value: string): string | null => value.match(/url\(["']?([^"')]+)["']?\)/)?.[1] ?? null;

/** Where a point of a box falls in a picture drawn with object-fit: cover (or background-size: cover). */
function coverPoint(box: DOMRect, x: number, y: number, width: number, height: number): [number, number] {
  const scale = Math.max(box.width / width, box.height / height);
  const left = box.left + (box.width - width * scale) / 2;
  const top = box.top + (box.height - height * scale) / 2;
  return [clamp(Math.floor((x - left) / scale), 0, width - 1), clamp(Math.floor((y - top) / scale), 0, height - 1)];
}

type Point = Rgb | 'unreadable';

const isGlass = (element: Element) => element.matches(LIQUID_SURFACES) || element.closest(LIQUID_SURFACES) !== null;

/** What's behind the glass at x, y: the topmost thing under it that isn't glass. */
async function pointBehind(x: number, y: number): Promise<Point> {
  for (const element of document.elementsFromPoint(x, y)) {
    if (isGlass(element)) continue;
    if (element instanceof HTMLVideoElement && !element.paused) return 'unreadable';
    if (element instanceof HTMLIFrameElement || element instanceof HTMLCanvasElement) return 'unreadable';
    const style = getComputedStyle(element);
    if (style.visibility === 'hidden' || Number(style.opacity) < 0.05) continue;
    const src = element instanceof HTMLImageElement ? element.currentSrc || element.src : backgroundPicture(style.backgroundImage);
    if (src) {
      const picture = await readPicture(src);
      if (!picture) return 'unreadable';
      const [px, py] = coverPoint(element.getBoundingClientRect(), x, y, picture.width, picture.height);
      const i = (py * picture.width + px) * 4;
      if (picture.data[i + 3]! < 128) continue;
      return [picture.data[i]!, picture.data[i + 1]!, picture.data[i + 2]!];
    }
    const fill = parseColour(style.backgroundColor);
    if (fill && fill[3] > 0.5) return [fill[0], fill[1], fill[2]];
  }
  const page = parseColour(getComputedStyle(document.body).backgroundColor) ?? parseColour(getComputedStyle(document.documentElement).backgroundColor);
  return page ? [page[0], page[1], page[2]] : [0, 0, 0];
}

async function sampleUnder(element: HTMLElement): Promise<Backdrop | 'unreadable' | null> {
  const box = element.getBoundingClientRect();
  if (box.width < 2 || box.height < 2) return null;
  const points: Rgb[] = [];
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 5; column += 1) {
      const x = box.left + ((column + 0.5) / 5) * box.width;
      const y = box.top + ((row + 0.5) / 3) * box.height;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const point = await pointBehind(x, y);
      if (point === 'unreadable') return 'unreadable';
      points.push(point);
    }
  }
  return summarise(points);
}

// ── Keeping it current ──

const MEMORY_KEY = 'orbit.glass-ink';
let remembered: Record<string, Ink> = {};
try {
  remembered = JSON.parse(localStorage.getItem(MEMORY_KEY) ?? '{}') as Record<string, Ink>;
} catch {
  remembered = {};
}

/** A surface's kind, for remembering its ink between starts: its first class. */
const kindOf = (element: Element) => element.classList[0] ?? element.tagName.toLowerCase();

/** Neighbours in one row share one decision: same parent, same kind. */
const parents = new WeakMap<Element, number>();
let parentSerial = 0;
function groupOf(element: Element): string {
  const parent = element.parentElement;
  if (!parent) return `${kindOf(element)}@none`;
  let id = parents.get(parent);
  if (id === undefined) parents.set(parent, (id = ++parentSerial));
  return `${kindOf(element)}@${id}`;
}

const theme = (): 'light' | 'dark' => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');

const scaleNow = (): number => {
  const value = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lg-scale'));
  return Number.isFinite(value) ? value : 1;
};

/** The banner's plate holds a big title: 3:1 is enough there; every other surface holds body text. */
const targetFor = (element: Element) => (element.matches('.hero-content, .button.glass, .mood-chip') ? 3 : 4.5);

function apply(element: HTMLElement, ink: Ink, density: number, keep: number): void {
  if (element.dataset.glassInk !== ink) element.dataset.glassInk = ink;
  // Only a change is written: the same value written again still restyles the surface and everything in it.
  const densityValue = String(density);
  const keepValue = String(Math.round(keep * 100) / 100);
  if (element.style.getPropertyValue('--lg-density') !== densityValue) element.style.setProperty('--lg-density', densityValue);
  if (element.style.getPropertyValue('--lg-keep') !== keepValue) element.style.setProperty('--lg-keep', keepValue);
}

/**
 * Lets the page draw a frame between two surfaces. Each surface's 15 points are 15 hit tests through the whole
 * page; all of a page's surfaces in one go (16 on Home, ten of them the mood chips) was one 50-120 ms task, a
 * hitch every time a scroll stopped or a row filled in.
 */
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

let running = false;
let again = false;

/** Samples every liquid surface on screen once. */
export async function sampleAll(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const mode = theme();
    const scale = scaleNow();
    // Not in a page kept hidden behind the one shown (router.ts `keep`): it's clipped away, not `visibility: hidden`.
    const surfaces = [...document.querySelectorAll<HTMLElement>(LIQUID_SURFACES)].filter((el) => isShown(el) && el.checkVisibility({ visibilityProperty: true }));
    const groups = new Map<string, { elements: HTMLElement[]; backdrops: Backdrop[]; unreadable: boolean }>();
    // A page full of glass buttons and chips took 40 ms and more to read in one go, just as a page change was
    // drawing: the page gets a turn before every surface, the first too (a run asked for again starts straight
    // after the last one's final surface).
    for (const element of surfaces) {
      await nextTask();
      if (!element.isConnected) continue;
      const backdrop = await sampleUnder(element);
      if (backdrop === null) continue;
      const key = groupOf(element);
      const group = groups.get(key) ?? { elements: [], backdrops: [], unreadable: false };
      group.elements.push(element);
      if (backdrop === 'unreadable') group.unreadable = true;
      else group.backdrops.push(backdrop);
      groups.set(key, group);
    }
    for (const group of groups.values()) {
      const first = group.elements[0]!;
      const current = (first.dataset.glassInk as Ink | undefined) ?? remembered[kindOf(first)] ?? null;
      if (group.unreadable || !group.backdrops.length) {
        // Nothing to read: the theme's ink, dense.
        const ink: Ink = mode === 'dark' ? 'light' : (current ?? 'dark');
        for (const element of group.elements) apply(element, ink, 1, 1);
        continue;
      }
      const luminance = group.backdrops.reduce((sum, b) => sum + b.luminance, 0) / group.backdrops.length;
      const ink = chooseInk(luminance, mode, current);
      const material = materialFor(mode, ink);
      for (const [index, element] of group.elements.entries()) {
        const backdrop = group.backdrops[index] ?? group.backdrops[0]!;
        apply(element, ink, densityFor(backdrop, material, scale, targetFor(element), element.matches(FLOORED_SURFACES) ? PANEL_FLOOR : 0), saturationKept(backdrop.chroma));
      }
      remembered[kindOf(first)] = ink;
    }
    try {
      localStorage.setItem(MEMORY_KEY, JSON.stringify(remembered));
    } catch {
      // Private window or storage off: it just won't remember.
    }
  } finally {
    running = false;
    if (again) {
      again = false;
      void sampleAll();
    }
  }
}

/** Starts the remembered ink on surfaces as they appear, before their first sample. */
function seed(element: HTMLElement): void {
  if (element.dataset.glassInk) return;
  const ink = theme() === 'dark' ? 'light' : remembered[kindOf(element)];
  if (ink) element.dataset.glassInk = ink;
}

/** Keeps every liquid surface sampled while the liquid glass is on (glass-tint.ts turns it on). */
export function startGlassSampling(): () => void {
  let timer = 0;
  const on = () => document.documentElement.dataset.liquid === 'on';
  const soon = (delay = 140) => {
    if (!on()) return;
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      for (const element of document.querySelectorAll<HTMLElement>(LIQUID_SURFACES)) seed(element);
      void sampleAll();
    }, delay);
  };
  const changes = new MutationObserver(() => soon());
  changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset', 'hidden', 'aria-pressed'] });
  const rootChanges = new MutationObserver(() => soon(60));
  rootChanges.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-theme-style', 'data-liquid', 'data-wallpaper'] });
  const later = () => soon(220);
  addEventListener('resize', later, { passive: true });
  document.addEventListener('scroll', later, { capture: true, passive: true });
  // A picture that finishes loading behind a surface changes what it sits on.
  document.addEventListener('load', (event) => event.target instanceof HTMLImageElement && soon(), { capture: true });
  soon(0);
  return () => {
    changes.disconnect();
    rootChanges.disconnect();
    removeEventListener('resize', later);
    document.removeEventListener('scroll', later, { capture: true });
  };
}
