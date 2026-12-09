import { beforeEach, expect, it, vi } from 'vitest';

/** Just enough of an element: its children, to read what was drawn. */
class FakeEl {
  children: unknown[] = [];
  hidden = false;
  textContent = '';
  value = '';
  constructor(...children: unknown[]) {
    this.children = children;
  }
  addEventListener() {}
  setAttribute() {}
  focus() {}
  replaceChildren(...children: unknown[]) {
    this.children = children;
  }
  get text(): string {
    return this.children.map((child) => (child instanceof FakeEl ? child.text : String(child))).join(' ');
  }
}

let limitedNow = false;
let submit: (value: string) => void = () => {};
vi.mock('../../lib/dom', () => ({ h: (_tag: string, _attrs: unknown, ...children: unknown[]) => new FakeEl(...children) }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, formatList: (items: string[]) => items.join(', ') }));
vi.mock('../../components/icons', () => ({ icon: () => '' }));
vi.mock('../../components/state-message', () => ({ errorText: () => 'error' }));
vi.mock('../../components/text-field', () => ({
  createTextField: (options: { onSubmit: (value: string) => void }) => {
    submit = options.onSubmit;
    return new FakeEl();
  },
}));
vi.mock('../../catalog/parental', () => ({ limited: () => limitedNow }));
vi.mock('../../catalog/tmdb', () => ({ searchPeople: async () => [{ id: 1, name: 'Ryan Reynolds', photo: null, knownFor: ['Deadpool', 'Deadpool 2'] }] }));

const { createPersonFilter } = await import('./person-filter');

beforeEach(() => {
  limitedNow = false;
});

async function hitsFor(query: string): Promise<string> {
  const filter = createPersonFilter('Cast', () => {});
  submit(query);
  await new Promise((resolve) => setTimeout(resolve, 0));
  const hits = (filter.element as unknown as FakeEl).children[2] as FakeEl;
  return hits.text;
}

it('names what a person is known for', async () => {
  expect(await hitsFor('ryan')).toContain('Deadpool');
});

it('on a profile with a content limit, lists people without the (unchecked) titles they are known for', async () => {
  limitedNow = true;
  const text = await hitsFor('ryan');
  expect(text).toContain('Ryan Reynolds');
  expect(text).not.toContain('Deadpool');
});
