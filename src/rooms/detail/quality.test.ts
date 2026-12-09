import { expect, it, vi } from 'vitest';
import type { Stream } from '../../addons/types';
import type { Title } from '../../catalog/titles';

const found: { streams: Stream[] } = { streams: [] };
vi.mock('../../catalog/service', () => ({
  finishedStreams: () => found.streams,
  streamRequest: () => ({ resource: 'stream', type: 'movie', id: 'tt1' }),
  streamAddons: async () => [],
  loadStreams: async function* () {},
}));
vi.mock('./ranking-prefs', () => ({ torrentMode: () => 'on' }));
vi.mock('../../catalog/other-shows', () => ({ knownOtherShow: () => undefined }));

const { knownQuality } = await import('./quality');

const film: Title = { id: 'tt1', type: 'movie', name: 'Resident Evil', year: '2026', genres: [], origins: [] };
const stream = (name: string): Stream => ({ url: `https://example.invalid/${encodeURIComponent(name)}`, torrent: false, name: 'Addon', description: name, filename: undefined, videoSize: undefined, videoHash: undefined, bingeGroup: undefined, subtitles: [] });

it("a film's badges leave out another film's sources that share its name", () => {
  found.streams = [stream('Resident.Evil.2026.1080p.WEB-DL.x264'), stream('Resident.Evil.Retribution.2012.2160p.DV.HDR.BluRay'), stream('Resident.Evil.2026.720p.WEB')];
  expect(knownQuality(film)?.join()).not.toMatch(/4k|dv|dolby/i);
});

it('all of them still count when no source is named for this film', () => {
  found.streams = [stream('Resident.Evil.Retribution.2012.2160p.BluRay')];
  expect(knownQuality(film)?.length).toBeGreaterThan(0);
});
