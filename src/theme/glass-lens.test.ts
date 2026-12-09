import { describe, expect, it } from 'vitest';
import { lensField, lensSupported, slabField, stripBox } from './glass-lens';

const shape = { width: 300, height: 120, radius: 30, band: 30 };
const pixel = (field: ReturnType<typeof lensField>, x: number, y: number) => {
  const index = (y * field.mapWidth + x) * 4;
  return [...field.data.slice(index, index + 4)];
};

describe('the glass lens', () => {
  it('leaves the middle of the glass flat', () => {
    const field = lensField(shape);
    expect(pixel(field, 150, 60).slice(0, 2)).toEqual([128, 128]);
  });

  it('bends the backdrop inward at the rim, toward the middle', () => {
    const field = lensField(shape);
    // On the left edge the backdrop is read from further right (R above neutral), on the top from further down.
    expect(pixel(field, 4, 60)[0]).toBeGreaterThan(140);
    expect(pixel(field, 150, 2)[1]).toBeGreaterThan(140);
    // And the opposite way on the opposite edges.
    expect(pixel(field, 295, 60)[0]).toBeLessThan(116);
    expect(pixel(field, 150, 117)[1]).toBeLessThan(116);
  });

  it('bends harder the nearer the edge', () => {
    const field = lensField(shape);
    expect(pixel(field, 150, 1)[1]).toBeGreaterThan(pixel(field, 150, 20)[1] ?? 0);
  });

  it('pulls along the corner diagonal in a rounded corner', () => {
    const field = lensField(shape);
    const [r = 0, g = 0] = pixel(field, 12, 12);
    expect(r).toBeGreaterThan(128);
    expect(g).toBeGreaterThan(128);
    expect(Math.abs(r - g)).toBeLessThanOrEqual(2);
  });

  it('caps the map size for big surfaces', () => {
    const field = lensField({ ...shape, width: 1800, height: 900 });
    expect(Math.max(field.mapWidth, field.mapHeight)).toBeLessThanOrEqual(640);
  });

  it('only runs where backdrop-filter takes an SVG filter (Chromium, not Android)', () => {
    expect(lensSupported('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe(true);
    expect(lensSupported('Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15')).toBe(false);
    expect(lensSupported('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe(false);
  });
});

describe('the slab lens strips', () => {
  const area = (b: { width: number; height: number }) => b.width * b.height;

  it('cover the whole rim exactly once and leave the middle out', () => {
    for (const [width, height, size] of [[612, 362, 44], [256, 578, 44], [44, 44, 22], [109, 44, 22], [1920, 60, 22]] as const) {
      const boxes = (['top', 'bottom', 'left', 'right'] as const).map((strip) => stripBox(strip, size, width, height));
      const s = Math.min(size, Math.floor(width / 2), Math.floor(height / 2));
      const covered = (x: number, y: number) => boxes.filter((b) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height).length;
      for (let y = 0; y < height; y += 3)
        for (let x = 0; x < width; x += 3) {
          const inRim = x < s || x >= width - s || y < s || y >= height - s;
          expect(covered(x, y)).toBe(inRim ? 1 : 0);
        }
      expect(boxes.reduce((sum, b) => sum + area(b), 0)).toBe(width * height - Math.max(0, width - 2 * s) * Math.max(0, height - 2 * s));
    }
  });

  it('only leave out what the map does not bend', () => {
    // The map past the rim is flat (128, 128): nothing there for the colour passes to do.
    const rim = 44;
    const field = slabField({ width: 300, height: 200, radius: 22, rim });
    for (let y = rim; y < 200 - rim; y += 1)
      for (let x = rim; x < 300 - rim; x += 1) {
        const i = (y * 300 + x) * 4;
        expect([field.data[i], field.data[i + 1]]).toEqual([128, 128]);
      }
  });
});
