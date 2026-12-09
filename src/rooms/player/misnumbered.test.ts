import { describe, expect, it, vi } from 'vitest';

vi.mock('./profile-store', () => ({
  profileStore: <T>(_prefix: string, parse: (value: unknown) => T) => {
    let value = parse(undefined);
    return { load: async () => {}, get: () => value, update: async (change: (current: T) => T) => void (value = change(value)) };
  },
}));

import { isSplitPart, misnumberedLast, noteMisnumbered, releaseTag, runsLong } from './misnumbered';

describe('releases numbered another way', () => {
  it('are suspected only for a part of a split episode, from a file far longer than the part', () => {
    expect(isSplitPart('Dunder Mifflin Infinity (2)')).toBe(true);
    expect(isSplitPart('The Return, Part 1')).toBe(true);
    expect(isSplitPart('Casino Night')).toBe(false);
    // The Office's parts are 22 min; a 42 min file is the whole hour-long, or another episode.
    expect(runsLong(42 * 60, 22)).toBe(true);
    expect(runsLong(23 * 60, 22)).toBe(false);
    expect(runsLong(42 * 60, 0)).toBe(false);
  });

  it('are told apart by the release group a file name ends with', () => {
    expect(releaseTag({ filename: 'The.Office.S04E04.L.autre.job.MULTi.1080p.WEB.DDP.5.1.AV1-BTT.mkv' })).toBe('btt');
    expect(releaseTag({ filename: 'The Office (US) (2005) - S04E07-E08 - Money (1080p BluRay x265 Silence).mkv' })).toBe('silence');
    expect(releaseTag({ description: 'Some pack\nThe.Office.US.S04E03.1080p.Bluray.x265-HiQVE.mkv' })).toBe('hiqve');
    expect(releaseTag({ filename: 'episode 4' })).toBeUndefined();
  });

  it('go after the rest for that show once found, and only for that show', () => {
    const btt = { filename: 'The.Office.S04E05.MULTi.1080p.WEB-BTT.mkv' };
    const silence = { filename: 'The Office (US) (2005) - S04E05 - Launch Party (1) (1080p BluRay x265 Silence).mkv' };
    noteMisnumbered('tt0386676', 'btt');
    expect(misnumberedLast([btt, silence], 'tt0386676', (s) => s)).toEqual([silence, btt]);
    expect(misnumberedLast([btt, silence], 'tt0903747', (s) => s)).toEqual([btt, silence]);
  });
});
