import { expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => undefined) }));
vi.mock('../../catalog/service', () => ({ usableAddons: vi.fn() }));

const { percent } = await import('./progress-text');
type Item = Parameters<typeof percent>[0];
const at = (doneBytes: number, totalBytes: number) => ({ state: 'running', doneBytes, totalBytes }) as Item;

// A 4 GB film at 99.6% said "Downloading 100%" (and its episode badge "100%") for the last few megabytes.
it('rounds a share down to whole percents, so it says 100% only when all of it is in', () => {
  expect(percent(at(996, 1000))).toBe('99%');
  expect(percent(at(999_999, 1_000_000), true)).toBe('99%');
  expect(percent(at(29, 100))).toBe('29%');
  expect(percent(at(0, 1000))).toBe('0%');
  expect(percent(at(1000, 1000))).toBe('100%');
});
