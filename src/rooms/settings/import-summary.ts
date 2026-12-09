/** What Settings → Import says of an export it found nothing to import from (see import.ts). */
import { t, tn } from '../../i18n';

export interface ImportSummary {
  source: 'letterboxd' | 'trakt';
  movies: number;
  shows: number;
  episodes: number;
  watchlist: number;
  unmatched: number;
  unmatchedNames: string[];
}

export const SOURCE_NAMES = { letterboxd: 'Letterboxd', trakt: 'Trakt' } as const;

/** The titles that couldn't be found, as the summary lists them: "3 titles couldn't be found…: A, B, C…". */
export const unmatchedText = (s: ImportSummary): string =>
  tn('integrations.import.unmatched', s.unmatched, { names: `${s.unmatchedNames.join(', ')}${s.unmatched > s.unmatchedNames.length ? '…' : ''}` });

/**
 * An export with nothing to import: offline, that's why (Letterboxd's films are looked up online, and none could be);
 * otherwise the titles that couldn't be found, if any. It said "Nothing to import from this Letterboxd export."
 * for an export full of films none of which could be looked up.
 */
export function emptyImportText(s: ImportSummary, offline: boolean): string {
  if (offline && s.unmatched) return t('integrations.errors.offline');
  if (s.unmatched) return unmatchedText(s);
  return t('integrations.import.nothing', { source: SOURCE_NAMES[s.source] });
}
