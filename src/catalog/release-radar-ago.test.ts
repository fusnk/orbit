import { describe, expect, it } from 'vitest';
import { agoIn } from './release-radar';

describe('how long ago a past release on the featured card was', () => {
  it('a finale from years ago says years, not thousands of days', () => {
    expect(agoIn(4452)).toEqual({ value: 12, unit: 'year' });
    expect(new Intl.RelativeTimeFormat('en', { numeric: 'auto' }).format(-agoIn(4452).value, agoIn(4452).unit)).toBe('12 years ago');
  });

  it('steps up from days to weeks to months', () => {
    expect(agoIn(1)).toEqual({ value: 1, unit: 'day' });
    expect(agoIn(13)).toEqual({ value: 13, unit: 'day' });
    expect(agoIn(21)).toEqual({ value: 3, unit: 'week' });
    expect(agoIn(120)).toEqual({ value: 4, unit: 'month' });
  });
});
