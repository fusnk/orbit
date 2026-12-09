import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), convertFileSrc: (path: string) => path }));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../library/library', () => ({ loadLibrary: async () => {}, libraryEntry: () => undefined }));

import { invoke } from '@tauri-apps/api/core';
import type { Title } from '../../catalog/titles';
import { loadWatch, recordProgress, watchRecord } from '../../library/watch';
import { applyImport } from './import';

const mocked = vi.mocked(invoke);
const movie: Title = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] };
let diskFull: boolean;

beforeEach(async () => {
  vi.useFakeTimers();
  diskFull = false;
  mocked.mockReset();
  mocked.mockImplementation(async (cmd) => {
    if (cmd === 'watch_list') return { titles: [], progress: [] };
    if (cmd === 'profile_active') return 'p1';
    if (cmd.startsWith('watch_put') && diskFull) throw new Error('disk full');
    return null;
  });
  await loadWatch();
});
afterEach(() => vi.useRealTimers());

const putPositions = () =>
  mocked.mock.calls.filter(([cmd]) => cmd === 'watch_put_progress').map(([, args]) => (args as { rows: { position: number }[] }).rows[0]!.position);

describe('importing a Letterboxd or Trakt export', () => {
  // A save that couldn't be written yet (a full disk) waits for its retry: reading history back after the
  // import forgot it, so the film went back to where storage last had it, for good.
  it('keeps a save still waiting to be written', async () => {
    diskFull = true;
    recordProgress(movie, undefined, 600, 6000);
    await vi.advanceTimersByTimeAsync(0);
    await applyImport();
    expect(watchRecord('tt1')?.rows[0]?.position).toBe(600);
    diskFull = false;
    mocked.mockClear();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(putPositions()).toEqual([600]);
  });
});
