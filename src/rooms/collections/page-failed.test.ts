import { expect, it, vi } from 'vitest';

class FakeEl {
  dataset: Record<string, string> = {};
  hidden = false;
  value = '';
  isConnected = true;
  children: unknown[] = [];
  addEventListener() {}
  setAttribute() {}
  removeAttribute() {}
  replaceChildren() {}
  append() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
}
vi.stubGlobal('document', { activeElement: null });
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
vi.mock('../../lib/dom', () => ({ h: () => new FakeEl() }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string) => key }));
vi.mock('../../app/activity', () => ({ markActivity: () => {} }));
vi.mock('../../app/router', () => ({ VIEW_DISCARDED: 'discarded', VIEW_SHOWN: 'shown' }));
vi.mock('../../catalog/parental', () => ({ shownNow: <T>(all: T[]) => all }));
vi.mock('../../components/cards', () => ({ artImage: () => new FakeEl(), gridSkeletons: () => [] }));
vi.mock('../../components/icons', () => ({ icon: () => '' }));
vi.mock('../../components/text-field', () => ({ createTextField: () => new FakeEl() }));
vi.mock('../../components/toast', () => ({ toast: () => {} }));
vi.mock('../../components/state-message', () => ({ errorState: () => (asked.errors++, new FakeEl()), errorText: () => '', stateMessage: () => new FakeEl() }));
vi.mock('../../library/collection-sources', () => ({
  pagingDone: () => false,
  sourceStatus: () => ({ state: 'ok' }),
  sourcePager: () => ({ next: async () => (asked.pages++, Promise.reject(new Error('offline'))) }),
}));
const source = { kind: 'tmdb', tmdb: 'collection', id: 10, media: 'movie' };
vi.mock('../../library/collections', () => ({
  findCollection: () => ({ id: 'c1', name: 'Star Wars', titles: [], sources: [source], shape: 'poster' }),
  isDynamic: () => true,
  onCollectionsChange: () => () => {},
  removeFromCollection: async () => {},
}));
vi.mock('../detail/open', () => ({ titleHandlers: () => ({ openDetail() {}, withMenu: (card: unknown) => card }) }));
vi.mock('../title-card', () => ({ titleCard: () => new FakeEl() }));
vi.mock('./edit', () => ({ createCollectionEditor: () => new FakeEl() }));
vi.mock('./parts', () => ({ sourceContext: async () => ({ addons: [], tmdb: true }), sourceName: () => 'TMDB', statusText: () => '', tmdbHint: () => new FakeEl() }));
vi.mock('./search', () => ({ LONG_COLLECTION: 12, matchesQuery: () => true }));
vi.mock('./collections.css', () => ({}));

const { createCollectionPage } = await import('./page');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it('after a page of a source fails, keeps its message up until Try again: the end of the grid coming into view asks no more', async () => {
  createCollectionPage('c1', {} as never);
  await vi.waitFor(() => expect(asked.errors).toBe(1));
  const before = asked.pages;
  pager.fire();
  await settle();
  await settle();
  expect(asked.pages).toBe(before);
  expect(asked.errors).toBe(1);
});
