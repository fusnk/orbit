import { expect, it, vi } from 'vitest';

/** Just enough of an element: its children, to read what was drawn, and its click handler. */
class FakeEl {
  children: unknown[] = [];
  hidden = false;
  onClick: (() => void) | undefined;
  constructor(...children: unknown[]) {
    this.children = children;
  }
  addEventListener(type: string, run: () => void) {
    if (type === 'click') this.onClick = run;
  }
  setAttribute() {}
  replaceWith() {}
  replaceChildren(...children: unknown[]) {
    this.children = children;
  }
  get text(): string {
    return this.children.map((child) => (child instanceof FakeEl ? child.text : String(child))).join(' ');
  }
}

vi.mock('../../lib/dom', () => ({ h: (_tag: string, _attrs: unknown, ...children: unknown[]) => new FakeEl(...children) }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string, n: number) => `${key}:${n}` }));
vi.mock('./parts', () => ({
  actionButton: (label: string, run: () => void) => {
    const button = new FakeEl(label);
    button.onClick = run;
    return button;
  },
  addonLogo: () => new FakeEl(),
  badgeList: () => new FakeEl(),
}));
vi.mock('./review', () => ({ renderReview: () => new FakeEl() }));
vi.mock('../../addons/review', () => ({ installedSource: () => null, reviewManifest: () => ({}) }));
vi.mock('../../addons/errors', () => ({ describeAddonError: () => 'error' }));
vi.mock('../../addons/schema', () => ({ CatalogResponseSchema: {}, parseWith: () => [] }));
const origin = { key: 'cinemeta', name: 'Cinemeta' };
vi.mock('../../addons/aggregate', () => ({
  aggregate: async function* () {
    yield {
      type: 'partial',
      origin,
      items: [
        { item: { id: 'tt1', type: 'movie', name: 'Paddington' }, origins: [origin] },
        { item: { id: 'tt2', type: 'movie', name: 'Deadpool' }, origins: [origin] },
      ],
    };
    yield { type: 'done', succeeded: 1, failed: 0 };
  },
}));
// A Kids profile: Deadpool is over its limit.
vi.mock('../../catalog/parental', () => ({ allowedTitles: async (titles: { id: string }[]) => titles.filter((title) => title.id !== 'tt2') }));

const { createDetails } = await import('./details');

it("previews a catalog with only the titles the profile's content limit lets it see", async () => {
  const manifest = { name: 'Cinemeta', version: '1', id: 'cinemeta', types: ['movie'], resources: [], catalogs: [{ type: 'movie', id: 'top', name: 'Popular', extra: [] }], behaviorHints: {} };
  const page = createDetails({ key: 'cinemeta', manifest, displayHost: 'x' } as never, () => {}) as unknown as FakeEl;
  const find = (el: unknown, match: (el: FakeEl) => boolean): FakeEl | undefined => {
    if (!(el instanceof FakeEl)) return undefined;
    if (match(el)) return el;
    for (const child of el.children) {
      const found = find(child, match);
      if (found) return found;
    }
    return undefined;
  };
  const preview = find(page, (el) => el.text === 'integrations.addons.preview')!;
  preview.onClick!();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const area = page.children.at(-1) as FakeEl;
  expect(area.text).toContain('Paddington');
  expect(area.text).not.toContain('Deadpool');
  expect(area.text).toContain('integrations.addons.titles:1');
});
