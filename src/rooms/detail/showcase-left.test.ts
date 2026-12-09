import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../../catalog/titles';

// The real watch state (only storage is faked).
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../../catalog/service', () => ({ loadMeta: async () => null }));
vi.mock('./streams', () => ({ playTitle: async () => {} }));
vi.mock('../lists/lists', () => ({ openListPicker: () => {} }));
vi.mock('../collections/picker', () => ({ openCollectionPicker: () => {} }));
vi.mock('../../library/library', () => ({ inLibrary: () => false, toggleLibrary: () => {} }));
vi.mock('../../library/queue', () => ({ dequeue: () => {}, dequeueTitle: () => {}, enqueue: () => {}, episodeQueued: () => false, queueItems: () => [], titleQueued: () => false }));
vi.mock('../../components/toast', () => ({ toast: () => {} }));

const { loadWatch, recordProgress, setEpisodesWatched } = await import('../../library/watch');
const { durationLabel, minutesLeftOf, showLeft } = await import('./showcase-hero');

const ep = (number: number, airs?: string): Episode => ({ id: `tt8:1:${number}`, number, title: `Episode ${number}`, airs });
const episodes = [ep(1), ep(2), ep(3), ep(4), ep(5, 'Airs Dec 1')];
const show = (runtime?: string): Title => ({ id: 'tt8', type: 'series', name: 'Show', runtime, genres: [], origins: [], seasons: [{ number: 1, episodes }] });
const refs = episodes.map((episode) => ({ season: 1, episode }));

describe('time left in a season', () => {
  beforeEach(async () => {
    await loadWatch();
    setEpisodesWatched(show('50 min'), refs.slice(0, 4), false);
  });

  it('counts the aired episodes not watched yet, never one still to come', () => {
    expect(minutesLeftOf(show('50 min'), refs)).toBe(200);
  });

  it('leaves out watched episodes and takes off what is played of one in progress', () => {
    const title = show('50 min');
    setEpisodesWatched(title, refs.slice(0, 2), true);
    recordProgress(title, refs[2], 1500, 3000); // half of episode 3
    expect(minutesLeftOf(title, refs)).toBe(75);
  });

  it('is 0 when the season is watched or the runtime is unknown', () => {
    const title = show('50 min');
    setEpisodesWatched(title, refs.slice(0, 4), true);
    expect(minutesLeftOf(title, refs)).toBe(0);
    expect(minutesLeftOf(show(undefined), refs)).toBe(0);
    expect(minutesLeftOf(show('soon'), refs)).toBe(0);
  });

  it('reads as hours and minutes', () => {
    expect(durationLabel(44)).toBe('44 min');
    expect(durationLabel(120)).toBe('2 h');
    expect(durationLabel(104)).toBe('1 h 44 min');
  });
});

describe('how far into a show', () => {
  const second = [1, 2, 3].map((number): Episode => ({ id: `tt7:2:${number}`, number, title: `Episode ${number}` }));
  const first = [1, 2, 3].map((number): Episode => ({ id: `tt7:1:${number}`, number, title: `Episode ${number}` }));
  const twoSeasons = (): Title => ({ id: 'tt7', type: 'series', name: 'Two', runtime: '30 min', genres: [], origins: [], seasons: [{ number: 0, episodes: [{ id: 'tt7:0:1', number: 1, title: 'Special' }] }, { number: 1, episodes: first }, { number: 2, episodes: second }] });
  const all = [...first.map((episode) => ({ season: 1, episode })), ...second.map((episode) => ({ season: 2, episode }))];

  beforeEach(async () => {
    await loadWatch();
    setEpisodesWatched(twoSeasons(), all, false);
  });

  it("counts what's left across seasons, specials aside", () => {
    setEpisodesWatched(twoSeasons(), all.slice(0, 2), true);
    expect(showLeft(twoSeasons())).toEqual({ share: 2 / 6, episodes: 4, minutes: 120 });
  });

  it("is nothing before the first episode, or when what's left is one season's (its heading says so)", () => {
    expect(showLeft(twoSeasons())).toBeNull();
    setEpisodesWatched(twoSeasons(), all.slice(0, 4), true);
    expect(showLeft(twoSeasons())).toBeNull();
  });
});
