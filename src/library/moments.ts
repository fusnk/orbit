/**
 * Moments: scenes a profile saved while watching (the player's B key), listed on the title's page to
 * play from again. Saved per profile ("library.moments.<profile id>", listed in profiles.rs `PROFILE_SETTINGS`),
 * newest last.
 */
import * as v from 'valibot';
import { cutText } from '../lib/cut-text';
import { profileStore } from '../rooms/player/profile-store';

export const MOMENTS_PREFIX = 'library.moments';
/** All of a profile's moments: past this, the oldest saved goes. */
export const MAX_MOMENTS = 300;
/** One title's (a show's, across its episodes): past this, its oldest saved goes. */
export const MAX_PER_TITLE = 30;
/** A moment's name, at most this long. */
export const MAX_NOTE = 60;
/** What one setting may hold (db.rs `MAX_SETTING_BYTES`), with room to spare: past it, saving fails. */
const MAX_BYTES = 63 * 1024;
/** A second save this close to one already saved, in the same video, is the same moment. */
const SAME_MOMENT_S = 5;

const Count = v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(100_000));
const MomentSchema = v.object({
  titleId: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  season: v.optional(Count),
  episode: v.optional(Count),
  /** Seconds into the video. */
  at: v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(7 * 24 * 3600)),
  /** When it was saved (ms). */
  added: v.pipe(v.number(), v.finite()),
  /** The title's name and type when it was saved, for My Library → Moments to list it without the network. */
  name: v.optional(v.pipe(v.string(), v.maxLength(200))),
  type: v.optional(v.pipe(v.string(), v.minLength(1), v.maxLength(40))),
  /** The name the profile gave it ("The elevator"), if any. */
  note: v.optional(v.pipe(v.string(), v.maxLength(MAX_NOTE))),
});
export type Moment = v.InferOutput<typeof MomentSchema>;

/** A saved list with every entry that doesn't read dropped, and no more than `MAX_MOMENTS`. */
export function parseMoments(value: unknown): Moment[] {
  if (!Array.isArray(value)) return [];
  const out: Moment[] = [];
  for (const item of value) {
    const parsed = v.safeParse(MomentSchema, item);
    if (!parsed.success) continue;
    const { titleId, season, episode, at, added, name, type, note } = parsed.output;
    const about = { ...(name === undefined ? {} : { name }), ...(type === undefined ? {} : { type }), ...(note?.trim() ? { note: note.trim() } : {}) };
    // Season and episode go together, or neither (a film).
    out.push(season !== undefined && episode !== undefined ? { titleId, season, episode, at, added, ...about } : { titleId, at, added, ...about });
  }
  return out.slice(-MAX_MOMENTS);
}

const sameVideo = (a: Moment, b: Moment) => a.titleId === b.titleId && a.season === b.season && a.episode === b.episode;

/**
 * `list` with `moment` added, oldest first. Null when it's already there (saved within a few seconds of
 * one in the same video). Past a title's cap or the profile's, the oldest saved goes.
 */
export function withMoment(list: readonly Moment[], moment: Moment): Moment[] | null {
  if (list.some((m) => sameVideo(m, moment) && Math.abs(m.at - moment.at) < SAME_MOMENT_S)) return null;
  let next = [...list, moment];
  const own = next.filter((m) => m.titleId === moment.titleId);
  if (own.length > MAX_PER_TITLE) {
    const drop = own[0]!;
    next = next.filter((m) => m !== drop);
  }
  return fitted(next.slice(-MAX_MOMENTS));
}

/** `list` with `moment`'s name set (an empty one takes it away). */
export function withName(list: readonly Moment[], moment: Moment, note: string): Moment[] {
  const name = cutText(note.trim(), MAX_NOTE);
  return fitted(
    list.map((m) => {
      if (!(sameVideo(m, moment) && m.at === moment.at)) return m;
      const named: Moment = { ...m, note: name };
      if (!name) delete named.note;
      return named;
    }),
  );
}

/**
 * `list` within what one setting may hold, its oldest dropped. Long names (other alphabets take more bytes) and named
 * moments can pass it before the count cap: the save would then fail, and every moment saved after go at the next start.
 */
function fitted(list: Moment[]): Moment[] {
  const encoder = new TextEncoder();
  let from = 0;
  let bytes = encoder.encode(JSON.stringify(list)).length;
  while (bytes > MAX_BYTES && from < list.length - 1) {
    // Each one dropped takes its JSON and a comma.
    bytes -= encoder.encode(JSON.stringify(list[from])).length + 1;
    from++;
  }
  return from ? list.slice(from) : list;
}

/** A title's moments in watching order: by season, episode, then time. */
export function momentsIn(list: readonly Moment[], titleId: string): Moment[] {
  return list
    .filter((m) => m.titleId === titleId)
    .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0) || a.at - b.at);
}

/** The seconds of `list`'s moments in one video: a film's (no `episode`) or one episode's. */
export function momentsOfVideo(list: readonly Moment[], episode: { season: number; episode: number } | undefined): { at: number; note?: string | undefined }[] {
  return list.filter((m) => m.season === episode?.season && m.episode === episode?.episode).map((m) => ({ at: m.at, note: m.note }));
}

/** Moments by title for My Library: the title saved from most recently first, each title's in watching order. */
export function groupByTitle(list: readonly Moment[]): { titleId: string; name: string; type: string; moments: Moment[] }[] {
  const latest = new Map<string, Moment>();
  for (const m of list) if ((latest.get(m.titleId)?.added ?? -Infinity) <= m.added) latest.set(m.titleId, m);
  return [...latest.values()]
    .sort((a, b) => b.added - a.added)
    .map((m) => ({ titleId: m.titleId, name: m.name || m.titleId, type: m.type ?? (m.season === undefined ? 'movie' : 'series'), moments: momentsIn(list, m.titleId) }));
}

const store = profileStore(MOMENTS_PREFIX, parseMoments);
const listeners = new Set<() => void>();

export const loadMoments = (): Promise<void> => store.load();

/** Every moment the profile saved, oldest first (load first). */
export const allMoments = (): Moment[] => [...store.get()];

/** The profile's moments for a title (load first). */
export const titleMoments = (titleId: string): Moment[] => momentsIn(store.get(), titleId);

/** Called when a moment is saved or removed. */
export function onMomentsChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Saves a moment; false when it was already saved. */
export async function saveMoment(moment: Moment): Promise<boolean> {
  let added = false;
  await store.update((list) => {
    const next = withMoment(list, moment);
    added = next !== null;
    return next ?? list;
  });
  if (added) listeners.forEach((listener) => listener());
  return added;
}

/** Names a moment (an empty name takes it away). */
export async function nameMoment(moment: Moment, note: string): Promise<void> {
  await store.update((list) => withName(list, moment, note));
  listeners.forEach((listener) => listener());
}

export async function removeMoment(moment: Moment): Promise<void> {
  await store.update((list) => list.filter((m) => !(sameVideo(m, moment) && m.at === moment.at)));
  listeners.forEach((listener) => listener());
}
