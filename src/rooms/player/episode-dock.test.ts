import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

/** Just enough of an element for the dock, its tab and its rows. */
class FakeEl extends EventTarget {
  children: (FakeEl | string)[] = [];
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  hidden = false;
  disabled = false;
  scrollTop = 0;
  constructor(readonly tag: string) {
    super();
  }
  setAttribute(name: string, value: string): void {
    if (name === 'hidden') this.hidden = true;
    else this.attrs[name] = value;
  }
  append(...nodes: (FakeEl | string)[]): void {
    this.children.push(...nodes);
  }
  replaceChildren(...nodes: (FakeEl | string)[]): void {
    this.children = [...nodes];
  }
  contains(other: unknown): boolean {
    return other === this || this.children.some((child) => child instanceof FakeEl && child.contains(other));
  }
  querySelector(): null {
    return null;
  }
  focus(): void {}
  scrollIntoView(): void {}
  click(): void {
    this.dispatchEvent(new Event('click'));
  }
}

vi.mock('../../components/favourite-heart', () => ({ favouriteHeart: () => new FakeEl('button') }));
vi.mock('../../components/icons', () => ({ icon: () => new FakeEl('svg') }));
vi.mock('../../components/scroll-fade', () => ({ scrollFade: <T>(el: T) => el }));
vi.mock('../../i18n', () => ({ t: (key: string) => key }));
vi.mock('../../lib/dom', () => ({
  h: (tag: string, attrs: Record<string, string | boolean> = {}, ...children: (FakeEl | string)[]) => {
    const el = new FakeEl(tag);
    for (const [name, value] of Object.entries(attrs)) if (value !== false) el.setAttribute(name, value === true ? '' : value);
    el.append(...children);
    return el;
  },
}));
vi.mock('../../library/spoilers', () => ({ episodeName: (_n: number, title: string) => title, hiddenFor: () => ({ thumbnail: false, title: false, description: false, airDate: false }) }));
vi.mock('../../library/watch', () => ({ episodeState: () => ({ kind: 'unwatched' }), onWatchChange: () => () => {} }));
vi.mock('./episode-marks', () => ({ minutesLeftLabel: () => '', watchedMarks: () => [], watchedToggle: () => new FakeEl('button') }));
vi.mock('./favourite.css', () => ({}));
vi.mock('../detail/finales', () => ({ FINALE_LABEL: {}, finales: () => new Map() }));

const { createEpisodeDock } = await import('./episode-dock');

const pilot = { id: 'tt9:1:1', number: 1, title: 'Pilot' };
const show = { id: 'tt9', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [pilot] }] } as unknown as Title;

function setup(request: { title: Title; trailer?: boolean }) {
  const play = vi.fn();
  const dock = createEpisodeDock({ request: () => request, play, showControls: () => {} });
  dock.configure(true);
  return { dock, play };
}

beforeEach(() => {
  vi.stubGlobal('document', { activeElement: null });
  vi.stubGlobal('HTMLElement', FakeEl);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// A series' trailer plays under a `trailer:` id: an episode picked there played, and saved its progress, Continue
// Watching card and ticks, under that fake id. Its Episodes button was taken away; the docked list's own tab stayed.
describe('the docked Episodes list on a series’ trailer', () => {
  it('shows neither its tab nor the list', () => {
    const { dock } = setup({ title: { ...show, id: 'trailer:tt9' }, trailer: true });
    expect(dock.tab.hidden).toBe(true);
    expect(dock.element.hidden).toBe(true);
    dock.toggle();
    expect(dock.element.hidden).toBe(true);
    expect(dock.isOpen()).toBe(false);
  });

  it('still shows them for the show’s own episodes', () => {
    const { dock } = setup({ title: show });
    expect(dock.tab.hidden).toBe(false);
    dock.toggle();
    expect(dock.element.hidden).toBe(false);
    expect(dock.isOpen()).toBe(true);
  });
});
