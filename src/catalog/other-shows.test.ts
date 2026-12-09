import { expect, it, vi } from 'vitest';
import type { Stream } from '../addons/types';

const catalogs = { fail: true };
vi.mock('./service', () => ({
  usableAddons: async () => [],
  loadCatalog: vi.fn(async () => {
    if (catalogs.fail) throw new Error('offline');
    return [{ id: 'tt9', type: 'series', name: 'Dexter: Resurrection', year: '2025–', genres: [], origins: [] }];
  }),
}));
vi.mock('./search', () => ({
  searchableCatalogs: () => [{ addon: { key: 'cinemeta' }, catalog: { type: 'series', id: 'top' } }],
  mergeResults: (lists: unknown[][]) => lists.flat(),
}));
vi.spyOn(console, 'warn').mockImplementation(() => undefined);

const { checkOtherShows, knownOtherShow } = await import('./other-shows');

const dexter = { id: 'tt0773262', name: 'Dexter', year: '2006–2013' };
const file = { url: 'https://x/1', torrent: false, name: 'Addon', description: 'Dexter.Resurrection.S01E01.1080p.WEB.mkv', filename: 'Dexter.Resurrection.S01E01.1080p.WEB.mkv', videoSize: undefined, videoHash: undefined, bingeGroup: undefined, subtitles: [] } as Stream;

it('a name looked up while every search failed is asked again once they answer', async () => {
  await checkOtherShows(dexter, [file]);
  expect(knownOtherShow(dexter)('Dexter Resurrection')).toBe(false);
  catalogs.fail = false;
  await checkOtherShows(dexter, [file]);
  expect(knownOtherShow(dexter)('Dexter Resurrection')).toBe(true);
});
