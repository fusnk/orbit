import { expect, it, vi } from 'vitest';

type El = { tag: string; attrs: Record<string, unknown>; click?: () => void; textContent: string; disabled: boolean };
const made = vi.hoisted(() => ({ els: [] as El[], submit: (() => {}) as (text: string) => void }));
vi.mock('../../lib/dom', () => {
  class FakeEl {
    textContent = '';
    disabled = false;
    click?: () => void;
    classList = { add() {}, remove() {}, toggle() {} };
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
    focus() {}
    querySelector() {
      return null;
    }
  }
  return {
    h: (tag: string, attrs: Record<string, unknown> = {}, text?: unknown) => {
      const el = new FakeEl(tag, attrs);
      if (typeof text === 'string') el.textContent = text;
      made.els.push(el);
      return el;
    },
  };
});
vi.mock('../../i18n', () => ({ t: (key: string) => key, tn: (key: string) => key }));
const manifest = (id: string) => ({ id, name: id, version: '1.0.0', behaviorHints: {} });
vi.mock('../../addons/bundle', () => ({
  BundleError: class extends Error {},
  MAX_BUNDLE_CHARS: 1000,
  bundleManifest: async (url: string) => manifest(url),
  bundleText: vi.fn(),
  parseBundle: () => ({ entries: ['a', 'b', 'c'].map((id) => ({ kind: 'install', url: id, name: id })), skipped: 0 }),
  saveBundle: vi.fn(),
}));
vi.mock('../../addons/errors', () => ({ describeAddonError: () => '', describeManifestError: () => '', toAddonError: (err: unknown) => err }));
let finishInstall: () => void = () => {};
const install = vi.fn(() => new Promise<void>((resolve) => (finishInstall = resolve)));
vi.mock('../../addons/registry', () => ({ install, inOneChange: async (run: () => Promise<unknown>) => run() }));
vi.mock('../../addons/review', () => ({ reviewManifest: () => ({}), sourceOf: () => null }));
vi.mock('../../components/text-field', () => ({ createTextField: (o: { onSubmit: (v: string) => void }) => ((made.submit = o.onSubmit), { value: '' }) }));
vi.mock('../../components/state-message', () => ({ errorText: () => '' }));
vi.mock('../../lib/ipc', () => ({ settings: { get: async () => null, set: vi.fn() } }));
vi.mock('./install', () => ({ ADULT_CONFIRMED: 'adult' }));
vi.mock('./parts', async () => {
  const { h } = await import('../../lib/dom');
  return {
    actionButton: (label: string, onClick: () => void, attrs = {}) => {
      const button = h('button', { class: 'button', ...attrs }, label);
      button.addEventListener('click', onClick);
      return button;
    },
    addonLogo: () => ({}),
    badgeList: () => ({}),
  };
});
vi.mock('./review', () => ({ renderReview: () => ({}) }));

const { createImportPage } = await import('./bundle');

// Picking another addon while "Installing…" turned the button back on, and pressing it installed the picked ones again.
it('keeps Install off, saying it is installing, while the picked addons are installed', async () => {
  // As a real button: a disabled one doesn't answer a press.
  const press = (el: El) => !el.disabled && el.click!();
  createImportPage({ installedIds: () => new Set(), onInstalled: async () => {}, setUp: () => {}, onBack: () => {} });
  made.submit('{}');
  const picks = () => made.els.filter((el) => el.textContent === 'integrations.bundle.pick');
  await vi.waitFor(() => expect(picks()).toHaveLength(3));
  press(picks()[0]!);
  press(picks()[1]!);
  const installButton = made.els.find((el) => el.textContent === 'integrations.bundle.install-selected')!;
  press(installButton);
  await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(1));
  press(picks()[2]!);
  expect([installButton.disabled, installButton.textContent]).toEqual([true, 'integrations.bundle.installing']);
  press(installButton);
  finishInstall();
  await vi.waitFor(() => expect(install).toHaveBeenCalledTimes(2));
  finishInstall();
  // The two picked when Install was pressed, once each; the third waits for its own press.
  await vi.waitFor(() => expect(installButton.textContent).toBe('integrations.bundle.install-selected'));
  expect(install.mock.calls.map((call) => (call as unknown[])[0])).toEqual(['a', 'b']);
  expect(installButton.disabled).toBe(false);
});
