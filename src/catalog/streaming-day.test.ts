/**
 * Dexter: Resurrection streams on Fridays, but Cinemeta lists the Sunday
 * night TV airing (stamped Monday 04:00 UTC). On Friday Nov 13 2026 the title
 * page said episode 3 "Not yet aired · Airs Nov 15", so it couldn't be played
 * the day it came out. TVmaze (looked up for exact air times) has the
 * streaming day, with no time of day. Data below is what both sent that day.
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

const saved = new Map<string, unknown>();
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('../lib/ipc', () => ({ settings: { get: async (key: string) => saved.get(key) ?? null, set: async (key: string, value: unknown) => void saved.set(key, value) } }));

const { invoke } = await import('@tauri-apps/api/core');
const { exactAirTime, loadAirTimes, setAirTimesOn, streamingDay } = await import('./air-times');
const { episodeDate, seasonsFrom, withEpisodeDays } = await import('./titles');
const mocked = vi.mocked(invoke);

beforeAll(() => vi.stubEnv('TZ', 'America/New_York'));
afterAll(() => vi.unstubAllEnvs());

const id = 'tt33043892';
// Friday Nov 13 2026, 11 am in New York.
const now = new Date(2026, 10, 13, 11);
const cinemeta = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'].map((day, i) => ({ id: `${id}:2:${i + 1}`, season: 2, episode: i + 1, released: `${day}T04:00:00.000Z` }));
const tvmaze = ['2026-10-30', '2026-11-06', '2026-11-13', '2026-11-20'].map((day, i) => ({ season: 2, episode: i + 1, at: Date.parse(`${day}T12:00:00Z`), day, timed: false }));

const dexter = () => ({ id, type: 'series', name: 'Dexter: Resurrection', seasons: seasonsFrom(cinemeta, now) }) as unknown as Parameters<typeof withEpisodeDays>[0];
const dated = () => withEpisodeDays(dexter(), (season, episode) => streamingDay(id, season, episode.number, episode.released), now);

beforeEach(async () => {
  saved.clear();
  mocked.mockReset();
  await setAirTimesOn(true);
  mocked.mockResolvedValue(tvmaze);
  await loadAirTimes({ id, type: 'series' });
});

it('the episode out to stream today is out, not "Airs Sunday"', () => {
  expect(dexter().seasons![0]!.episodes[2]!.airs).toBe('Airs Sun, Nov 15');
  const [season] = dated().seasons!;
  expect(season!.episodes[2]!.airs).toBeUndefined();
  expect(episodeDate(season!.episodes[2]!.released, now)).toBe('Fri, Nov 13');
});

it('every date is the Friday it streams, aired or not', () => {
  const [e1, e2, , e4] = dated().seasons![0]!.episodes;
  expect(episodeDate(e1!.released, now)).toBe('Fri, Oct 30');
  expect(episodeDate(e2!.released, now)).toBe('Fri, Nov 6');
  expect(e4!.airs).toBe('Airs Fri, Nov 20');
});

it('a streaming day with no time of day is never shown as a time', () => {
  // TVmaze's noon UTC placeholder would read "Out today at 07:00".
  expect(exactAirTime(id, 2, 3, '2026-11-13')).toBeUndefined();
});

it('keeps the addon’s date when TVmaze is later, or far earlier (numbered differently)', async () => {
  mocked.mockResolvedValue([
    { season: 1, episode: 1, at: 0, day: '2026-11-17', timed: false },
    { season: 1, episode: 2, at: 0, day: '2026-11-02', timed: false },
  ]);
  await loadAirTimes({ id: 'tt1', type: 'series' });
  expect(streamingDay('tt1', 1, 1, '2026-11-16T04:00:00.000Z')).toBeUndefined();
  expect(streamingDay('tt1', 1, 2, '2026-11-16T04:00:00.000Z')).toBeUndefined();
});

it('changes nothing while exact air times are off', async () => {
  await setAirTimesOn(false);
  expect(dated().seasons![0]!.episodes[2]!.airs).toBe('Airs Sun, Nov 15');
});
