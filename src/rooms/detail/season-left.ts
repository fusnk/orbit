/**
 * "4 h 12 min left · Ends at 1:40 AM" beside a season's "3 of 22 watched":
 * how long the rest of the season (or story arc) would take from now, at the
 * show's episode length, with what's left of an episode part-way through.
 */
import { runtimeMinutes } from '../../catalog/runtime';
import type { Title } from '../../catalog/titles';
import { episodeState, minutesLeft as fileMinutesLeft } from '../../library/watch';
import type { EpisodeRef } from './title-actions';

/** Minutes of the aired, unwatched episodes in `refs`; 0 when none are left or the show's episode length isn't known. */
export function minutesLeft(title: Title, refs: readonly EpisodeRef[]): number {
  const length = runtimeMinutes(title.runtime);
  if (!length) return 0;
  let total = 0;
  for (const ref of refs) {
    const state = episodeState(title, ref.season, ref.episode);
    if (state.kind === 'watched' || state.kind === 'unaired') continue;
    // One in progress counts what's left of its own file, as its row, the show's line and Continue Watching do.
    total += state.kind === 'in-progress' ? (fileMinutesLeft(ref.episode.id) ?? (1 - state.progress) * length) : length;
  }
  return Math.round(total);
}

/** "Ends at 2:55 PM" names no day: past a day of watching (a long anime season) it would read as today, so it's left out. */
export const endsAtShown = (minutes: number): boolean => minutes > 0 && minutes < 24 * 60;
