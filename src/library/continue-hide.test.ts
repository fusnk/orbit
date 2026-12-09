import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../catalog/titles';

// A settings store, so what's hidden is read back as a restart would.
const store = new Map<string, unknown>();
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args?: { key?: string; value?: unknown }) => {
    if (cmd === 'watch_list') return { titles: [], progress: [] };
    if (cmd === 'settings_get') return store.get(args!.key!) ?? null;
    if (cmd === 'settings_set') {
      store.set(args!.key!, args!.value);
    }
    if (cmd === 'profile_active') return null;
    return undefined;
  }),
}));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { continueWatching, hiddenFromContinue, hideFromContinue, loadWatch, readWatch, recordProgress, showHiddenContinue, watchRecord } = await import('./watch');

const ep = (number: number): Episode => ({ id: `tt9:1:${number}`, number, title: `Episode ${number}` });
const show: Title = { id: 'tt9', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [ep(1), ep(2), ep(3)] }] };
const movie: Title = { id: 'tt10', type: 'movie', name: 'Movie', genres: [], origins: [] };
const names = () => continueWatching().map((e) => e.title.name);
let clock = Date.now();
const tick = () => vi.spyOn(Date, 'now').mockReturnValue((clock += 1000));

describe('"Hide for now" on Continue Watching', () => {
  beforeEach(async () => {
    store.clear();
    await loadWatch();
    tick();
    recordProgress(show, { season: 1, episode: ep(2) }, 600, 1500);
    tick();
    recordProgress(movie, undefined, 1200, 6000);
  });

  it('takes the card out of the row and keeps its progress, with nothing synced', () => {
    const before = watchRecord(show.id)!;
    tick();
    hideFromContinue(show.id);
    expect(names()).toEqual(['Movie']);
    expect(hiddenFromContinue()).toBe(1);
    const after = watchRecord(show.id)!;
    expect(after.updatedAt).toBe(before.updatedAt);
    expect(after.rows).toEqual(before.rows);
  });

  it('stays hidden after a restart', async () => {
    const watchedAt = watchRecord(show.id)!.updatedAt;
    tick();
    hideFromContinue(show.id);
    expect(Object.keys(store.get('continue.hidden') as object)).toEqual([show.id]);
    await readWatch();
    // (The test's storage keeps no history: the show is brought back as it was, watched before it was hidden.)
    vi.spyOn(Date, 'now').mockReturnValue(watchedAt);
    recordProgress(show, { season: 1, episode: ep(2) }, 600, 1500);
    expect(names()).toEqual([]);
    expect(hiddenFromContinue()).toBe(1);
  });

  it('comes back once it is watched again', () => {
    tick();
    hideFromContinue(show.id);
    tick();
    recordProgress(show, { season: 1, episode: ep(2) }, 700, 1500);
    expect(names()).toEqual(['Show', 'Movie']);
    expect(hiddenFromContinue()).toBe(0);
  });

  it('Undo and "Show hidden" bring the cards back, and Undo of that hides them again', () => {
    tick();
    const undo = hideFromContinue(show.id);
    undo();
    expect(names()).toEqual(['Movie', 'Show']);
    tick();
    hideFromContinue(show.id);
    hideFromContinue(movie.id);
    expect(names()).toEqual([]);
    expect(hiddenFromContinue()).toBe(2);
    const hideAgain = showHiddenContinue();
    expect(names()).toEqual(['Movie', 'Show']);
    hideAgain();
    expect(names()).toEqual([]);
  });
});
