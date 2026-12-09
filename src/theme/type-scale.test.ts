/**
 * Text stays on the type scale: no stylesheet sets a size by hand below its smallest step,
 * --font-size-xs (12px). Labels at 11px (poster scores, Settings' stats, quality badges) were
 * hard to read on a 1440p screen at 100%. The deliberate exceptions are listed with why.
 */
import { describe, expect, it } from 'vitest';

const sheets = import.meta.glob('../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Smaller on purpose: a site's mark drawn inside a 12px score tag, and the player's own overlays and Theme Studio's dense editor. */
const ALLOWED = new Set(['../components/poster-scores.css 8px', '../rooms/player/player.css 10px', '../rooms/player/player.css 11px', '../rooms/player/playerplus.css 11px', '../rooms/studio/studio.css 11.5px']);

describe('type scale', () => {
  it('sets no hand-written font size below 12px outside the listed exceptions', () => {
    const small: string[] = [];
    for (const [file, css] of Object.entries(sheets)) {
      for (const [, size] of css.matchAll(/font-size:\s*([\d.]+)px/g)) {
        if (Number(size) < 12 && !ALLOWED.has(`${file} ${size}px`)) small.push(`${file} ${size}px`);
      }
    }
    expect(small).toEqual([]);
  });
});
