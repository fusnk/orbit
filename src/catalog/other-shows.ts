/**
 * Whether a show name read from a file (see `otherShowName` in
 * lib/episode-span.ts) is really another show: the catalog search finds a
 * series of that very name that isn't this one. "Dexter Resurrection" is
 * (Dexter: Resurrection), so its files are left out of Dexter's sources;
 * "House M D" isn't (the search finds House itself, or nothing by that
 * name), so House's "House.M.D.S01E01" files stay.
 *
 * Answers are kept in memory per show and name, so each is looked up once
 * per run of the app. Until one is in, the name doesn't count.
 */
import type { Stream } from '../addons/types';
import { otherShowName, showNameKey } from '../lib/episode-span';
import { withTimeout } from '../lib/timeout';
import { mergeResults, searchableCatalogs } from './search';
import { loadCatalog, usableAddons } from './service';
import type { Title } from './titles';

/** How long a source list waits for the search before going on without it. */
const LOOKUP_TIMEOUT_MS = 4000;
const MAX_KEPT = 500;

type Show = Pick<Title, 'id' | 'name' | 'year'>;

const answers = new Map<string, boolean>();
const asking = new Map<string, Promise<void>>();
const keyOf = (show: Show, name: string) => `${show.id}\n${showNameKey(name)}`;
const firstYear = (year: string | undefined) => /(?:19|20)\d\d/.exec(year ?? '')?.[0];

/**
 * Whether `results` hold a series named `name` that is another show than
 * `show`: another id, and not the same years under another addon's id
 * (TMDB's "tmdb:1405" is Cinemeta's Dexter too).
 */
export function namesAnotherShow(results: readonly Pick<Title, 'id' | 'name' | 'type' | 'year'>[], name: string, show: Show): boolean {
  const key = showNameKey(name);
  const year = firstYear(show.year);
  return results.some((r) => r.type === 'series' && r.id !== show.id && showNameKey(r.name) === key && !(year && firstYear(r.year) === year));
}

/** Whether the catalog has said `name` is another show than `show` (false until it has). */
export const knownOtherShow =
  (show: Show) =>
  (name: string): boolean =>
    answers.get(keyOf(show, name)) === true;

async function lookUp(show: Show, name: string): Promise<boolean> {
  const refs = (await usableAddons().then(searchableCatalogs)).filter((ref) => ref.catalog.type === 'series');
  const settled = await Promise.allSettled(refs.map((ref) => loadCatalog(ref, [['search', name]])));
  // Every search failed (offline, timing out): no answer, so it's asked again next time rather than
  // kept as "not another show" for the rest of the run, which let Resurrection's files back into Dexter's.
  const failed = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed && settled.every((r) => r.status === 'rejected')) throw failed.reason;
  return namesAnotherShow(mergeResults(settled.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))), name, show);
}

/**
 * Looks up every other show `streams` are named for, that isn't known yet.
 * Resolves once all are in, or after a few seconds without the slow ones
 * (those still land, for the next list).
 */
export async function checkOtherShows(show: Show, streams: readonly Stream[]): Promise<void> {
  const names = new Map<string, string>();
  for (const stream of streams) {
    const name = otherShowName(stream, show);
    if (name !== undefined && !answers.has(keyOf(show, name))) names.set(keyOf(show, name), name);
  }
  if (!names.size) return;
  const waits = [...names].map(([key, name]) => {
    let wait = asking.get(key);
    if (!wait) {
      wait = lookUp(show, name)
        .then((other) => {
          while (answers.size >= MAX_KEPT) answers.delete(answers.keys().next().value!);
          answers.set(key, other);
        })
        .catch((err: unknown) => console.warn('Could not look up a show name', err))
        .finally(() => asking.delete(key));
      asking.set(key, wait);
    }
    return wait;
  });
  await withTimeout(Promise.all(waits), LOOKUP_TIMEOUT_MS, 'Looking up show names').catch(() => undefined);
}
