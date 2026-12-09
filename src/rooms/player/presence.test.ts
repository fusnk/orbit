import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));

import { invoke } from '@tauri-apps/api/core';
import { createPresence, presenceChanged, type Shown } from './presence';
import { parseDiscordOptions, setDiscordOptions } from '../../app/discord-options';
import type { Title } from '../../catalog/titles';

const playing: Shown = { key: 'tt1/ep1', paused: false, end: 1000 };

describe('presenceChanged', () => {
  it('tells Discord the first time and on a new title', () => {
    expect(presenceChanged(undefined, playing)).toBe(true);
    expect(presenceChanged(playing, { ...playing, key: 'tt1/ep2' })).toBe(true);
  });

  it('tells Discord on pause and play', () => {
    expect(presenceChanged(playing, { ...playing, paused: true, end: 0 })).toBe(true);
    expect(presenceChanged({ ...playing, paused: true, end: 0 }, playing)).toBe(true);
  });

  it('ignores normal playback, but not a jump', () => {
    expect(presenceChanged(playing, { ...playing, end: 1003 })).toBe(false);
    expect(presenceChanged(playing, { ...playing, end: 1300 })).toBe(true);
    expect(presenceChanged({ ...playing, paused: true, end: 0 }, { ...playing, paused: true, end: 0 })).toBe(false);
  });
});

describe('Discord options', () => {
  it('tells Discord again when an option changes', () => {
    expect(presenceChanged({ ...playing, options: 'a' }, { ...playing, options: 'b' })).toBe(true);
  });

  it('keeps today’s behaviour for anything not saved yet', () => {
    expect(parseDiscordOptions(null)).toEqual({ hideTitle: false, whilePaused: true, whileBrowsing: true, poster: true, channelLogo: true, time: 'progress', hideOnLimited: true });
    expect(parseDiscordOptions({ time: 'sometimes', poster: false })).toMatchObject({ time: 'progress', poster: false });
  });
});

describe('a file from this PC or a pasted link', () => {
  it('clears the browsing status Discord was last told, even though this player told it nothing yet', () => {
    vi.mocked(invoke).mockClear();
    const presence = createPresence();
    presence.configure(true);
    presence.hide();
    presence.hide();
    expect(vi.mocked(invoke).mock.calls).toEqual([['discord_clear']]);
  });

  it('sends nothing while Discord sharing is off', () => {
    vi.mocked(invoke).mockClear();
    const presence = createPresence();
    presence.hide();
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('Live TV: the channel logo', () => {
  const channel = { id: 'tv:s:sky-main', type: 'tv', name: 'Sky Sports Main Event', poster: 'https://logos.example/sky-main.png', genres: [], origins: [] } as unknown as Title;
  const movie = { id: 'tt1', type: 'movie', name: 'Heat', poster: 'https://posters.example/heat.jpg', genres: [], origins: [] } as unknown as Title;
  const status = { timePos: 10, duration: 6000, paused: false, speed: 1 };
  const sentImage = (title: Title, tv?: string) => {
    vi.mocked(invoke).mockClear();
    const presence = createPresence();
    presence.configure(true);
    presence.update(title, undefined, status, tv);
    const call = vi.mocked(invoke).mock.calls.find(([cmd]) => cmd === 'discord_set_activity');
    return (call?.[1] as { presence: { image: string | null } } | undefined)?.presence.image;
  };

  it('shows the channel’s logo by default', async () => {
    await setDiscordOptions(parseDiscordOptions(null));
    expect(sentImage(channel, 'Live TV')).toBe('https://logos.example/sky-main.png');
  });

  it('shows Orbit’s logo with the switch off, and leaves posters to their own switch', async () => {
    await setDiscordOptions({ channelLogo: false });
    expect(sentImage(channel, 'Live TV')).toBeNull();
    expect(sentImage(movie)).toBe('https://posters.example/heat.jpg');
  });

  it('keeps the channel logo when only posters are off', async () => {
    await setDiscordOptions({ channelLogo: true, poster: false });
    expect(sentImage(channel, 'Live TV')).toBe('https://logos.example/sky-main.png');
    expect(sentImage(movie)).toBeNull();
    await setDiscordOptions(parseDiscordOptions(null));
  });
});
