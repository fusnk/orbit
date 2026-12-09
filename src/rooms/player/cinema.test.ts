import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';
import type { CinemaHost } from './cinema';

/** Just enough of an element for Cinema's pills and its Info row. */
class FakeEl extends EventTarget {
  children: (FakeEl | string)[] = [];
  attrs: Record<string, string> = {};
  dataset: Record<string, string> = {};
  hidden = false;
  textContent = '';
  classes = new Set<string>();
  classList = {
    add: (...names: string[]) => names.forEach((n) => this.classes.add(n)),
    remove: (...names: string[]) => names.forEach((n) => this.classes.delete(n)),
    toggle: (name: string, on?: boolean) => void ((on ?? !this.classes.has(name)) ? this.classes.add(name) : this.classes.delete(name)),
  };
  constructor(readonly tag: string) {
    super();
  }
  setAttribute(name: string, value: string): void {
    if (name === 'hidden') this.hidden = true;
    else if (name === 'class') value.split(' ').forEach((c) => this.classes.add(c));
    else this.attrs[name] = value;
  }
  append(...nodes: (FakeEl | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') this.textContent += node;
      this.children.push(node);
    }
  }
  replaceChildren(...nodes: (FakeEl | string)[]): void {
    this.children = [];
    this.append(...nodes);
  }
  querySelector(): null {
    return null;
  }
  querySelectorAll(): FakeEl[] {
    return [];
  }
  focus(): void {}
  click(): void {
    this.dispatchEvent(new Event('click'));
  }
  /** Every element under this one. */
  all(): FakeEl[] {
    return this.children.flatMap((child) => (child instanceof FakeEl ? [child, ...child.all()] : []));
  }
}

vi.mock('../../components/media-badge', () => ({ mediaBadge: () => new FakeEl('span') }));
vi.mock('../../lib/badge-pack', () => ({ pictureKey: () => null, QUALITY_KEYS: {} }));
const loadMeta = vi.fn(async () => null);
vi.mock('../../catalog/service', () => ({ loadMeta }));
vi.mock('../../catalog/tmdb', () => ({ recommendationsFor: async () => [] }));
vi.mock('../../components/age-rating', () => ({ ageRatingSlot: () => new FakeEl('span') }));
vi.mock('../../components/cards', () => ({ artImage: () => new FakeEl('img'), posterCard: () => new FakeEl('button') }));
vi.mock('../../components/icons', () => ({ icon: () => new FakeEl('svg') }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, locale: () => 'en' }));
vi.mock('../../lib/dom', () => ({
  h: (tag: string, attrs: Record<string, string | boolean> = {}, ...children: (FakeEl | string)[]) => {
    const el = new FakeEl(tag);
    for (const [name, value] of Object.entries(attrs)) if (value !== false) el.setAttribute(name, value === true ? '' : value);
    el.append(...children);
    return el;
  },
}));
vi.mock('./cinema-info', () => ({ continueTarget: () => null, infoMeta: () => [], streamBadges: () => [] }));
vi.mock('./end-screen-rules', () => ({ isFilm: () => false }));
vi.mock('./format', () => ({ episodeLine: () => '', formatTime: String }));
vi.mock('./cinema.css', () => ({}));

const { createCinema } = await import('./cinema');

const film = { id: 'tt9', type: 'movie', name: 'Film', genres: ['Drama'], year: '2020', runtime: '100 min', description: 'A film.', origins: [] } as unknown as Title;
const source = { id: 's', url: 'https://example.test/film.mkv', addon: 'Addon', label: '1080p', meta: '' };

/** Opens Cinema's Info row for `request` and returns its Details button (if any) and what Details was asked to open. */
function infoRow(request: Partial<ReturnType<CinemaHost['request']>> & { link?: boolean }) {
  const details = vi.fn();
  const view = new FakeEl('div');
  view.dataset.layout = 'cinema';
  const cinema = createCinema({
    view: view as unknown as HTMLElement,
    extras: [],
    request: () => ({ title: film, source, ...request }),
    status: () => ({ timePos: 10, duration: 100, height: 1080 }),
    episodesOpen: () => false,
    toggleEpisodes: () => {},
    openPanel: () => {},
    restart: () => {},
    details,
    back: () => {},
    showControls: () => {},
  });
  const [, tabs, panel] = cinema.bottomParts as unknown as FakeEl[];
  const infoPill = tabs!.children[0] as FakeEl;
  infoPill.click();
  const button = panel!.all().find((el) => el.tag === 'button' && el.textContent === 'titles.detail.details');
  return { button, details };
}

beforeEach(() => {
  vi.stubGlobal('document', { activeElement: null });
  loadMeta.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// The About sheet learnt this on 12-07; Cinema's own Info row (the same Details button) didn't.
describe('Cinema’s Info row', () => {
  it('opens the film’s own page from Details', () => {
    const { button, details } = infoRow({});
    button?.click();
    expect(details).toHaveBeenCalledWith(expect.objectContaining({ id: 'tt9' }));
  });

  it('opens the title itself for a trailer, not a page for its `trailer:` id', () => {
    const { button, details } = infoRow({ title: { ...film, id: 'trailer:tt9' }, trailer: true });
    button?.click();
    expect(details).toHaveBeenCalledWith(expect.objectContaining({ id: 'tt9' }));
  });

  it('looks a trailer’s missing details up under the title’s own id', () => {
    infoRow({ title: { ...film, id: 'trailer:tt9', description: undefined }, trailer: true });
    expect(loadMeta).toHaveBeenCalledWith('movie', 'tt9');
  });

  it('offers no Details for a catch-up, a pasted link or a file from this PC (none has a page)', () => {
    for (const request of [{ replay: true }, { link: true }, { local: true }]) expect(infoRow(request).button).toBeUndefined();
  });
});
