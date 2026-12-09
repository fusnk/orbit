import { describe, expect, it } from 'vitest';
import { externalKindsFor } from './external';

describe('the outside players Settings offers', () => {
  it('leaves Windows-only players off a Mac and IINA off Windows', () => {
    expect(externalKindsFor(true)).toEqual(['none', 'vlc', 'mpv', 'iina', 'custom']);
    expect(externalKindsFor(false)).toEqual(['none', 'vlc', 'mpv', 'mpc-hc', 'mpc-be', 'potplayer', 'custom']);
  });
});
