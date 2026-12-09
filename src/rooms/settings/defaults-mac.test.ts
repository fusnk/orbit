import { beforeEach, describe, expect, it, vi } from 'vitest';

/** What's saved, as Rust would answer `settings_get`; nothing by default (a fresh install). */
let saved: Record<string, unknown> = {};
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (cmd: string, args?: { key?: string; value?: unknown }) => {
    if (cmd === 'settings_get') return saved[args?.key ?? ''] ?? null;
    if (cmd === 'settings_set') saved[args?.key ?? ''] = args?.value;
    return null;
  },
}));

// On a Mac, closing the window leaves Orbit in the menu bar unless Quit was picked (tray.rs).
vi.mock('../../lib/platform', () => ({ isAndroid: false, isMac: true }));
// The modules behind the stores draw a toast region when loaded; there's no page here.
vi.mock('../../components/toast', () => ({ toast: () => {} }));
vi.mock('../../components/hover-info', () => ({ HOVER_INFO_KEY: 'browse.hover-info', setHoverInfo: () => {} }));

const { resetPrefs, resettable } = await import('./defaults');

const closeRow = async () => (await resettable('general')).filter((p) => p.label === 'settings.general.close');

beforeEach(() => {
  saved = {};
});

describe('"When I close the window" on a Mac', () => {
  it('is unchanged when nothing was picked or the menu bar was', async () => {
    expect(await closeRow()).toEqual([]);
    saved = { 'general.close': 'tray' };
    expect(await closeRow()).toEqual([]);
  });

  it('is changed when Quit was picked, and Reset puts the menu bar back', async () => {
    saved = { 'general.close': 'quit' };
    const rows = await closeRow();
    expect(rows).toHaveLength(1);
    expect(await resetPrefs(rows)).toBe(0);
    expect(saved['general.close']).toBe('tray');
    expect(await closeRow()).toEqual([]);
  });
});
