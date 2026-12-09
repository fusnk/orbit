import { expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

class FakeEl {
  children: unknown[] = [];
  value = '';
  maxLength = 0;
  constructor(...children: unknown[]) {
    this.children = children;
  }
  addEventListener() {}
  setAttribute() {}
  focus() {}
  querySelector() {
    return null;
  }
  replaceChildren(...children: unknown[]) {
    this.children = children;
  }
}
vi.stubGlobal('requestAnimationFrame', () => 0);
vi.stubGlobal('document', { activeElement: null });

const film = (n: number): Title => ({ id: `tt${n}`, type: 'movie', name: `Film ${n}`, genres: [], origins: [] });
const counts: ((on: boolean) => string)[] = [];
vi.mock('../../lib/dom', () => ({ h: (_tag: string, _attrs: unknown, ...children: unknown[]) => new FakeEl(...children) }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string, n: number) => `${key}:${n}` }));
vi.mock('../../components/drawer', () => ({ openDrawer: () => () => {} }));
vi.mock('../../components/switch', () => ({ createSwitch: () => new FakeEl() }));
vi.mock('../../components/text-field', () => ({ createTextField: () => new FakeEl() }));
vi.mock('../../components/toast', () => ({ toast: () => {} }));
vi.mock('../../components/state-message', () => ({ errorText: () => '' }));
vi.mock('../lists/lists', () => ({
  pickerHead: () => new FakeEl(),
  pickerRow: (toggle: unknown, _glyph: string, count: (on: boolean) => string) => (counts.push(count), toggle),
}));
vi.mock('../lists/lists.css', () => ({}));
// Four titles; tt3 is blocked, or over the profile's content limit.
vi.mock('../../catalog/parental', () => ({ shownNow: <T extends { id: string }>(all: T[]) => all.filter((title) => title.id !== 'tt3') }));
vi.mock('../../library/collections', () => ({
  MAX_NAME: 40,
  loadCollections: async () => {},
  isDynamic: () => false,
  customCollections: () => [{ id: 'c1', name: 'Favourites', titles: [film(1), film(2), film(3), film(4)], sources: [] }],
  addToCollection: async () => {},
  removeFromCollection: async () => {},
  createCollection: async () => 'c2',
}));

const { openCollectionPicker } = await import('./picker');

it("counts a collection's titles as its tile and page do: only those the profile may see", () => {
  counts.length = 0;
  openCollectionPicker(film(9));
  // Not in it yet: the three it may see; once ticked, four.
  expect(counts[0]!(false)).toBe('collections.page.title-count:3');
  expect(counts[0]!(true)).toBe('collections.page.title-count:4');
});

it('counts the title being added once when it is already in the collection', () => {
  counts.length = 0;
  openCollectionPicker(film(1));
  expect(counts[0]!(true)).toBe('collections.page.title-count:3');
  expect(counts[0]!(false)).toBe('collections.page.title-count:2');
});
