import { describe, expect, it } from 'vitest';
import type { Episode, Season } from '../../catalog/titles';
import { finales } from './finales';

const season = (number: number, count: number, upcoming = 0): Season => ({
  number,
  episodes: Array.from({ length: count + upcoming }, (_, i): Episode => ({ id: `tt1:${number}:${i + 1}`, number: i + 1, title: `E${i + 1}`, ...(i >= count ? { airs: 'Airs soon' } : {}) })),
});

describe('finales', () => {
  it('marks the last episode of each season a later season follows', () => {
    expect([...finales({ seasons: [season(1, 8), season(2, 10), season(3, 4)], year: '2019–present' })]).toEqual([
      ['1:8', 'season'],
      ['2:10', 'season'],
    ]);
  });

  it("leaves the newest season alone while the show runs, or while episodes are still to come", () => {
    expect(finales({ seasons: [season(1, 6, 2)], year: '2024–present' }).size).toBe(0);
    expect(finales({ seasons: [season(1, 6), season(2, 3, 5)], status: 'Ended' }).get('2:3')).toBeUndefined();
  });

  it("calls an ended show's last episode the series finale, by status or a closed year range", () => {
    expect(finales({ seasons: [season(1, 8), season(2, 6)], status: 'Ended' }).get('2:6')).toBe('series');
    expect(finales({ seasons: [season(1, 8), season(2, 6)], year: '2008–2013' }).get('2:6')).toBe('series');
    // A one-season show that ended: its finale is the season's.
    expect(finales({ seasons: [season(1, 8)], status: 'Canceled' }).get('1:8')).toBe('season');
  });

  it('ignores specials and empty seasons', () => {
    expect(finales({ seasons: [season(0, 3), season(1, 5), season(2, 0)], year: '2010–2012' })).toEqual(new Map([['1:5', 'season']]));
  });

  describe('midseason finales', () => {
    const DAY = 86_400_000;
    /** Episodes aired on these days after 2024-01-01 (negative: still to come). */
    const dated = (days: number[]): Season => ({
      number: 1,
      episodes: days.map((d, i): Episode => ({ id: `tt1:1:${i + 1}`, number: i + 1, title: `E${i + 1}`, released: new Date(Date.UTC(2024, 0, 1) + Math.abs(d) * DAY).toISOString().slice(0, 10), ...(d < 0 ? { airs: 'Soon' } : {}) })),
    });

    it('tags the episode before a long break in the season', () => {
      expect(finales({ seasons: [dated([0, 7, 14, 21, 90, 97])], year: '2024–' }).get('1:4')).toBe('midseason');
      // The second half not out yet: the break is known from its date.
      expect(finales({ seasons: [dated([0, 7, 14, -100])], year: '2024–' }).get('1:3')).toBe('midseason');
    });

    it("doesn't for a holiday gap, an early pilot or a season out all at once", () => {
      expect(finales({ seasons: [dated([0, 7, 14, 35, 42])], year: '2024–' }).size).toBe(0);
      expect(finales({ seasons: [dated([0, 80, 87, 94])], year: '2024–' }).size).toBe(0);
      expect(finales({ seasons: [dated([0, 0, 0, 0])], year: '2024–' }).size).toBe(0);
    });
  });
});
