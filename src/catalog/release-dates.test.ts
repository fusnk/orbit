import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('./parental', () => ({ allowedTitles: vi.fn(async (titles: unknown[]) => titles) }));
vi.mock('./streaming', () => ({ streamingRegion: vi.fn(async () => 'US') }));
vi.mock('./tmdb', () => ({
  tmdbConnected: vi.fn(async () => true),
  tmdbSourcePage: vi.fn(),
  withImdbId: vi.fn(async (title: { id: string }) => (title.id === 'tmdb:603' ? { ...title, id: 'tt0133093' } : title)),
}));
vi.mock('./release-calendar', async (original) => ({
  ...(await original<typeof import('./release-calendar')>()),
  calendarFilms: (saved: unknown[]) => saved,
}));

import { invoke } from '@tauri-apps/api/core';
import { discoveredReleases, savedFilmReleases, savedIdOf } from './release-dates';
import { streamingRegion } from './streaming';
import { tmdbSourcePage } from './tmdb';
import type { Title } from './titles';

const film = (id: string): Title => ({ id, type: 'movie', name: id, genres: [], origins: [] });
const films = [film('tt1'), film('tt2')];
const found = (ids: string[]) => ids.map((id) => ({ id, releases: [{ kind: 'digital', date: '2026-10-20' }] }));
const asked = () => vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'tmdb_release_dates').length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 13, 12));
  vi.mocked(invoke).mockReset();
});
afterEach(() => vi.useRealTimers());

it('asks again for saved films on a new day, and after a partial answer', async () => {
  vi.mocked(invoke).mockResolvedValue(found(['tt1']));
  await savedFilmReleases(films);
  await Promise.resolve();
  // tt2's lookup failed in Rust: not remembered.
  vi.mocked(invoke).mockResolvedValue(found(['tt1', 'tt2']));
  await savedFilmReleases(films);
  expect(asked()).toBe(2);
  // A full answer is kept for the day…
  await savedFilmReleases(films);
  expect(asked()).toBe(2);
  // …and asked again the next.
  vi.setSystemTime(new Date(2026, 9, 14, 12));
  await savedFilmReleases(films);
  expect(asked()).toBe(3);
});

it('asks about a saved film the TMDB addon names by TMDB id, by its IMDb id', async () => {
  vi.mocked(invoke).mockResolvedValue(found(['tt0133093']));
  const releases = await savedFilmReleases([film('tmdb:603')]);
  expect(vi.mocked(invoke)).toHaveBeenCalledWith('tmdb_release_dates', { imdbIds: ['tt0133093'], region: 'US' });
  expect(releases?.length).toBe(1);
  // …and the release is the saved title, as My Library knows it.
  expect(releases?.[0]?.title.id).toBe('tmdb:603');
  expect(savedIdOf('tt0133093')).toBe('tmdb:603');
  expect(savedIdOf('tt1')).toBe('tt1');
});

it('asks again for new films after the streaming country changes, the same day', async () => {
  vi.mocked(tmdbSourcePage).mockResolvedValue({ titles: [film('tt5')], done: true });
  vi.mocked(invoke).mockResolvedValue(found(['tt5']));
  vi.mocked(streamingRegion).mockResolvedValueOnce('US').mockResolvedValueOnce('GB').mockResolvedValueOnce('GB');
  const regions = () => vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === 'tmdb_release_dates').map(([, args]) => (args as { region: string }).region);
  await discoveredReleases([], new Date());
  await discoveredReleases([], new Date());
  expect(regions()).toEqual(['US', 'GB']);
  // The same country again: still kept for the day.
  await discoveredReleases([], new Date());
  expect(regions()).toEqual(['US', 'GB']);
});
