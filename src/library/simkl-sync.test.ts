import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { command: string; args: Record<string, unknown> | undefined }[] = [];
/** Simkl's next history writes fail this many times (offline). */
let failing = 0;
/** Simkl can't be reached: its status says so, and writes fail. */
let unreachable = false;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    if (command === 'simkl_status' && unreachable) return { configured: true, account: null, enabled: true, connected: true, error: 'network' };
    if (command === 'simkl_add_history' && unreachable) throw 'network';
    if (command === 'simkl_add_history' && failing > 0) {
      failing--;
      throw 'network';
    }
    if (command === 'simkl_status') return { configured: true, account: { name: 'Sam' }, enabled: true, connected: true, error: null };
    return undefined;
  }),
}));
vi.mock('../components/toast', () => ({ toast: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('./history-pause', () => ({ historyPaused: () => false, onHistoryPauseChange: () => () => {} }));

const show = { id: 'tt0096697', type: 'series', name: 'A long-running show' };
const film = { id: 'tt0111161', type: 'movie', name: 'A film' };
let rows: unknown[] = [];
let filmRows: unknown[] = [];
let onSaved: ((title: unknown) => void) | undefined;
vi.mock('./watch', () => ({
  watchHistory: () => ({ titles: [], progress: [] }),
  watchRecord: (id: string) => (id === film.id ? { title: film, rows: filmRows, next: null, completed: true, updatedAt: 0 } : { title: show, rows, next: null, completed: false, updatedAt: 0 }),
  onWatchSaved: (listener: (title: unknown) => void) => {
    onSaved = listener;
    return () => {};
  },
}));

import { refreshSimkl, startSimklSync } from './simkl';

// One story in order: the sync module keeps what it sent and what waits to be sent again from test to test.
describe('Simkl history writes', { shuffle: false }, () => {
  // Each test starts from no calls and a reachable Simkl, whatever order they run in (CI shuffles them).
  beforeEach(() => {
    calls.length = 0;
    failing = 0;
    unreachable = false;
  });

  it('send every episode of a long show marked watched at once, in batches Rust takes whole', async () => {
    await startSimklSync();
    // 750 episodes over 30 seasons, marked watched in one go.
    rows = Array.from({ length: 750 }, (_, i) => ({ videoId: `${show.id}:${1 + Math.floor(i / 25)}:${1 + (i % 25)}`, titleId: show.id, season: 1 + Math.floor(i / 25), episode: 1 + (i % 25), position: 0, duration: 0, watched: true, updatedAt: Date.now() }));
    onSaved!(show);
    // 750 items through the batching can take over a second on a busy CI runner.
    await vi.waitFor(() => expect(calls.filter((c) => c.command === 'simkl_add_history').length).toBeGreaterThanOrEqual(2), { timeout: 10_000 });
    expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(2);
    const writes = calls.filter((c) => c.command === 'simkl_add_history').map((c) => c.args!.items as unknown[]);
    expect(writes.every((items) => items.length <= 500)).toBe(true);
    expect(writes.flat()).toHaveLength(750);
    // Saved again: nothing left to send.
    onSaved!(show);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(2);
  });

  it('send only what was watched since, not history that arrived later with its own dates (an import)', async () => {
    calls.length = 0;
    await startSimklSync();
    const episode = (n: number, at: number) => ({ videoId: `${show.id}:1:${n}`, titleId: show.id, season: 1, episode: n, position: 0, duration: 0, watched: true, updatedAt: at });
    // 40 episodes from a Trakt export, watched last year; then one watched now.
    rows = [...Array.from({ length: 40 }, (_, i) => episode(i + 1, Date.now() - 365 * 86_400_000)), episode(41, Date.now())];
    onSaved!(show);
    await vi.waitFor(() => expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(1));
    expect(calls.find((c) => c.command === 'simkl_add_history')!.args!.items).toEqual([{ id: show.id, season: 1, episode: 41 }]);
  });

  it('send again what could not be sent, with the next title saved', async () => {
    calls.length = 0;
    await startSimklSync();
    rows = [];
    filmRows = [{ videoId: film.id, titleId: film.id, season: null, episode: null, position: 0, duration: 0, watched: true, updatedAt: Date.now() }];
    failing = 1;
    onSaved!(film);
    await vi.waitFor(() => expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    // Back online: an episode of another show is finished, and the film goes too.
    rows = [{ videoId: `${show.id}:2:1`, titleId: show.id, season: 2, episode: 1, position: 0, duration: 0, watched: true, updatedAt: Date.now() }];
    onSaved!(show);
    await vi.waitFor(() => expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(3));
    const sent = calls.filter((c) => c.command === 'simkl_add_history').slice(1).flatMap((c) => c.args!.items as unknown[]);
    expect(sent).toEqual(expect.arrayContaining([{ id: film.id, season: null, episode: null }, { id: show.id, season: 2, episode: 1 }]));
  });

  it('still sends what failed after a status check made while offline, once Simkl is back', async () => {
    calls.length = 0;
    await startSimklSync();
    filmRows = [];
    rows = [{ videoId: `${show.id}:3:1`, titleId: show.id, season: 3, episode: 1, position: 0, duration: 0, watched: true, updatedAt: Date.now() }];
    unreachable = true;
    onSaved!(show);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await refreshSimkl();
    unreachable = false;
    // A couple of minutes on (sends are tried again at most once a minute).
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 120_000 });
    await refreshSimkl();
    vi.useRealTimers();
    await vi.waitFor(() => expect(calls.filter((c) => c.command === 'simkl_add_history').at(-1)?.args?.items).toEqual([{ id: show.id, season: 3, episode: 1 }]));
    expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(2);
  });
});
