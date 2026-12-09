/**
 * Releases numbered another way than Orbit's episode list. Cinemeta splits an
 * hour-long episode into two ("Dunder Mifflin Infinity (1)" and "(2)", The
 * Office's season 4); some releases number each hour-long as one episode, so
 * their "S04E04" is another episode altogether, and Next Up then stays one off.
 * Nothing in the file's name shows it: its length does. A file far longer than
 * a part of a split episode says so as it starts, and that release goes last
 * for the rest of the show.
 */
import type { StreamText } from '../../lib/episode-span';
import { profileStore } from './profile-store';

/** "(1)", "(2)", "Part 1": one part of an episode the list splits in two. */
const SPLIT_PART = /(?:\(\s*\d\s*\)|\bpart\s*\d)\s*$/i;
/** Longer than this many times the listed runtime: more than the one part. */
const TOO_LONG = 1.6;
/** Releases remembered per show, and shows remembered. */
const MAX_TAGS = 8;
const MAX_SHOWS = 50;

export function isSplitPart(episodeTitle: string): boolean {
  return SPLIT_PART.test(episodeTitle.trim());
}

/** Whether a file of `seconds` holds more than a part of `runtimeMinutes` (both known). */
export function runsLong(seconds: number | null | undefined, runtimeMinutes: number | undefined): boolean {
  return !!seconds && !!runtimeMinutes && seconds > runtimeMinutes * 60 * TOO_LONG;
}

const VIDEO_EXT = /\.(?:mkv|mp4|m4v|avi|webm|ts|mov)$/i;

/**
 * The release a file belongs to: its group, as names end ("…-BTT.mkv", "…(1080p BluRay x265 Silence).mkv"),
 * lowercased. Undefined when the name doesn't end in one.
 */
export function releaseTag(stream: StreamText): string | undefined {
  const name = (stream.filename ?? stream.description?.split('\n').find((line) => VIDEO_EXT.test(line.trim())) ?? '').trim().replace(VIDEO_EXT, '');
  const group = /-([a-z0-9]{2,16})(?:\[[^\]]*\])?$/i.exec(name)?.[1] ?? /\(([^()]*)\)$/.exec(name)?.[1]?.trim().split(/\s+/).pop();
  return group && /^[a-z0-9]{2,16}$/i.test(group) ? group.toLowerCase() : undefined;
}

type Saved = Record<string, string[]>;

function parse(value: unknown): Saved {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Saved = {};
  for (const [show, tags] of Object.entries(value as Record<string, unknown>).slice(-MAX_SHOWS)) {
    if (Array.isArray(tags)) out[show] = tags.filter((tag): tag is string => typeof tag === 'string').slice(-MAX_TAGS);
  }
  return out;
}

const store = profileStore('player.misnumbered', parse);

/** Reads the releases remembered (once); `misnumberedLast` sees them after this. */
export const loadMisnumbered = (): Promise<void> => store.load();

/** Remembers `tag` as numbered another way for the show `titleId`. */
export function noteMisnumbered(titleId: string, tag: string): void {
  void store.update((saved) => {
    const tags = saved[titleId] ?? [];
    if (tags.includes(tag)) return saved;
    // Last in the list, so the shows dropped past `MAX_SHOWS` are the longest unseen.
    const rest = Object.entries(saved).filter(([show]) => show !== titleId);
    return Object.fromEntries([...rest, [titleId, [...tags, tag].slice(-MAX_TAGS)]]);
  });
}

/** A show's releases numbered another way go after the rest, in their own order (never dropped). */
export function misnumberedLast<T>(sources: readonly T[], titleId: string, textOf: (source: T) => StreamText): T[] {
  const tags = store.get()[titleId];
  if (!tags?.length) return [...sources];
  const off = sources.map((source) => {
    const tag = releaseTag(textOf(source));
    return !!tag && tags.includes(tag);
  });
  return [...sources.filter((_, i) => !off[i]), ...sources.filter((_, i) => off[i])];
}
