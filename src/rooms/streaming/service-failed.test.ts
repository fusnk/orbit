import { expect, it, vi } from 'vitest';

class FakeEl {
  dataset: Record<string, string> = {};
  hidden = false;
  textContent = '';
  addEventListener() {}
  setAttribute() {}
  removeAttribute() {}
  replaceChildren() {}
  append() {}
  querySelector() { return null; }
}
const pager = vi.hoisted(() => ({ fire: () => {} }));
vi.stubGlobal(
  'IntersectionObserver',
  class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      pager.fire = () => callback([{ isIntersecting: true }]);
    }
    observe() {}
    unobserve() {}
    disconnect() {}
  },
);

const asked = vi.hoisted(() => ({ pages: 0, errors: 0 }));
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../app/router', () => ({ VIEW_DISCARDED: 'discarded' }));
vi.mock('../../catalog/streaming', () => ({ regionName: (code: string) => code }));
vi.mock('../../catalog/tmdb', () => ({ servicePage: async () => (asked.pages++, Promise.reject(new Error('offline'))) }));
vi.mock('../../components/cards', () => ({ asyncRail: () => new FakeEl(), gridSkeletons: () => [], rankedCard: () => new FakeEl() }));
vi.mock('../../components/scroll-fade', () => ({ scrollFade: (row: unknown) => row }));
vi.mock('../../lib/art-hue', () => ({ artHue: async () => null }));
vi.mock('../../lib/dom', () => ({ h: () => new FakeEl() }));
vi.mock('../../components/state-message', () => ({ errorState: () => (asked.errors++, new FakeEl()), stateMessage: () => new FakeEl() }));
vi.mock('../../theme/ambient', () => ({ setAmbientHue: () => {} }));
vi.mock('../detail/open', () => ({ titleHandlers: () => ({ openDetail() {}, withMenu: (card: unknown) => card }) }));
vi.mock('../title-card', () => ({ titleCard: () => new FakeEl() }));
vi.mock('./service.css', () => ({}));

const { createServicePage } = await import('./service');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('after a page fails, keeps its message up until Try again: the end of the grid coming into view asks no more', async () => {
  createServicePage({ key: 'netflix', name: 'Netflix' } as never, 'US', {} as never, 'movie');
  await vi.waitFor(() => expect(asked.errors).toBe(1));
  const before = asked.pages;
  pager.fire();
  await settle();
  await settle();
  expect(asked.pages).toBe(before);
  expect(asked.errors).toBe(1);
});
