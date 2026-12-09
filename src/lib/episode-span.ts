/**
 * Double episodes: a file named "S05E14E15" (or "S05E14-E15", "S05E14-15")
 * holds two episodes in one, and an addon offers it for either. Played for
 * the first, it runs on through the second unasked; so an automatic pick
 * takes a file of just the episode whenever there is one.
 *
 * Read as src-tauri/src/episode_files.rs reads names: a range counts only
 * when it is short and rising, so "S01E01-1080p" or a pack's "E01-E24" isn't one.
 */
import { wordsOf } from './ranking-fallback';

export interface EpisodeSpan {
  season: number;
  first: number;
  last: number;
}

/** What a stream says about its file. */
export interface StreamText {
  filename?: string | undefined;
  name?: string | undefined;
  description?: string | undefined;
}

const SEASON_EPISODE = /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]?e(\d{1,4})/i;
const RANGE_END = /^(-?)(e?)(\d{1,4})(?=$|[^a-z0-9]|e)/i;
/** The most episodes one file is taken to hold; more is a pack's name. */
const MAX_RANGE = 10;

function spanIn(text: string): EpisodeSpan | undefined {
  const match = SEASON_EPISODE.exec(text);
  if (!match) return undefined;
  const season = Number(match[1]);
  const first = Number(match[2]);
  const range = RANGE_END.exec(text.slice(match.index + match[0].length));
  const last = range && (range[1] || range[2]) ? Number(range[3]) : first;
  return { season, first, last: last > first && last - first <= MAX_RANGE ? last : first };
}

/**
 * The episodes a stream's file is named for. The file name when the addon
 * gives one; otherwise the description's last line naming an episode (addons
 * list a pack's name first, then the file played from it), then the name.
 */
export function episodeSpan(stream: StreamText): EpisodeSpan | undefined {
  if (stream.filename) return spanIn(stream.filename);
  const lines = [...(stream.description ?? '').split('\n')].reverse();
  for (const line of lines) {
    const span = spanIn(line);
    if (span) return span;
  }
  return stream.name ? spanIn(stream.name) : undefined;
}

/** Whether the stream's file holds more than one episode. */
export function spansSeveral(stream: StreamText): boolean {
  const span = episodeSpan(stream);
  return !!span && span.last > span.first;
}

/** An episode as the catalog names it. */
export interface NamedEpisode {
  number: number;
  title: string;
}

/** An episode title's words without a part marker: "Dunder Mifflin Infinity (2)" and "… Part 1" are both "dunder mifflin infinity". */
const baseTitle = (title: string) => wordsOf(title.replace(/\(\s*(?:part\s*)?\d+\s*\)\s*$/i, '').replace(/[ ._-]+(?:part|pt)\.?[ ._-]*\d+\s*$/i, ''));
/** Titles this short ("Pilot" is fine; "Up", "Ex") match too much by chance. */
const MIN_TITLE = 4;

/** The file's text after its episode number: where releases put the episode's name (the show's own name comes before). */
function afterEpisodeNumber(stream: StreamText): string | undefined {
  const lines = stream.filename ? [stream.filename] : [...(stream.description ?? '').split('\n')].reverse();
  for (const line of lines) {
    const match = SEASON_EPISODE.exec(line);
    if (match) return ` ${wordsOf(line.slice(match.index + match[0].length))} `;
  }
  return undefined;
}

/**
 * The title of another episode of the season that the file is named for, when
 * it names one and not this one: a release numbered another way (Netflix keeps
 * The Office's hour-long episodes whole, so its S04E04 is "Money", which the
 * catalog calls episodes 7 and 8). Undefined when it names this one, or none.
 */
export function otherEpisodeTitle(stream: StreamText, episode: NamedEpisode, season: readonly NamedEpisode[]): string | undefined {
  const text = afterEpisodeNumber(stream);
  if (!text) return undefined;
  const own = baseTitle(episode.title);
  const names = (title: string) => title.length >= MIN_TITLE && text.includes(` ${title} `);
  if (own && names(own)) return undefined;
  return season.find((other) => other.number !== episode.number && baseTitle(other.title) !== own && names(baseTitle(other.title)))?.title;
}

/**
 * Files holding several episodes, and (given the season) files named for
 * another of its episodes, go after the rest, in their own order, so Play and
 * Next Up only start one when nothing else was found. Never dropped: the list
 * still shows them, and the person can pick one.
 */
export function doublesLast<T>(sources: readonly T[], textOf: (source: T) => StreamText = (source) => source as StreamText, names?: { episode: NamedEpisode; season: readonly NamedEpisode[] }): T[] {
  const several = sources.map((source) => spansSeveral(textOf(source)) || (!!names && otherEpisodeTitle(textOf(source), names.episode, names.season) !== undefined));
  return [...sources.filter((_, i) => !several[i]), ...sources.filter((_, i) => several[i])];
}

/** A show as the catalog names it: "Dexter", "2006–2013". */
export interface NamedShow {
  name: string;
  year?: string | undefined;
}

/** Words releases add to a show's name that don't make it another show: countries, "Complete Series", "Superfan Episodes" (Peacock's longer Office). */
const NAME_EXTRAS = new Set([
  ...['us', 'uk', 'au', 'nz', 'ca'],
  ...['complete', 'series', 'collection', 'episodes', 'remastered', 'remaster', 'uncut', 'extended', 'unrated', 'superfan', 'edition', 'cut', 'directors', 'version', 'proper', 'repack', 'hd', 'uhd', '4k'],
]);
const YEAR = /^(?:19|20)\d\d$/;

/** A name's words, as releases spell them: no accents, "&" as "and", without a leading "the" or the extras above. */
function showWords(text: string): string[] {
  const words = wordsOf(text.normalize('NFD').replace(/\p{M}/gu, '').replace(/&/g, ' and ')).split(' ');
  const kept = words.filter((word) => word && !YEAR.test(word) && !NAME_EXTRAS.has(word));
  return kept[0] === 'the' ? kept.slice(1) : kept;
}

/** The file's text before its episode number: where releases put the show's name. Leading "[Group]" tags aside. */
function beforeEpisodeNumber(stream: StreamText): string | undefined {
  const lines = stream.filename ? [stream.filename] : [...(stream.description ?? '').split('\n')].reverse();
  for (const line of lines) {
    const match = SEASON_EPISODE.exec(line);
    if (match) return line.slice(0, match.index).replace(/^\s*(?:\[[^\]]*\]\s*)+/, '');
  }
  return undefined;
}

const startsWith = (words: readonly string[], start: readonly string[]) => start.every((word, i) => words[i] === word);

/**
 * The name of another show that the file is named for, when its name is this
 * show's with more after it (Dexter: Resurrection's files for Dexter) or this
 * show's cut short (Dexter's files for Dexter: Resurrection). Addons that search
 * by name offer both for either's "S01E01". A file naming this show's own year
 * is this show. Undefined for this show, or when the name doesn't say.
 */
export function otherShowName(stream: StreamText, show: NamedShow): string | undefined {
  const part = beforeEpisodeNumber(stream);
  if (part === undefined) return undefined;
  const file = showWords(part);
  const own = showWords(show.name);
  if (!file.length || !own.length || file.length === own.length) return undefined;
  const longer = file.length > own.length;
  if (!(longer ? startsWith(file, own) : startsWith(own, file))) return undefined;
  const year = /(?:19|20)\d\d/.exec(show.year ?? '')?.[0];
  if (year && wordsOf(part).split(' ').includes(year)) return undefined;
  // As the file spells it, less the years and release words.
  return part
    .split(/[^\p{L}\p{N}&]+/u)
    .filter((word) => word && !YEAR.test(word) && !NAME_EXTRAS.has(word.toLowerCase()))
    .join(' ');
}

/** A show's name as `otherShowName` compares names: "Dexter: Resurrection" and "Dexter.Resurrection" are both "dexter resurrection". */
export const showNameKey = (name: string): string => showWords(name).join(' ');

/**
 * Without the files named for another show that the catalog knows (see
 * `otherShowName`; `known` says whether a name is one, see
 * catalog/other-shows.ts): addons that search by name (AIOStreams' scrapers)
 * answer Dexter's S01E01 with Dexter: Resurrection's, and it plays as Dexter's.
 * Kept only when they're all there is, so a show never ends up with nothing to play.
 */
export function withoutOtherShows<T>(sources: readonly T[], textOf: (source: T) => StreamText, show: NamedShow, known: (name: string) => boolean): T[] {
  const other = sources.map((source) => {
    const name = otherShowName(textOf(source), show);
    return name !== undefined && known(name);
  });
  const own = sources.filter((_, i) => !other[i]);
  return own.length ? own : [...sources];
}
