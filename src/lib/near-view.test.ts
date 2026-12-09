import { beforeEach, expect, it, vi } from 'vitest';

interface Fake {
  callback: IntersectionObserverCallback;
  options: IntersectionObserverInit;
  targets: Set<object>;
  disconnected: boolean;
}
const made: Fake[] = [];
class FakeObserver {
  fake: Fake;
  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.fake = { callback, options, targets: new Set(), disconnected: false };
    made.push(this.fake);
  }
  observe(el: object) {
    this.fake.targets.add(el);
  }
  unobserve(el: object) {
    this.fake.targets.delete(el);
  }
  disconnect() {
    this.fake.disconnected = true;
    this.fake.targets.clear();
  }
}
vi.stubGlobal('IntersectionObserver', FakeObserver);

const { nearObserver, setScrollRoot, whenNear } = await import('./near-view');
const fire = (fake: Fake, target: object, isIntersecting: boolean) => fake.callback([{ target, isIntersecting } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);

beforeEach(() => {
  made.length = 0;
  // Again for each test: one that unstubs its own globals takes this with them (CI shuffles the order).
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});

it('watches the outlet, so the margin reaches past what is on screen', () => {
  const outlet = { addEventListener() {} } as unknown as Element;
  setScrollRoot(outlet);
  nearObserver(() => {}, '150% 0px');
  expect(made[0]!.options).toEqual({ root: outlet, rootMargin: '150% 0px' });
  nearObserver(() => {}, '100% 0px', '0px 50%');
  expect(made[1]!.options).toEqual({ root: outlet, rootMargin: '100% 0px', scrollMargin: '0px 50%' });
});

it('runs once when either the window or the outlet sees the element near, then stops watching', () => {
  setScrollRoot({ addEventListener() {} } as unknown as Element);
  const el = {} as Element;
  const run = vi.fn();
  whenNear(el, '0px 0px 100% 0px', run);
  expect(made).toHaveLength(2);
  expect(made[0]!.options.root).toBeUndefined();
  fire(made[1]!, el, false);
  expect(run).not.toHaveBeenCalled();
  fire(made[1]!, el, true);
  fire(made[0]!, el, true);
  expect(run).toHaveBeenCalledTimes(1);
  expect(made.every((fake) => fake.disconnected)).toBe(true);
});

it('counts a fast flick of the outlet as flying until it slows or stops, then runs what waited for it', async () => {
  vi.useFakeTimers();
  // The scroll is read once a frame.
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => setTimeout(() => run(performance.now()), 16));
  try {
    const { isFlying, whenLanded } = await import('./near-view');
    let listener: () => void = () => {};
    const outlet = { scrollTop: 0, clientHeight: 900, addEventListener: (_: string, fn: () => void) => (listener = fn) } as unknown as Element & { scrollTop: number };
    setScrollRoot(outlet);
    const landed = vi.fn();
    // A wheel notch every 40 ms, 3,000 px each: about 80 screens a second.
    for (let i = 1; i <= 5; i++) {
      vi.advanceTimersByTime(40);
      outlet.scrollTop = i * 3000;
      listener();
    }
    expect(isFlying()).toBe(true);
    whenLanded(landed);
    expect(landed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(isFlying()).toBe(false);
    expect(landed).toHaveBeenCalledOnce();
    // A held wheel (about two screens a second, 2,800 px at 1,440 px tall) counts too.
    vi.advanceTimersByTime(1000);
    for (let i = 1; i <= 6; i++) {
      vi.advanceTimersByTime(25);
      outlet.scrollTop += (70 * 900) / 1440;
      listener();
    }
    expect(isFlying()).toBe(true);
    vi.advanceTimersByTime(300);
    expect(isFlying()).toBe(false);
    // A gentle scroll (a screen a second) never flies; what waits runs at once.
    for (let i = 1; i <= 5; i++) {
      vi.advanceTimersByTime(100);
      outlet.scrollTop = 15000 + i * 90;
      listener();
    }
    expect(isFlying()).toBe(false);
    const now = vi.fn();
    whenLanded(now);
    expect(now).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
