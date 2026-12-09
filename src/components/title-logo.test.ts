import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));
vi.mock('../theme/appearance', () => ({ appearance: () => ({ logos: true }) }));
/** An image whose error listener the test can fire. */
vi.mock('../lib/dom', () => ({
  h: () => {
    const listeners = new Map<string, () => void>();
    return { listeners, addEventListener: (type: string, listener: () => void) => listeners.set(type, listener) };
  },
}));

import type { Title } from '../catalog/titles';
import { darkLogoLift, isDarkLogo, isSolidLogo, knownLogo, logoImage } from './title-logo';

const titled = (logo: string): Title => ({ id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [], logo });
const fail = (src: string) => (logoImage(src, 'title-logo') as unknown as { listeners: Map<string, () => void> }).listeners.get('error')!();

describe('title logos', () => {
  afterEach(() => vi.useRealTimers());

  it('shows the name for a logo that failed, but tries it again later', () => {
    // Remembered for the whole session, a logo that failed once (the network still waking after
    // sleep, say) showed as a name until Orbit restarted, and the list of them only grew.
    vi.useFakeTimers({ now: 0 });
    const src = 'https://img.example/logo.png';
    fail(src);
    expect(knownLogo(titled(src))).toBeNull();
    vi.setSystemTime(60 * 60_000);
    expect(knownLogo(titled(src))).toBe(src);
  });

  it('remembers a bounded number of failures, letting the oldest go', () => {
    vi.useFakeTimers({ now: 0 });
    for (let i = 0; i < 2000; i++) fail(`https://img.example/${i}.png`);
    expect(knownLogo(titled('https://img.example/0.png'))).toBe('https://img.example/0.png');
    expect(knownLogo(titled('https://img.example/1999.png'))).toBeNull();
  });
});

describe('dark logos', () => {
  const pixels = (...rgba: number[][]) => new Uint8ClampedArray(Array.from({ length: 20 }, () => rgba).flat(2));

  it('are told by their drawn pixels: black or navy is dark, white or gold is not', () => {
    expect(isDarkLogo(pixels([0, 0, 0, 255]))).toBe(true);
    expect(isDarkLogo(pixels([20, 30, 70, 255]))).toBe(true);
    expect(isDarkLogo(pixels([255, 255, 255, 255]))).toBe(false);
    expect(isDarkLogo(pixels([240, 190, 40, 255]))).toBe(false);
  });

  it('count a muted slate blue as dark: under 3:1 against the dark art, it could not be read', () => {
    // The Odyssey (2026): its letters average rgb(52, 78, 105), about 2.4:1 on black.
    expect(isDarkLogo(pixels([52, 78, 105, 255]))).toBe(true);
    // A strong red or a mid grey reads well enough on dark art, and keeps its own colour.
    expect(isDarkLogo(pixels([200, 30, 30, 255]))).toBe(false);
    expect(isDarkLogo(pixels([128, 128, 128, 255]))).toBe(false);
  });

  it('look past the transparent space around the letters, and say nothing of a logo with almost nothing drawn', () => {
    expect(isDarkLogo(pixels([255, 255, 255, 0], [0, 0, 0, 255]))).toBe(true);
    expect(isDarkLogo(new Uint8ClampedArray([0, 0, 0, 255]))).toBe(false);
  });
});

describe('studio logos on a solid plate', () => {
  it('are told from cut-out ones by how much of them is opaque', () => {
    const plate = new Uint8ClampedArray(Array.from({ length: 100 }, () => [30, 30, 30, 255]).flat());
    const cutOut = new Uint8ClampedArray(Array.from({ length: 100 }, (_, i) => [30, 30, 30, i % 3 ? 0 : 255]).flat());
    expect(isSolidLogo(plate)).toBe(true);
    expect(isSolidLogo(cutOut)).toBe(false);
  });
});

describe('dark logos drawn light', () => {
  const pixels = (...rgba: number[][]) => new Uint8ClampedArray(Array.from({ length: 20 }, () => rgba).flat(2));

  it("brighten The Odyssey's slate past the light slate inverting alone gave", () => {
    // Inverted, rgb(52, 78, 105) became about rgb(158, 184, 211): luminance 0.46, dim on dark art.
    const lift = darkLogoLift(pixels([52, 78, 105, 255]));
    expect(lift).toBeGreaterThan(1.15);
    expect(lift).toBeLessThan(1.4);
  });

  it('leave a black logo as inverting draws it (white), and ignore the clear space round the letters', () => {
    expect(darkLogoLift(pixels([0, 0, 0, 255]))).toBe(1);
    expect(darkLogoLift(pixels([255, 255, 255, 0], [0, 0, 0, 255]))).toBe(1);
  });

  it('stop at a bound for a logo that can never get that bright', () => {
    expect(darkLogoLift(pixels([255, 255, 255, 255]))).toBeLessThanOrEqual(4);
  });
});
