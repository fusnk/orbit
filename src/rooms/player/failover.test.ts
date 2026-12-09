import { describe, expect, it, vi } from 'vitest';

// Only the length check is under test; the rest needs a page.
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
vi.mock('./next-up', () => ({ nextSource: vi.fn() }));

import type { Title } from '../../catalog/titles';
import { createEarlyStopRetry, EARLY_RETRY_RESET_S, endedEarly, endOfFile, looksLikePlaceholder } from './failover';

const movie: Title = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] };
const episode = { season: 1, episode: { id: 'tt2:1:1', number: 1, title: 'Pilot' } };

describe('debrid placeholders', () => {
  it('takes a clip of seconds for a placeholder, not the movie or episode', () => {
    expect(looksLikePlaceholder({ title: movie }, 30)).toBe(true);
    expect(looksLikePlaceholder({ title: { ...movie, type: 'series' }, episode }, 30)).toBe(true);
  });

  it('accepts real lengths', () => {
    expect(looksLikePlaceholder({ title: movie }, 7200)).toBe(false);
    expect(looksLikePlaceholder({ title: { ...movie, type: 'series' }, episode }, 90)).toBe(false);
  });

  it('trusts a runtime that says the title really is that short', () => {
    expect(looksLikePlaceholder({ title: { ...movie, runtime: '3 min' } }, 170)).toBe(false);
    expect(looksLikePlaceholder({ title: { ...movie, runtime: '120 min' } }, 170)).toBe(true);
  });

  it("takes a debrid service's two-minute 'Not ready yet' slate for one (Dexter S1E2 on ElfHosted)", () => {
    const dexter: Title = { id: 'tt0773262', type: 'series', name: 'Dexter', genres: [], origins: [], runtime: '53 min' };
    const ep = { season: 1, episode: { id: 'tt0773262:1:2', number: 2, title: 'Crocodile' } };
    expect(looksLikePlaceholder({ title: dexter, episode: ep }, 120)).toBe(true);
    // A sitcom's too, and a movie's.
    expect(looksLikePlaceholder({ title: { ...dexter, runtime: '22 min' }, episode: ep }, 120)).toBe(true);
    expect(looksLikePlaceholder({ title: { ...movie, runtime: '1h 58min' } }, 120)).toBe(true);
    // No runtime: the 4.2 GB the addon listed can't be two minutes of video.
    expect(looksLikePlaceholder({ title: { ...dexter, runtime: undefined }, episode: ep, source: { videoSize: 4.2e9 } }, 120)).toBe(true);
  });

  it('keeps short real things: shorts, short episodes, small files and unknowns', () => {
    const show: Title = { id: 'tt9', type: 'series', name: 'Shorts', genres: [], origins: [], runtime: '7 min' };
    const ep = { season: 1, episode: { id: 'tt9:1:1', number: 1, title: 'One' } };
    expect(looksLikePlaceholder({ title: show, episode: ep }, 6 * 60)).toBe(false);
    expect(looksLikePlaceholder({ title: show, episode: ep }, 120)).toBe(false);
    expect(looksLikePlaceholder({ title: { ...show, runtime: undefined }, episode: ep, source: { videoSize: 40e6 } }, 120)).toBe(false);
    expect(looksLikePlaceholder({ title: { ...show, runtime: undefined }, episode: ep }, 120)).toBe(false);
    // Past five minutes it's the file, whatever the runtime says (a cut episode, a wrong runtime).
    expect(looksLikePlaceholder({ title: { ...show, runtime: '60 min' }, episode: ep }, 6 * 60)).toBe(false);
  });

  it('leaves live TV, catch-up, trailers and unknown lengths alone', () => {
    expect(looksLikePlaceholder({ title: movie, live: true } as never, 10)).toBe(false);
    expect(looksLikePlaceholder({ title: movie, trailer: true } as never, 10)).toBe(false);
    expect(looksLikePlaceholder({ title: movie }, 0)).toBe(false);
  });

  it('a placeholder no other source replaced ends as one: not the end of the movie or episode', () => {
    const web = { title: movie, source: { url: 'https://debrid.example/placeholder.mp4' } };
    // Played out to its last second: nothing is marked watched and nothing plays next.
    expect(endOfFile(web, true, 30, 30)).toBe('placeholder');
    expect(endOfFile(web, false, 7200, 7200)).toBe('done');
    expect(endOfFile(web, false, 2400, 7200)).toBe('early');
  });
});

describe('a stream that ends early', () => {
  const web = { title: movie, source: { url: 'https://cdn.example/film.mkv' } };

  it('takes an end well before the length for a dropped stream', () => {
    expect(endedEarly(web, 2400, 7200)).toBe(true);
    expect(endedEarly(web, 6000, 7200)).toBe(true);
  });

  it('takes an end in the last moments as the real end', () => {
    expect(endedEarly(web, 7199, 7200)).toBe(false);
    expect(endedEarly(web, 7196, 7200)).toBe(false);
  });

  it('takes a stop 20 to 30 s before the end as the stream dropping (The Office ending early)', () => {
    expect(endedEarly(web, 1271 - 25, 1271)).toBe(true);
    expect(endedEarly(web, 7200 - 20, 7200)).toBe(true);
  });

  it('takes a drop minutes before the end as the stream dropping, not the end (The Office cut off ~3 min early)', () => {
    // A 21:11 episode that stopped at 18:20: 87 %, which used to count as finished and start the next one.
    expect(endedEarly(web, 1100, 1271)).toBe(true);
    expect(endedEarly(web, 6200, 7200)).toBe(true);
  });

  it('takes an end once known credits have started as the real end', () => {
    expect(endedEarly(web, 6200, 7200, true)).toBe(false);
  });

  it('leaves live TV, catch-up, trailers, files on this PC, downloads and unknown lengths alone', () => {
    expect(endedEarly({ ...web, live: true }, 10, 7200)).toBe(false);
    expect(endedEarly({ ...web, replay: true }, 10, 7200)).toBe(false);
    expect(endedEarly({ ...web, trailer: true }, 10, 7200)).toBe(false);
    expect(endedEarly({ ...web, local: true }, 10, 7200)).toBe(false);
    expect(endedEarly({ ...web, source: { url: 'orbit-download:abc' } }, 10, 7200)).toBe(false);
    expect(endedEarly(web, 10, null)).toBe(false);
    expect(endedEarly(web, null, 7200)).toBe(false);
  });
});

describe('reopening a stream that stopped early', () => {
  const film = 'tt1/\nhttps://cdn.example/film.mkv';

  it('reopens once, and gives up on a second stop soon after', () => {
    const retry = createEarlyStopRetry();
    expect(retry.reopen(film, 1800)).toBe(true);
    expect(retry.reopen(film, 1800)).toBe(false);
    expect(retry.reopen(film, 1800 + EARLY_RETRY_RESET_S - 1)).toBe(false);
  });

  it('reopens again after a long stretch of healthy playback past the last reopen', () => {
    const retry = createEarlyStopRetry();
    expect(retry.reopen(film, 1800)).toBe(true);
    expect(retry.reopen(film, 1800 + EARLY_RETRY_RESET_S)).toBe(true);
    // That reopen is the new starting point.
    expect(retry.reopen(film, 1800 + EARLY_RETRY_RESET_S + 60)).toBe(false);
  });

  it('takes a second end at the same moment near the end as where the file really ends (its length was overstated)', () => {
    const retry = createEarlyStopRetry();
    expect(retry.endsHere(film, 6900, 7200)).toBe(false);
    expect(retry.reopen(film, 6900)).toBe(true);
    expect(retry.endsHere(film, 6902, 7200)).toBe(true);
    expect(retry.endsHere(film, 6950, 7200)).toBe(false);
    expect(retry.endsHere('tt1/\nhttps://other.example/film.mkv', 6902, 7200)).toBe(false);
  });

  it('never takes a stop well before the end as the end, however often it happens', () => {
    const retry = createEarlyStopRetry();
    expect(retry.reopen(film, 1800)).toBe(true);
    expect(retry.endsHere(film, 1800, 7200)).toBe(false);
  });

  it('keeps each title, episode and source to itself', () => {
    const retry = createEarlyStopRetry();
    expect(retry.reopen(film, 1800)).toBe(true);
    expect(retry.reopen('tt1/\nhttps://other.example/film.mkv', 1800)).toBe(true);
    expect(retry.reopen('tt2/e1\nhttps://cdn.example/film.mkv', 1800)).toBe(true);
  });
});

