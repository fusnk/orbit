import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));

import type { Moment } from './moments';

const { MAX_MOMENTS, MAX_PER_TITLE, groupByTitle, momentsIn, momentsOfVideo, parseMoments, withMoment, withName } = await import('./moments');

const at = (titleId: string, seconds: number, episode?: [number, number], added = seconds) =>
  episode ? { titleId, season: episode[0], episode: episode[1], at: seconds, added } : { titleId, at: seconds, added };

describe('moments', () => {
  it('reads only well-formed entries, and a season without its episode as a film', () => {
    expect(parseMoments('nope')).toEqual([]);
    expect(parseMoments([at('tt1', 60), { titleId: '', at: 1, added: 1 }, { titleId: 'tt2', at: -5, added: 1 }, { titleId: 'tt3', at: Infinity, added: 1 }, null, { titleId: 'tt4', season: 2, at: 9, added: 1 }])).toEqual([at('tt1', 60), { titleId: 'tt4', at: 9, added: 1 }]);
  });

  it('keeps no more than the cap from a saved list, the newest', () => {
    const many = Array.from({ length: MAX_MOMENTS + 5 }, (_, i) => at(`tt${i}`, i));
    const read = parseMoments(many);
    expect(read).toHaveLength(MAX_MOMENTS);
    expect(read[0]!.titleId).toBe('tt5');
  });

  it("doesn't save the same moment twice, but does the same time in another episode", () => {
    const list = [at('tt1', 100, [1, 2])];
    expect(withMoment(list, at('tt1', 103, [1, 2]))).toBeNull();
    expect(withMoment(list, at('tt1', 103, [1, 3]))).toHaveLength(2);
    expect(withMoment(list, at('tt1', 106, [1, 2]))).toHaveLength(2);
  });

  it("drops a title's oldest moment past its cap, leaving other titles' alone", () => {
    let list: Moment[] = [at('tt9', 1)];
    for (let i = 0; i < MAX_PER_TITLE; i++) list = withMoment(list, at('tt1', i * 10, undefined, i))!;
    const next = withMoment(list, at('tt1', 9999, undefined, 99))!;
    const own = next.filter((m) => m.titleId === 'tt1');
    expect(own).toHaveLength(MAX_PER_TITLE);
    expect(own.some((m) => m.at === 0)).toBe(false);
    expect(next.some((m) => m.titleId === 'tt9')).toBe(true);
  });

  it('stays within what one setting may hold (64 KB), dropping the oldest', () => {
    // Long names (other alphabets take more bytes) and named moments: 300 of them pass the limit, and saving fails.
    const long = (i: number): Moment => ({ ...at(`kitsu:${'9'.repeat(60)}${i}`, i + 0.5, [1, 1], 1_700_000_000_000 + i), name: 'Ω'.repeat(120), type: 'series', note: 'Scène '.repeat(10).trim() });
    let list: Moment[] = [];
    for (let i = 0; i < MAX_MOMENTS + 20; i++) list = withMoment(list, long(i)) ?? list;
    const bytes = new TextEncoder().encode(JSON.stringify(list)).length;
    expect(bytes).toBeLessThanOrEqual(64 * 1024);
    expect(list.at(-1)!.at).toBe(MAX_MOMENTS + 19.5);
    // Naming one later can't push it past either.
    const named = withName(list, list[0]!, 'Ж'.repeat(60));
    expect(new TextEncoder().encode(JSON.stringify(named)).length).toBeLessThanOrEqual(64 * 1024);
  });

  it("lists a title's moments in watching order", () => {
    const list = [at('tt1', 50, [2, 1]), at('tt1', 900, [1, 3]), at('tt2', 1), at('tt1', 20, [1, 3]), at('tt1', 5, [1, 1])];
    expect(momentsIn(list, 'tt1').map((m) => `${m.season}x${m.episode}@${m.at}`)).toEqual(['1x1@5', '1x3@20', '1x3@900', '2x1@50']);
  });

  it("picks one video's moments: a film's, or one episode's", () => {
    const show = [at('tt1', 50, [2, 1]), at('tt1', 90, [2, 2]), at('tt1', 70, [2, 1])];
    expect(momentsOfVideo(show, { season: 2, episode: 1 }).map((m) => m.at)).toEqual([50, 70]);
    expect(momentsOfVideo(show, undefined)).toEqual([]);
    expect(momentsOfVideo([at('tt2', 12)], undefined).map((m) => m.at)).toEqual([12]);
  });

  it('keeps the name and type saved with a moment, and drops ones that are too long', () => {
    expect(parseMoments([{ ...at('tt1', 5), name: 'Heat', type: 'movie' }])).toEqual([{ ...at('tt1', 5), name: 'Heat', type: 'movie' }]);
    expect(parseMoments([{ ...at('tt1', 5), name: 'x'.repeat(201) }])).toEqual([]);
  });

  it('groups moments by title, the one saved from most recently first', () => {
    const list = [
      { ...at('tt1', 900, [1, 1], 1), name: 'Show' },
      { ...at('tt2', 60, undefined, 2), name: 'Film' },
      { ...at('tt1', 30, [1, 1], 3), name: 'Show' },
    ];
    expect(groupByTitle(list).map((g) => [g.name, g.type, g.moments.map((m) => m.at)])).toEqual([
      ['Show', 'series', [30, 900]],
      ['Film', 'movie', [60]],
    ]);
  });
});
