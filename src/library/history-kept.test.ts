import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../catalog/titles';

// A settings store, so what's kept is read back as a restart would.
const store = new Map<string, unknown>();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args?: { key?: string; value?: unknown }) => {
    if (cmd === 'watch_list') return { titles: [], progress: [] };
    if (cmd === 'settings_get') return store.get(args!.key!) ?? null;
    if (cmd === 'settings_set') store.set(args!.key!, args!.value);
    if (cmd === 'profile_active') return null;
    return undefined;
  }),
}));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { continueWatching, historyRows, historyUndo, loadWatch, readWatch, recordProgress, removeFromContinue, removeHistory } = await import('./watch');

const movie: Title = { id: 'tt10', type: 'movie', name: 'Movie', genres: [], origins: [] };
const listed = () => historyRows().map((r) => [r.title.name, r.row.position]);

describe('taking a title off Continue Watching', () => {
  beforeEach(async () => {
    store.clear();
    await loadWatch();
    recordProgress(movie, undefined, 1200, 6000);
  });

  it('leaves it in History, where it had got to', () => {
    removeFromContinue(movie.id);
    expect(continueWatching()).toEqual([]);
    expect(listed()).toEqual([['Movie', 1200]]);
  });

  it('still after a restart', async () => {
    removeFromContinue(movie.id);
    await readWatch();
    // (The test's storage keeps no history: the row is brought back as it was saved, at the start.)
    recordProgress(movie, undefined, 0, 6000);
    expect(listed()).toEqual([['Movie', 1200]]);
  });

  it('is undone with it, and removing it from History removes it there (and back with its Undo)', async () => {
    const undo = removeFromContinue(movie.id);
    undo();
    expect(listed()).toEqual([['Movie', 1200]]);
    removeFromContinue(movie.id);
    const back = historyUndo(movie.id);
    await removeHistory(movie.id);
    expect(listed()).toEqual([]);
    back();
    expect(listed()).toEqual([['Movie', 1200]]);
  });
});

describe('Stremio taking a title off Continue Watching (a sync)', () => {
  beforeEach(async () => {
    store.clear();
    await loadWatch();
    recordProgress(movie, undefined, 1200, 6000);
  });

  it('leaves it in History too, where it had got to', async () => {
    const { importWatch } = await import('./watch');
    const reset = { videoId: 'tt10', titleId: 'tt10', season: null, episode: null, position: 0, duration: 6000, watched: false, updatedAt: 0 };
    importWatch(movie, [reset], { next: null, completed: false }, Date.now());
    expect(continueWatching()).toEqual([]);
    expect(listed()).toEqual([['Movie', 1200]]);
  });
});
