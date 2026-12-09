/** A TMDB backdrop as Rust gives it for cards (1280 px wide): its address, split around the size. */
const TMDB_CARD_BACKDROP = /^(https:\/\/image\.tmdb\.org\/t\/p\/)w1280(\/.+)$/;
/**
 * A backdrop from Cinemeta's art host, as its meta gives it: `medium` is 1920 x 1080 (about 600 KB; `large` is the
 * same file), `small` 480 x 270 (about 25 KB).
 */
const METAHUB_BACKDROP = /^(https:\/\/images\.metahub\.space\/background\/)(?:medium|large)(\/.+)$/;

/** The sizes a card's backdrop comes in, as a `srcset`, or '' for an address with no smaller size. */
export function cardBackdropSrcset(src: string): string {
  const tmdb = TMDB_CARD_BACKDROP.exec(src);
  if (tmdb) {
    const [, base, file] = tmdb;
    return `${base}w300${file} 300w, ${base}w780${file} 780w, ${base}w1280${file} 1280w`;
  }
  const metahub = METAHUB_BACKDROP.exec(src);
  if (metahub) {
    const [, base, file] = metahub;
    return `${base}small${file} 480w, ${base}medium${file} 1920w`;
  }
  return '';
}
