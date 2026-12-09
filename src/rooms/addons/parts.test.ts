import { describe, expect, it, vi } from 'vitest';

vi.mock('../../i18n', () => ({ locale: () => 'en', t: (key: string) => key }));
const { addonHue, addonInitial } = await import('./parts');

describe('an addon without a logo', () => {
  // Its first character: a name starting with an emoji ("🍿 Popcorn") gave half of one, a broken glyph.
  it('shows the first letter or digit of its name', () => {
    expect(addonInitial('🍿 Popcorn')).toBe('P');
    expect(addonInitial('torrentio')).toBe('T');
    expect(addonInitial('4K Streams')).toBe('4');
    expect(addonInitial('★★★')).toBe('★');
  });

  // A plate in the addon's own colour (the same name, the same colour), not every addon the same grey.
  it('is tinted from its name, the same each time', () => {
    expect(addonHue('Torrentio')).toBe(addonHue('Torrentio'));
    expect(addonHue('Torrentio')).not.toBe(addonHue('Cinemeta'));
    expect(addonHue('Torrentio')).toBeGreaterThanOrEqual(0);
    expect(addonHue('Torrentio')).toBeLessThan(360);
  });
});
