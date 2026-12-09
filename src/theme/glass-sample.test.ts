import { describe, expect, it } from 'vitest';
import { alphaAt, densityFor, inkContrast, materialFor, PANEL_FLOOR, type Backdrop } from './glass-sample';

const dark = materialFor('dark', 'light');
// The nav's light names on a busy banner: what read through a Glass menu at the controls' thin tint.
const busy: Backdrop = { average: [120, 80, 140], brightest: [235, 225, 240], darkest: [30, 20, 40], luminance: 0.3, texture: 0.8, chroma: 0.4 };

describe("a menu's or panel's glass", () => {
  it('never goes under the floor, scaled with the Appearance tint (0 stays clear)', () => {
    expect(alphaAt(dark, 0, 1)).toBeCloseTo(0.16);
    expect(alphaAt(dark, 0, 1, PANEL_FLOOR)).toBeCloseTo(0.6);
    expect(alphaAt(dark, 0, 0.5, PANEL_FLOOR)).toBeCloseTo(0.3);
    expect(alphaAt(dark, 0, 0, PANEL_FLOOR)).toBe(0);
    expect(alphaAt(dark, 4, 1, PANEL_FLOOR)).toBe(0.92);
  });

  it('holds its text at a lower density than thin glass needs over the same art', () => {
    const thin = densityFor(busy, dark, 1, 4.5);
    const floored = densityFor(busy, dark, 1, 4.5, PANEL_FLOOR);
    expect(floored).toBeLessThanOrEqual(thin);
    expect(inkContrast(busy.brightest, dark, floored, 1, PANEL_FLOOR)).toBeGreaterThanOrEqual(4.5);
  });
});
