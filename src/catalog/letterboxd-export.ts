/**
 * Settings → General → Export: the profile's watched films and stars as a
 * CSV for Letterboxd's importer (letterboxd.com/import). Films only, matched
 * there by IMDb id; the day watched makes a diary entry. Notes stay in Orbit
 * (they're private, and Letterboxd would post them as reviews) and so do
 * hearts (its importer has no column for them). Rust only writes the file
 * (see letterboxd_file.rs).
 */
import type { Title } from './titles';

export const LETTERBOXD_CSV_HEADER = 'imdbID,Title,Year,Rating,WatchedDate';
/** Letterboxd refuses files over 1 MB; a longer history is split, each part with the header. */
export const MAX_LETTERBOXD_FILE_BYTES = 1_000_000;

export interface LetterboxdExportFilm {
  imdbId: string;
  name: string;
  year: string;
  /** 0.5–5, or null when not rated. */
  rating: number | null;
  /** When it was marked watched (ms), or null for a film that's only rated. */
  watchedAt: number | null;
}

interface HistoryTitle {
  title: Pick<Title, 'id' | 'type' | 'name' | 'year'>;
  completed: boolean;
  updatedAt: number;
}

interface HistoryRow {
  videoId: string;
  titleId: string;
  watched: boolean;
  updatedAt: number;
}

const isImdbId = (id: string): boolean => /^tt\d+$/.test(id);

/**
 * The films to export: each watched movie with an IMDb id (with its stars,
 * if any), then films that are only rated. A rated title known to be a
 * series is left out; one Orbit knows nothing else about goes in, and
 * Letterboxd's importer shows it unmatched if it isn't a film. Newest first.
 */
export function letterboxdExportFilms(
  history: { titles: readonly HistoryTitle[]; progress: readonly HistoryRow[] },
  ratings: Iterable<readonly [string, { rating: number | null }]>,
  typeOf: (titleId: string) => string | undefined,
): LetterboxdExportFilm[] {
  const stars = new Map<string, number>();
  for (const [id, r] of ratings) if (r.rating !== null && isImdbId(id)) stars.set(id, r.rating);
  const watchedRows = new Map(history.progress.filter((row) => row.watched && row.videoId === row.titleId).map((row) => [row.titleId, row.updatedAt]));
  const films: LetterboxdExportFilm[] = [];
  const seen = new Set<string>();
  for (const { title, completed, updatedAt } of history.titles) {
    if (title.type !== 'movie' || !isImdbId(title.id)) continue;
    const watchedAt = watchedRows.get(title.id) ?? (completed ? updatedAt : null);
    const rating = stars.get(title.id) ?? null;
    if (watchedAt === null && rating === null) continue;
    seen.add(title.id);
    films.push({ imdbId: title.id, name: title.name, year: title.year ?? '', rating, watchedAt });
  }
  for (const [id, rating] of stars) {
    if (seen.has(id)) continue;
    const type = typeOf(id);
    if (type !== undefined && type !== 'movie') continue;
    films.push({ imdbId: id, name: '', year: '', rating, watchedAt: null });
  }
  return films.sort((a, b) => (b.watchedAt ?? 0) - (a.watchedAt ?? 0));
}

/** A day as Letterboxd's WatchedDate wants it: YYYY-MM-DD, in this PC's time zone. */
export function letterboxdDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * One CSV value. Letterboxd's own help asks for backslash-escaped quotes,
 * other readers for doubled ones; straight quotes become curly ones so
 * either reads it the same. Values with a comma are quoted. Matching is by
 * IMDb id, so the name only has to read right in the importer's summary.
 */
function field(text: string): string {
  const clean = text
    .replace(/[\p{Cc}]+/gu, ' ')
    .replace(/"([^"]*)"/g, '“$1”')
    .replace(/"/g, '”')
    .trim();
  return clean.includes(',') ? `"${clean}"` : clean;
}

const line = (film: LetterboxdExportFilm): string =>
  [film.imdbId, field(film.name), /^\d{4}/.exec(film.year.trim())?.[0] ?? '', film.rating === null ? '' : String(film.rating), film.watchedAt === null ? '' : letterboxdDate(film.watchedAt)].join(',');

/** The CSV files to save: one, or several under `maxBytes` each when the history is long. Empty when there's nothing to export. */
export function letterboxdCsv(films: readonly LetterboxdExportFilm[], maxBytes = MAX_LETTERBOXD_FILE_BYTES): string[] {
  const bytes = (text: string) => new TextEncoder().encode(text).length;
  const headerBytes = bytes(`${LETTERBOXD_CSV_HEADER}\n`);
  const parts: string[][] = [];
  let size = Infinity;
  for (const film of films) {
    const text = `${line(film)}\n`;
    const n = bytes(text);
    if (size + n > maxBytes) {
      parts.push([]);
      size = headerBytes;
    }
    parts[parts.length - 1]!.push(text);
    size += n;
  }
  return parts.map((lines) => `${LETTERBOXD_CSV_HEADER}\n${lines.join('')}`);
}
