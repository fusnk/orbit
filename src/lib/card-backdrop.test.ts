import { describe, expect, it } from 'vitest';
import { cardBackdropSrcset } from './card-backdrop';

describe('cardBackdropSrcset', () => {
  it("offers Cinemeta's 480 px backdrop beside its 1920 px one", () => {
    expect(cardBackdropSrcset('https://images.metahub.space/background/medium/tt0111161/img')).toBe(
      'https://images.metahub.space/background/small/tt0111161/img 480w, https://images.metahub.space/background/medium/tt0111161/img 1920w',
    );
    expect(cardBackdropSrcset('https://images.metahub.space/background/large/tt0468569/img')).toContain('/background/small/tt0468569/img 480w');
  });
  it("keeps TMDB's three sizes", () => {
    expect(cardBackdropSrcset('https://image.tmdb.org/t/p/w1280/abc.jpg')).toBe(
      'https://image.tmdb.org/t/p/w300/abc.jpg 300w, https://image.tmdb.org/t/p/w780/abc.jpg 780w, https://image.tmdb.org/t/p/w1280/abc.jpg 1280w',
    );
  });
  it('leaves other addresses and logos alone', () => {
    expect(cardBackdropSrcset('https://images.metahub.space/logo/medium/tt0111161/img')).toBe('');
    expect(cardBackdropSrcset('https://example.com/background/medium/x.jpg')).toBe('');
  });
});
