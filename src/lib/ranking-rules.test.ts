import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES, RULE_POINTS, parseSourceRules, rankSources, rankingSignals, isUnplayable, unplayableLast, scoreOf, wordsOf, type RankingPrefs, type Resolution, type SourceRules, type SourceTraits } from './ranking-fallback';

const base: RankingPrefs = { preferredQuality: '2160p', language: 'en' };
const withRules = (rules: Partial<SourceRules>, extra: Partial<RankingPrefs> = {}): RankingPrefs => ({ ...base, ...extra, rules: { ...DEFAULT_RULES, ...rules } });
const ids = (traits: SourceTraits, p: RankingPrefs = base) => rankingSignals(traits, p).map((s) => s.id);
const score = (traits: SourceTraits, p: RankingPrefs = base) => scoreOf(rankingSignals(traits, p));
const order = (sources: { id: string; traits: SourceTraits }[], p: RankingPrefs) => rankSources(sources, p).map((s) => s.id);
const RESOLUTIONS: Resolution[] = ['2160p', '1080p', '720p', '480p'];

describe('preferred quality', () => {
  it.each(RESOLUTIONS)('ranks %s first among otherwise equal sources', (preferred) => {
    const sources = RESOLUTIONS.map((resolution) => ({ id: resolution, traits: { resolution } }));
    expect(order(sources, { ...base, preferredQuality: preferred })[0]).toBe(preferred);
  });

  it('keeps the step-by-step order the settings page describes', () => {
    const sources = RESOLUTIONS.map((resolution) => ({ id: resolution, traits: { resolution } }));
    expect(order(sources, { ...base, preferredQuality: '2160p' })).toEqual(['2160p', '1080p', '720p', '480p']);
    expect(order(sources, { ...base, preferredQuality: '1080p' })).toEqual(['1080p', '720p', '2160p', '480p']);
    expect(order(sources, { ...base, preferredQuality: '720p' })).toEqual(['720p', '480p', '1080p', '2160p']);
    expect(order(sources, { ...base, preferredQuality: '480p' })).toEqual(['480p', '720p', '1080p', '2160p']);
  });

  it('an unknown resolution earns nothing either way', () => {
    expect(ids({}, { ...base, preferredQuality: '480p' })).toEqual([]);
    expect(ids({ audio: 'Atmos' }, withRules({ maxQuality: '720p' }))).toEqual(['atmos']);
  });
});

describe('size edges', () => {
  it('draws "large" and "low bitrate" at exactly 15 GB and 1.5 GB, a third of that for episodes', () => {
    expect(ids({ sizeGB: 15 })).toEqual([]);
    expect(ids({ sizeGB: 15.01 })).toEqual(['large']);
    expect(ids({ sizeGB: 1.5 })).toEqual([]);
    expect(ids({ sizeGB: 1.49 })).toEqual(['low-bitrate']);
    const episode = { ...base, episode: true };
    expect(ids({ sizeGB: 5 }, episode)).toEqual([]);
    expect(ids({ sizeGB: 5.01 }, episode)).toEqual(['large']);
    expect(ids({ sizeGB: 0.5 }, episode)).toEqual([]);
    expect(ids({ sizeGB: 0.49 }, episode)).toEqual(['low-bitrate']);
  });

  it('a file exactly at a limit keeps inside it', () => {
    expect(ids({ sizeGB: 8 }, withRules({ maxSizeGB: 8 }))).toEqual([]);
    expect(ids({ sizeGB: 2 }, withRules({ minSizeGB: 2 }))).toEqual([]);
    expect(ids({ sizeGB: 8.001 }, withRules({ maxSizeGB: 8 }))).toContain('over-size');
    expect(ids({ sizeGB: 1.999 }, withRules({ minSizeGB: 2 }))).toContain('under-size');
  });

  it('says an episode limit rounded to one decimal', () => {
    const over = rankingSignals({ sizeGB: 3 }, withRules({ maxSizeGB: 8 }, { episode: true })).find((s) => s.id === 'over-size');
    expect(over).toMatchObject({ vars: { size: 2.7 }, limit: true, points: RULE_POINTS.limit });
    const under = rankingSignals({ sizeGB: 0.1 }, withRules({ minSizeGB: 0.5 }, { episode: true })).find((s) => s.id === 'under-size');
    expect(under).toMatchObject({ vars: { size: 0.2 }, limit: true });
  });

  it('a size of zero is a size (tiny), not an unknown', () => {
    expect(ids({ sizeGB: 0 }, withRules({ minSizeGB: 1 }))).toEqual(['low-bitrate', 'under-size']);
  });
});

describe('rules applied straight, without parseSourceRules', () => {
  it('avoiding HDR outweighs preferring it, even when both reach ranking', () => {
    expect(ids({ hdr: 'HDR10' }, withRules({ avoid: ['hdr'], prefer: ['hdr'] }))).toEqual(['avoided']);
    expect(ids({ hdr: 'Dolby Vision' }, withRules({ avoid: ['dv'], prefer: ['hdr'] }))).toEqual(['avoided']);
  });

  it('a rule only acts on the trait it names', () => {
    // Nothing avoided: CAM, 3D and remux copies aren't marked at all.
    const none = withRules({ avoid: [] });
    expect(ids({ cam: true, threeD: true, remux: true, codec: 'HEVC' }, none)).toEqual([]);
    // Avoiding HEVC leaves AV1 and H.264 alone, and the other way round.
    expect(ids({ codec: 'AV1' }, withRules({ avoid: ['hevc'] }))).toEqual([]);
    expect(ids({ codec: 'H.264' }, withRules({ avoid: ['hevc', 'av1'] }))).toEqual([]);
    // "Prefer audio" counts Atmos or lossless, not 5.1.
    expect(ids({ audio: '5.1' }, withRules({ prefer: ['audio'] }))).toEqual(['surround']);
    expect(ids({ audio: 'Stereo', lossless: true }, withRules({ prefer: ['audio'] }))).toEqual(['stereo', 'prefer-audio']);
  });

  it('an uncached source is never scored for it (autoplay skips it elsewhere)', () => {
    expect(ids({ uncached: true }, withRules({ prefer: ['cached'] }))).toEqual([]);
    expect(ids({ cached: true }, withRules({ prefer: [] }))).toEqual([]);
  });

  it('language matches the exact code only', () => {
    expect(ids({ languages: ['en'] })).toEqual(['language']);
    expect(ids({ languages: ['EN', 'eng', 'en-US'] })).toEqual([]);
    expect(rankingSignals({ languages: ['fr', 'es'] }, { ...base, language: 'es' })[0]).toEqual({ id: 'language', points: 8, vars: { language: 'ES' } });
  });
});

describe('keyword rules', () => {
  it('matches multi-word keywords as written, and never inside a word', () => {
    const p = withRules({ preferWords: ['web dl', 'x265'], avoidWords: ['ts'] });
    expect(ids({ words: wordsOf('Movie.2024.WEB-DL.x265') }, p)).toEqual(['keyword', 'keyword']);
    expect(ids({ words: wordsOf('Movie.2024.WEBDL.hevc.tsukuyomi') }, p)).toEqual([]);
    expect(ids({ words: wordsOf('Movie [TS] 720p') }, p)).toEqual(['avoided-keyword']);
  });

  it('a word in both lists earns its bonus and its penalty', () => {
    const signals = rankingSignals({ words: 'remux' }, withRules({ preferWords: ['remux'], avoidWords: ['remux'] }));
    expect(signals.map((s) => s.id)).toEqual(['keyword', 'avoided-keyword']);
    expect(scoreOf(signals)).toBe(RULE_POINTS.keyword + RULE_POINTS.avoidKeyword);
  });

  it('keywords saved with odd spacing and punctuation still match', () => {
    const rules = parseSourceRules({ preferWords: ['  WEB-DL ', 'Dolby.Vision', '', '!!!'] });
    expect(rules.preferWords).toEqual(['web dl', 'dolby vision']);
    expect(ids({ words: wordsOf('Film.2160p.WEB-DL.Dolby.Vision') }, withRules(rules))).toEqual(['keyword', 'keyword']);
  });
});

describe('score and order', () => {
  it('the score is always the sum of the signals shown', () => {
    const traits: SourceTraits[] = [
      { resolution: '2160p', hdr: 'HDR10+', audio: '7.1', languages: ['en'], sizeGB: 40, cached: true, words: 'remux' },
      { resolution: '480p', cam: true, sizeGB: 0.3, threeD: true },
      {},
    ];
    const p = withRules({ avoid: ['cam', '3d'], prefer: ['cached', 'hdr'], maxSizeGB: 30, preferWords: ['remux'] });
    for (const t of traits) {
      const ranked = rankSources([{ traits: t }], p)[0]!;
      expect(ranked.score).toBe(ranked.signals.reduce((sum, s) => sum + s.points, 0));
      expect(ranked.score).toBe(score(t, p));
    }
  });

  it('a CAM copy loses to any honest copy by default, even at a higher resolution', () => {
    expect(order([{ id: 'cam', traits: { resolution: '2160p', cam: true, audio: 'Atmos' } }, { id: 'sd', traits: { resolution: '480p', audio: 'Stereo' } }], base)).toEqual(['sd', 'cam']);
  });

  it('several limits broken rank no lower than one: they share the last group by score', () => {
    const p = withRules({ maxQuality: '1080p', maxSizeGB: 4 });
    const ranked = order(
      [
        { id: 'both', traits: { resolution: '2160p', sizeGB: 40, hdr: 'Dolby Vision' } },
        { id: 'one', traits: { resolution: '2160p', sizeGB: 3 } },
        { id: 'fine', traits: { resolution: '480p', sizeGB: 1 } },
      ],
      p,
    );
    expect(ranked[0]).toBe('fine');
    expect(ranked.slice(1).sort()).toEqual(['both', 'one']);
  });
});

describe('what the device can play (Android TV)', () => {
  const tv: RankingPrefs = { ...base, device: { codecs: ['H.264'], hdr: ['HDR10'], maxResolution: '2160p' } };

  it('a file the box can’t decode goes after every one it can, however many bonuses it has', () => {
    // An HEVC file can't play at all on a box without an HEVC decoder: no pile of rule bonuses may put it first.
    const p: RankingPrefs = { ...tv, rules: { ...DEFAULT_RULES, prefer: ['cached', 'hdr', 'audio', 'multi-audio'], preferWords: ['remux'] } };
    const loaded: SourceTraits = { resolution: '2160p', codec: 'HEVC', hdr: 'HDR10', audio: 'Atmos', lossless: true, multiAudio: true, cached: true, languages: ['en'], words: 'remux' };
    const plain: SourceTraits = { resolution: '480p', codec: 'H.264', audio: 'Stereo' };
    expect(score(loaded, p)).toBeGreaterThan(score(plain, p));
    expect(order([{ id: 'hevc', traits: loaded }, { id: 'h264', traits: plain }], p)).toEqual(['h264', 'hevc']);
  });

  it('an unknown codec is given the benefit of the doubt', () => {
    expect(ids({ resolution: '1080p' }, tv)).toEqual(['resolution']);
    expect(order([{ id: 'unknown', traits: { resolution: '1080p' } }, { id: 'h264', traits: { resolution: '720p', codec: 'H.264' } }], tv)).toEqual(['unknown', 'h264']);
  });

  it('HDR the screen can’t show costs points but still plays, so it isn’t sent to the back', () => {
    const order2 = order([{ id: 'dv', traits: { resolution: '2160p', hdr: 'Dolby Vision', codec: 'H.264' } }, { id: 'sd', traits: { resolution: '480p', codec: 'H.264' } }], tv);
    expect(order2).toEqual(['dv', 'sd']);
  });

  it('a Dolby Vision file whose base layer the screen can’t show either is unsupported, with no HDR bonus', () => {
    const sdr: RankingPrefs = { ...base, device: { codecs: ['H.264'], hdr: [], maxResolution: '1080p' } };
    expect(ids({ hdr: 'Dolby Vision', hdrBase: 'HDR10' }, sdr)).toEqual(['unsupported']);
    // An HDR10+ base layer plays as HDR10 where that's all the screen has.
    expect(rankingSignals({ hdr: 'Dolby Vision', hdrBase: 'HDR10+' }, tv)).toEqual([{ id: 'hdr', points: 10, vars: { hdr: 'HDR10+' } }]);
  });

  it('avoiding Dolby Vision doesn’t avoid a file that will play as HDR10 here', () => {
    const p: RankingPrefs = { ...tv, rules: { ...DEFAULT_RULES, avoid: ['dv'] } };
    expect(ids({ hdr: 'Dolby Vision', hdrBase: 'HDR10' }, p)).toEqual(['hdr']);
    expect(ids({ hdr: 'Dolby Vision', hdrBase: 'HDR10' }, withRules({ avoid: ['dv'] }))).toEqual(['avoided']);
  });
});

describe('unplayableLast: later passes keep undecodable files last', () => {
  it('moves them after every playable one, keeping both groups in order', () => {
    const tv: RankingPrefs = { preferredQuality: '2160p', language: 'en', device: { codecs: ['H.264'], hdr: [], maxResolution: '2160p' } };
    const ranked = rankSources(
      [
        { name: 'a', traits: { codec: 'H.264', resolution: '1080p' } as SourceTraits },
        { name: 'b', traits: { codec: 'HEVC', resolution: '2160p' } as SourceTraits },
        { name: 'c', traits: { codec: 'H.264', resolution: '720p' } as SourceTraits },
      ],
      tv,
    );
    // A later pass (host health, failed lately) moved the playable ones behind the HEVC file.
    const by = (name: string) => ranked.find((s) => s.name === name)!;
    const reordered = [by('b'), by('c'), by('a')];
    expect(unplayableLast(reordered).map((s) => s.name)).toEqual(['c', 'a', 'b']);
    expect(isUnplayable(by('b').signals)).toBe(true);
    expect(isUnplayable(by('a').signals)).toBe(false);
  });
});
