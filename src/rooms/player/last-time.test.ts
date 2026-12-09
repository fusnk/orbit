import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 10, 2);
const state = { last: 0, watched: new Set<string>(), descriptions: false, scope: 'unwatched' as 'unwatched' | 'all' };

vi.mock('../../library/watch', () => ({
  lastWatchedAt: () => state.last,
  episodeState: (_title: Title, _season: number, episode: { id: string }) => ({ kind: state.watched.has(episode.id) ? 'watched' : 'unwatched' }),
}));
vi.mock('../../library/spoilers', () => ({
  hiddenFor: (kind: string) => ({ description: state.descriptions && (state.scope === 'all' || kind !== 'watched') }),
}));

const { lastTime } = await import('./last-time');

const ep = (season: number, number: number, overview?: string) => ({ id: `tt1:${season}:${number}`, number, title: `Episode ${number}`, overview });
const show: Title = {
  id: 'tt1',
  type: 'series',
  name: 'Silo',
  genres: [],
  origins: [],
  seasons: [
    { number: 1, episodes: [ep(1, 1, 'Holston climbs.'), ep(1, 2, '  Juliette\n  takes the job. ')] },
    { number: 2, episodes: [ep(2, 1, 'Outside.'), ep(2, 2)] },
  ],
} as Title;
const starting = (season: number, number: number) => ({ season, episode: show.seasons![season - 1]!.episodes[number - 1]! });

describe('Last time', () => {
  beforeEach(() => {
    Object.assign(state, { last: NOW - 20 * DAY, watched: new Set(['tt1:1:1', 'tt1:1:2', 'tt1:2:1']), descriptions: false, scope: 'unwatched' });
  });

  it('recalls the episode before, after two weeks away', () => {
    expect(lastTime(show, starting(1, 2), NOW)).toEqual({ season: 1, episode: show.seasons![0]!.episodes[0], summary: 'Holston climbs.' });
  });

  it('crosses into the previous season, and keeps the description on one line', () => {
    expect(lastTime(show, starting(2, 1), NOW)?.summary).toBe('Juliette takes the job.');
  });

  it('says nothing to someone who watched lately', () => {
    state.last = NOW - 13 * DAY;
    expect(lastTime(show, starting(1, 2), NOW)).toBeNull();
    state.last = 0;
    expect(lastTime(show, starting(1, 2), NOW)).toBeNull();
  });

  it('says nothing at the first episode, or of one not watched or without a description', () => {
    expect(lastTime(show, starting(1, 1), NOW)).toBeNull();
    state.watched.delete('tt1:1:1');
    expect(lastTime(show, starting(1, 2), NOW), 'skipped ahead: nothing to spoil-check against').toBeNull();
    state.watched.add('tt1:2:2');
    expect(lastTime({ ...show, seasons: [...show.seasons!, { number: 3, episodes: [ep(3, 1)] }] } as Title, { season: 3, episode: ep(3, 1) }, NOW)).toBeNull();
  });

  it('keeps descriptions hidden when the spoiler settings hide even watched ones', () => {
    state.descriptions = true;
    expect(lastTime(show, starting(1, 2), NOW), 'only unwatched hidden: a watched one shows').not.toBeNull();
    state.scope = 'all';
    expect(lastTime(show, starting(1, 2), NOW)).toBeNull();
  });
});
