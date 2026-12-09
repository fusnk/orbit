import { describe, expect, it } from 'vitest';
import { namesAnotherShow } from '../catalog/other-shows';
import { otherShowName, withoutOtherShows } from './episode-span';

const dexter = { name: 'Dexter', year: '2006–2013' };
const resurrection = { name: 'Dexter: Resurrection', year: '2025–' };

describe('a file from another show with the same name in it', () => {
  // 12-05: Dexter S1E1, switched to a 4K source, and Resurrection's pilot played:
  // AIOStreams answered tt0773262:1:1 with this file.
  const wrong = {
    filename: 'Dexter.Resurrection.S01E01.2160p.WEB-DL.DV.P5[Ben The Men].mp4',
  };

  it('names the other show for a spin-off whose name starts with this one', () => {
    expect(otherShowName(wrong, dexter)).toBe('Dexter Resurrection');
    expect(otherShowName({ filename: 'Dexter New Blood S01E01 Cold Snap 1080p.mkv' }, dexter)).toBe('Dexter New Blood');
    // 12-05, minutes later: the 1080p BluRay 5.0 GB AIOStreams source under Dexter S1E1.
    expect(otherShowName({ filename: 'Dexter.New.Blood.S01E01.1080p.BluRay.x264-BORDURE.mkv' }, dexter)).toBe('Dexter New Blood');
    expect(
      otherShowName(
        {
          description: 'Dexter: Original Sin S01 2160p\nDexter.Original.Sin.S01E01.2160p.mkv',
        },
        dexter,
      ),
    ).toBe('Dexter Original Sin');
  });

  it("names the parent show's file for the spin-off", () => {
    expect(otherShowName({ filename: 'Dexter.S01E01.Dexter.1080p.BluRay.x264.mkv' }, resurrection)).toBe('Dexter');
  });

  it('leaves this show alone, however its releases spell it', () => {
    expect(otherShowName({ filename: 'Dexter.S01E01.1080p.BluRay.x265-RARBG.mp4' }, dexter)).toBeUndefined();
    expect(otherShowName({ filename: 'Dexter.2006.S01E01.2160p.UPSCALED.mkv' }, dexter)).toBeUndefined();
    expect(
      otherShowName(
        {
          filename: 'Dexter Resurrection S02E06 Panic Attack 2160p ATV WEB-DL-FLUX.mkv',
        },
        resurrection,
      ),
    ).toBeUndefined();
    expect(otherShowName({ filename: 'The.Office.US.S04E04.1080p.mkv' }, { name: 'The Office', year: '2005–2013' })).toBeUndefined();
    expect(otherShowName({ filename: 'Law.and.Order.S01E01.mkv' }, { name: 'Law & Order', year: '1990–' })).toBeUndefined();
    expect(otherShowName({ filename: '[SubsPlease] Frieren - S01E01 (1080p).mkv' }, { name: 'Frieren', year: '2023–' })).toBeUndefined();
    expect(otherShowName({ filename: 'Dexter.Complete.Series.S01E01.720p.mkv' }, dexter)).toBeUndefined();
    // From his own history: Peacock's longer cut, and the names his releases of The Office carry.
    const office = { name: 'The Office', year: '2005–2013' };
    expect(
      otherShowName(
        {
          filename: 'The Office  Superfan Episodes S04e08 Money Part 2 (Extended Cut).mp4',
        },
        office,
      ),
    ).toBeUndefined();
    expect(
      otherShowName(
        {
          filename: 'The Office (US) (2005) - S02E02 - Sexual Harassment (1080p BluRay x265 Silence).mkv',
        },
        office,
      ),
    ).toBeUndefined();
    expect(
      otherShowName(
        {
          filename: 'The.Office.US.S04E03-E04.Launch.Party.&.Money.1080p.BluRay.OPUS.5.1.AV1-KIMJI.mkv',
        },
        office,
      ),
    ).toBeUndefined();
    // A shorter name with this show's own year is this show ("Cosmos.2014" for Cosmos: A Spacetime Odyssey).
    expect(otherShowName({ filename: 'Cosmos.2014.S01E01.1080p.mkv' }, { name: 'Cosmos: A Spacetime Odyssey', year: '2014' })).toBeUndefined();
  });

  it("says nothing when the name doesn't say which show", () => {
    expect(otherShowName({ filename: 'S01E01.mkv' }, dexter)).toBeUndefined();
    expect(otherShowName({ name: 'Torrentio\n4k', description: 'no episode here' }, dexter)).toBeUndefined();
    // Another show altogether (an addon's wrong answer it can't tell by name) isn't guessed at.
    expect(otherShowName({ filename: 'www.Site.com - Dexter.Resurrection.S01E01.mkv' }, dexter)).toBeUndefined();
  });

  it('keeps them until the catalog says the name is another show', () => {
    const right = { filename: 'Dexter.S01E01.1080p.BluRay.x265-RARBG.mp4' };
    expect(
      withoutOtherShows(
        [wrong, right],
        (s) => s,
        dexter,
        () => false,
      ),
    ).toEqual([wrong, right]);
  });

  it("leaves another show's files out, unless they're all there is", () => {
    const right = { filename: 'Dexter.S01E01.1080p.BluRay.x265-RARBG.mp4' };
    const unnamed = { name: 'Torrentio 1080p', description: '💾 4.2 GB' };
    expect(
      withoutOtherShows(
        [wrong, right, unnamed],
        (s) => s,
        dexter,
        () => true,
      ),
    ).toEqual([right, unnamed]);
    expect(
      withoutOtherShows(
        [wrong],
        (s) => s,
        dexter,
        () => true,
      ),
    ).toEqual([wrong]);
  });
});

describe('the catalog saying a name is another show', () => {
  const dexterId = { id: 'tt0773262', name: 'Dexter', year: '2006–2013' };
  it('is another show: another series of that very name', () => {
    expect(
      namesAnotherShow(
        [
          {
            id: 'tt0773262',
            name: 'Dexter',
            type: 'series',
            year: '2006–2013',
          },
          {
            id: 'tt33043892',
            name: 'Dexter: Resurrection',
            type: 'series',
            year: '2025–',
          },
        ],
        'Dexter Resurrection',
        dexterId,
      ),
    ).toBe(true);
    expect(
      namesAnotherShow(
        [
          {
            id: 'tt0773262',
            name: 'Dexter',
            type: 'series',
            year: '2006–2013',
          },
        ],
        'Dexter',
        { id: 'tt33043892', name: 'Dexter: Resurrection', year: '2025–' },
      ),
    ).toBe(true);
  });
  it("isn't when the search finds only this show, or the name nowhere", () => {
    const house = { id: 'tt0412142', name: 'House', year: '2004–2012' };
    expect(namesAnotherShow([{ id: 'tt0412142', name: 'House', type: 'series', year: '2004–2012' }], 'House M D', house)).toBe(false);
    // Another addon's id for this very show (same years).
    expect(namesAnotherShow([{ id: 'tmdb:1408', name: 'House M.D.', type: 'series', year: '2004' }], 'House M D', house)).toBe(false);
    // A film of that name isn't a show.
    expect(
      namesAnotherShow(
        [
          {
            id: 'tt1',
            name: 'Dexter Resurrection',
            type: 'movie',
            year: '2025',
          },
        ],
        'Dexter Resurrection',
        dexterId,
      ),
    ).toBe(false);
  });
});
