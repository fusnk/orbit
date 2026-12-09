import { expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

const ranked = vi.hoisted(() => [] as string[]);
const rail = vi.hoisted(() => ({ load: async (): Promise<unknown[]> => [] }));
vi.mock('../../catalog/service', () => ({ loadCatalog: async () => [] }));
vi.mock('../../catalog/streaming', () => ({ streamingRegion: async () => 'US' }));
vi.mock('../../catalog/tmdb', () => ({}));
vi.mock('../../components/cards', () => ({
  asyncRail: (options: { load: () => Promise<unknown[]> }) => ((rail.load = options.load), {}),
  rankedCard: (title: Title, rank: number) => (ranked.push(`${rank}:${title.id}`), {}),
}));
vi.mock('../../components/corner-stack', () => ({ cornerStack: () => ({ append() {} }) }));
vi.mock('../../lib/dom', () => ({ h: () => ({}) }));
vi.mock('../../library/jellyfin', () => ({ jellyfinLibraries: vi.fn(), jellyfinRow: vi.fn(), jellyfinStatus: vi.fn() }));
vi.mock('../../library/plex', () => ({ plexLibraries: vi.fn(), plexRow: vi.fn(), plexStatus: vi.fn() }));
vi.mock('../../library/library', () => ({ inLibrary: () => false, libraryEntries: () => [] }));
vi.mock('../../library/lists', () => ({ customLists: () => [], findList: () => undefined }));
vi.mock('../../library/collections', () => ({}));
vi.mock('../../library/watch', () => ({ recentlyWatched: () => [], watchedTitles: () => [] }));
vi.mock('../collections/overview', () => ({}));
vi.mock('../streaming/service', () => ({}));
vi.mock('./card-tags', () => ({}));
vi.mock('./dashboard', () => ({}));
// tt3 is blocked (or over the profile's content limit).
vi.mock('../../catalog/parental', () => ({ allowedTitles: async (titles: Title[]) => titles.filter((title) => title.id !== 'tt3') }));
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.stubGlobal('document', { querySelectorAll: () => [] });

const { styledRail } = await import('./row-render');

const film = (n: number): Title => ({ id: `tt${n}`, type: 'movie', name: `Film ${n}`, genres: [], origins: [] });

it('a Top 10 row ranks ten titles the profile may see, 1 to 10 with no gap', async () => {
  const actions = { openDetail() {}, withMenu: (card: unknown) => card } as never;
  styledRail({ title: 'Top 10 Movies', style: 'top10', load: async () => Array.from({ length: 12 }, (_, i) => film(i + 1)) }, actions);
  await rail.load();
  expect(ranked).toEqual(['1:tt1', '2:tt2', '3:tt4', '4:tt5', '5:tt6', '6:tt7', '7:tt8', '8:tt9', '9:tt10', '10:tt11']);
});
