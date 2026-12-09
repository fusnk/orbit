import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

import { invoke } from '@tauri-apps/api/core';
import type { Title } from '../catalog/titles';
import { snapshot } from './snapshot';
import { continueWatching, loadWatch } from './watch';

const show: Title = { id: 'tt9', type: 'series', name: 'Show', genres: [], origins: [] };
const now = Date.now();
const next = (episode: number) => ({ videoId: `tt9:3:${episode}`, season: 3, episode, title: `Episode ${episode}`, thumbnail: 'https://img/still.jpg' });
const watched = (episode: number, position: number) => ({ videoId: `tt9:3:${episode}`, titleId: 'tt9', season: 3, episode, position, duration: 1500, watched: true, updatedAt: now - 1000 * episode });

async function load(nextUp: number, rows: ReturnType<typeof watched>[]): Promise<void> {
  vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'watch_list' ? { titles: [{ titleId: 'tt9', title: snapshot(show), next: next(nextUp), completed: false, updatedAt: now }], progress: rows } : undefined));
  await loadWatch();
}

describe('Continue Watching during a rewatch', () => {
  it('hides the still of an episode not seen yet, as spoiler protection asks', async () => {
    await load(23, [watched(22, 1500)]);
    expect(continueWatching()[0]).toMatchObject({ badge: 'Next episode' });
    expect(continueWatching()[0]!.still).toBeUndefined();
  });

  it('shows the still of an episode up next that was watched before', async () => {
    // Season 3 watched once already; the rewatch is up to episode 23, started a few seconds in.
    await load(23, [watched(22, 1500), watched(23, 20)]);
    expect(continueWatching()[0]).toMatchObject({ badge: 'Next episode', still: 'https://img/still.jpg' });
  });
});
