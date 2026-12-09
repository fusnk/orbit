/**
 * A show that airs Sunday at 9 pm in New York reaches addons as 02:00 UTC on
 * Monday. The episodes already out read "Nov 2" and "Nov 9" (Mondays) while
 * the ones to come read "Airs Nov 15" (a Sunday), so it looked like the show
 * had moved a day. Every date on the list is the day it airs where you are.
 */
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { episodeDate, seasonsFrom } from './titles';

beforeAll(() => {
  vi.stubEnv('TZ', 'America/New_York');
});
afterAll(() => {
  vi.unstubAllEnvs();
});

// Friday Nov 13 2026, midday in New York.
const now = new Date(2026, 10, 13, 12);
// Sundays at 9 pm Eastern, as the addon sends them.
const sunday = (day: number) => `2026-11-${String(day + 1).padStart(2, '0')}T02:00:00.000Z`;
const dexter = [1, 8, 15, 22].map((day, i) => ({ id: `e${i + 1}`, season: 2, episode: i + 1, released: sunday(day) }));

it('an episode already out says the local day it aired, a Sunday like the ones to come', () => {
  const [season] = seasonsFrom(dexter, now);
  const [e1, e2, e3, e4] = season!.episodes;
  expect(episodeDate(e1!.released, now)).toBe('Sun, Nov 1');
  expect(episodeDate(e2!.released, now)).toBe('Sun, Nov 8');
  expect(e3!.airs).toBe('Airs Sun, Nov 15');
  expect(e4!.airs).toBe('Airs Sun, Nov 22');
});

it('one airing today or tomorrow says so', () => {
  const saturday = new Date(2026, 10, 14, 12);
  const [season] = seasonsFrom(dexter, saturday);
  expect(season!.episodes[2]!.airs).toBe('Airs tomorrow');
  const [onTheDay] = seasonsFrom(dexter, new Date(2026, 10, 15, 12));
  expect(onTheDay!.episodes[2]!.airs).toBe('Airs today');
});

it('a date-only air date stays that calendar day', () => {
  expect(episodeDate('2026-11-01T00:00:00.000Z', now)).toBe('Sun, Nov 1');
  expect(episodeDate('2026-11-01', now)).toBe('Sun, Nov 1');
  const [season] = seasonsFrom([{ id: 'd', season: 1, episode: 1, released: '2026-11-29T00:00:00.000Z' }], now);
  expect(season!.episodes[0]!.airs).toBe('Airs Sun, Nov 29');
});

it('a date from another year keeps its year', () => {
  expect(episodeDate('2025-07-13T01:00:00.000Z', now)).toBe('Sat, Jul 12, 2025');
});

it('says nothing for a missing or broken date', () => {
  expect(episodeDate(undefined, now)).toBeUndefined();
  expect(episodeDate('soon', now)).toBeUndefined();
});
