import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

const saved = new Map<string, unknown>();
const motion = { reduced: false };
let answer: unknown = [];
let tmdbTitle: { id: string } | null | undefined;

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => answer) }));
vi.mock('../../catalog/tmdb', () => ({ titleById: vi.fn(async () => tmdbTitle) }));
vi.mock('../../i18n', () => ({ t: (key: string) => key, isRtl: () => false }));
vi.mock('../../lib/ipc', () => ({ settings: { get: async (key: string) => saved.get(key), set: async () => {} } }));
vi.mock('../../theme/appearance', () => ({ reducedMotion: () => motion.reduced }));
/** Just enough of an element for the list. */
class FakeEl {
  children: FakeEl[] = [];
  text = '';
  classes = new Set<string>();
  attrs: Record<string, string> = {};
  vars = new Map<string, string>();
  style = { setProperty: (k: string, v: string) => void this.vars.set(k, v), removeProperty: (k: string) => void this.vars.delete(k) };
  classList = {
    add: (name: string) => void this.classes.add(name),
    remove: (name: string) => void this.classes.delete(name),
    toggle: (name: string, on: boolean) => void (on ? this.classes.add(name) : this.classes.delete(name)),
    contains: (name: string) => this.classes.has(name),
  };
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
  append(...nodes: (FakeEl | string)[]): void {
    for (const node of nodes) {
      if (typeof node === 'string') this.text += node;
      else this.children.push(node);
    }
  }
  replaceChildren(...nodes: FakeEl[]): void {
    this.children = [];
    this.append(...nodes);
  }
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
}
vi.mock('../../lib/dom', () => ({
  h: (_tag: string, attrs: Record<string, string> = {}, ...children: (FakeEl | string)[]) => {
    const el = new FakeEl();
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    el.append(...children);
    return el;
  },
}));

const { invoke } = await import('@tauri-apps/api/core');
const { titleById } = await import('../../catalog/tmdb');
const { advisoryLookup, CONTENT_ADVISORY_KEY, createContentAdvisory, FILL_MS, LATE_MS, noAdvisory, SHOWN_MS, sortAdvisories, stillDue } = await import('./content-advisory');

const movie: Title = { id: 'tt0110912', type: 'movie', name: 'Pulp Fiction', genres: [], origins: [] };
const show: Title = { id: 'tt0944947', type: 'series', name: 'Game of Thrones', genres: [], origins: [] };
/** The list's rows' text: layer → card → list → rows. */
const rows = (el: unknown) => (el as FakeEl).children[0]!.children[2]!.children.map((li) => li.textContent);
const settle = () => vi.advanceTimersByTimeAsync(0);

describe('sortAdvisories', () => {
  it('puts the most severe first and keeps IMDb’s order between equals', () => {
    const raw = [
      { category: 'nudity', severity: 'severe' },
      { category: 'violence', severity: 'moderate' },
      { category: 'profanity', severity: 'severe' },
      { category: 'alcohol', severity: 'mild' },
      { category: 'frightening', severity: 'severe' },
    ];
    expect(sortAdvisories(raw).map((a) => `${a.category} ${a.severity}`)).toEqual(['nudity severe', 'profanity severe', 'frightening severe', 'violence moderate', 'alcohol mild']);
  });

  it('drops unknown, unrated and repeated entries', () => {
    const raw = [{ category: 'gore', severity: 'severe' }, { category: 'nudity', severity: 'none' }, { category: 'violence', severity: 'mild' }, { category: 'violence', severity: 'severe' }, null, 'x', { category: 'profanity' }];
    expect(sortAdvisories(raw)).toEqual([{ category: 'violence', severity: 'mild' }]);
    expect(sortAdvisories(null)).toEqual([]);
    expect(sortAdvisories({ category: 'nudity', severity: 'severe' })).toEqual([]);
  });
});

describe('advisoryLookup', () => {
  it('uses an IMDb id as is, and a TMDB id to find one', () => {
    expect(advisoryLookup(movie)).toEqual({ imdb: 'tt0110912' });
    expect(advisoryLookup({ id: 'tmdb:1399', type: 'series' })).toEqual({ tmdb: 1399, kind: 'tv' });
    expect(advisoryLookup({ id: 'tmdb:603', type: 'movie' })).toEqual({ tmdb: 603, kind: 'movie' });
  });

  it('skips anything else', () => {
    for (const id of ['kitsu:1', 'tmdb:0', 'tmdb:abc', 'tt', 'tt123:1:2', 'local:abc', 'tmdb:99999999999']) expect(advisoryLookup({ id, type: 'movie' }), id).toBeNull();
  });
});

describe('when it shows', () => {
  it('is for movies and episodes only', () => {
    expect(noAdvisory({})).toBe(false);
    expect(noAdvisory({ live: true })).toBe(true);
    expect(noAdvisory({ replay: true })).toBe(true);
    expect(noAdvisory({ trailer: true })).toBe(true);
  });

  it('takes an answer only in the first seconds of playback', () => {
    expect(stillDue(null, 99_999)).toBe(true);
    expect(stillDue(1000, 1000 + LATE_MS)).toBe(true);
    expect(stillDue(1000, 1001 + LATE_MS)).toBe(false);
  });
});

describe('createContentAdvisory', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', globalThis);
    saved.clear();
    motion.reduced = false;
    answer = [
      { category: 'violence', severity: 'moderate' },
      { category: 'nudity', severity: 'severe' },
    ];
    tmdbTitle = undefined;
    vi.mocked(invoke).mockClear();
    vi.mocked(titleById).mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('shows as playback starts, then goes after a few seconds', async () => {
    const advisory = createContentAdvisory();
    advisory.newTitle(movie, false);
    await settle();
    expect(invoke).toHaveBeenCalledWith('content_advisory', { imdbId: 'tt0110912' });
    expect(advisory.element.classList.contains('shown')).toBe(false);
    advisory.started();
    expect(advisory.element.classList.contains('shown')).toBe(true);
    expect(rows(advisory.element)).toEqual([]);
    vi.advanceTimersByTime(FILL_MS);
    expect(rows(advisory.element)).toEqual(['player.advisory.nudity·player.advisory.severe', 'player.advisory.violence·player.advisory.moderate']);
    vi.advanceTimersByTime(SHOWN_MS - FILL_MS - 1);
    expect(advisory.element.classList.contains('shown')).toBe(true);
    vi.advanceTimersByTime(1);
    expect(advisory.element.classList.contains('shown')).toBe(false);
  });

  it('shows once per title: not again for another source, a seek or a pause', async () => {
    const advisory = createContentAdvisory();
    advisory.newTitle(movie, false);
    await settle();
    advisory.started();
    vi.advanceTimersByTime(SHOWN_MS);
    advisory.started();
    expect(advisory.element.classList.contains('shown')).toBe(false);
    // The next episode is a new start.
    advisory.newTitle(show, false);
    await settle();
    advisory.started();
    expect(advisory.element.classList.contains('shown')).toBe(true);
  });

  it('comes in late only within the first seconds', async () => {
    const advisory = createContentAdvisory();
    let reply: (v: unknown) => void = () => {};
    vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    advisory.newTitle(movie, false);
    await settle();
    advisory.started();
    vi.advanceTimersByTime(LATE_MS - 1000);
    reply(answer);
    await settle();
    expect(advisory.element.classList.contains('shown')).toBe(true);

    const slow = createContentAdvisory();
    vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    slow.newTitle(movie, false);
    await settle();
    slow.started();
    vi.advanceTimersByTime(LATE_MS + 1);
    reply(answer);
    await settle();
    expect(slow.element.classList.contains('shown')).toBe(false);
  });

  it('shows nothing when IMDb has nothing, when turned off, or for live TV', async () => {
    answer = [];
    const empty = createContentAdvisory();
    empty.newTitle(movie, false);
    await settle();
    empty.started();
    expect(empty.element.classList.contains('shown')).toBe(false);

    vi.mocked(invoke).mockClear();
    answer = [{ category: 'nudity', severity: 'severe' }];
    saved.set(CONTENT_ADVISORY_KEY, false);
    const off = createContentAdvisory();
    off.newTitle(movie, false);
    await settle();
    off.started();
    expect(off.element.classList.contains('shown')).toBe(false);
    expect(invoke).not.toHaveBeenCalled();

    saved.clear();
    const live = createContentAdvisory();
    live.newTitle(movie, true);
    await settle();
    live.started();
    expect(live.element.classList.contains('shown')).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('finds the IMDb id of a title known by TMDB, and skips it without one', async () => {
    tmdbTitle = { id: 'tt0944947' };
    const advisory = createContentAdvisory();
    advisory.newTitle({ ...show, id: 'tmdb:1399' }, false);
    await settle();
    expect(titleById).toHaveBeenCalledWith({ tmdbId: 1399, kind: 'tv' });
    expect(invoke).toHaveBeenCalledWith('content_advisory', { imdbId: 'tt0944947' });

    vi.mocked(invoke).mockClear();
    tmdbTitle = null;
    advisory.newTitle({ ...show, id: 'tmdb:1400' }, false);
    await settle();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('a title left before its answer came in doesn’t show the old answer', async () => {
    const advisory = createContentAdvisory();
    let reply: (v: unknown) => void = () => {};
    vi.mocked(invoke).mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    advisory.newTitle(movie, false);
    await settle();
    answer = [];
    advisory.newTitle(show, false);
    await settle();
    reply([{ category: 'nudity', severity: 'severe' }]);
    advisory.started();
    await settle();
    expect(advisory.element.classList.contains('shown')).toBe(false);
  });

  it('sits below a title block when the layout shows one, else in the corner', async () => {
    let block: { top: number; start: number } | null = { top: 210.4, start: 32 };
    const advisory = createContentAdvisory(() => block);
    advisory.newTitle(movie, false);
    await settle();
    advisory.started();
    const vars = (advisory.element as unknown as FakeEl).vars;
    expect([vars.get('--advisory-top'), vars.get('--advisory-start')]).toEqual(['210px', '32px']);
    block = null;
    advisory.newTitle(show, false);
    await settle();
    advisory.started();
    expect(vars.size).toBe(0);
  });

  it('goes at once when something opens over it, and stays still with reduced motion', async () => {
    motion.reduced = true;
    const advisory = createContentAdvisory();
    advisory.newTitle(movie, false);
    await settle();
    advisory.started();
    expect(advisory.element.classList.contains('still')).toBe(true);
    advisory.hide();
    expect(advisory.element.classList.contains('shown')).toBe(false);
    expect(advisory.element.classList.contains('cut')).toBe(true);
  });
});
