import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkVisibility, installOlderWebKit } from './older-webkit';

type Fake = { isConnected: boolean; boxes: number; style: { visibility: string; opacity: string }; parentElement: Fake | null };

function fake(style: Partial<Fake['style']> = {}, parent: Fake | null = null, boxes = 1): Fake {
  return { isConnected: true, boxes, style: { visibility: 'visible', opacity: '1', ...style }, parentElement: parent };
}

function check(el: Fake, options?: Parameters<typeof checkVisibility>[0]): boolean {
  const element = { ...el, getClientRects: () => ({ length: el.boxes }) } as unknown as Element;
  return checkVisibility.call(element, options);
}

describe('checkVisibility for an older Mac WebView', () => {
  vi.stubGlobal('getComputedStyle', (el: Fake) => el.style);
  afterEach(() => vi.clearAllMocks());

  it('is added only where the engine lacks it', () => {
    const own = () => true;
    const withIt = { checkVisibility: own } as unknown as Element;
    installOlderWebKit(withIt);
    expect(withIt.checkVisibility).toBe(own);
    const without = {} as Element;
    installOlderWebKit(without);
    expect(without.checkVisibility).toBe(checkVisibility);
  });

  it('is false for a detached element or one with no box', () => {
    expect(check({ ...fake(), isConnected: false })).toBe(false);
    expect(check(fake({}, null, 0))).toBe(false);
    expect(check(fake())).toBe(true);
  });

  it('checks visibility and opacity only when asked', () => {
    const hiddenParent = fake({ opacity: '0' });
    const el = fake({ visibility: 'hidden' }, hiddenParent);
    expect(check(el)).toBe(true);
    expect(check(el, { visibilityProperty: true })).toBe(false);
    expect(check(el, { checkVisibilityCSS: true })).toBe(false);
    const shown = fake({}, hiddenParent);
    expect(check(shown, { visibilityProperty: true })).toBe(true);
    expect(check(shown, { opacityProperty: true })).toBe(false);
    expect(check(shown, { checkOpacity: true })).toBe(false);
    expect(check(fake({}, fake()), { opacityProperty: true })).toBe(true);
  });
});
