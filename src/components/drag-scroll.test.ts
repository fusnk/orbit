import { describe, expect, it } from 'vitest';
import { flickDistance, glideDuration, releaseVelocity, restingPlace } from './drag-scroll';

describe('dragging a row', () => {
  it('reads a flick from the last moves only', () => {
    const samples = [
      { x: 0, t: 0 },
      { x: 10, t: 200 },
      { x: 110, t: 250 },
      { x: 310, t: 300 },
    ];
    // The slow start long before the release doesn't count.
    expect(releaseVelocity(samples, 300)).toBeCloseTo(4, 5);
  });

  it('carries on nothing when the pointer stopped before letting go', () => {
    const samples = [
      { x: 0, t: 0 },
      { x: 300, t: 100 },
    ];
    expect(releaseVelocity(samples, 400)).toBe(0);
  });

  it('flicks the row against the pointer, further the faster', () => {
    expect(flickDistance(2)).toBeLessThan(0);
    expect(flickDistance(-2)).toBeGreaterThan(0);
    expect(Math.abs(flickDistance(3))).toBeGreaterThan(Math.abs(flickDistance(2)) * 2);
    expect(flickDistance(0)).toBe(-0);
  });

  it('comes to rest on the nearest card start, or an end of the row', () => {
    const stops = [0, 218, 436, 654, 872];
    expect(restingPlace(300, stops, [0, 1000])).toBe(218);
    expect(restingPlace(340, stops, [0, 1000])).toBe(436);
    // Past the last card start, the end is nearer.
    expect(restingPlace(5000, stops, [0, 1000])).toBe(1000);
    expect(restingPlace(-400, stops, [0, 1000])).toBe(0);
  });

  it('rests on card starts right to left too, where positions count down from 0', () => {
    const stops = [0, -218, -436];
    expect(restingPlace(-300, stops, [-900, 0])).toBe(-218);
    expect(restingPlace(-2000, stops, [-900, 0])).toBe(-900);
  });

  it('never rests outside the row, even on a card start past its end', () => {
    expect(restingPlace(995, [0, 980, 1200], [0, 1000])).toBe(1000);
  });

  it('settles a small correction quickly and a long flick in well under a second', () => {
    expect(glideDuration(4)).toBe(280);
    expect(glideDuration(-5000)).toBe(620);
  });
});
