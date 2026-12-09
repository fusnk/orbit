import { beforeEach, describe, expect, it, vi } from 'vitest';

// Tests run without a DOM: an element is its tag, attributes and text.
vi.mock('../../lib/dom', () => ({ h: (tag: string, attrs: Record<string, unknown>, ...children: unknown[]) => ({ tag, attrs, text: children.join('') }) }));
const look = { taglines: true };
vi.mock('../../theme/appearance', () => ({ appearance: () => look }));

const { taglineLine } = await import('./tagline');

describe('title page tagline', () => {
  beforeEach(() => {
    look.taglines = true;
  });

  it("shows TMDB's tagline as its own line, on by default", () => {
    expect(taglineLine({ tagline: 'The universe is so much bigger than you realize.' })).toEqual({ tag: 'p', attrs: { class: 'detail-tagline' }, text: 'The universe is so much bigger than you realize.' });
  });

  it('leaves no empty line when TMDB has none, or before TMDB answers', () => {
    expect(taglineLine({ tagline: null })).toBe('');
    expect(taglineLine({ tagline: '   ' })).toBe('');
    expect(taglineLine(null)).toBe('');
  });

  it('hides it when the setting is off', () => {
    look.taglines = false;
    expect(taglineLine({ tagline: 'Be afraid.' })).toBe('');
  });
});
