import { afterEach, describe, expect, it, vi } from 'vitest';
import { dayNumber } from './explore';

describe('dayNumber', () => {
  afterEach(() => vi.unstubAllEnvs());
  it('turns over at local midnight, not UTC midnight', () => {
    // 8 PM in New York on 7 December is already 8 December in UTC: still the 7th's pick.
    const evening = new Date(2026, 11, 7, 20, 0).getTime();
    const morning = new Date(2026, 11, 7, 8, 0).getTime();
    const next = new Date(2026, 11, 8, 0, 30).getTime();
    expect(dayNumber(evening)).toBe(dayNumber(morning));
    expect(dayNumber(next)).toBe(dayNumber(morning) + 1);
  });
});
