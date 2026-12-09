import { describe, expect, it } from 'vitest';
import { hoursOf } from './review';

describe('hoursOf', () => {
  it('never rounds time watched down to nothing', () => {
    expect(hoursOf(2)).toBe(0.1);
    expect(hoursOf(0.5)).toBe(0.1);
    expect(hoursOf(0)).toBe(0);
  });
  it('one decimal under 10 hours, whole above', () => {
    expect(hoursOf(150)).toBe(2.5);
    expect(hoursOf(6)).toBe(0.1);
    expect(hoursOf(9)).toBe(0.2);
    expect(hoursOf(12 * 60 + 20)).toBe(12);
  });
});
