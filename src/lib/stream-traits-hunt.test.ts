import { describe, expect, it, vi } from 'vitest';
import { streamLabels } from './stream-traits';

vi.mock('./ipc', () => ({ settings: { get: async () => null, set: async () => {} } }));

describe('a source’s resolution', () => {
  it('a 1080p encode of a UHD disc is 1080p, not 4K', () => {
    expect(streamLabels({ filename: 'Movie.2019.1080p.UHD.BluRay.DDP7.1.HDR.x265-GRP.mkv' }).traits.resolution).toBe('1080p');
    expect(streamLabels({ name: 'Movie 2019 4K Remaster 1080p WEB-DL' }).traits.resolution).toBe('1080p');
  });

  it('"Ultra HD" is 4K, not 720p', () => {
    expect(streamLabels({ name: 'Movie Ultra HD BluRay' }).traits.resolution).toBe('2160p');
  });

  it('4K or UHD alone are still 4K', () => {
    expect(streamLabels({ name: 'UHD HDR' }).traits.resolution).toBe('2160p');
    expect(streamLabels({ name: 'Torrentio\n4k' }).traits.resolution).toBe('2160p');
  });
});

describe('a cached mark', () => {
  it('"[DD+]" audio in the description is not a debrid cache mark', () => {
    expect(streamLabels({ name: 'Addon', description: 'Movie (2020) [1080p] [DD+]' }).traits.cached).toBeFalsy();
  });

  it('[RD+] still is', () => {
    expect(streamLabels({ name: '[RD+] Torrentio\n1080p' }).traits.cached).toBe(true);
  });
});
