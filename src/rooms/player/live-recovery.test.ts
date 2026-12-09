import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.stubGlobal('window', globalThis);
import type { TvChannel } from '../../live/iptv';
import type { PlayRequest } from './index';
import { createLiveRecovery, FEED_WAIT_MS, FIRST_RECONNECT_MS, LIVE_START_TIMEOUT_MS, MAX_DROPS, plan, QUIET_RETRIES_MS } from './live-recovery';
import type { PlayableSource } from './panels';

const ch = (key: string, name: string, source = 's'): TvChannel => ({ source, key, name, logo: null, group: null, favourite: false, rank: null, listed: true, archive: 0 });
const all = [ch('1', 'UK: BBC One HD'), ch('2', 'UK: BBC One FHD'), ch('3', 'UK: BBC Two'), ch('9', 'UK | BBC ONE', 't')];
const live = (key: string, source = 's'): PlayableSource => ({ id: 'live', url: `orbit-tv://${source}/${key}`, addon: 'Live TV', label: 'Live', meta: '' });

function setup(channels: readonly TvChannel[] = all) {
  const first = live('1');
  let request = { title: { id: 'tv:s:1', name: 'UK: BBC One HD' }, source: first, sources: [first], live: true } as unknown as PlayRequest;
  const log: string[] = [];
  const recovery = createLiveRecovery(
    {
      request: () => request,
      setSources: (sources) => {
        request = { ...request, sources };
      },
      release: () => log.push('release'),
      note: () => {},
      open: (source) => {
        log.push(`open ${source.url.slice('orbit-tv://'.length)}`);
        request = { ...request, source };
        recovery.opened();
      },
      giveUp: () => log.push('give up'),
    },
    () => Promise.resolve(channels),
  );
  const person = (key: string) => {
    const source = live(key);
    request = { ...request, title: { id: `tv:s:${key}`, name: key } as never, source, sources: [source] };
    recovery.opened();
  };
  return { recovery, log, person, request: () => request };
}

/** Lets the feed lookup (a promise) settle, then runs the clock on. */
async function wait(ms: number) {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('plan', () => {
  it('after a drop: once more soon, then quietly, then the other feeds, then the longer waits', () => {
    expect(plan('dropped', 0, 3, 1)).toEqual([
      { wait: FIRST_RECONNECT_MS, feed: 0 },
      { wait: QUIET_RETRIES_MS[0], feed: 0 },
      { wait: FEED_WAIT_MS, feed: 1 },
      { wait: FEED_WAIT_MS, feed: 2 },
      { wait: QUIET_RETRIES_MS[1], feed: 0 },
      { wait: QUIET_RETRIES_MS[2], feed: 0 },
    ]);
  });

  it('a feed that keeps dropping gives way to the others first', () => {
    expect(plan('dropped', 1, 2, 3).map((s) => s.feed)).toEqual([0, 1, 1, 1]);
    // With no other feed, it's the same one again.
    expect(plan('dropped', 0, 1, 3).map((s) => s.feed)).toEqual([0, 0, 0, 0]);
  });

  it('a feed that won\'t open waits before trying again (a provider still counting the last connection refuses)', () => {
    expect(plan('failed', 0, 1)).toEqual(QUIET_RETRIES_MS.map((wait) => ({ wait, feed: 0 })));
  });

  it('a stutter moves only to another feed', () => {
    expect(plan('stuttered', 0, 1)).toEqual([]);
    expect(plan('stuttered', 0, 2)[0]?.feed).toBe(1);
  });
});

describe('a live channel kept on air', () => {
  it('lets the connection go before every reconnect, and never opens before the wait is over', async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    recovery.started();
    recovery.dropped();
    expect(log).toEqual(['release']);
    await wait(FIRST_RECONNECT_MS - 1);
    expect(log).toEqual(['release']);
    await wait(1);
    expect(log).toEqual(['release', 'open s/1']);
  });

  it('quietly tries again after 5, 15 and 30 seconds when refused, then shows the error', async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    recovery.failed();
    await wait(QUIET_RETRIES_MS[0]);
    recovery.failed();
    await wait(QUIET_RETRIES_MS[1]);
    recovery.failed();
    await wait(QUIET_RETRIES_MS[2]);
    expect(log.filter((l) => l.startsWith('open'))).toHaveLength(3);
    recovery.failed();
    await wait(0);
    expect(log.at(-1)).toBe('give up');
  });

  it('moves to another feed of the channel, which then plays', async () => {
    const { recovery, log, request } = setup();
    recovery.opened();
    recovery.failed();
    await wait(QUIET_RETRIES_MS[0]);
    expect(request().sources.map((s) => s.url)).toEqual(['orbit-tv://s/1', 'orbit-tv://s/2', 'orbit-tv://t/9']);
    recovery.failed();
    await wait(FEED_WAIT_MS);
    expect(log.at(-1)).toBe('open s/2');
    recovery.started();
    // Healthy again: a later drop starts a fresh plan from the feed that plays.
    recovery.dropped();
    await wait(FIRST_RECONNECT_MS);
    expect(log.at(-1)).toBe('open s/2');
  });

  it("mpv's error and then its end are one trouble, not two steps", async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    recovery.started();
    recovery.failed();
    recovery.dropped();
    await wait(FIRST_RECONNECT_MS);
    expect(log).toEqual(['release', 'open s/1']);
  });

  it('no picture in time counts as a failure to open', async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    await wait(LIVE_START_TIMEOUT_MS);
    expect(log).toEqual(['release']);
    await wait(QUIET_RETRIES_MS[0]);
    expect(log).toEqual(['release', 'open s/1']);
  });

  it('a channel the person tunes to meanwhile cancels the wait', async () => {
    const { recovery, log, person } = setup([]);
    recovery.opened();
    recovery.started();
    recovery.dropped();
    person('5');
    await wait(60_000);
    expect(log).not.toContain('open s/1');
  });

  it('a channel that keeps dropping is down', async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    for (let i = 0; i <= MAX_DROPS; i++) {
      recovery.started();
      recovery.dropped();
      await wait(FIRST_RECONNECT_MS);
    }
    expect(log.at(-1)).toBe('give up');
  });

  it('a stutter with no other feed changes nothing', async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    recovery.started();
    recovery.stuttered();
    await wait(60_000);
    expect(log).toEqual([]);
  });

  it('a stutter moves to another feed', async () => {
    const { recovery, log } = setup();
    recovery.opened();
    recovery.started();
    recovery.stuttered();
    await wait(5_000);
    expect(log).toEqual(['release', 'open s/2']);
  });

  it('stuttering moves feeds once in a while, not back and forth', async () => {
    const { recovery, log } = setup();
    recovery.opened();
    recovery.started();
    recovery.stuttered();
    await wait(5_000);
    recovery.started();
    recovery.stuttered();
    await wait(60_000);
    expect(log).toEqual(['release', 'open s/2']);
  });

  it('something else the player opens meanwhile (a film sent from the phone) cancels the wait', async () => {
    const notes: string[] = [];
    const first = live('1');
    let request = { title: { id: 'tv:s:1', name: 'UK: BBC One HD' }, source: first, sources: [first], live: true } as unknown as PlayRequest;
    const opens: string[] = [];
    const recovery = createLiveRecovery(
      {
        request: () => request,
        setSources: () => {},
        release: () => {},
        note: (text) => notes.push(text),
        open: (source) => opens.push(source.url),
        giveUp: () => opens.push('give up'),
      },
      () => Promise.resolve([]),
    );
    recovery.opened();
    recovery.started();
    recovery.dropped();
    await wait(0);
    const film = { id: 'web', url: 'https://example.com/film.mkv', addon: 'Sample', label: '1080p', meta: '' };
    request = { title: { id: 'tt1', name: 'A Film' }, source: film, sources: [film] } as unknown as PlayRequest;
    recovery.opened();
    const noted = notes.length;
    await wait(QUIET_RETRIES_MS[2] + LIVE_START_TIMEOUT_MS);
    expect(opens).toEqual([]);
    expect(notes).toHaveLength(noted);
  });

  it('closing the player cancels what was waiting', async () => {
    const { recovery, log } = setup([]);
    recovery.opened();
    recovery.started();
    recovery.dropped();
    recovery.stop();
    await wait(60_000);
    expect(log).toEqual(['release']);
  });
});
