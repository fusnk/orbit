import { describe, expect, it } from 'vitest';
import { autoCandidates } from './autoplay';
import { doublesLast, episodeSpan, otherEpisodeTitle, spansSeveral } from './episode-span';

describe('a source naming several episodes', () => {
  it('reads double episodes from the file name', () => {
    expect(episodeSpan({ filename: 'The.Office.US.S05E14E15.Stress.Relief.1080p.mkv' })).toEqual({ season: 5, first: 14, last: 15 });
    expect(episodeSpan({ filename: 'The.Office.US.S05E14-E15.720p.mkv' })).toEqual({ season: 5, first: 14, last: 15 });
    expect(episodeSpan({ filename: 'The.Office.US.S05E14-15.720p.mkv' })).toEqual({ season: 5, first: 14, last: 15 });
    expect(episodeSpan({ filename: 'the office s6 e4-e5 niagara.mkv' })).toEqual({ season: 6, first: 4, last: 5 });
  });

  it('reads one episode as one', () => {
    expect(episodeSpan({ filename: 'The.Office.US.S05E14.1080p.mkv' })).toEqual({ season: 5, first: 14, last: 14 });
    // A resolution after a dash isn't a range.
    expect(episodeSpan({ filename: 'Show.S01E01-1080p.mkv' })).toEqual({ season: 1, first: 1, last: 1 });
    expect(spansSeveral({ filename: 'The.Office.US.S05E14.1080p.mkv' })).toBe(false);
    expect(spansSeveral({ filename: 'Movie.2019.1080p.BluRay.x265.mkv' })).toBe(false);
  });

  it("trusts the file over the torrent's name, and without one reads the description's file line", () => {
    // A small pack named for its range plays one file of it.
    expect(spansSeveral({ filename: 'Show.S01E03.mkv', description: 'Show.S01E01-E06.1080p\nShow.S01E03.mkv' })).toBe(false);
    expect(spansSeveral({ description: 'Show.S01E01-E06.1080p\nShow.S01E03.mkv\n👤 12 💾 1.1 GB' })).toBe(false);
    expect(spansSeveral({ description: 'The.Office.S05.1080p\nThe.Office.S05E14E15.mkv\n👤 12 💾 2.2 GB' })).toBe(true);
    expect(spansSeveral({ name: 'Addon\n1080p', description: 'The Office S05E14-E15 1080p WEB' })).toBe(true);
  });

  it('leaves season packs and long ranges alone', () => {
    expect(spansSeveral({ description: 'The.Office.S01-S09.Complete.1080p' })).toBe(false);
    expect(spansSeveral({ description: 'Show.S01E01-E24.Complete' })).toBe(false);
  });
});

describe('Play on an Office episode', () => {
  // What he hit: S05E14 played a 42-minute file holding 14 and 15, so 15 went by unasked.
  const sources = [
    { id: 'double', filename: 'The.Office.US.S05E14E15.1080p.WEB.mkv', autoplay: undefined },
    { id: 'double-dash', description: 'The Office S05E14-E15 1080p', autoplay: undefined },
    { id: 'single', filename: 'The.Office.US.S05E14.720p.WEB.mkv', autoplay: undefined },
  ];

  it('starts a file of just that episode, even ranked lower', () => {
    const ordered = doublesLast(sources);
    expect(ordered.map((s) => s.id)).toEqual(['single', 'double', 'double-dash']);
    expect(autoCandidates(ordered).list[0]?.id).toBe('single');
  });

  it('still plays a double file when nothing else is found', () => {
    const only = sources.filter((s) => s.id !== 'single');
    expect(autoCandidates(doublesLast(only)).list[0]?.id).toBe('double');
  });
});

describe("a file named for another of the season's episodes", () => {
  // Cinemeta splits The Office's hour-long episodes in two; Netflix-numbered releases don't, so their S04E04 is "Money".
  const season = [
    { number: 1, title: 'Fun Run (1)' },
    { number: 2, title: 'Fun Run (2)' },
    { number: 3, title: 'Dunder Mifflin Infinity (1)' },
    { number: 4, title: 'Dunder Mifflin Infinity (2)' },
    { number: 5, title: 'Launch Party (1)' },
    { number: 6, title: 'Launch Party (2)' },
    { number: 7, title: 'Money (1)' },
    { number: 8, title: 'Money (2)' },
  ];
  const e4 = season[3]!;

  it('spots "Money" offered as Dunder Mifflin Infinity (2)', () => {
    expect(otherEpisodeTitle({ filename: 'The.Office.US.S04E04.Money.MULTi.1080p.NF.WEB.DDP.AV1-BTT.mkv' }, e4, season)).toBe('Money (1)');
    expect(otherEpisodeTitle({ description: 'The Office US S04E04 Launch Party 720p\n👤 4' }, e4, season)).toBe('Launch Party (1)');
  });

  it("accepts the episode's own name, part 1 and 2 alike, and names without one", () => {
    expect(otherEpisodeTitle({ filename: 'The.Office.US.S04E04.Dunder.Mifflin.Infinity.Part.2.Superfan.1080p.mkv' }, e4, season)).toBeUndefined();
    expect(otherEpisodeTitle({ filename: 'The.Office.US.S04E04.1080p.WEB.mkv' }, e4, season)).toBeUndefined();
    // The show's own name holding a word that's also a title doesn't count: only what follows the episode number.
    expect(otherEpisodeTitle({ filename: 'Money.Heist.S04E04.1080p.mkv' }, e4, season)).toBeUndefined();
  });

  it('puts them after the rest, with double files, so Play lands on the real Part 2', () => {
    const sources = [
      { id: 'money', filename: 'The.Office.US.S04E04.Money.MULTi.1080p.NF.WEB.DDP.AV1-BTT.mkv' },
      { id: 'hour', filename: 'The.Office.US.S04E03-E04.Dunder.Mifflin.Infinity.1080p.mkv' },
      { id: 'part2', filename: 'The.Office.US.S04E04.Dunder.Mifflin.Infinity.Part.2.720p.mkv' },
    ];
    expect(doublesLast(sources, (s) => s, { episode: e4, season }).map((s) => s.id)).toEqual(['part2', 'money', 'hour']);
  });
});
