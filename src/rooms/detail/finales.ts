/**
 * Which episodes end a season, or the whole show, for a tag in the episode list. Addons don't say how
 * many episodes a season will have, so a season counts as over once a later one is listed; the show's
 * last season, once the show has ended (its status, or a closed year range like "2008–2013"). A midseason
 * finale is the episode before a long break in a season's air dates.
 */
import type { Title } from '../../catalog/titles';
import { releasedAt } from '../../lib/air-date';

export type Finale = 'season' | 'series' | 'midseason';

/** Each finale's tag text. */
export const FINALE_LABEL = { season: 'titles.detail.season-finale', series: 'titles.detail.series-finale', midseason: 'titles.detail.midseason-finale' } as const;

/** A break this long between two of a season's episodes splits it in two (a holiday week or three doesn't). */
const MIDSEASON_BREAK_MS = 42 * 24 * 3600 * 1000;

/** "season:episode" → which finale it is. */
export function finales(title: Pick<Title, 'seasons' | 'status' | 'year'>): Map<string, Finale> {
  const found = new Map<string, Finale>();
  const regular = (title.seasons ?? []).filter((s) => s.number > 0 && s.episodes.length);
  if (!regular.length) return found;
  const lastSeason = Math.max(...regular.map((s) => s.number));
  const ended = /\b(ended|cancell?ed|concluded)\b/i.test(title.status ?? '') || /^\d{4}\s*[–-]\s*\d{4}$/.test((title.year ?? '').trim());
  for (const season of regular) {
    const inOrder = [...season.episodes].sort((a, b) => a.number - b.number);
    // Two episodes before the break at least, so a pilot shown early as a preview isn't one.
    for (let i = 1; i < inOrder.length - 1; i++) {
      const [before, after] = [releasedAt(inOrder[i]!.released), releasedAt(inOrder[i + 1]!.released)];
      if (!inOrder[i]!.airs && after - before >= MIDSEASON_BREAK_MS) found.set(`${season.number}:${inOrder[i]!.number}`, 'midseason');
    }
    // A season with an episode still to come isn't over.
    if (season.episodes.some((e) => e.airs)) continue;
    const last = season.episodes.reduce((a, b) => (b.number > a.number ? b : a));
    if (season.number < lastSeason) found.set(`${season.number}:${last.number}`, 'season');
    else if (ended) found.set(`${season.number}:${last.number}`, regular.length > 1 ? 'series' : 'season');
  }
  return found;
}
