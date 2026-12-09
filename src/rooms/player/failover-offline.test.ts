import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => null) }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
vi.mock('./failed-sources', () => ({ failedRecently: () => () => false, loadFailures: async () => {}, markFailed: vi.fn(), markPlayed: vi.fn(), whereKey: (a: string, b = '') => `${a}/${b}` }));
vi.stubGlobal('window', globalThis);

import type { Title } from '../../catalog/titles';
import { hostHealth } from '../../lib/host-health';
import { markFailed } from './failed-sources';
import { createFailover } from './failover';
import type { PlayRequest } from './index';
import type { PlayableSource } from './panels';

const source = (id: string, addon: string, url: string): PlayableSource => ({ id, addon, url, label: '1080p', meta: '' }) as PlayableSource;
const movie: Title = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] };

function setup(offline: { value: boolean }) {
  const a = source('n1', 'A', 'https://a/1');
  const b = source('n2', 'B', 'https://b/1');
  const request = { title: movie, source: a, sources: [a, b] } as unknown as PlayRequest;
  const switchTo = vi.fn();
  const stalled = vi.fn();
  const slow = vi.fn();
  const failover = createFailover({ enabled: () => true, request: () => request, position: () => 600, switchTo, stalled, slow, offline: () => offline.value });
  return { failover, switchTo, stalled, slow };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(markFailed).mockClear();
});
afterEach(() => vi.useRealTimers());

describe('the connection dropping while a source plays', () => {
  it("doesn't fail the source or move to another: the player says it's offline", () => {
    const failedHost = vi.spyOn(hostHealth, 'failed');
    const offline = { value: false };
    const { failover, switchTo, stalled } = setup(offline);
    failover.opening();
    failover.waiting();
    failover.started();
    offline.value = true;
    failover.status(true, true, false, 600);
    vi.advanceTimersByTime(20_000);
    expect(markFailed).not.toHaveBeenCalled();
    expect(failedHost).not.toHaveBeenCalled();
    expect(switchTo).not.toHaveBeenCalled();
    expect(stalled).toHaveBeenCalledTimes(1);
    failover.stop();
  });

  it('nor counts a slow start while offline', () => {
    const offline = { value: true };
    const { failover, switchTo, slow } = setup(offline);
    failover.opening();
    failover.waiting();
    vi.advanceTimersByTime(46_000);
    expect(markFailed).not.toHaveBeenCalled();
    expect(switchTo).not.toHaveBeenCalled();
    expect(slow).toHaveBeenCalledTimes(1);
  });

  it('online, a stall still moves on as before', () => {
    const { failover, switchTo } = setup({ value: false });
    failover.opening();
    failover.waiting();
    failover.started();
    failover.status(true, true, false, 600);
    vi.advanceTimersByTime(20_000);
    expect(markFailed).toHaveBeenCalledTimes(1);
    expect(switchTo).toHaveBeenCalledTimes(1);
  });
});
