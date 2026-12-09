import { beforeEach, expect, it, vi } from 'vitest';

class FakeEl {
  dataset: Record<string, string> = {};
  hidden = false;
  textContent = '';
  title = '';
  addEventListener() {}
  setAttribute() {}
  removeAttribute() {}
  replaceChildren() {}
  append() {}
  querySelector() { return null; }
}
vi.stubGlobal('document', { addEventListener() {} });
const pager = vi.hoisted(() => ({ fire: () => {} }));
vi.stubGlobal(
  'IntersectionObserver',
  class {
    constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
      pager.fire = () => callback([{ isIntersecting: true }]);
    }
    observe() {}
    unobserve() {}
  },
);

vi.mock('../../lib/dom', () => ({ h: () => new FakeEl() }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string) => key }));
vi.mock('../../addons/registry', () => ({ onAddonsChange: () => {} }));
vi.mock('../../catalog/parental', () => ({ allowedTitles: async () => {}, shownNow: <T>(entries: T[]) => entries }));
const requests = vi.hoisted(() => [] as [string, string][][]);
const answer = vi.hoisted(() => ({ page: (() => []) as (n: number) => { id: string; name: string }[] }));
vi.mock('../../catalog/service', () => ({
  usableAddons: async () => [],
  loadCatalog: async (_ref: unknown, extra: [string, string][]) => {
    requests.push(extra);
    return answer.page(requests.length);
  },
}));
vi.mock('../../catalog/tmdb', () => ({ TMDB_CHANGED: 'tmdb', tmdbConnected: async () => false, tmdbSourcePage: async () => null }));
vi.mock('../../components/age-rating', () => ({ ageRatingSlot: () => '' }));
vi.mock('../../components/cards', () => ({ gridSkeletons: () => [], titleMeta: () => [] }));
vi.mock('../../components/icons', () => ({ icon: () => '' }));
vi.mock('../../components/menu', () => ({ openMenuFrom: () => {} }));
vi.mock('../../components/state-message', () => ({ errorState: () => new FakeEl(), stateMessage: () => new FakeEl() }));
vi.mock('../detail/open', () => ({ titleHandlers: () => ({ openDetail() {}, play() {}, withMenu() {} }) }));
vi.mock('../detail/title-actions', () => ({ primaryLabel: () => 'Play' }));
const cards = vi.hoisted(() => [] as string[]);
vi.mock('../title-card', () => ({
  titleCard: (title: { id: string }) => {
    cards.push(title.id);
    return new FakeEl();
  },
}));
vi.mock('../settings', () => ({ openSettingsTo: () => {} }));
vi.mock('./surprise', () => ({ openSurprise: () => {} }));
vi.mock('./genre-picker', () => ({ createGenrePicker: () => ({ element: new FakeEl(), render() {} }) }));
vi.mock('./discover.css', () => ({}));
vi.mock('./featured', () => ({ fillFeatured: () => {} }));
vi.mock('./sources', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./sources')>()),
  sameGridView: () => false,
  animeRequest: () => undefined,
  pageSources: () => [{ key: 'addon', name: 'Addon', addon: {}, catalogs: [{ type: 'movie', id: 'top', name: 'Popular', extra: [{ name: 'skip' }] }] }],
}));

const { createDiscoverRoom } = await import('./index');
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};
const title = (n: number) => ({ id: `tt${n}`, name: `T${n}` });

beforeEach(() => {
  requests.length = 0;
  cards.length = 0;
});

it('a page that only repeats titles already shown is not the end: the next one is still asked for', async () => {
  // A popular list that shifted while paging: page 2 holds only titles page 1 already had; page 3 has new ones.
  answer.page = (n) => (n === 1 ? [title(1), title(2)] : n === 2 ? [title(1), title(2)] : n === 3 ? [title(3), title(4)] : []);
  createDiscoverRoom('movie').render({} as never);
  await settle();
  pager.fire();
  await settle();
  expect(requests.length).toBeGreaterThanOrEqual(3);
  expect(cards).toEqual(['tt1', 'tt2', 'tt3', 'tt4']);
});

it('an addon that ignores skip and sends its first page every time stops after a few tries', async () => {
  answer.page = () => [title(1), title(2)];
  createDiscoverRoom('movie').render({} as never);
  await settle();
  for (let i = 0; i < 10; i++) {
    pager.fire();
    await settle();
  }
  expect(requests.length).toBeLessThanOrEqual(4);
  expect(cards).toEqual(['tt1', 'tt2']);
});
