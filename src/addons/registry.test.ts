import { describe, expect, it, vi } from 'vitest';

const calls: string[] = [];
const moves: unknown[] = [];
const installs: unknown[] = [];
let onInstall: (() => void) | null = null;
let readable = true;
let stored: unknown[] | null = null;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (command: string, args?: unknown) => {
    calls.push(command);
    if (command === 'addon_move') moves.push(args);
    if (command === 'addon_install') {
      installs.push(args);
      onInstall?.();
    }
    if (command === 'addon_install') return { key: 'a', manifest: null, urlReadable: true };
    if (command === 'addon_list' && stored) return stored;
    return command === 'addon_list' ? [{ key: 'a', manifest: null, urlReadable: readable }] : undefined;
  },
}));

import type { InstalledAddon, Manifest } from './types';
import { CINEMETA_URL, ensureBuiltins, forgetList, inOneChange, install, reconfigures, list, move, onAddonsChange, refreshDue, remove, restore, setAllShared, setEnabled, setShared } from './registry';

describe('the installed list', () => {
  it('is asked for once, and again after a change', async () => {
    calls.length = 0;
    const [first, second] = await Promise.all([list(), list()]);
    await list();
    expect(calls).toEqual(['addon_list']);
    expect(first).toEqual(second);
    expect(first).not.toBe(second);

    await setEnabled('a', false);
    await list();
    expect(calls).toEqual(['addon_list', 'addon_set_enabled', 'addon_list']);
  });

  it('is asked for again while an addon URL couldn’t be read', async () => {
    readable = false;
    forgetList();
    calls.length = 0;
    await list();
    await list();
    expect(calls).toEqual(['addon_list', 'addon_list']);
    readable = true;
  });
});

describe('a built-in addon saved twice', () => {
  const manifest = (id: string) => ({ id, version: '1.0.0', name: id, types: ['movie'], resources: ['subtitles'] });
  const entry = (key: string, extra: Record<string, unknown> = {}) =>
    ({ key, manifest: manifest('org.stremio.opensubtitlesv3'), displayHost: 'opensubtitles-v3.strem.io', urlReadable: true, builtIn: false, owned: true, ...extra });

  it('lists once, keeping the person’s own copy, and leaves other addons alone', async () => {
    stored = [entry('builtin', { builtIn: true, owned: false }), entry('mine'), entry('mine2'), { ...entry('other'), manifest: manifest('other') }, { ...entry('elsewhere'), displayHost: 'subs.example' }];
    forgetList();
    expect((await list()).map((a) => a.key)).toEqual(['mine', 'other', 'elsewhere']);
    stored = [entry('builtin', { builtIn: true, owned: false })];
    forgetList();
    expect((await list()).map((a) => a.key)).toEqual(['builtin']);
    stored = null;
    forgetList();
  });

  // Its saved address unreadable (the key store lost its key), the built-in is installed again: the readable copy is
  // the one listed, not a "Reinstall needed" twin.
  it('lists the built-in itself once when it was saved again after its address became unreadable', async () => {
    stored = [entry('old', { builtIn: true, owned: false, urlReadable: false, enabled: true }), entry('new', { builtIn: true, owned: false, enabled: true })];
    forgetList();
    expect((await list()).map((a) => a.key)).toEqual(['new']);
    stored = [entry('first', { builtIn: true, owned: false, enabled: true }), entry('second', { builtIn: true, owned: false, enabled: true })];
    forgetList();
    expect((await list()).map((a) => a.key)).toEqual(['first']);
    stored = null;
    forgetList();
  });

  // Nothing else saves it again: an unreadable copy can't be used, so it doesn't count as installed.
  it('is installed again when its saved address became unreadable, from the manifest it still has', async () => {
    const cinemeta = { ...manifest('com.linvo.cinemeta'), resources: ['catalog'] };
    // Turned off, first in the list; Rust saves the new copy ('a') last.
    stored = [{ ...entry('cin', { builtIn: true, owned: false, urlReadable: false, enabled: false }), manifest: cinemeta, displayHost: 'v3-cinemeta.strem.io' }, entry('subs', { builtIn: true, owned: false })];
    onInstall = () => stored!.push({ ...entry('a', { builtIn: true, owned: false }), manifest: cinemeta, displayHost: 'v3-cinemeta.strem.io' });
    forgetList();
    calls.length = 0;
    installs.length = 0;
    moves.length = 0;
    try {
      await ensureBuiltins();
      expect(installs).toEqual([{ url: CINEMETA_URL, manifest: expect.objectContaining({ id: 'com.linvo.cinemeta' }) }]);
      expect(calls).not.toContain('addon_fetch_manifest');
      // Back in the old copy's place (Rust's place 1, just after it), and off as it was.
      expect(moves).toEqual([{ key: 'a', index: 1 }]);
      expect(calls).toContain('addon_set_enabled');
    } finally {
      onInstall = null;
      stored = null;
      forgetList();
    }
  });

  it('moves among the addons as shown: the built-in left out still counts in Rust’s list', async () => {
    stored = [{ ...entry('cin'), manifest: manifest('com.linvo.cinemeta'), builtIn: true, owned: false, displayHost: 'v3-cinemeta.strem.io' }, entry('builtin', { builtIn: true, owned: false }), entry('mine'), { ...entry('x'), manifest: manifest('x') }, { ...entry('y'), manifest: manifest('y') }];
    forgetList();
    expect((await list()).map((a) => a.key)).toEqual(['cin', 'mine', 'x', 'y']);
    moves.length = 0;
    // Move down x (shown 2 -> 3) and Move up y (shown 3 -> 2): Rust's places 4 and 3.
    await move('x', 3);
    await move('y', 2);
    expect(moves).toEqual([{ key: 'x', index: 4 }, { key: 'y', index: 3 }]);
    stored = null;
    forgetList();
  });
});

describe('addon change listeners', () => {
  it('hear each install, removal, enabling or disabling, move and restore once', async () => {
    const heard = vi.fn();
    const stop = onAddonsChange(heard);
    await install('https://example.org/manifest.json', {} as never);
    await remove('a');
    await setEnabled('a', false);
    await move('a', 0);
    await restore('a');
    expect(heard).toHaveBeenCalledTimes(5);
    stop();
  });

  it('hear a bundle’s installs once, when the last is done', async () => {
    const heard = vi.fn();
    const stop = onAddonsChange(heard);
    await inOneChange(async () => {
      await install('https://example.org/one/manifest.json', {} as never);
      await install('https://example.org/two/manifest.json', {} as never);
      await install('https://example.org/three/manifest.json', {} as never);
      expect(heard).not.toHaveBeenCalled();
    });
    expect(heard).toHaveBeenCalledTimes(1);
    // A batch that fails part way still announces what it changed.
    await expect(inOneChange(async () => {
      await remove('a');
      throw new Error('stopped');
    })).rejects.toThrow('stopped');
    expect(heard).toHaveBeenCalledTimes(2);
    // And one with no change says nothing.
    await inOneChange(async () => {});
    expect(heard).toHaveBeenCalledTimes(2);
    stop();
  });

  it('don’t hear sharing, which doesn’t change what the profile uses', async () => {
    const heard = vi.fn();
    const stop = onAddonsChange(heard);
    await setShared('a', true);
    await setAllShared(false);
    expect(heard).not.toHaveBeenCalled();
    stop();
  });
});

describe('daily addon refresh', () => {
  const now = Date.parse('2026-06-01T12:00:00Z');
  const hour = 60 * 60 * 1000;

  it('runs at most once a day', () => {
    expect(refreshDue(now - hour, now)).toBe(false);
    expect(refreshDue(now - 23 * hour, now)).toBe(false);
    expect(refreshDue(now - 24 * hour, now)).toBe(true);
  });

  it('runs when it never has, or the saved time is junk or in the future', () => {
    for (const last of [null, undefined, 'yesterday', Number.NaN, Infinity, {}]) expect(refreshDue(last, now)).toBe(true);
    expect(refreshDue(now + hour, now)).toBe(true);
  });
});

describe('re-running an addon’s setup', () => {
  const addon = (key: string, id: string, extra: Partial<InstalledAddon> = {}): InstalledAddon =>
    ({ key, manifest: { id } as Manifest, displayHost: 'streams.example', enabled: true, installedAt: 0, urlReadable: true, builtIn: false, owned: true, shared: false, sharedBy: null, ...extra });
  const url = 'https://streams.example/new-config/manifest.json';

  it('finds this profile’s own copy of the same addon to update', () => {
    const installed = [addon('cin', 'com.linvo.cinemeta', { builtIn: true, owned: false }), addon('t1', 'streams-a'), addon('t2', 'streams-a')];
    expect(reconfigures(installed, { id: 'streams-a' } as Manifest, url)?.key).toBe('t1');
    expect(reconfigures(installed, { id: 'streams-b' } as Manifest, url)).toBeUndefined();
  });

  it('never a built-in or another profile’s shared addon', () => {
    expect(reconfigures([addon('cin', 'com.linvo.cinemeta', { builtIn: true })], { id: 'com.linvo.cinemeta' } as Manifest, url)).toBeUndefined();
    expect(reconfigures([addon('k', 'streams-a', { owned: false, sharedBy: 'Kid' })], { id: 'streams-a' } as Manifest, url)).toBeUndefined();
  });

  it('never one at another host, whatever id the manifest claims', () => {
    const installed = [addon('t1', 'streams-a')];
    expect(reconfigures(installed, { id: 'streams-a' } as Manifest, 'https://evil.example/manifest.json')).toBeUndefined();
    expect(reconfigures(installed, { id: 'streams-a' } as Manifest, 'https://streams.example:8443/manifest.json')).toBeUndefined();
    expect(reconfigures(installed, { id: 'streams-a' } as Manifest, 'not a url')).toBeUndefined();
    expect(reconfigures(installed, { id: 'streams-a' } as Manifest, 'stremio://streams.example/x/manifest.json')?.key).toBe('t1');
  });
});
