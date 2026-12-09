import { afterEach, describe, expect, it, vi } from 'vitest';

const sets: [string, unknown][] = [];
vi.mock('../../lib/ipc', () => ({ settings: { set: vi.fn(async (key: string, value: unknown) => void sets.push([key, value])), get: vi.fn(async () => null) } }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
vi.stubGlobal('window', Object.assign(globalThis, { addEventListener: () => {}, removeEventListener: () => {} }));

const { createAdjustments } = await import('./adjustments');
const { NEUTRAL, PICTURE_KEY } = await import('./picture');

afterEach(() => vi.useRealTimers());

describe('a picture change made just before Orbit quits', () => {
  it('is saved at once by flush, and only once', () => {
    vi.useFakeTimers();
    const adjust = createAdjustments(() => {});
    adjust.setPicture({ ...NEUTRAL, brightness: 10 });
    expect(sets).toEqual([]);
    adjust.flush();
    expect(sets).toEqual([[PICTURE_KEY, { ...NEUTRAL, brightness: 10 }]]);
    vi.advanceTimersByTime(1000);
    expect(sets).toHaveLength(1);
    // Nothing waiting: nothing saved.
    adjust.flush();
    expect(sets).toHaveLength(1);
  });
});
