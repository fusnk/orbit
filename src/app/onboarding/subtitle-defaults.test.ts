import { describe, expect, it, vi } from 'vitest';

const saved = new Map<string, unknown>();
vi.mock('../../lib/ipc', () => ({ settings: { get: async (key: string) => saved.get(key) ?? null, set: async (key: string, value: unknown) => void saved.set(key, value) } }));

import { seedSubtitleDefaults } from './subtitle-defaults';

describe('a new install’s subtitles', () => {
  it('are in Orbit’s language, forced ones only when the audio is in it already', async () => {
    saved.clear();
    await seedSubtitleDefaults();
    expect(saved.get('player.subtitle-language')).toEqual(['en']);
    expect(saved.get('player.subtitle-forced-only')).toBe(true);
  });

  it('keep choices already saved, "The video’s default" and showing full subtitles included', async () => {
    saved.clear();
    saved.set('player.subtitle-language', []);
    saved.set('player.subtitle-forced-only', false);
    await seedSubtitleDefaults();
    expect(saved.get('player.subtitle-language')).toEqual([]);
    expect(saved.get('player.subtitle-forced-only')).toBe(false);
  });
});
