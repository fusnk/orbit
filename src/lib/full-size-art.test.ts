import { describe, expect, it } from 'vitest';
import { fullSizeArt } from './full-size-art';

const TMDB = 'https://image.tmdb.org/t/p/w1280/abc.jpg';

describe('fullSizeArt', () => {
  it('asks TMDB for the full-size backdrop on a 4K window (3840 at 150%, 3840 at 100%)', () => {
    expect(fullSizeArt(TMDB, 2560 * 1.5)).toBe('https://image.tmdb.org/t/p/original/abc.jpg');
    expect(fullSizeArt(TMDB, 3840)).toBe('https://image.tmdb.org/t/p/original/abc.jpg');
  });

  it('keeps the 1280 one on a 1440p or 1080p window', () => {
    expect(fullSizeArt(TMDB, 2560)).toBe(TMDB);
    expect(fullSizeArt(TMDB, 1920)).toBe(TMDB);
  });

  it('leaves other sizes and other hosts alone', () => {
    expect(fullSizeArt('https://image.tmdb.org/t/p/w300/abc.jpg', 3840)).toBe('https://image.tmdb.org/t/p/w300/abc.jpg');
    expect(fullSizeArt('https://images.metahub.space/background/medium/tt1/img', 3840)).toBe('https://images.metahub.space/background/medium/tt1/img');
    expect(fullSizeArt('https://evil.example/https://image.tmdb.org/t/p/w1280/a.jpg', 3840)).toBe('https://evil.example/https://image.tmdb.org/t/p/w1280/a.jpg');
  });
});
