import { describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));

import { CATEGORIES } from './categories';
import { describe as label, PLACE } from './sign-ins';

/** Every kind backup.rs `SIGN_IN_KINDS` sends. */
const KINDS = ['addon', 'debrid', 'jellyfin', 'plex', 'iptv', 'tmdb', 'rpdb', 'stremio', 'anilist', 'simkl', 'translate'];

describe('sign in again card', () => {
  it('names each kind of sign-in plainly, never by its code', () => {
    expect(label({ kind: 'addon', name: 'Torrentio', host: 'torrentio.strem.fun' })).toEqual(['Torrentio', 'torrentio.strem.fun']);
    expect(label({ kind: 'addon', host: 'x.example' })).toEqual(['x.example', 'Addon']);
    expect(label({ kind: 'debrid', name: 'realdebrid' })).toEqual(['Real-Debrid', '']);
    expect(label({ kind: 'debrid', name: 'torbox' })).toEqual(['TorBox', '']);
    expect(label({ kind: 'jellyfin', name: 'Basement' })).toEqual(['Jellyfin', 'Basement']);
    expect(label({ kind: 'iptv', name: 'Provider' })).toEqual(['Live TV', 'Provider']);
    expect(label({ kind: 'translate', name: 'openai' })).toEqual(['Subtitle translation', 'OpenAI']);
    expect(label({ kind: 'tmdb' })[0]).toBe('TMDB key');
    for (const kind of KINDS) expect(label({ kind })[0], kind).not.toBe('');
  });

  it('opens every kind at a category Settings has', () => {
    const ids = new Set(CATEGORIES.map((c) => c.id));
    expect(Object.keys(PLACE).sort()).toEqual([...KINDS].sort());
    for (const [kind, [category]] of Object.entries(PLACE)) expect(ids.has(category), kind).toBe(true);
  });
});
