import { beforeAll, describe, expect, it, vi } from 'vitest';

/** The root's attributes, and the observer page-state.ts keeps (its callback, what it watches). */
const attrs = new Map<string, string>();
let observed: { target: unknown; options: MutationObserverInit }[] = [];
let notify: () => void = () => {};

class FakeObserver {
  constructor(callback: () => void) {
    notify = callback;
  }
  observe(target: unknown, options: MutationObserverInit) {
    observed.push({ target, options });
  }
  disconnect() {
    observed = [];
  }
}

/** A view: its classes, and maybe a banner slot holding a banner, a placeholder, or nothing. */
function view(classes: string, slot?: 'hero' | 'skeleton' | 'empty') {
  const list = new Set(classes.split(' '));
  const children: { className: string; nodeType: number }[] = slot === 'hero' ? [{ className: 'hero', nodeType: 1 }] : slot === 'skeleton' ? [{ className: 'hero-skeleton', nodeType: 1 }] : [];
  const heroSlot = slot && {
    childNodes: children,
    querySelector: (sel: string) => (sel === ':scope > .hero' ? (children.find((c) => c.className === 'hero') ?? null) : null),
  };
  return {
    heroSlot,
    children,
    classList: { contains: (c: string) => list.has(c), add: (c: string) => list.add(c), remove: (c: string) => list.delete(c) },
    querySelector: (sel: string) => (sel === ':scope > .hero-slot' ? (heroSlot ?? null) : null),
  };
}
const asView = (v: ReturnType<typeof view>) => v as unknown as HTMLElement;

let showView: (view: HTMLElement) => void;

beforeAll(async () => {
  vi.stubGlobal('MutationObserver', FakeObserver);
  vi.stubGlobal('document', {
    documentElement: {
      getAttribute: (n: string) => attrs.get(n) ?? null,
      setAttribute: (n: string, v: string) => attrs.set(n, v),
      removeAttribute: (n: string) => attrs.delete(n),
    },
  });
  ({ showView } = await import('./page-state'));
});

describe('page state on the root', () => {
  it("says the shown view's kind, and its banner slot's state", () => {
    showView(asView(view('home explore view-shown', 'skeleton')));
    expect(attrs.get('data-view')).toBe('home explore');
    expect(attrs.get('data-view-hero')).toBe('loading');
    showView(asView(view('detail showcase panel view-shown')));
    expect(attrs.get('data-view')).toBe('detail showcase panel');
    expect(attrs.has('data-view-hero')).toBe(false);
    showView(asView(view('settings')));
    expect(attrs.get('data-view')).toBe('settings');
  });

  it('follows the banner slot filling or emptying while the view shows', () => {
    const home = view('home view-shown', 'skeleton');
    showView(asView(home));
    expect(observed.map((o) => o.target)).toEqual([home, home.heroSlot]);
    home.children.splice(0, 1, { className: 'hero', nodeType: 1 });
    notify();
    expect(attrs.get('data-view-hero')).toBe('hero');
    home.children.splice(0);
    notify();
    expect(attrs.get('data-view-hero')).toBe('empty');
  });

  it("follows the view's own classes (Downloads' offline note), and only the view shown", () => {
    const downloads = view('downloads view-shown');
    showView(asView(downloads));
    expect(observed).toEqual([{ target: downloads, options: { attributes: true, attributeFilter: ['class'] } }]);
    downloads.classList.add('offline-note');
    notify();
    expect(attrs.get('data-view')).toBe('downloads offline-note');
    const settings = view('settings');
    showView(asView(settings));
    expect(observed.map((o) => o.target)).toEqual([settings]);
    expect(attrs.get('data-view')).toBe('settings');
  });
});
