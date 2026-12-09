/**
 * Runtimes as addons write them: "142 min", "2h 22min", "1 h", or a bare
 * "142". Free text from an addon, so anything else reads as unknown.
 */

/** A runtime in minutes; 0 when missing or unreadable. */
export function runtimeMinutes(runtime: string | undefined): number {
  const text = (runtime ?? '').trim().toLowerCase();
  if (!text) return 0;
  const hours = /(\d+)\s*h/.exec(text);
  const minutes = /(\d+)\s*m/.exec(text);
  const bare = /^\d+$/.test(text) ? Number(text) : 0;
  const total = hours || minutes ? Number(hours?.[1] ?? 0) * 60 + Number(minutes?.[1] ?? 0) : bare;
  // Nothing real runs a day or more; a number that large is a typo or a different unit.
  return total > 0 && total < 24 * 60 ? total : 0;
}

/**
 * A show's runtime is its episodes' usual length, and Cinemeta lists some long dramas at a minute or two
 * (Fringe "2 min", Twin Peaks "1 min"). Under 5 minutes it's unknown, unless the show is animation, where
 * two-minute shorts are real. Films keep theirs: short films run that short.
 */
export function plausibleRuntime(type: string, runtime: string | undefined, genres: readonly string[] = []): string | undefined {
  const minutes = runtimeMinutes(runtime);
  const show = type === 'series' || type === 'anime';
  const animated = type === 'anime' || genres.some((genre) => /^anim/i.test(genre.trim()));
  return show && !animated && minutes > 0 && minutes < 5 ? undefined : runtime;
}
