import { beforeEach, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../../catalog/titles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../../catalog/service', () => ({ loadMeta: async () => null }));

const { loadWatch, recordProgress, setEpisodesWatched } = await import('../../library/watch');
const { endsAtShown, minutesLeft } = await import('./season-left');

const ep = (number: number, airs?: string): Episode => ({ id: `tt5:1:${number}`, number, title: `Episode ${number}`, ...(airs ? { airs } : {}) });
const episodes = [ep(1), ep(2), ep(3), ep(4), ep(5, 'Airs Nov 30')];
const show: Title = { id: 'tt5', type: 'series', name: 'Office Show', runtime: '22 min', genres: [], origins: [], seasons: [{ number: 1, episodes }] };
const refs = episodes.map((episode) => ({ season: 1, episode }));

beforeEach(() => loadWatch());

it('adds up the aired episodes still to watch, and what is left of one part-way through', () => {
  expect(minutesLeft(show, refs)).toBe(4 * 22);
  setEpisodesWatched(show, [refs[0]!], true);
  // Half of episode 2 watched: 11 + 22 + 22.
  recordProgress(show, refs[1], 660, 1320);
  expect(minutesLeft(show, refs)).toBe(55);
});

it('is nothing once the season is watched, or when the episode length is unknown', () => {
  setEpisodesWatched(show, refs.slice(0, 4), true);
  expect(minutesLeft(show, refs)).toBe(0);
  setEpisodesWatched(show, refs.slice(0, 4), false);
  expect(minutesLeft({ ...show, runtime: undefined }, refs)).toBe(0);
});

it('says when it would end only within a day: past that, a clock time would read as today', () => {
  expect([0, 88, 23 * 60, 24 * 60, 41 * 60].map(endsAtShown)).toEqual([false, true, true, false, false]);
});

it("counts what's left of a part-way episode's own file, as its row does, not the listed runtime", () => {
  // A 60-minute file of a show listed at 22 minutes, 10 minutes in: 50 left, plus E3 and E4.
  recordProgress(show, refs[0], 600, 3600);
  setEpisodesWatched(show, [refs[1]!], true);
  expect(minutesLeft(show, refs)).toBe(50 + 2 * 22);
});
