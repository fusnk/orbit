/**
 * Whether a card's logo stands out from the artwork it's drawn over. A grey, gold or coloured wordmark on
 * bright or busy art (The Gentlemen's gold on a white backdrop, Nuremberg's grey on a pale sky, The Witcher's
 * silver on mist) faded into it, the card's usual shade being too light there. Measured as polish-2 measured
 * dark logos: WCAG contrast of the logo's mean luminance against the shaded art under its drawn pixels, with
 * 3:1 (what large type needs) as the line. A logo under it gets a deeper shade (styles.css `.logo-low`).
 */

/** sRGB channel values (0–255) in linear light. */
const LINEAR = Array.from({ length: 256 }, (_, v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));

const luminance = (r: number, g: number, b: number): number => 0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!;

/** Pixels as a canvas reads them (RGBA), with their size. */
export interface Picture {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** Where the logo is drawn and the frame's size, in the same (CSS pixel) units; `x`/`y` from the frame's top left. */
export interface Placement {
  frameWidth: number;
  frameHeight: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The card's shade over a point `fromBottom` (0 at the frame's bottom, 1 at its top) up the frame: black
 * at 0.7 at the bottom, 0.32 at 30% and none from 60% (styles.css `.still-shade`, its linear part; the Looks'
 * own are close to it). Its corner glow isn't counted, so this errs towards calling a logo faint.
 */
export function shadeAt(fromBottom: number): number {
  if (fromBottom >= 0.6) return 0;
  if (fromBottom >= 0.3) return 0.32 * (1 - (fromBottom - 0.3) / 0.3);
  return 0.7 - (0.7 - 0.32) * (fromBottom / 0.3);
}

/** The line under which a logo counts as faint (WCAG, large type). */
export const FAINT_CONTRAST = 3;

/**
 * The contrast between the logo (its pixels at least half opaque) and the artwork right under them, shaded
 * as the card shades it. The art fills the frame as `object-fit: cover` centres it. `logoLuminance` stands in
 * for the logo's own colours when it's drawn otherwise (a dark logo, drawn light). Null when there's too
 * little logo to judge.
 */
export function logoContrast(logo: Picture, art: Picture, place: Placement, logoLuminance?: number): number | null {
  // How the art covers the frame: scaled to fill it, centred, the overflow cut off.
  const scale = Math.max(place.frameWidth / art.width, place.frameHeight / art.height);
  const offsetX = (art.width * scale - place.frameWidth) / 2;
  const offsetY = (art.height * scale - place.frameHeight) / 2;
  let logoSum = 0;
  let artSum = 0;
  let count = 0;
  for (let ly = 0; ly < logo.height; ly++) {
    for (let lx = 0; lx < logo.width; lx++) {
      const i = (ly * logo.width + lx) * 4;
      if (logo.data[i + 3]! < 128) continue;
      // The logo pixel's centre, in the frame.
      const fx = place.x + ((lx + 0.5) / logo.width) * place.width;
      const fy = place.y + ((ly + 0.5) / logo.height) * place.height;
      const ax = Math.min(art.width - 1, Math.max(0, Math.floor((fx + offsetX) / scale)));
      const ay = Math.min(art.height - 1, Math.max(0, Math.floor((fy + offsetY) / scale)));
      const j = (ay * art.width + ax) * 4;
      // Black laid over the art at the shade's strength, as the browser blends it (in sRGB).
      const keep = 1 - shadeAt(1 - fy / place.frameHeight);
      artSum += luminance(Math.round(art.data[j]! * keep), Math.round(art.data[j + 1]! * keep), Math.round(art.data[j + 2]! * keep));
      logoSum += luminance(logo.data[i]!, logo.data[i + 1]!, logo.data[i + 2]!);
      count++;
    }
  }
  if (count < 16) return null;
  const a = logoLuminance ?? logoSum / count;
  const b = artSum / count;
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

/**
 * Where an image drawn `object-fit: contain` at `object-position` start/end bottom lands in its box: the
 * box's own rect in the frame, the image's natural size, and whether it hugs the right (right to left).
 */
export function containedRect(box: { x: number; y: number; width: number; height: number }, natural: { width: number; height: number }, right: boolean): { x: number; y: number; width: number; height: number } {
  const scale = Math.min(box.width / natural.width, box.height / natural.height);
  const width = natural.width * scale;
  const height = natural.height * scale;
  return { x: right ? box.x + box.width - width : box.x, y: box.y + box.height - height, width, height };
}
