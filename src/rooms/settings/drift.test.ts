import { describe, expect, it } from 'vitest';
import { GLOW_RADIUS, PLAN_STEP, glowTransform, planDrift, startDrift, stepDrift } from './drift';

/** A repeatable "random" sequence. */
function seeded(seed = 7): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

describe('the Settings drift', () => {
  it('starts in the middle of the window, standing still', () => {
    const s = startDrift(1600, 1000, 0, seeded());
    expect([s.x, s.y, s.sx, s.sy, s.svx, s.svy]).toEqual([800, 500, 800, 500, 0, 0]);
  });

  it('walks at no more than 0.1 px per ms', () => {
    const random = seeded();
    let s = startDrift(1600, 1000, 0, random);
    for (let t = 16; t < 2000; t += 16) {
      const next = stepDrift(s, 16, t, 1600, 1000, random);
      expect(Math.hypot(next.vx, next.vy)).toBeLessThanOrEqual(0.1 + 1e-9);
      expect(Math.hypot(next.vx, next.vy)).toBeGreaterThanOrEqual(0.05 - 1e-9);
      s = next;
    }
  });

  it('stays 20px inside the window however long it runs', () => {
    const random = seeded(3);
    let s = startDrift(400, 300, 0, random);
    for (let t = 16; t < 120_000; t += 16) {
      s = stepDrift(s, 16, t, 400, 300, random);
      expect(s.x).toBeGreaterThanOrEqual(20);
      expect(s.x).toBeLessThanOrEqual(380);
      expect(s.y).toBeGreaterThanOrEqual(20);
      expect(s.y).toBeLessThanOrEqual(280);
    }
  });

  it('turns within 3 s even in open space', () => {
    const random = seeded(11);
    let s = startDrift(100_000, 100_000, 0, random);
    const first = s.turned;
    for (let t = 16; t <= 3016; t += 16) s = stepDrift(s, 16, t, 100_000, 100_000, random);
    expect(s.turned).toBeGreaterThan(first);
  });

  it('has the glows follow the walk on a spring, settling where it stops', () => {
    let s = { ...startDrift(1600, 1000, 0, seeded()), vx: 0, vy: 0, x: 1000, y: 700 };
    // A walk that doesn't move (it never turns: the clock stands still).
    for (let i = 0; i < 400; i++) s = stepDrift({ ...s, vx: 0, vy: 0, turned: 0 }, 16, 1, 1600, 1000, () => 0.99);
    expect(s.sx).toBeCloseTo(1000, 0);
    expect(s.sy).toBeCloseTo(700, 0);
  });

  it('plans the same walk as stepping it every frame, a point every 100 ms', () => {
    const start = startDrift(1600, 1000, 0, seeded(5));
    const plan = planDrift(start, 0, 1600, 1000, 2000, PLAN_STEP, seeded(9));
    let s = start;
    const random = seeded(9);
    const stepped = [{ x: s.sx, y: s.sy }];
    for (let t = 16; t <= 2000; t += 16) {
      s = stepDrift(s, 16, t, 1600, 1000, random);
      if (t % 100 < 16 && t >= 100) stepped.push({ x: s.sx, y: s.sy });
    }
    expect(plan.points.length).toBe(21);
    expect(plan.points.slice(0, stepped.length)).toEqual(stepped);
    expect(plan.end).toEqual(s);
  });

  it('never moves a glow further than 12 px between two planned points', () => {
    const plan = planDrift(startDrift(2560, 1440, 0, seeded(2)), 0, 2560, 1440, 60_000, PLAN_STEP, seeded(4));
    for (let i = 1; i < plan.points.length; i++) {
      const a = plan.points[i - 1]!;
      const b = plan.points[i]!;
      expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(12);
    }
  });

  it('sizes a glow as the old full-window gradient: out at half the way to the farthest corner', () => {
    // In the middle of a 1600 × 1000 window the farthest corner is hypot(800, 500) away.
    const scale = Math.hypot(800, 500) / 2 / GLOW_RADIUS;
    expect(glowTransform(800, 500, 1600, 1000)).toBe(`translate(800.0px, 500.0px) scale(${scale.toFixed(4)})`);
    // In a corner, the opposite corner.
    expect(glowTransform(0, 0, 1600, 1000)).toBe(`translate(0.0px, 0.0px) scale(${(Math.hypot(1600, 1000) / 2 / GLOW_RADIUS).toFixed(4)})`);
  });
});
