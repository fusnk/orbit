import { describe, expect, it, vi } from 'vitest';
import type { Title } from '../catalog/titles';

// Rust refuses any length that isn't a real number of seconds up to a week (watch.rs MAX_SECONDS).
const saved: string[] = [];
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args?: { rows?: { videoId: string; duration: unknown; position: unknown }[] }) => {
    if (cmd === 'watch_list') return { titles: [], progress: [] };
    if (cmd === 'watch_put_progress') {
      for (const row of args!.rows!) {
        const ok = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 7 * 24 * 3600;
        if (!ok(row.duration) || !ok(row.position)) throw new Error('invalid position');
      }
      saved.push(...args!.rows!.map((r) => r.videoId));
    }
    return null;
  }),
}));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));
vi.mock('../components/toast', () => ({ toast: vi.fn() }));

const { toast } = await import('../components/toast');
const { importWatch, loadWatch, recordProgress, watchWritesSettled } = await import('./watch');
const film = (id: string): Title => ({ id, type: 'movie', name: id, genres: [], origins: [] });

describe('a video length that can’t be real', () => {
  it("isn't saved, and doesn't hold up the history saved after it", async () => {
    await loadWatch();
    // A broken stream reports an endless length; Stremio holds one of years.
    recordProgress(film('tt1'), undefined, 60, Infinity);
    importWatch(film('tt2'), [{ videoId: 'tt2', titleId: 'tt2', season: null, episode: null, position: 30, duration: 1e9, watched: false, updatedAt: 0 }], { next: null, completed: false }, Date.now());
    recordProgress(film('tt3'), undefined, 600, 6000);
    await watchWritesSettled();
    expect(saved).toEqual(['tt3']);
    // Nothing failed: no "couldn't save your history" and no retries for the rest of the session.
    expect(toast).not.toHaveBeenCalled();
  });
});
