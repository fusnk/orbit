import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
const { markFailed, failedHost } = vi.hoisted(() => ({ markFailed: vi.fn(), failedHost: vi.fn() }));
vi.mock('./failed-sources', () => ({ failedRecently: () => () => false, loadFailures: async () => {}, markFailed, markPlayed: vi.fn(), whereKey: (a: string, b = '') => `${a}/${b}` }));
vi.mock('../../lib/host-health', () => ({ hostHealth: { failed: failedHost, succeeded: vi.fn() }, hostOf: (url: string) => url, unhealthyLast: <T>(sources: readonly T[]) => [...sources] }));
vi.stubGlobal('window', globalThis);

import type { Title } from '../../catalog/titles';
import { createFailover, looksTooLong, MAX_AUTO_SWITCHES, MAX_LENGTH_SWITCHES } from './failover';
import type { PlayRequest } from './index';
import type { PlayableSource } from './panels';

// The Office: a 22-minute show whose sources for S4 E4 include 42-minute files (two episodes, or an hour-long one).
const office: Title = { id: 'tt0386676', type: 'series', name: 'The Office', runtime: '22 min', genres: [], origins: [] };
const e4 = { season: 4, episode: { id: 'tt0386676:4:4', number: 4, title: 'Episode 4' } };
const source = (id: string): PlayableSource => ({ id, addon: `Addon ${id}`, url: `https://debrid.example/${id}.mkv`, label: '1080p', meta: '' }) as PlayableSource;

describe('a file far longer than the episode', () => {
  it('takes 42 minutes of a 22-minute show for the wrong file', () => {
    expect(looksTooLong({ title: office, episode: e4 }, 42 * 60 + 14)).toBe(true);
  });

  it('accepts the episode, an extended cut, and a show with no runtime', () => {
    expect(looksTooLong({ title: office, episode: e4 }, 21 * 60)).toBe(false);
    // Superfan cuts run several minutes over.
    expect(looksTooLong({ title: office, episode: e4 }, 31 * 60)).toBe(false);
    expect(looksTooLong({ title: { ...office, runtime: undefined }, episode: e4 }, 42 * 60)).toBe(false);
    // An hour-long drama's 70-minute finale.
    expect(looksTooLong({ title: { ...office, runtime: '60 min' }, episode: e4 }, 70 * 60)).toBe(false);
  });

  it('leaves movies, a source picked by hand, and live TV alone', () => {
    expect(looksTooLong({ title: { ...office, type: 'movie' } }, 42 * 60)).toBe(false);
    expect(looksTooLong({ title: office, episode: e4, byHand: true }, 42 * 60)).toBe(false);
    expect(looksTooLong({ title: office, episode: e4, live: true }, 42 * 60)).toBe(false);
  });
});

describe('Play on The Office S4 E4', () => {
  /** Plays `sources` (id → length in minutes) as the player would, checking each file's length as it opens. */
  const play = (lengths: Record<string, number>, title: Title = office) => {
    markFailed.mockClear();
    const sources = Object.keys(lengths).map(source);
    const request = { title, episode: e4, source: sources[0]!, sources } as unknown as PlayRequest;
    const played: string[] = [sources[0]!.id];
    const failover = createFailover({
      enabled: () => true,
      request: () => request,
      position: () => 0,
      switchTo: (next) => {
        request.source = next;
        played.push(next.id);
        failover.opening();
      },
    });
    failover.opening();
    // Each open reports its length once; a move opens the next, whose length is checked in turn.
    for (let checks = 0; checks < 20; checks++) {
      const before = played.length;
      failover.lengthCheck(lengths[request.source.id]! * 60);
      if (played.length === before) break;
    }
    return { failover, played, failedIds: markFailed.mock.calls.map((call) => (call[1] as PlayableSource).id) };
  };

  it('moves past 42-minute files by itself until one is the episode', () => {
    // Long files of different lengths ranked first, then the real episode: more than the three tries a failing source gets.
    const { played, failedIds } = play({ a: 42, b: 61, c: 84, right: 22, later: 22 });
    expect(played).toEqual(['a', 'b', 'c', 'right']);
    // Once the episode is found, the long ones are remembered so they rank last next time; their hosts aren't failing.
    expect(failedIds).toEqual(['a', 'b', 'c']);
    expect(failedHost).not.toHaveBeenCalled();
  });

  it("doesn't use up the tries a failing source gets", () => {
    const { failover } = play({ a: 42, b: 22, c: 22, d: 22, e: 22 });
    for (let i = 0; i < MAX_AUTO_SWITCHES; i++) expect(failover.recover('failed')).toBe(true);
  });

  it('settles once two files agree: the episode really is that long, and nothing is marked', () => {
    // "Goodbye, Michael" runs ~50 minutes, listed as one episode of a 22-minute show.
    const { played, failedIds } = play({ a: 50, b: 51, c: 22 });
    expect(played).toEqual(['a', 'b']);
    expect(failedIds).toEqual([]);
  });

  it('settles on the last when every source runs long, marking none', () => {
    const { played, failedIds } = play({ a: 42, b: 61 });
    expect(played).toEqual(['a', 'b']);
    expect(failedIds).toEqual([]);
  });

  it('makes at most a few moves', () => {
    const { played } = play({ a: 40, b: 50, c: 60, d: 70, e: 80, f: 90, g: 22 });
    expect(played.length).toBe(MAX_LENGTH_SWITCHES + 1);
  });
});
