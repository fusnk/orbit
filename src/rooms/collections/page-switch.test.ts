import { expect, it, vi } from 'vitest';

class FakeEl {
  dataset: Record<string, string> = {};
  attributes = new Map<string, string>();
  hidden = false;
  value = '';
  isConnected = true;
  children: unknown[] = [];
  constructor(public name = '') {}
  addEventListener() {}
  setAttribute(key: string, value: string) {
    this.attributes.set(key, value);
  }
  removeAttribute(key: string) {
    this.attributes.delete(key);
  }
  replaceChildren(...nodes: unknown[]) {
    this.children = nodes;
  }
  append(...nodes: unknown[]) {
    this.children.push(...nodes);
  }
  contains() {
    return false;
  }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}
vi.stubGlobal('document', { activeElement: null });
vi.stubGlobal('IntersectionObserver', class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

const state = vi.hoisted(() => ({
  dynamic: true,
  changed: () => {},
  finishPage: (() => {}) as (titles: { id: string; name: string }[]) => void,
}));
const els = vi.hoisted(() => [] as { attrs: Record<string, unknown> }[]);
vi.mock('../../lib/dom', () => ({
  h: (_tag: string, attrs: Record<string, unknown> = {}) => {
    const el = Object.assign(new FakeEl(), { attrs });
    els.push(el);
    return el;
  },
}));
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string) => key }));
vi.mock('../../app/activity', () => ({ markActivity: () => {} }));
vi.mock('../../app/router', () => ({ VIEW_DISCARDED: 'discarded', VIEW_SHOWN: 'shown' }));
vi.mock('../../catalog/parental', () => ({ shownNow: <T>(all: T[]) => all }));
vi.mock('../../components/cards', () => ({ artImage: () => new FakeEl(), gridSkeletons: () => [] }));
vi.mock('../../components/icons', () => ({ icon: () => '' }));
vi.mock('../../components/text-field', () => ({ createTextField: () => new FakeEl() }));
vi.mock('../../components/toast', () => ({ toast: () => {} }));
vi.mock('../../components/state-message', () => ({ errorState: () => new FakeEl(), errorText: () => '', stateMessage: () => new FakeEl() }));
vi.mock('../../library/collection-sources', () => ({
  pagingDone: () => false,
  sourceStatus: () => ({ state: 'ok' }),
  sourcePager: () => ({ next: () => new Promise((resolve) => (state.finishPage = (titles) => resolve({ titles }))) }),
}));
const source = { kind: 'tmdb', tmdb: 'collection', id: 10, media: 'movie' };
const picked = { id: 'tt-picked', name: 'Picked', type: 'movie' };
vi.mock('../../library/collections', () => ({
  findCollection: () => (state.dynamic ? { id: 'c1', name: 'Mine', titles: [], sources: [source], shape: 'poster' } : { id: 'c1', name: 'Mine', titles: [picked], sources: [], shape: 'poster' }),
  isDynamic: () => state.dynamic,
  onCollectionsChange: (listener: () => void) => ((state.changed = listener), () => {}),
  removeFromCollection: async () => {},
}));
vi.mock('../detail/open', () => ({ titleHandlers: () => ({ openDetail() {}, withMenu: (card: unknown) => card }) }));
vi.mock('../title-card', () => ({ titleCard: (title: { id: string }) => new FakeEl(title.id) }));
vi.mock('./edit', () => ({ createCollectionEditor: () => new FakeEl() }));
vi.mock('./parts', () => ({ sourceContext: async () => ({ addons: [], tmdb: true }), sourceName: () => 'TMDB', statusText: () => '', tmdbHint: () => new FakeEl() }));
vi.mock('./search', () => ({ LONG_COLLECTION: 12, matchesQuery: () => true }));
vi.mock('./collections.css', () => ({}));

const { createCollectionPage } = await import('./page');
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// A source's page still loading when the collection was switched to picked titles landed in the picked titles' grid.
it('shows only the picked titles once a collection is switched to them while a source page loads', async () => {
  createCollectionPage('c1', {} as never);
  const grid = els.find((el) => el.attrs.class === 'title-grid') as unknown as FakeEl;
  await vi.waitFor(() => expect(grid.attributes.get('aria-busy')).toBe('true'));
  state.dynamic = false;
  state.changed();
  state.finishPage([{ id: 'tt-source', name: 'From the source' }]);
  await settle();
  await settle();
  expect((grid.children as FakeEl[]).map((card) => card.name)).toEqual(['tt-picked']);
  // And the grid isn't left marked busy for screen readers.
  expect(grid.attributes.has('aria-busy')).toBe(false);
});
