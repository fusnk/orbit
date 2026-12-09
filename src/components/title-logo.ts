/**
 * Title logos in place of names (Settings → Use title logos): the banners,
 * the player's loading and pause screens. Titles from catalogs and TMDB often
 * come without a logo, so an IMDb title's full details (cached) fill it in.
 */
import { invoke } from '@tauri-apps/api/core';
import { loadMeta } from '../catalog/service';
import type { Title } from '../catalog/titles';
import { h } from '../lib/dom';
import { appearance } from '../theme/appearance';
import { containedRect, FAINT_CONTRAST, logoContrast } from './logo-contrast';
import './title-logo.css';

/**
 * Logos that failed to load, and when: the name shows instead for a while.
 * Not for good: a logo that failed while the network was still waking (after
 * sleep, say) would otherwise show as a name until Orbit restarted. Capped, so
 * a long session of failures doesn't grow it without end.
 */
const failed = new Map<string, number>();
const FAILED_FOR_MS = 30 * 60_000;
const MAX_FAILED = 500;
// The connection coming back is the likeliest fix for every failure.
if (typeof window !== 'undefined') window.addEventListener('online', () => failed.clear());

function failedNow(src: string): boolean {
  const at = failed.get(src);
  if (at === undefined) return false;
  if (Date.now() - at < FAILED_FOR_MS) return true;
  failed.delete(src);
  return false;
}

function noteFailed(src: string): void {
  failed.delete(src);
  if (failed.size >= MAX_FAILED) failed.delete(failed.keys().next().value!);
  failed.set(src, Date.now());
}

const usable = (src: string | undefined): src is string => !!src?.startsWith('https://') && !failedNow(src);

/** The title's logo address, or null if logos are off or it has none. */
export async function findLogo(title: Title): Promise<string | null> {
  if (!appearance().logos) return null;
  if (usable(title.logo)) return title.logo;
  if (!/^tt\d+$/.test(title.id)) return null;
  const logo = (await loadMeta(title.type, title.id).catch(() => null))?.logo;
  return usable(logo) && appearance().logos ? logo : null;
}

/** The logo the title already carries (no lookup), or null if logos are off or it has none. */
export function knownLogo(title: Title): string | null {
  return appearance().logos && usable(title.logo) ? title.logo : null;
}

/**
 * Whether a logo's drawn pixels (RGBA, as a canvas reads them) are dark: a black, navy or slate logo,
 * which vanishes on the dark art and scrims it's shown over. Their mean relative luminance (WCAG, from
 * linear light) of the pixels at least half opaque gives under 3:1 against black, the least large type
 * needs. A logo with too few drawn pixels to judge isn't dark.
 */
export function isDarkLogo(pixels: Uint8ClampedArray): boolean {
  let sum = 0;
  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue;
    sum += 0.2126 * LINEAR[pixels[i]!]! + 0.7152 * LINEAR[pixels[i + 1]!]! + 0.0722 * LINEAR[pixels[i + 2]!]!;
    count++;
  }
  return count >= 16 && (sum / count + 0.05) / 0.05 < 3;
}
/** sRGB channel values (0–255) in linear light. */
const LINEAR = Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));

/** CSS `hue-rotate(180deg)` (Filter Effects), applied to sRGB values as the browser draws it. */
const HUE_180 = [
  [-0.574, 1.43, 0.144],
  [0.426, 0.43, 0.144],
  [0.426, 1.43, -0.856],
] as const;

/** The mean luminance a dark logo drawn light reaches: 0.7 gives over 4.5:1 on art up to 0.1 (a dark backdrop under a scrim). */
const LIGHT_LOGO = 0.7;

/**
 * How much a dark logo, drawn light (title-logo.css: `invert(1) hue-rotate(180deg)`), is brightened as well
 * (`brightness()`), so its mean luminance reaches LIGHT_LOGO. Inverted alone, The Odyssey's slate turned a
 * light slate (0.46) that still read dim on dark art. Its hue stays as a tint; channels that reach white stop there.
 */
export function darkLogoLift(pixels: Uint8ClampedArray): number {
  const drawn: [number, number, number][] = [];
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3]! < 128) continue;
    const inverted = [255 - pixels[i]!, 255 - pixels[i + 1]!, 255 - pixels[i + 2]!];
    drawn.push(HUE_180.map((row) => row[0] * inverted[0]! + row[1] * inverted[1]! + row[2] * inverted[2]!) as [number, number, number]);
  }
  const channel = (v: number) => LINEAR[Math.round(Math.min(255, Math.max(0, v)))]!;
  const mean = (k: number) => drawn.reduce((sum, [r, g, b]) => sum + 0.2126 * channel(r * k) + 0.7152 * channel(g * k) + 0.0722 * channel(b * k), 0) / Math.max(1, drawn.length);
  // In steps of 5%, up to four times as bright.
  let steps = 0;
  while (steps < 60 && mean(1 + steps / 20) < LIGHT_LOGO) steps++;
  return 1 + steps / 20;
}

/**
 * Whether a logo is drawn on a solid plate (nearly every pixel opaque) rather than cut out: a studio
 * logo drawn white as a silhouette (`network-logo`) would be a white box.
 */
export function isSolidLogo(pixels: Uint8ClampedArray): boolean {
  let opaque = 0;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! >= 128) opaque++;
  return pixels.length > 0 && opaque / (pixels.length / 4) > 0.9;
}

/** Logos already read: their pixels, small. */
const read = new Map<string, Promise<Uint8ClampedArray | null>>();

/** The logo's pixels, READ_WIDTH wide (readPixels): null when it can't be read. */
function logoPixels(src: string): Promise<Uint8ClampedArray | null> {
  let known = read.get(src);
  if (known) return known;
  known = readPixels(src);
  read.set(src, known);
  return known;
}

/** How wide pictures are read: enough for a logo's colours and its contrast on a backdrop. */
const READ_WIDTH = 64;

/**
 * A picture's pixels, READ_WIDTH wide: null when it can't be fetched or read.
 *
 * Fetched again by Rust (`art_fetch`, the artwork rules: https, no local or private hosts) and decoded from those
 * bytes straight to READ_WIDTH, off the main thread. Drawing a loaded <img> on a canvas instead decoded the whole
 * picture on the main thread, 8–28 ms for each backdrop: in Crimson, whose Discover cards check every logo against
 * its backdrop as they load, that took most of each frame while scrolling. No way of reading off the page's thread
 * gives the <img> canvas's pixels exactly (every createImageBitmap setting, and a full decode drawn on a worker's
 * canvas, were tried, 12-07), so logos near the dark line can come out on the other side. 'low' was picked over
 * 'medium': 'medium' read Spider-Man: Brand New Day's red and blue logo as dark and drew it inverted; 'low' draws
 * fewer logos light than before (Meet the Parents, inverted before, keeps its own dark red), never more.
 * A picture Rust won't fetch (a host the artwork rules refuse) or that can't be decoded this way (an SVG logo) is
 * read the old way. One that didn't come (offline, slow: Rust gives up after 10 s) isn't: the old way would only
 * wait again and then decode on the main thread.
 */
async function readPixels(src: string): Promise<Uint8ClampedArray | null> {
  if (!src.startsWith('https:')) return readShownPixels(src);
  let bytes: ArrayBuffer;
  try {
    bytes = await invoke<ArrayBuffer>('art_fetch', { url: src });
  } catch (err) {
    const kind = (err as { kind?: string } | null)?.kind;
    return kind === 'blocked' || kind === 'invalid-url' || kind === 'invalid-response' || kind === 'too-large' ? readShownPixels(src) : null;
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes]), { resizeWidth: READ_WIDTH, resizeQuality: 'low' });
  } catch {
    return readShownPixels(src);
  }
  try {
    return drawnPixels(bitmap, bitmap.width, bitmap.height);
  } catch {
    return null;
  } finally {
    bitmap.close();
  }
}

/** `source` drawn READ_WIDTH wide on a canvas and read back: null if the canvas can't be read. */
function drawnPixels(source: CanvasImageSource, width: number, height: number): Uint8ClampedArray | null {
  const w = READ_WIDTH;
  const hgt = Math.max(1, Math.round((height / Math.max(1, width)) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = hgt;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, w, hgt);
  return context.getImageData(0, 0, w, hgt).data;
}

/**
 * The old way, for a picture readPixels can't take (a media server's own address, not https; an SVG): read as
 * CORS allows, decoding on the main thread. The shown image's copy, fetched without CORS, may be cached without the
 * header CORS needs, so then from an address of its own.
 */
function readShownPixels(src: string): Promise<Uint8ClampedArray | null> {
  return readImage(src).then((pixels) => pixels ?? readImage(`${src}${src.includes('?') ? '&' : '?'}orbit-cors`));
}

function readImage(src: string): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const probe = new Image();
    probe.crossOrigin = 'anonymous';
    probe.referrerPolicy = 'no-referrer';
    probe.decoding = 'async';
    probe.onload = () => {
      try {
        resolve(drawnPixels(probe, probe.naturalWidth, probe.naturalHeight));
      } catch {
        resolve(null);
      }
    };
    probe.onerror = () => resolve(null);
    probe.src = src;
  });
}

/**
 * The logo's image. Its alt is empty: the name stays beside it for screen readers. A dark logo
 * gets `logo-dark` once it's known to be (title-logo.css): drawn light, to stand out on dark art.
 */
export function logoImage(src: string, className: string, lazy = false): HTMLImageElement {
  const img = h('img', { class: className, src, alt: '', decoding: 'async', loading: lazy ? 'lazy' : 'eager', referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => noteFailed(src), { once: true });
  glowIfDark(img, src);
  return img;
}

/**
 * Gives `img` (a title's logo, from `src`) `logo-dark` once it has loaded, if it's dark (and cut out: a dark plate
 * would turn into a white box), with the brightening that makes it read clearly (`--logo-lift`, darkLogoLift).
 */
export function glowIfDark(img: HTMLImageElement, src: string): void {
  img.addEventListener(
    'load',
    () =>
      // Watched by its holder: a card's logo has no box of its own until the card shows it (styles.css).
      readWhenNear(img.closest<HTMLElement>('.card') ?? img.parentElement ?? img, async () => {
        const pixels = await logoPixels(src);
        if (!pixels || !isDarkLogo(pixels) || isSolidLogo(pixels)) return;
        img.style.setProperty('--logo-lift', String(darkLogoLift(pixels)));
        img.classList.add('logo-dark');
      }),
    { once: true },
  );
}

/** Picture reads running at once. A fast scroll down Crimson's Discover asked Rust for 180–290 pictures together;
 *  they queued past its 10 s timeout. */
const MAX_READS = 4;
/** Reads waiting their turn, the newest (the cards just come into view) first. */
const waitingReads: { el: Element; run: () => Promise<void> }[] = [];
let reads = 0;
/** What's on screen or nearly, of the elements waiting to be read. */
const nearNow = new Set<Element>();
/** The reads asked for each element not done yet: put back in line whenever it comes near again. */
const pendingReads = new Map<Element, (() => Promise<void>)[]>();
let nearWatch: IntersectionObserver | null = null;
/** Elements waiting at which those no longer on the page are dropped. */
const SWEEP_AT = 300;
let sweepAt = SWEEP_AT;

/**
 * Runs `run` (reading pictures for `el`) once `el` is on screen or nearly, a few at a time, newest first. One that
 * leaves before its turn waits until it's back: a card scrolled past costs nothing, and one shown again is read then.
 */
function readWhenNear(el: Element, run: () => Promise<void>): void {
  nearWatch ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) {
          nearNow.delete(entry.target);
          continue;
        }
        nearNow.add(entry.target);
        for (const task of pendingReads.get(entry.target) ?? []) waitingReads.push({ el: entry.target, run: task });
      }
      nextRead();
    },
    { rootMargin: '25% 0px' },
  );
  const tasks = pendingReads.get(el);
  if (tasks) tasks.push(run);
  else {
    // Cards taken off the page while waiting (a genre switch drops a whole grid): let them go.
    if (pendingReads.size >= sweepAt) {
      for (const waiting of [...pendingReads.keys()]) if (!waiting.isConnected) forget(waiting);
      sweepAt = Math.max(SWEEP_AT, pendingReads.size * 2);
    }
    pendingReads.set(el, [run]);
    nearWatch.observe(el);
  }
  if (nearNow.has(el)) {
    waitingReads.push({ el, run });
    nextRead();
  }
}

function nextRead(): void {
  while (reads < MAX_READS && waitingReads.length) {
    const { el, run } = waitingReads.pop()!;
    const tasks = pendingReads.get(el);
    // Gone from the screen (or the page) since, or already read by an earlier turn: back when it's near again.
    if (!el.isConnected || !nearNow.has(el) || !tasks?.includes(run)) {
      if (!el.isConnected) forget(el);
      continue;
    }
    tasks.splice(tasks.indexOf(run), 1);
    if (!tasks.length) forget(el);
    reads++;
    void run()
      .catch((err: unknown) => console.warn('Could not read a picture', err))
      .finally(() => {
        reads--;
        nextRead();
      });
  }
}

function forget(el: Element): void {
  pendingReads.delete(el);
  nearNow.delete(el);
  nearWatch?.unobserve(el);
}

/**
 * Gives `card` `logo-low` (a deeper shade, styles.css) when its logo, drawn in `img` from `src`, is faint on the
 * artwork `art` under it (logo-contrast.ts). Waits for both; does nothing when either can't be read.
 */
export function markFaintLogo(card: HTMLElement, frame: HTMLElement, art: HTMLImageElement, img: HTMLImageElement, src: string): void {
  const loaded = (image: HTMLImageElement) => {
    // One that already failed fires nothing more. One with no address yet (a backdrop scrolled past before it came,
    // cards.ts `letGo`) reads as complete, but loads once its card is near again.
    if (image.complete && image.hasAttribute('src')) return Promise.resolve(image.naturalWidth > 0);
    return new Promise<boolean>((resolve) => {
      image.addEventListener('load', () => resolve(true), { once: true });
      image.addEventListener('error', () => resolve(false), { once: true });
    });
  };
  void loaded(art).then((ok) => {
    const artSrc = art.currentSrc || art.src;
    if (!ok || !artSrc || !card.isConnected) return;
    readWhenNear(card, () => readContrast(artSrc));
  });
  const readContrast = async (artSrc: string) => {
    const [logo, backdrop] = await Promise.all([logoPixels(src), backdropPixels(artSrc)]);
    if (!logo || !backdrop || !card.isConnected) return;
    const frameRect = frame.getBoundingClientRect();
    const box = img.getBoundingClientRect();
    if (!frameRect.width || !box.width || !img.naturalWidth || !art.naturalWidth) return;
    const position = getComputedStyle(img).objectPosition;
    const atEnd = position.startsWith('100%') || position.startsWith('right');
    const drawn = containedRect({ x: box.left - frameRect.left, y: box.top - frameRect.top, width: box.width, height: box.height }, { width: img.naturalWidth, height: img.naturalHeight }, atEnd);
    const picture = (data: Uint8ClampedArray) => ({ data, width: READ_WIDTH, height: data.length / 4 / READ_WIDTH });
    // A dark logo is drawn light (title-logo.css), to darkLogoLift's luminance. Asked of the pixels, as glowIfDark
    // does, not of `logo-dark`: glowIfDark's own read may still be waiting its turn (readWhenNear).
    const logoLuminance = isDarkLogo(logo) && !isSolidLogo(logo) ? LIGHT_LOGO : undefined;
    const contrast = logoContrast(picture(logo), picture(backdrop), { frameWidth: frameRect.width, frameHeight: frameRect.height, ...drawn }, logoLuminance);
    if (contrast !== null && contrast < FAINT_CONTRAST) card.classList.add('logo-low');
  };
}

/** Backdrops already read, kept apart from the logos and few: a long scroll passes hundreds. */
const backdrops = new Map<string, Promise<Uint8ClampedArray | null>>();
const MAX_BACKDROPS = 120;

/**
 * A backdrop's pixels, READ_WIDTH wide, for markFaintLogo. A TMDB one is fetched at its smallest size rather than
 * at the size shown: only READ_WIDTH pixels are kept.
 */
function backdropPixels(src: string): Promise<Uint8ClampedArray | null> {
  const small = src.replace(/(image\.tmdb\.org\/t\/p\/)(w\d+|original)\//, '$1w300/');
  let known = backdrops.get(small);
  if (known) return known;
  if (backdrops.size >= MAX_BACKDROPS) backdrops.delete(backdrops.keys().next().value!);
  known = readPixels(small);
  backdrops.set(small, known);
  return known;
}

/**
 * A heading holding the title's name, which gives way to its logo once that
 * has loaded (the name stays for screen readers, and comes back if the logo
 * fails). A heading replaced before its logo is found just never shows it.
 * With `minAspect`, a logo narrower than that (width over height) keeps the name.
 * With `room`, that class is on the heading while a logo may still come (one the title carries, or one to look up
 * by its IMDb id), so the page can keep the logo's room from the start; it goes once there's none to show.
 */
export function titleHeading(tag: 'h2' | 'span', className: string, title: Title, options: { minAspect?: number; room?: string } = {}): HTMLElement {
  const heading = h(tag, { class: `${className} title-logo-heading` }, h('span', { class: 'title-logo-name' }, title.name));
  const { room } = options;
  if (room && appearance().logos && (usable(title.logo) || /^tt\d+$/.test(title.id))) heading.classList.add(room);
  const noLogo = () => room && heading.classList.remove(room);
  void findLogo(title).then((src) => {
    if (!src) return noLogo();
    const img = logoImage(src, 'title-logo');
    img.addEventListener(
      'load',
      () => {
        // A stacked logo shrunk into a slim line can't be read: the name stays instead.
        if (options.minAspect && img.naturalWidth < img.naturalHeight * options.minAspect) {
          img.remove();
          noLogo();
        } else heading.classList.add('has-logo');
      },
      { once: true },
    );
    img.addEventListener(
      'error',
      () => {
        heading.classList.remove('has-logo');
        img.remove();
        noLogo();
      },
      { once: true },
    );
    heading.append(img);
  });
  return heading;
}

/**
 * A network's or studio's logo on a title page (TMDB's, drawn white). Its own class: `.title-logo` is the
 * title's logo, hidden until it loads, which kept these from ever showing. One that doesn't load is dropped.
 */
export function networkLogo(logo: { name: string; logo: string }): HTMLImageElement {
  const img = h('img', { class: 'network-logo', src: logo.logo, alt: logo.name, title: logo.name, referrerpolicy: 'no-referrer' });
  img.addEventListener('error', () => img.remove(), { once: true });
  // One on a solid plate shows as it is (title-logo.css): drawn white, it was a white box.
  img.addEventListener('load', () => void logoPixels(logo.logo).then((pixels) => pixels && isSolidLogo(pixels) && img.classList.add('network-logo-solid')), { once: true });
  return img;
}
