import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

import { invoke } from '@tauri-apps/api/core';
import type { Episode, Title } from '../catalog/titles';
import { continueWatching, episodeState, isWatched, loadWatch, recordProgress, resumePosition, setEpisodesWatched } from './watch';

// Dexter on 12-06: the whole show watched before, S1E1 played again and stopped at 46:57 of 53:11 (88%),
// under the default 90% threshold. The show vanished from Continue Watching.
const ep = (number: number): Episode => ({ id: `tt7:1:${number}`, number, title: `Episode ${number}` });
const show: Title = { id: 'tt7', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [ep(1), ep(2), ep(3)] }] };
const all = [1, 2, 3].map((n) => ({ season: 1, episode: ep(n) }));

beforeEach(async () => {
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (cmd) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined));
  await loadWatch();
  setEpisodesWatched(show, all, true);
});

const later = (ms: number) => vi.spyOn(Date, 'now').mockReturnValue(Date.now() + ms);

describe('a rewatch stopped short of the watched threshold', () => {
  it('stays in Continue Watching at the episode, like a first watch stopped there', () => {
    const clock = later(1000);
    recordProgress(show, { season: 1, episode: ep(1) }, 2817, 3191);
    clock.mockRestore();
    expect(continueWatching()).toEqual([expect.objectContaining({ title: expect.objectContaining({ id: 'tt7' }), left: '6m left' })]);
    expect(resumePosition(show, ep(1))).toBe(2817);
    // Still watched: a rewatch never unmarks.
    expect(isWatched(show)).toBe(true);
  });

  it('a rewatch that reaches the threshold moves on to the next episode', () => {
    const clock = later(1000);
    recordProgress(show, { season: 1, episode: ep(1) }, 2900, 3191);
    clock.mockRestore();
    expect(continueWatching()).toEqual([expect.objectContaining({ sub: 'S1 · E2 · Episode 2' })]);
    expect(episodeState(show, 1, ep(1)).kind).toBe('watched');
  });
});
