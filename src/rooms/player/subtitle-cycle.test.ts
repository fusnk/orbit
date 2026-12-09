import { describe, expect, it } from 'vitest';
import { parseRelease } from './subtitle-match';
import { autoSubtitle, betterTimedOffer, checkLabel, groupSubtitles, nextOffer, rankOffers, readChecks, titleOffers, type SubtitleCheck, type TrackInfo } from './tracks';

const track = (over: Partial<TrackInfo>): TrackInfo => ({
  id: 1,
  kind: 'sub',
  title: null,
  lang: null,
  codec: null,
  channels: null,
  selected: false,
  secondary: false,
  external: true,
  default: false,
  forced: false,
  ...over,
});

const video = parseRelease('Show.S01E02.1080p.WEB-DL.x264-GRP.mkv');
const offers = titleOffers([
  { url: 'https://a/1', lang: 'eng', addon: 'OS', release: { name: 'Show.S01E02.720p.HDTV.x264-OTHER.srt' } },
  { url: 'https://a/2', lang: 'eng', addon: 'OS', release: { name: 'Show.S01E02.1080p.WEB-DL.x264-GRP.srt' } },
  { url: 'https://a/3', lang: 'spa', addon: 'OS' },
  { url: 'https://b/1', lang: 'en', addon: 'Subs', release: { name: 'Show.S01E02.WEBRip.srt' } },
]);

describe('rankOffers', () => {
  it('puts the best match for the release first, the same pick as autoSubtitle', () => {
    const ranked = rankOffers(offers, 'en', video).map((o) => o.url);
    expect(ranked).toEqual(['https://a/2', 'https://b/1', 'https://a/1']);
    expect(autoSubtitle([], offers, 'en', 'en', video)?.url).toBe(ranked[0]);
  });

  it('keeps the addons’ order with nothing known about the release', () => {
    expect(rankOffers(offers, 'en').map((o) => o.url)).toEqual(['https://a/1', 'https://a/2', 'https://b/1']);
  });
});

describe('the preferred subtitle addon', () => {
  const preferring = offers.map((o) => (o.addon === 'Subs' ? { ...o, preferred: true } : o));

  it('comes first in the language, ahead of a closer release match from another addon', () => {
    expect(rankOffers(preferring, 'en', video).map((o) => o.url)).toEqual(['https://b/1', 'https://a/2', 'https://a/1']);
    expect(autoSubtitle([], preferring, 'en', 'en', video)?.url).toBe('https://b/1');
  });

  it('leaves the other addons to fill in a language it has nothing in', () => {
    expect(autoSubtitle([], preferring, 'es', 'en', video)?.url).toBe('https://a/3');
  });

  it('still gives way to tested timing: its subtitle timed for another version goes last', () => {
    const checks = new Map<string, SubtitleCheck>([['https://b/1', { verdict: 'mismatch', shift: 0 }]]);
    expect(rankOffers(preferring, 'en', video, checks).map((o) => o.url)).toEqual(['https://a/2', 'https://a/1', 'https://b/1']);
  });
});

describe('nextOffer', () => {
  const ranked = rankOffers(offers, 'en', video);

  it('goes from the showing offer to the next best, then cycles', () => {
    const showing = (offer: (typeof ranked)[number]) => [track({ id: 5, title: offer.title, selected: true, lang: 'en' })];
    expect(nextOffer(showing(ranked[0]!), offers, 'en', video)).toMatchObject({ offer: ranked[1], position: 2, total: 3, lang: 'en' });
    expect(nextOffer(showing(ranked[1]!), offers, 'en', video)).toMatchObject({ offer: ranked[2], position: 3 });
    expect(nextOffer(showing(ranked[2]!), offers, 'en', video)).toMatchObject({ offer: ranked[0], position: 1 });
  });

  it('selects an offer added before instead of adding it again', () => {
    const tracks = [track({ id: 5, title: ranked[0]!.title, selected: true }), track({ id: 6, title: ranked[1]!.title })];
    expect(nextOffer(tracks, offers, 'en', video)?.track?.id).toBe(6);
  });

  it('follows an offer just asked for that mpv hasn’t listed yet', () => {
    expect(nextOffer([], offers, 'en', video, ranked[1]!.title)?.offer).toBe(ranked[2]);
  });

  it('starts with the best when the file’s own subtitle (or none) is on', () => {
    expect(nextOffer([track({ external: false, lang: 'eng', selected: true })], offers, 'fr', video)?.offer).toBe(ranked[0]);
    expect(nextOffer([], offers, 'en', video)?.offer).toBe(ranked[0]);
  });

  it('has nothing to switch to with one offer showing, or none in the language', () => {
    const spanish = offers.find((o) => o.lang === 'spa')!;
    expect(nextOffer([track({ title: spanish.title, selected: true })], offers, 'en', video)).toBeUndefined();
    expect(nextOffer([], offers, 'de', video)).toBeUndefined();
    expect(nextOffer([], offers, '', video)).toBeUndefined();
  });
});

describe('tested timing', () => {
  const checks = new Map<string, SubtitleCheck>([
    ['https://a/2', { verdict: 'mismatch', shift: 0 }],
    ['https://a/1', { verdict: 'fits', shift: -2.3 }],
    ['https://b/1', { verdict: 'unknown', shift: 0 }],
  ]);

  it('outranks the release name: timed for this video first, timed for another last', () => {
    expect(rankOffers(offers, 'en', video, checks).map((o) => o.url)).toEqual(['https://a/1', 'https://b/1', 'https://a/2']);
    // "Try another subtitle" follows the same order.
    expect(nextOffer([], offers, 'en', video, undefined, checks)?.offer.url).toBe('https://a/1');
  });

  it('swaps an automatic pick timed for another version for one timed for this video', () => {
    const best = rankOffers(offers, 'en', video)[0]!;
    expect(best.url).toBe('https://a/2');
    const showing = [track({ id: 4, title: best.title, selected: true })];
    expect(betterTimedOffer(showing, offers, checks, video)?.offer.url).toBe('https://a/1');
    // Already added: selected again rather than added twice.
    const both = [...showing, track({ id: 5, title: offers[0]!.title })];
    expect(betterTimedOffer(both, offers, checks, video)?.track?.id).toBe(5);
  });

  it('keeps what shows unless it was found timed for another version and another fits', () => {
    const showing = (url: string) => [track({ title: offers.find((o) => o.url === url)!.title, selected: true })];
    expect(betterTimedOffer(showing('https://a/1'), offers, checks, video)).toBeUndefined();
    expect(betterTimedOffer(showing('https://b/1'), offers, checks, video)).toBeUndefined();
    expect(betterTimedOffer(showing('https://a/2'), offers, new Map([['https://a/2', { verdict: 'mismatch', shift: 0 }]]), video)).toBeUndefined();
    // The file's own subtitle, or none: nothing to swap.
    expect(betterTimedOffer([track({ external: false, selected: true })], offers, checks, video)).toBeUndefined();
    expect(betterTimedOffer([], offers, checks, video)).toBeUndefined();
  });

  it('leaves a forced subtitle untagged rather than calling it another version', () => {
    // Its few scattered lines can't show a cut: Mickey 17's forced French one failed while the full ones fitted.
    const subs = titleOffers([
      { url: 'https://os/full', lang: 'fr', addon: 'OS', release: { name: 'Mickey.17.2025.1080p.WEB-DL.srt' } },
      { url: 'https://os/forced', lang: 'fr', addon: 'OS', release: { name: 'Mickey.17.2025.1080p.WEB-DL.FORCED.srt' } },
      { url: 'https://os/other', lang: 'fr', addon: 'OS', release: { name: 'Mickey.17.2025.Hindi.Dubbed.srt' } },
    ]);
    const found = [
      { url: 'https://os/full', verdict: 'in-sync' as const, shift: 0 },
      { url: 'https://os/forced', verdict: 'mismatch' as const, shift: 0 },
      { url: 'https://os/other', verdict: 'mismatch' as const, shift: 0 },
    ];
    const read = readChecks(found, subs);
    expect([...read.values()].map((c) => c.verdict)).toEqual(['in-sync', 'unknown', 'mismatch']);
    // A forced one that does line up keeps its tag.
    expect(readChecks([{ url: 'https://os/forced', verdict: 'fits', shift: 1 }], subs).get('https://os/forced')?.verdict).toBe('fits');
  });

  it('says what testing found in place of the release match', () => {
    expect(checkLabel({ verdict: 'in-sync', shift: 0 })).toBe('In sync with this video');
    expect(checkLabel({ verdict: 'fits', shift: -2.34 })).toBe('Fits this video · off by −2.3 s');
    expect(checkLabel({ verdict: 'mismatch', shift: 0 })).toBe('Timed for another version');
    expect(checkLabel({ verdict: 'unknown', shift: 0 })).toBeNull();
    expect(checkLabel(undefined)).toBeNull();
    const english = groupSubtitles([], offers, ['en'], new Set(), video, checks).find((g) => g.key === 'en')!;
    expect(english.options.map((o) => o.detail)).toContain('#1 · Fits this video · off by −2.3 s');
  });
});
