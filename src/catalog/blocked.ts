/**
 * Titles the person blocked, per profile. A blocked title isn't offered
 * anywhere: Home's rows and banner, Continue Watching, Discover, Search and
 * the command palette, Shorts, Release Radar, alerts and reminders, Tonight,
 * the screensaver. Settings → Home & Library lists them, to unblock.
 *
 * It's not a content limit: nothing asks a PIN, and a blocked title still
 * opens from a pasted link or a download and plays. It's just never put in
 * front of the person again. The lists that carry titles all pass through
 * catalog/parental.ts (`allowedTitles`, `shownNow`, the cards' guard), which
 * leaves blocked ones out; cards already on screen hide at once through one
 * style rule (`data-block-id`, set by `blockableCard`).
 */
import * as v from 'valibot';
import { cutText } from '../lib/cut-text';
import { settings } from '../lib/ipc';
import { profileSetting } from '../library/profiles';
import type { Title } from './titles';

const BLOCKED_KEY = 'titles.blocked';
/** Enough for anyone; with the size check below, well under a setting's 64 KB. */
export const MAX_BLOCKED = 250;
/** What a saved list may take, leaving room under the setting's limit for names in any script. */
const MAX_BYTES = 60_000;
const NAME_MAX = 100;

const EntrySchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(200)),
  type: v.pipe(v.string(), v.minLength(1), v.maxLength(40)),
  name: v.pipe(v.string(), v.maxLength(NAME_MAX)),
  year: v.optional(v.pipe(v.string(), v.maxLength(20))),
  /** When it was blocked (ms), for the list's order. */
  at: v.pipe(v.number(), v.finite()),
});
export type BlockedTitle = v.InferOutput<typeof EntrySchema>;

/** The entries of a saved list that validate, each id once, newest first, capped. */
export function parseBlocked(value: unknown): BlockedTitle[] {
  const seen = new Set<string>();
  return (Array.isArray(value) ? value : [])
    .flatMap((raw) => {
      const parsed = v.safeParse(EntrySchema, raw);
      if (!parsed.success || seen.has(parsed.output.id)) return [];
      seen.add(parsed.output.id);
      return [parsed.output];
    })
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_BLOCKED);
}

/** `list` with `title` first (an older entry for it dropped); null when it would be too long to keep. */
export function withBlocked(list: readonly BlockedTitle[], title: Pick<Title, 'id' | 'type' | 'name' | 'year'>, at: number): BlockedTitle[] | null {
  const entry: BlockedTitle = { id: title.id, type: title.type, name: cutText(title.name, NAME_MAX), at, ...(title.year ? { year: cutText(title.year, 20) } : {}) };
  const next = [entry, ...list.filter((other) => other.id !== title.id)];
  if (next.length > MAX_BLOCKED || new TextEncoder().encode(JSON.stringify(next)).length > MAX_BYTES) return null;
  return next;
}

let entries: BlockedTitle[] = [];
let ids = new Set<string>();
let loading: Promise<void> | null = null;
/** Saves one change at a time, so an older one can't land after a newer one. */
let saving: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();

/** Reads the active profile's list, once per window (switching profiles reloads it). A list that can't be read is empty. */
export function loadBlocked(): Promise<void> {
  loading ??= profileSetting(BLOCKED_KEY)
    .then(({ value }) => apply(parseBlocked(value)))
    .catch((err: unknown) => console.warn('Could not read the blocked titles', err));
  return loading;
}

export const isBlocked = (id: string): boolean => ids.has(id);
/** Newest first. */
export const blockedTitles = (): readonly BlockedTitle[] => entries;

/** Runs `listener` after each block or unblock; returns how to stop. */
export function onBlockedChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function apply(next: BlockedTitle[]): void {
  entries = next;
  ids = new Set(next.map((entry) => entry.id));
  writeRule();
}

async function change(next: BlockedTitle[]): Promise<void> {
  const before = entries;
  apply(next);
  listeners.forEach((listener) => listener());
  const done = saving.then(async () => settings.set((await profileSetting(BLOCKED_KEY)).key, next));
  saving = done.catch(() => {});
  try {
    await done;
  } catch (err) {
    // Not saved: back as it was, so what shows matches what the next start will.
    if (entries === next) {
      apply(before);
      listeners.forEach((listener) => listener());
    }
    throw err;
  }
}

/** Blocks `title` on this profile. False when the list is full (nothing changes). */
export async function blockTitle(title: Pick<Title, 'id' | 'type' | 'name' | 'year'>): Promise<boolean> {
  await loadBlocked();
  const next = withBlocked(entries, title, Date.now());
  if (!next) return false;
  await change(next);
  return true;
}

/** Unblocks the title `id`. */
export async function unblockTitle(id: string): Promise<void> {
  await loadBlocked();
  if (!ids.has(id)) return;
  await change(entries.filter((entry) => entry.id !== id));
}

/** Puts `entry` back as it was (Undo of an unblock), in its place by date. */
export async function restoreBlocked(entry: BlockedTitle): Promise<void> {
  await loadBlocked();
  await change(parseBlocked([entry, ...entries.filter((other) => other.id !== entry.id)]));
}

/** Marks `card` as showing `id`, so it hides the moment that title is blocked (and shows again if it's unblocked). */
export function blockableCard<T extends HTMLElement>(card: T, id: string): T {
  card.dataset.blockId = id;
  return card;
}

let rule: HTMLStyleElement | null = null;
/** One rule hides every card of a blocked title, including those on pages kept off screen. */
function writeRule(): void {
  if (typeof document === 'undefined') return;
  if (!ids.size && !rule) return;
  rule ??= document.head.appendChild(document.createElement('style'));
  rule.textContent = ids.size ? `${[...ids].map((id) => `[data-block-id="${CSS.escape(id)}"]`).join(',')}{display:none !important}` : '';
}
