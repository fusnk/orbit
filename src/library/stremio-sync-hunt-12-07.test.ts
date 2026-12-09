import { beforeEach, expect, it, vi } from 'vitest';
import { invoke } from '@tauri-apps/api/core';
import type { Episode, Title } from '../catalog/titles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { seriesImport } = await import('./stremio-sync');
const { loadWatch, setEpisodesWatched } = await import('./watch');

const ep = (n: number): Episode => ({ id: `tt9:1:${n}`, number: n, title: `E${n}` });
const show: Title = { id: 'tt9', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [1, 2, 3, 4, 5, 6].map(ep) }] };
const item = (videoId: string) => ({ _id: 'tt9', type: 'series', name: 'Show', poster: null, state: { lastWatched: new Date(Date.now() + 10_000).toISOString(), timeOffset: 2_300_000, duration: 2_400_000, video_id: videoId, timesWatched: 0, watched: null } });

beforeEach(async () => {
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined));
  await loadWatch();
});

it("an episode Stremio finished doesn't put one already watched here up next", () => {
  setEpisodesWatched(show, [{ season: 1, episode: ep(5) }], true);
  const [, , meta] = seriesImport(item('tt9:1:4') as never, show, new Set());
  expect(meta.next?.videoId).toBe('tt9:1:6');
});

it('one watched in Stremio counts too', () => {
  const [, , meta] = seriesImport(item('tt9:1:4') as never, show, new Set(['tt9:1:5']));
  expect(meta.next?.videoId).toBe('tt9:1:6');
});
