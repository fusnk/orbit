import { describe, expect, it } from 'vitest';
import { containedRect, FAINT_CONTRAST, logoContrast, shadeAt } from './logo-contrast';

/** A width × height picture of one colour. */
function flat(width: number, height: number, [r, g, b, a]: [number, number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set([r, g, b, a], i);
  return { data, width, height };
}

// A logo along the bottom left of a 16:9 card, as the landscape cards draw it.
const place = { frameWidth: 320, frameHeight: 180, x: 12, y: 120, width: 200, height: 48 };

describe('logo contrast', () => {
  it('the shade: strongest at the bottom, none from 60% up', () => {
    expect(shadeAt(0)).toBeCloseTo(0.7);
    expect(shadeAt(0.3)).toBeCloseTo(0.32);
    expect(shadeAt(0.6)).toBe(0);
    expect(shadeAt(0.9)).toBe(0);
  });

  it('a white logo on dark art stands out', () => {
    const contrast = logoContrast(flat(64, 16, [255, 255, 255, 255]), flat(64, 36, [30, 30, 30, 255]), place)!;
    expect(contrast).toBeGreaterThan(FAINT_CONTRAST);
  });

  it('a grey logo on white art (Nuremberg) is faint, shade and all', () => {
    const contrast = logoContrast(flat(64, 16, [200, 200, 200, 255]), flat(64, 36, [245, 245, 245, 255]), place)!;
    expect(contrast).toBeLessThan(FAINT_CONTRAST);
  });

  it('a gold logo on mid art (The Gentlemen) is faint', () => {
    const contrast = logoContrast(flat(64, 16, [190, 150, 80, 255]), flat(64, 36, [170, 160, 150, 255]), place)!;
    expect(contrast).toBeLessThan(FAINT_CONTRAST);
  });

  it('only the art under the logo counts: bright sky above a dark foreground is fine', () => {
    const art = flat(64, 36, [20, 20, 20, 255]);
    for (let y = 0; y < 18; y++) for (let x = 0; x < 64; x++) art.data.set([250, 250, 250, 255], (y * 64 + x) * 4);
    expect(logoContrast(flat(64, 16, [255, 255, 255, 255]), art, place)!).toBeGreaterThan(FAINT_CONTRAST);
  });

  it('art of another shape is cut as `cover` cuts it: a 4:3 picture loses its top and bottom', () => {
    // 64×48 (4:3) in a 16:9 frame: the frame shows rows 6 to 42, and the logo sits over rows 30 to 40. Bright
    // rows 20 to 29 are above it (unshifted, they'd have been under it), so a light grey logo is on the dark.
    const logo = flat(64, 16, [200, 200, 200, 255]);
    const art = flat(64, 48, [20, 20, 20, 255]);
    for (let y = 20; y < 30; y++) for (let x = 0; x < 64; x++) art.data.set([255, 255, 255, 255], (y * 64 + x) * 4);
    expect(logoContrast(logo, art, place)!).toBeGreaterThan(FAINT_CONTRAST);
    // Brighten the rows the frame does show under the logo (art rows 30 to 40) and it turns faint.
    for (let y = 28; y < 42; y++) for (let x = 0; x < 64; x++) art.data.set([255, 255, 255, 255], (y * 64 + x) * 4);
    expect(logoContrast(logo, art, place)!).toBeLessThan(FAINT_CONTRAST);
  });

  it('a dark logo is judged as drawn light, and a see-through one not at all', () => {
    const art = flat(64, 36, [40, 40, 40, 255]);
    expect(logoContrast(flat(64, 16, [10, 10, 10, 255]), art, place, 0.7)!).toBeGreaterThan(FAINT_CONTRAST);
    expect(logoContrast(flat(64, 16, [255, 255, 255, 0]), art, place)).toBeNull();
  });

  it('contain at the bottom start (or end, right to left)', () => {
    const box = { x: 12, y: 85, width: 200, height: 83 };
    expect(containedRect(box, { width: 400, height: 100 }, false)).toEqual({ x: 12, y: 118, width: 200, height: 50 });
    expect(containedRect(box, { width: 100, height: 100 }, true)).toEqual({ x: 129, y: 85, width: 83, height: 83 });
  });
});
