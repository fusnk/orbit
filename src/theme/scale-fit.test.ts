import { describe, expect, it } from 'vitest';
import { fittedScale } from './scale-fit';

describe('fittedScale', () => {
  it('keeps the scale picked where the window has room for it', () => {
    expect(fittedScale(150, 2560, 1440)).toBe(150);
    expect(fittedScale(150, 1920, 1080)).toBe(150);
    // Exactly 1.5 × the smallest window, and a hair under it from the OS's rounding.
    expect(fittedScale(150, 1440, 900)).toBe(150);
    expect(fittedScale(150, 1440, 899.6)).toBe(150);
  });

  it('steps down while the page would be smaller than the smallest window', () => {
    expect(fittedScale(150, 1280, 800)).toBe(125);
    // A 1366×768 laptop, maximised under the taskbar.
    expect(fittedScale(150, 1366, 728)).toBe(110);
    expect(fittedScale(150, 960, 600)).toBe(100);
    expect(fittedScale(125, 1100, 700)).toBe(110);
    expect(fittedScale(110, 1000, 640)).toBe(100);
  });

  it('never raises a scale, nor lowers one at or under 100%', () => {
    expect(fittedScale(110, 3840, 2160)).toBe(110);
    expect(fittedScale(90, 960, 600)).toBe(90);
    expect(fittedScale(100, 960, 600)).toBe(100);
  });

  it("keeps the scale picked when the window's size isn't known", () => {
    expect(fittedScale(150, NaN, NaN)).toBe(150);
    expect(fittedScale(150, 0, 0)).toBe(150);
  });
});
