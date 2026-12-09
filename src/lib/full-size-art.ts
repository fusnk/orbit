/**
 * Banner-size artwork on a big screen. TMDB's backdrops come 1280 pixels wide (tmdb.rs), which a 4K window
 * stretches about three times across a banner; there, a full-width picture asks TMDB for its full-size file instead.
 * Below that (a 1440p window and smaller) the 1280 one stays: the full-size file is several times the download.
 */
const BIG_SCREEN = 3000;

/** `src` at full size when the window is `BIG_SCREEN` device pixels wide or more; otherwise (or not TMDB's) as it is. */
export function fullSizeArt(src: string, windowPixels = innerWidth * devicePixelRatio): string {
  if (windowPixels < BIG_SCREEN) return src;
  return src.replace(/^https:\/\/image\.tmdb\.org\/t\/p\/w1280\//, 'https://image.tmdb.org/t/p/original/');
}
