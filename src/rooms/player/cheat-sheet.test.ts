import { beforeAll, describe, expect, it, vi } from 'vitest';
import { t } from '../../i18n';

// Tests run without a DOM: elements that keep their text, so what the list says can be read.
class FakeElement extends EventTarget {
  children: (FakeElement | string)[] = [];
  hidden = false;
  setAttribute(name: string, value: string) {
    if (name === 'hidden') this.hidden = true;
    void value;
  }
  append(...nodes: (FakeElement | string)[]) {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: (FakeElement | string)[]) {
    this.children = nodes;
  }
  get text(): string {
    return this.children.map((c) => (typeof c === 'string' ? c : c.text)).join(' ');
  }
}

beforeAll(() => {
  vi.stubGlobal('document', { createElement: () => new FakeElement() });
});
vi.mock('../../components/icons', () => ({ icon: () => new FakeElement() }));
vi.mock('../settings/shortcuts', () => ({ ACTION_LABELS: new Proxy({}, { get: (_, id) => String(id) }) }));
vi.mock('../../lib/ipc', () => ({ settings: { get: async () => null, set: async () => {} } }));

const { createCheatSheet } = await import('./cheat-sheet');
const { defaultKeymap, saveKeymap } = await import('../../lib/keymap');

const listed = (live: boolean) => {
  const sheet = createCheatSheet({ numberJump: () => true, holdBoost: () => true, live: () => live });
  sheet.toggle('Slash');
  return (sheet.element as unknown as FakeElement).text;
};

describe("the player's shortcut list", () => {
  it('names the number keys and hold-for-2× where they work', () => {
    const text = listed(false);
    expect(text).toContain(t('playerplus.keys.number-jump'));
    expect(text).toContain(t('playerplus.keys.hold-boost'));
  });

  it('leaves them off on a live channel, which can’t jump into or speed up, as it does the speed and frame keys', () => {
    const text = listed(true);
    expect(text).not.toContain('player.speed-up');
    expect(text).not.toContain(t('playerplus.keys.number-jump'));
    expect(text).not.toContain(t('playerplus.keys.hold-boost'));
  });

  it('on a live channel, says ↑ ↓ and Page Up/Down change channel, not the volume or the chapter, and leaves off Next/Previous episode', async () => {
    await saveKeymap(defaultKeymap());
    const film = listed(false);
    expect(film).toContain('player.volume-up ↑');
    expect(film).toContain('player.chapter-next Page Down');
    expect(film).toContain('player.next N');
    expect(film).not.toContain(t('playerplus.keys.channel-next'));
    // channel-surf.ts takes those keys before the keymap; N and P have no episode to go to.
    const live = listed(true);
    for (const id of ['player.volume-up', 'player.volume-down', 'player.chapter-previous', 'player.chapter-next', 'player.next', 'player.previous']) expect(live).not.toContain(`${id} `);
    expect(live).toContain(`${t('playerplus.keys.channel-previous')} ↑ Page Up`);
    expect(live).toContain(`${t('playerplus.keys.channel-next')} ↓ Page Down`);
  });

  it('on a live channel, keeps the other keys a person gave the volume', async () => {
    await saveKeymap({ ...defaultKeymap(), 'player.volume-up': ['ArrowUp', 'U'], 'player.volume-down': ['Shift+ArrowDown'] });
    const live = listed(true);
    expect(live).toContain('player.volume-up U');
    expect(live).not.toContain('player.volume-up ↑');
    expect(live).not.toContain('player.volume-down ');
    await saveKeymap(defaultKeymap());
  });
});
