import { expect, it, vi } from 'vitest';

class FakeEl {
  dataset: Record<string, string> = {};
  isConnected = false;
  addEventListener() {}
  setAttribute() {}
  removeAttribute() {}
  replaceChildren() {}
  append() {}
  querySelector() { return null; }
}
vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} });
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

vi.mock('../../lib/dom', () => ({ h: () => new FakeEl() }));
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../components/toast', () => ({ toast: () => {} }));
vi.mock('../../components/cards', () => ({ gridSkeletons: () => [] }));
const shown = vi.hoisted(() => ({ errors: 0 }));
vi.mock('../../components/state-message', () => ({ errorState: () => (shown.errors++, new FakeEl()), stateMessage: () => new FakeEl() }));
vi.mock('../../catalog/streaming', () => ({ streamingRegion: async () => 'US' }));
vi.mock('../../catalog/tmdb', () => ({ movieCertifications: async () => null, tmdbSourcePage: async () => null }));
vi.mock('../../library/watch', () => ({ isWatched: () => false }));
vi.mock('../detail/open', () => ({ titleHandlers: () => ({ openDetail() {}, withMenu() {} }) }));
vi.mock('./filter-bar', () => ({ createFilterBar: () => ({}) }));
vi.mock('../../catalog/taste', () => ({ taste: async () => ({ up: [], down: [], hidden: [], lists: [], hintDone: false }), updateTaste: async () => {}, withHidden: () => ({}) }));
vi.mock('../title-card', () => ({ titleCard: () => new FakeEl() }));

const { createGridPage } = await import('./grid');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('after a page fails, keeps its message up until Try again: the end of the grid coming into view asks no more', async () => {
  let asked = 0;
  createGridPage({ title: 'Genre', kinds: ['movie'], load: async () => (asked++, Promise.reject(new Error('offline'))) }, {} as never);
  await vi.waitFor(() => expect(shown.errors).toBe(1));
  await settle();
  // Its message moved the end of the grid into view (or the person scrolled to it).
  pager.fire();
  await settle();
  await settle();
  expect(asked).toBe(1);
  expect(shown.errors).toBe(1);
});
