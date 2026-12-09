import { expect, it, vi } from 'vitest';

const made = vi.hoisted(() => ({ els: [] as { tag: string; attrs: Record<string, unknown>; click?: () => void; textContent: string }[], submit: (() => {}) as (text: string) => void }));
vi.mock('../../lib/dom', () => {
  class FakeEl {
    textContent = '';
    disabled = false;
    click?: () => void;
    classList = { add() {}, remove() {} };
    constructor(
      public tag: string,
      public attrs: Record<string, unknown>,
    ) {}
    addEventListener(type: string, fn: () => void) {
      if (type === 'click') this.click = fn;
    }
    setAttribute() {}
    replaceChildren() {}
    append() {}
    querySelector() {
      return null;
    }
  }
  return { h: (tag: string, attrs: Record<string, unknown> = {}, text?: unknown) => {
    const el = new FakeEl(tag, attrs);
    if (typeof text === 'string') el.textContent = text;
    made.els.push(el);
    return el;
  } };
});
vi.stubGlobal('document', { activeElement: null });
vi.stubGlobal('HTMLElement', class {});
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string) => key }));
vi.mock('../../app/activity', () => ({ markActivity: () => {} }));
vi.mock('../../components/cards', () => ({ artImage: () => ({}) }));
vi.mock('../../components/text-field', () => ({ createTextField: (o: { onSubmit: (v: string) => void }) => ((made.submit = o.onSubmit), {}) }));
vi.mock('../../components/state-message', () => ({ errorText: () => '' }));
vi.mock('../../library/collection-sources', () => ({ sourceStatus: () => ({ state: 'ok' }) }));
// Room for one more collection.
vi.mock('../../library/collections', () => ({ customCollections: () => [{}, {}], importCollections: async () => 0, loadCollections: async () => {}, MAX_COLLECTIONS: 3 }));
const folder = (key: string) => ({ key, name: key, titles: [{ id: key }], sources: [], dropped: [], shape: 'poster' });
vi.mock('../../library/nuvio-collections', () => ({
  CollectionsFileError: class extends Error {},
  MAX_FILE_CHARS: 1000,
  parseCollectionsFile: () => ({ folders: [folder('a'), folder('b')], skipped: 0 }),
}));
vi.mock('../addons/install', () => ({ createInstallPanel: () => ({ element: {} }) }));
vi.mock('./parts', () => ({ sourceContext: async () => ({ addons: [], tmdb: true }), sourceName: () => '', statusText: () => '', tmdbHint: () => ({}) }));
vi.mock('./collections.css', () => ({}));

const { createImportPage } = await import('./import');

it('"too many" goes away once few enough folders are picked', async () => {
  createImportPage({} as never);
  const message = made.els.find((el) => el.attrs.class === 'status')!;
  made.submit('[]');
  await vi.waitFor(() => expect(message.textContent).toBe('collections.import.too-many'));
  made.els.find((el) => el.attrs['data-focus-id'] === 'pick:b')!.click!();
  expect(message.textContent).toBe('');
});
