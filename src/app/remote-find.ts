/** The phone remote's searches: its Search tab's, and the picker's search shelf (see remote.ts, remote-picker.ts). */
import { allowedTitles } from '../catalog/parental';
import { mergeResults, rankResults, searchableCatalogs, withPopularity } from '../catalog/search';
import { loadCatalog, popularityOf, usableAddons } from '../catalog/service';
import type { Title } from '../catalog/titles';
import { MAX_REMOTE_RESULTS } from '../lib/remote';

/**
 * Titles for `query` from every searchable catalog, ranked and within the
 * profile's content limit, as Search shows them. `failed` when every catalog did.
 */
export async function findTitles(query: string): Promise<{ titles: Title[]; failed: boolean }> {
  const catalogs = await usableAddons().then(searchableCatalogs);
  const settled = await Promise.allSettled(catalogs.map((ref) => loadCatalog(ref, [['search', query]])));
  const failed = settled.length > 0 && settled.every((outcome) => outcome.status === 'rejected');
  const lists = settled.map((outcome) => (outcome.status === 'fulfilled' ? outcome.value : []));
  const known = await withPopularity(mergeResults(lists), query, popularityOf);
  return { titles: (await allowedTitles(rankResults(known, query))).slice(0, MAX_REMOTE_RESULTS), failed };
}
