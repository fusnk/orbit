import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

import { invoke } from '@tauri-apps/api/core';
import type { Episode, Title } from '../catalog/titles';

const mocked = vi.mocked(invoke);
const ep = (number: number): Episode => ({ id: `tt9:1:${number}`, number, title: `Episode ${number}` });
const show: Title = { id: 'tt9', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [ep(1), ep(2)] }] };

beforeEach(() => {
  mocked.mockReset();
  vi.stubGlobal('window', globalThis);
});

describe('a push to Stremio', () => {
  it("says whose changes it carries, so Rust can refuse them once another profile is active", async () => {
    const sent: { cmd: string; profile: string | undefined }[] = [];
    mocked.mockImplementation(async (cmd, args) => {
      const a = args as { profile?: string } | undefined;
      if (cmd === 'profile_active') return 'p1';
      if (cmd === 'watch_list') return { titles: [], progress: [] };
      if (cmd === 'stremio_library_pull') return [];
      if (cmd === 'stremio_library_watched') {
        sent.push({ cmd, profile: a?.profile });
        return {};
      }
      if (cmd === 'stremio_library_push') {
        sent.push({ cmd, profile: a?.profile });
        return 0;
      }
      return null;
    });
    vi.resetModules();
    const watch = await import('./watch');
    const sync = await import('./stremio-sync');
    await watch.loadWatch();
    await sync.startStremioSync();
    watch.recordProgress(show, { season: 1, episode: ep(1) }, 600, 1500);
    await sync.flushStremioSync();
    expect(sent).toEqual([
      { cmd: 'stremio_library_watched', profile: 'p1' },
      { cmd: 'stremio_library_push', profile: 'p1' },
    ]);
  });
});
