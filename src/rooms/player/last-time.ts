/**
 * "Last time": back to a show after a while away, the player's loading screen
 * recalls the episode before the one starting, from its own description, so
 * the story is fresh before it carries on. Only an episode the profile has
 * watched (nothing to spoil), and only if the spoiler settings would show its
 * description.
 */
import { episodeBefore, type Episode, type Title } from '../../catalog/titles';
import { hiddenFor } from '../../library/spoilers';
import { episodeState, lastWatchedAt } from '../../library/watch';

/** How long away from a show (days) before its loading screen recalls the last episode. */
export const LAST_TIME_AFTER_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface LastTime {
  season: number;
  episode: Episode;
  /** Its description, on one line. */
  summary: string;
}

/** The episode to recall before `starting` plays, or null: not away long enough, no earlier watched episode, or nothing to say about it. */
export function lastTime(title: Title, starting: { season: number; episode: Episode }, now = Date.now()): LastTime | null {
  const last = lastWatchedAt(title.id);
  if (!last || now - last < LAST_TIME_AFTER_DAYS * DAY_MS) return null;
  const before = episodeBefore(title, starting.season, starting.episode.number, starting.episode.id);
  if (!before) return null;
  const state = episodeState(title, before.season, before.episode);
  if (state.kind !== 'watched' || hiddenFor(state.kind).description) return null;
  const summary = before.episode.overview?.replace(/\s+/g, ' ').trim();
  return summary ? { ...before, summary } : null;
}
