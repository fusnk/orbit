import { describe, expect, it, vi } from 'vitest';

vi.mock('../lib/ipc', () => ({ settings: { get: vi.fn(), set: vi.fn() } }));

const { formatDecimal, formatList, joinList, setLanguage, t, tn } = await import('./index');

describe('numbers in strings', () => {
  it('group counts the way the language does', async () => {
    await setLanguage('en').catch(() => {});
    expect(tn('browse.discover.titles', 12000)).toBe('12,000 titles');
  });

  it('leave ids, years, seasons and episode numbers ungrouped', async () => {
    await setLanguage('en').catch(() => {});
    expect(t('collections.source.tmdb-id', { kind: 'Collection', id: 86311 })).toBe('Collection 86311');
    expect(t('titles.common.episode-code', { season: 1, episode: 1100 })).toBe('S1 · E1100');
    expect(t('insights.review.title', { year: 2026 })).toBe('Your 2026 in Orbit');
    expect(t('browse.titles.episode', { number: 1050 })).toBe('Episode 1050');
  });
});

describe('one-decimal numbers (ratings)', () => {
  // The German catalog is compiled on first import; alongside the rest of the suite that alone can pass the time limit.
  it('follow Orbit’s language, not the system’s', { timeout: 60_000 }, async () => {
    await setLanguage('de').catch(() => {});
    expect(formatDecimal(7)).toBe('7,0');
    await setLanguage('en').catch(() => {});
    expect(formatDecimal(7.06)).toBe('7.1');
  });

  it('are how poster scores read', async () => {
    const { posterScores } = await import('../lib/poster-ratings');
    await setLanguage('de').catch(() => {});
    expect(posterScores({ imdb: '8.12', tmdb: 7, letterboxd: 3.87 }).map((s) => s.value)).toEqual(['8,1', '7,0', '3,9']);
    await setLanguage('en').catch(() => {});
  });
});

describe('lists of names', () => {
  // Untranslated Latin names in an Arabic list ran into its "و": "Comedy، Drama، وRomance" read scrambled.
  it('isolate each name in a right-to-left language', { timeout: 60_000 }, async () => {
    await setLanguage('ar').catch(() => {});
    expect(formatList(['Comedy', 'Romance'])).toMatch(/^\u2068Comedy\u2069.*\u2068Romance\u2069$/u);
    await setLanguage('en').catch(() => {});
    expect(formatList(['Comedy', 'Romance'])).toBe('Comedy, Romance');
  });
});

describe('lists of links', () => {
  // The Crimson title page joined its genre links with a hard-coded ", ": a Latin comma between Arabic words.
  it('take the language\'s own separators around the elements given', { timeout: 60_000 }, async () => {
    const a = { name: 'a' };
    const b = { name: 'b' };
    const c = { name: 'c' };
    await setLanguage('en').catch(() => {});
    expect(joinList([a, b, c])).toEqual([a, ', ', b, ', ', c]);
    expect(joinList([a])).toEqual([a]);
    expect(joinList([])).toEqual([]);
    await setLanguage('ar').catch(() => {});
    const parts = joinList([a, b]);
    expect(parts[0]).toBe(a);
    expect(parts.at(-1)).toBe(b);
    expect(parts.slice(1, -1).join('')).toContain('و');
    expect(parts.join('')).not.toContain(',');
    // Onto an English name the "and" keeps a space after it, so it isn't read as part of the name; onto Arabic it's joined.
    expect(joinList(['Drama', 'Thriller']).join('')).toMatch(/و Thriller$/);
    expect(joinList(['دراما', 'إثارة']).join('')).toMatch(/وإثارة$/);
    await setLanguage('en').catch(() => {});
  });
});
