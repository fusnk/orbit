/**
 * The source search's list (see source-search.ts): every addon being asked,
 * in the person's order, with where each one has got to.
 */
import type { AddonOrigin, AggregateEvent, Stream } from '../../addons/types';

export type AddonState = { key: string; name: string } & ({ state: 'asking' } | { state: 'found'; count: number } | { state: 'empty' } | { state: 'failed' });

/**
 * The rows as they should show: the person's addons in their order, each
 * still asking until it answers, so nothing moves while the search runs. An
 * answer from an addon that isn't in the list (it shouldn't happen) goes last
 * rather than being lost.
 */
export function searchRows(addons: readonly AddonOrigin[], answered: ReadonlyMap<string, AddonState>): AddonState[] {
  const rows = addons.map((a): AddonState => answered.get(a.key) ?? { key: a.key, name: a.name, state: 'asking' });
  const listed = new Set(addons.map((a) => a.key));
  return [...rows, ...[...answered.values()].filter((a) => !listed.has(a.key))];
}

/** How many sources an addon contributed, from a merged partial result. */
export function sourcesFrom(event: Extract<AggregateEvent<Stream>, { type: 'partial' }>): number {
  return event.items.filter((s) => s.origins.some((o) => o.key === event.origin.key)).length;
}
