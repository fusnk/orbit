import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
const markFailed = vi.fn();
vi.mock('./failed-sources', () => ({ failedRecently: () => () => false, loadFailures: async () => {}, markFailed: (...args: unknown[]) => markFailed(...args), markPlayed: vi.fn(), whereKey: (a: string, b = '') => `${a}/${b}` }));
vi.stubGlobal('window', globalThis);

import type { Title } from '../../catalog/titles';
import { hostHealth } from '../../lib/host-health';
import { createFailover, failureBlame, withHttpStatus } from './failover';
import type { PlayRequest } from './index';
import type { PlayableSource } from './panels';

const source = (id: string, addon: string, url: string): PlayableSource => ({ id, addon, url, label: '1080p', meta: '' }) as PlayableSource;
const movie: Title = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] };

function setup(sources: PlayableSource[]) {
  const request = { title: movie, source: sources[0]!, sources } as unknown as PlayRequest;
  const switched: PlayableSource[] = [];
  const failover = createFailover({
    enabled: () => true,
    request: () => request,
    position: () => undefined,
    switchTo: (next) => {
      switched.push(next);
      request.source = next;
      failover.opening();
    },
  });
  failover.opening();
  return { request, switched, failover };
}

describe('who a failure is down to', () => {
  it("blames this PC's player, not the source, when libmpv or the video/sound output can't start", () => {
    expect(failureBlame('err.player.libmpv')).toBe('player');
    expect(failureBlame('err.player.output')).toBe('player');
    expect(failureBlame('err.player.unavailable')).toBe('player');
    expect(failureBlame('player unavailable')).toBe('player');
    expect(failureBlame("video playback isn't available on this platform yet")).toBe('player');
    expect(failureBlame("couldn't load libmpv: missing")).toBe('player');
    expect(failureBlame('mpv option hwdec: error')).toBe('player');
    // mpv's own words when the sound card or GPU output fails (Bluetooth headphones gone, a driver reset).
    expect(failureBlame('audio output initialization failed')).toBe('player');
    expect(failureBlame('video output initialization failed')).toBe('player');
  });

  it('blames the source when sound passed through to a receiver fails: another source may have a format it takes', () => {
    expect(failureBlame('audio output initialization failed', { passthrough: true })).toBe('source');
    expect(failureBlame('video output initialization failed', { passthrough: true })).toBe('player');
  });

  it("blames the account, not the source, for a debrid sign-in that's gone", () => {
    expect(failureBlame('err.debrid.signed-out|provider=Real-Debrid')).toBe('account');
    expect(failureBlame('err.debrid.key-unreadable')).toBe('account');
  });

  it('takes a rate limit (debrid 429, or a stream host answering 429/503) as the host being busy', () => {
    expect(failureBlame('err.debrid.busy|provider=Real-Debrid|seconds=30')).toBe('busy');
    expect(failureBlame(withHttpStatus('loading failed', 429))).toBe('busy');
    expect(failureBlame(withHttpStatus('loading failed', 503))).toBe('busy');
  });

  it("blames the source for everything else: dead links, 403/404, formats, mpv's loading failed", () => {
    expect(failureBlame('loading failed')).toBe('source');
    expect(failureBlame(withHttpStatus('loading failed', 403))).toBe('source');
    expect(failureBlame(withHttpStatus('loading failed', 404))).toBe('source');
    expect(failureBlame('unrecognized file format')).toBe('source');
    expect(failureBlame('err.player.link')).toBe('source');
    expect(failureBlame('err.torrent.no-peers')).toBe('source');
    expect(failureBlame(new Error('boom'))).toBe('source');
    expect(failureBlame(undefined)).toBe('source');
  });

  it('adds the HTTP status to mpv\'s text only when there is one', () => {
    expect(withHttpStatus('loading failed', 429)).toBe('loading failed (HTTP 429)');
    expect(withHttpStatus('loading failed', undefined)).toBe('loading failed');
    expect(withHttpStatus('loading failed', null)).toBe('loading failed');
  });
});

describe('failing over without blaming sources that did nothing wrong', () => {
  beforeEach(() => markFailed.mockClear());

  it('moves on from a busy host without burying the source for six hours', () => {
    const a = source('1', 'A', 'https://busy.example/a');
    const b = source('2', 'B', 'https://fine.example/b');
    const { switched, failover } = setup([a, b]);
    expect(failover.recover('failed', 'busy')).toBe(true);
    expect(switched).toEqual([b]);
    expect(markFailed).not.toHaveBeenCalled();
    failover.stop();
  });

  it('moves on after a signed-out debrid account without marking the source or its host', () => {
    const a = source('1', 'Cloud', 'orbit-debrid://realdebrid/x/1');
    const b = source('2', 'B', 'https://fine.example/b');
    const { switched, failover } = setup([a, b]);
    expect(failover.recover('failed', 'account')).toBe(true);
    expect(switched).toEqual([b]);
    expect(markFailed).not.toHaveBeenCalled();
    expect(hostHealth.unhealthy('addon:Cloud')).toBe(false);
    failover.stop();
  });

  it('still marks a source that really failed', () => {
    const a = source('1', 'A', 'https://dead.example/a');
    const b = source('2', 'B', 'https://fine.example/b');
    const { failover } = setup([a, b]);
    expect(failover.recover('failed')).toBe(true);
    expect(markFailed).toHaveBeenCalledTimes(1);
    failover.stop();
  });
});

describe('failing over past a host that keeps failing', () => {
  it('skips the next source on a host that just failed twice, for one elsewhere', () => {
    // Three sources on one dead host, then one elsewhere: the third try shouldn't be the dead host again.
    const a = source('1', 'A', 'https://down-host.example/a');
    const b = source('2', 'A', 'https://down-host.example/b');
    const c = source('3', 'A', 'https://down-host.example/c');
    const d = source('4', 'B', 'https://up-host.example/d');
    const { switched, failover } = setup([a, b, c, d]);
    expect(failover.recover('failed')).toBe(true);
    expect(switched.at(-1)).toBe(b);
    // The host has now failed twice: it's unhealthy, so its last source goes after the other host's.
    expect(failover.recover('failed')).toBe(true);
    expect(switched.at(-1)).toBe(d);
    failover.stop();
  });
});

describe('one dead source counts once', () => {
  it("counts a source called slow at 45 s, then refused by mpv at 60 s, as one failure (its host stays healthy)", () => {
    // mpv gives up on a server that never answers after its own 60 s network timeout (checked on libmpv 0.37),
    // 15 s after Orbit called the source slow and, with nowhere to go, showed the error.
    markFailed.mockClear();
    const a = source('1', 'A', 'https://silent-host.example/a');
    const { failover } = setup([a]);
    expect(failover.recover('slow')).toBe(false);
    expect(failover.recover('failed')).toBe(false);
    expect(markFailed).toHaveBeenCalledTimes(1);
    expect(hostHealth.unhealthy('silent-host.example')).toBe(false);
    failover.stop();
  });

  it('counts the next file of the same title afresh', () => {
    markFailed.mockClear();
    const a = source('1', 'A', 'https://h1.example/a');
    const b = source('2', 'B', 'https://h2.example/b');
    const { failover } = setup([a, b]);
    expect(failover.recover('failed')).toBe(true);
    expect(failover.recover('failed')).toBe(false);
    expect(markFailed).toHaveBeenCalledTimes(2);
    failover.stop();
  });
});
