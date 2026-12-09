import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/icons', () => ({ icon: () => 'icon' }));

import { disclosure, showSection } from './disclosure';

/** Just enough of an element for a disclosure: attributes, children, `closest` by class. */
class FakeEl extends EventTarget {
  parent: FakeEl | null = null;
  children: FakeEl[] = [];
  attrs: Record<string, string> = {};
  hidden = false;
  focused = false;
  scrolled = false;
  constructor(readonly tag: string) {
    super();
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
  append(...nodes: (FakeEl | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') continue;
      node.parent = this;
      this.children.push(node);
    }
  }
  contains(other: FakeEl): boolean {
    for (let el: FakeEl | null = other; el; el = el.parent) if (el === this) return true;
    return false;
  }
  closest(selector: string): FakeEl | null {
    const name = selector.replace(/^\./, '');
    if ((this.attrs.class ?? '').split(' ').includes(name)) return this;
    return this.parent?.closest(selector) ?? null;
  }
  focus(): void {
    this.focused = true;
  }
  scrollIntoView(): void {
    this.scrolled = true;
  }
}

describe('a section under a "More …" disclosure', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is opened, scrolled to and focused when the palette or Quick settings sends the person there', () => {
    vi.stubGlobal('document', { createElement: (tag: string) => new FakeEl(tag) });
    const section = new FakeEl('div');
    section.setAttribute('class', 'connect-section');
    const pair = new FakeEl('button');
    section.append(pair);
    const more = disclosure('general-test', 'More general settings', [section as unknown as HTMLElement]) as unknown as FakeEl;
    const region = more.children.find((el) => el.attrs.role === 'region')!;
    expect(region.hidden).toBe(true);

    showSection(pair as unknown as HTMLElement, '.connect-section');
    expect(region.hidden).toBe(false);
    expect(section.scrolled).toBe(true);
    expect(pair.focused).toBe(true);
  });
});

/** Node's garbage collector (Node's own modules, named so the app's types don't need them). */
async function collector(): Promise<() => void> {
  const [v8, vm] = ['node:v8', 'node:vm'];
  const { setFlagsFromString } = (await import(v8)) as { setFlagsFromString(flags: string): void };
  const { runInNewContext } = (await import(vm)) as { runInNewContext(code: string): unknown };
  setFlagsFromString('--expose-gc');
  return runInNewContext('gc') as () => void;
}

/** Whether `ref`'s target is collected. Each look keeps it alive until the next task, so the collector runs after a wait. */
async function collected(ref: WeakRef<object>, gc: () => void): Promise<boolean> {
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  for (let i = 0; i < 10; i++) {
    await tick();
    gc();
    await tick();
    if (!ref.deref()) return true;
  }
  return false;
}

describe('a disclosure its page drew again', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is let go with the old page (each Look picked draws General again)', async () => {
    vi.stubGlobal('document', { createElement: (tag: string) => new FakeEl(tag) });
    const gc = await collector();
    // General's "More general settings", with the rows under it, drawn and then replaced by a new copy.
    const old = ((): WeakRef<object> => new WeakRef(disclosure('general-gc', 'More general settings', [new FakeEl('section') as unknown as HTMLElement])))();
    expect(await collected(old, gc)).toBe(true);
  });
});
