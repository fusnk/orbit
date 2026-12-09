import { describe, expect, it, vi } from 'vitest';

// watch_list answers only when the test lets it: a slow first read at startup.
let answer: (rows: { titles: unknown[]; progress: unknown[] }) => void = () => {};
vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === 'watch_list') return new Promise((resolve) => (answer = resolve));
    if (cmd === 'profile_active') return null;
    return null;
  }),
}));
vi.mock('../catalog/service', () => ({ loadMeta: vi.fn() }));

const { loadWatch, watchHistoryRead } = await import('./watch');

describe('waiting for watch history', () => {
  it("doesn't count a first read still under way as read", async () => {
    const reading = loadWatch();
    let settled = false;
    void watchHistoryRead().then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 20));
    // Sync must not pull (or drop what it kept waiting) against the empty history before the read.
    expect(settled).toBe(false);
    answer({ titles: [], progress: [] });
    await reading;
    await new Promise((r) => setTimeout(r, 0));
    expect(settled).toBe(true);
    // Once read, it settles at once.
    await expect(watchHistoryRead()).resolves.toBeUndefined();
  });
});
