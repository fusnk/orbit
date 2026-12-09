import { describe, expect, it, vi } from 'vitest';

// A store whose reads and writes take a moment, as the real settings call to Rust does.
const store = new Map<string, unknown>();
const pause = () => new Promise((resolve) => setTimeout(resolve, 5));
vi.mock('../lib/ipc', () => ({
  settings: {
    get: async (key: string) => {
      await pause();
      return store.get(key) ?? null;
    },
    set: async (key: string, value: unknown) => {
      await pause();
      store.set(key, value);
    },
  },
}));
vi.mock('../library/profiles', () => ({ activeProfileId: async () => 'p1' }));

const { lastKey, loadLast, rememberLast } = await import('./surf');

describe('remembering the last group and channel', () => {
  it('keeps both when the group and the channel are saved at once', async () => {
    store.clear();
    expect(lastKey('p1')).not.toBeNull();
    await Promise.all([rememberLast({ group: { name: 'News' } }), rememberLast({ channel: { source: 's', key: 'bbc' } })]);
    expect(await loadLast()).toEqual({ group: { name: 'News' }, channel: { source: 's', key: 'bbc' } });
  });
});
