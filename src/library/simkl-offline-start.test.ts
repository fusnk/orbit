import { expect, it, vi } from 'vitest';

const calls: { command: string; args: Record<string, unknown> | undefined }[] = [];
/** Simkl can't be reached: its status says so, and writes fail. */
let unreachable = true;
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args });
    if (command === 'simkl_status') return unreachable ? { configured: true, account: null, enabled: true, connected: true, error: 'network' } : { configured: true, account: { name: 'Sam' }, enabled: true, connected: true, error: null };
    if (command === 'simkl_add_history' && unreachable) throw 'network';
    return undefined;
  }),
}));
vi.mock('../components/toast', () => ({ toast: vi.fn() }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('./history-pause', () => ({ historyPaused: () => false, onHistoryPauseChange: () => () => {} }));

const film = { id: 'tt0111161', type: 'movie', name: 'A film' };
let onSaved: ((title: unknown) => void) | undefined;
vi.mock('./watch', () => ({
  watchHistory: () => ({ titles: [], progress: [] }),
  watchRecord: () => ({ title: film, rows: [{ videoId: film.id, titleId: film.id, season: null, episode: null, position: 6000, duration: 6000, watched: true, updatedAt: Date.now() }], next: null, completed: true, updatedAt: Date.now() }),
  onWatchSaved: (listener: (title: unknown) => void) => {
    onSaved = listener;
    return () => {};
  },
}));

const { refreshSimkl, startSimklSync } = await import('./simkl');

it('a film finished after starting offline reaches Simkl once it is back', async () => {
  await startSimklSync();
  onSaved!(film);
  await new Promise((r) => setTimeout(r, 0));
  expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(0);
  unreachable = false;
  await refreshSimkl();
  await vi.waitFor(() => expect(calls.filter((c) => c.command === 'simkl_add_history')).toHaveLength(1));
});
