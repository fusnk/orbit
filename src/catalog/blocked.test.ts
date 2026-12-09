import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from './titles';

/** What's saved, by setting key. */
const store = new Map<string, unknown>();
let saveFails = false;

vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string) => {
    if (cmd === 'profile_list') return [{ id: 'kid', name: 'Kid', color: '#46c28e', avatar: null, addonsFrom: null, hasPin: false, contentLimit: { level: 'off', allowUnrated: true, allowLiveTv: true } }];
    if (cmd === 'profile_active') return 'kid';
    if (cmd === 'tmdb_token_saved') return true;
    throw new Error(`unexpected ${cmd}`);
  },
}));
vi.mock('../lib/ipc', () => ({
  settings: {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: unknown) => {
      if (saveFails) throw new Error('disk full');
      store.set(key, value);
    },
  },
}));

const title = (id: string, name = id, type = 'movie'): Title => ({ id, type, name, genres: [], origins: [] });
const all = ['tt1', 'tt2', 'tt3'].map((id) => title(id));
const ids = (titles: readonly { id: string }[]) => titles.map((t) => t.id);

/** A fresh window: both modules read the profile's saved list again. */
async function start() {
  vi.resetModules();
  const blocked = await import('./blocked');
  const parental = await import('./parental');
  await parental.loadContentLimit();
  return { ...blocked, ...parental };
}

describe('blocked titles', () => {
  // The first import transforms the module graph (i18n included); done once so no test's timeout pays for it.
  beforeAll(() => import('./parental'));
  beforeEach(() => {
    store.clear();
    saveFails = false;
  });

  it('reads only the entries that make sense, each once, newest first', async () => {
    const { parseBlocked } = await import('./blocked');
    const saved = [
      { id: 'tt1', type: 'movie', name: 'Old', at: 1 },
      { id: 'tt2', type: 'series', name: 'New', year: '2019–2022', at: 5 },
      { id: 'tt1', type: 'movie', name: 'Old again', at: 9 },
      { id: '', type: 'movie', name: 'No id', at: 3 },
      { id: 'tt3', type: 'movie', name: 'No date' },
      'tt4',
    ];
    expect(parseBlocked(saved)).toEqual([
      { id: 'tt2', type: 'series', name: 'New', year: '2019–2022', at: 5 },
      { id: 'tt1', type: 'movie', name: 'Old', at: 1 },
    ]);
    expect(parseBlocked({ not: 'a list' })).toEqual([]);
  });

  it('refuses one more once the list is full, rather than dropping an older block', async () => {
    const { withBlocked, MAX_BLOCKED } = await import('./blocked');
    const full = Array.from({ length: MAX_BLOCKED }, (_, i) => ({ id: `tt${i}`, type: 'movie', name: `Film ${i}`, at: i }));
    expect(withBlocked(full, title('tt999999'), 1)).toBeNull();
    // Blocking one that's already there just moves it first.
    expect(withBlocked(full, title('tt5'), 1)?.length).toBe(MAX_BLOCKED);
    // Long names in any script can't take the setting past its size limit either.
    const wide = Array.from({ length: 200 }, (_, i) => ({ id: `tt${i}`, type: 'movie', name: '映'.repeat(100), at: i }));
    expect(withBlocked(wide, title('tt999999', '映'.repeat(300)), 1)).toBeNull();
  });

  it('leaves a blocked title out of every list, even with no content limit', async () => {
    const parental = await start();
    expect(await parental.blockTitle(title('tt2', 'Ghosts'))).toBe(true);

    expect(ids(await parental.allowedTitles(all))).toEqual(['tt1', 'tt3']);
    expect(ids(parental.shownNow(all, (t) => t, () => {}))).toEqual(['tt1', 'tt3']);
    // Suggestions ask `offeredNow`; opening or playing it still may (it's not a content limit).
    expect(parental.offeredNow(all[1]!)).toBe('blocked');
    expect(parental.verdictNow(all[1]!)).toBe('allowed');

    // Cards (tests run without a page: just their data) are marked, and a row leaves out a blocked one.
    const cards = all.map((t) => parental.guardCard({ dataset: {} } as HTMLElement, t));
    expect((await parental.settleCards(cards)).map((card) => card.dataset.blockId)).toEqual(['tt1', 'tt3']);
  });

  it('keeps the list per profile across restarts, and unblocking brings the title back', async () => {
    let parental = await start();
    await parental.blockTitle({ ...title('tt3', 'The Show', 'series'), year: '2010–2015' });
    expect(store.get('titles.blocked.kid')).toEqual([expect.objectContaining({ id: 'tt3', type: 'series', name: 'The Show', year: '2010–2015' })]);

    parental = await start();
    expect(parental.isBlocked('tt3')).toBe(true);
    expect(ids(await parental.allowedTitles(all))).toEqual(['tt1', 'tt2']);

    await parental.unblockTitle('tt3');
    expect(ids(await parental.allowedTitles(all))).toEqual(['tt1', 'tt2', 'tt3']);
    expect(store.get('titles.blocked.kid')).toEqual([]);
  });

  it('puts things back as they were when the change can’t be saved', async () => {
    const parental = await start();
    const changes = vi.fn();
    parental.onBlockedChange(changes);
    saveFails = true;
    await expect(parental.blockTitle(title('tt1'))).rejects.toThrow('disk full');
    expect(parental.isBlocked('tt1')).toBe(false);
    expect(ids(await parental.allowedTitles(all))).toEqual(['tt1', 'tt2', 'tt3']);
    // Told of the block, then of it being taken back, so a list on screen redraws both times.
    expect(changes).toHaveBeenCalledTimes(2);
  });
});
