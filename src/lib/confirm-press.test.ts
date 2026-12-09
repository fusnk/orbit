import { afterEach, describe, expect, it, vi } from 'vitest';
import { arm, CONFIRM_GAP_MS, confirmed } from './confirm-press';

const button = () => ({ dataset: {} as Record<string, string | undefined> }) as unknown as HTMLElement;

describe('two-press buttons', () => {
  afterEach(() => vi.restoreAllMocks());

  it('a press that is the second half of a double-click only arms it', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    const b = button();
    expect(confirmed(b), 'not armed').toBe(false);
    arm(b);
    now.mockReturnValue(1000 + 120);
    expect(confirmed(b)).toBe(false);
    now.mockReturnValue(1000 + CONFIRM_GAP_MS);
    expect(confirmed(b), 'a second, considered press').toBe(true);
  });

  it('a button armed the old way (no time) still confirms', () => {
    const b = button();
    b.dataset.armed = 'true';
    expect(confirmed(b)).toBe(true);
  });
});
