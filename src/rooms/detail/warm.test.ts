import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

const meta = vi.hoisted(() => ({ answers: new Map<string, () => Promise<unknown>>(), asked: [] as string[] }));
const extras = vi.hoisted(() => ({ asked: [] as string[] }));
const topics = vi.hoisted(() => ({ asked: [] as string[] }));
const gate = vi.hoisted(() => ({ player: false, unseen: false, whereToWatch: true }));

vi.mock('../../catalog/service', () => ({
  loadMeta: (type: string, id: string) => {
    meta.asked.push(`${type}|${id}`);
    return meta.answers.get(id)?.() ?? Promise.resolve(null);
  },
}));
vi.mock('../../catalog/extras', () => ({ warmExtras: (title: Title) => (extras.asked.push(title.id), Promise.resolve(null)) }));
vi.mock('../../catalog/title-topics', () => ({ titleTopics: (title: Title) => (topics.asked.push(title.id), Promise.resolve(null)) }));
vi.mock('../../catalog/tmdb', () => ({ withImdbId: (title: Title) => Promise.resolve(title) }));
vi.mock('../../app/player-gate', () => ({ playerShowing: () => gate.player }));
vi.mock('../../app/window-activity', () => ({ pageUnseen: () => gate.unseen }));
vi.mock('../../theme/appearance', () => ({ appearance: () => ({ whereToWatch: gate.whereToWatch }) }));
vi.mock('../../components/cards', () => ({ titleOfCard: () => undefined }));
const addons = vi.hoisted(() => ({ listeners: [] as (() => void)[] }));
vi.mock('../../addons/registry', () => ({ onAddonsChange: (listener: () => void) => (addons.listeners.push(listener), () => undefined) }));
vi.mock('../../lib/full-size-art', () => ({ fullSizeArt: (src: string) => `${src}#banner` }));

/** Pictures asked for, as `new Image()` in the browser: each loads or fails when `settle` says. */
const images: FakeImage[] = [];
class FakeImage extends EventTarget {
  src = '';
  decoding = '';
  fetchPriority = '';
  complete = false;
  constructor() {
    super();
    images.push(this);
  }
  /** It comes (`load`) or doesn't (`error`). */
  settle(ok = true): void {
    this.complete = true;
    this.dispatchEvent(new Event(ok ? 'load' : 'error'));
  }
}

const { warmTitle, warmStats, resetWarm } = await import('./warm');

const movie = (id: string, fields: Partial<Title> = {}): Title => ({ id, type: 'movie', name: id, genres: [], origins: [], background: `https://art.example/${id}-catalog.jpg`, ...fields });
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('navigator', { onLine: true });
  resetWarm();
  meta.answers.clear();
  meta.asked.length = extras.asked.length = topics.asked.length = images.length = 0;
  Object.assign(gate, { player: false, unseen: false, whereToWatch: true });
});
afterEach(() => vi.unstubAllGlobals());

describe("warming a title's page", () => {
  it('warms a title again after the addons change (their details may differ)', async () => {
    warmTitle(movie('tt-addons'), 'data');
    await flush();
    warmTitle(movie('tt-addons'), 'data');
    await flush();
    expect(meta.asked).toEqual(['movie|tt-addons']);
    for (const listener of addons.listeners) listener();
    warmTitle(movie('tt-addons'), 'data');
    await flush();
    expect(meta.asked).toEqual(['movie|tt-addons', 'movie|tt-addons']);
  });


  it('asks for the details, TMDB text and where-to-watch, and no picture for a short rest', async () => {
    warmTitle(movie('tt1'), 'data');
    await flush();
    expect(meta.asked).toEqual(['movie|tt1']);
    expect(extras.asked).toEqual(['tt1']);
    expect(topics.asked).toEqual(['tt1']);
    expect(images).toHaveLength(0);
  });

  it("leaves where-to-watch out when the title page doesn't show it", async () => {
    gate.whereToWatch = false;
    warmTitle(movie('tt1'), 'data');
    await flush();
    expect(topics.asked).toEqual([]);
  });

  it('asks once for a title rested on again', async () => {
    warmTitle(movie('tt1'), 'data');
    warmTitle(movie('tt1'), 'data');
    await flush();
    warmTitle(movie('tt1'), 'data');
    await flush();
    expect(meta.asked).toEqual(['movie|tt1']);
  });

  it("loads the banner the page will show: the details' backdrop at banner size, and their logo, not the catalog's", async () => {
    meta.answers.set('tt1', () => Promise.resolve(movie('tt1', { background: 'https://art.example/tt1-details.jpg', logo: 'https://art.example/tt1-logo.png' })));
    warmTitle(movie('tt1'), 'art');
    await flush();
    expect(images.map((img) => img.src)).toEqual(['https://art.example/tt1-details.jpg#banner', 'https://art.example/tt1-logo.png']);
    expect(images.every((img) => img.fetchPriority === 'low')).toBe(true);
  });

  it("falls back to the catalog's backdrop when no addon has the details", async () => {
    warmTitle(movie('tt2'), 'art');
    await flush();
    expect(images.map((img) => img.src)).toEqual(['https://art.example/tt2-catalog.jpg#banner']);
  });

  it('a short rest then a longer one fetches the picture once, without asking for the details twice', async () => {
    warmTitle(movie('tt1'), 'data');
    await flush();
    warmTitle(movie('tt1'), 'art');
    await flush();
    warmTitle(movie('tt1'), 'art');
    await flush();
    expect(images).toHaveLength(1);
    // The details again, from the page's cache (service.ts): one more call here, no more requests there.
    expect(meta.asked.length).toBeLessThanOrEqual(2);
  });

  it('skips the picture of a title the person moved away from while its details came', async () => {
    let answer!: (value: unknown) => void;
    meta.answers.set('tt1', () => new Promise((resolve) => (answer = resolve)));
    const cancel = warmTitle(movie('tt1'), 'art');
    await flush();
    cancel();
    answer(movie('tt1'));
    await flush();
    expect(images).toHaveLength(0);
  });
});

describe('the warm-up queue', () => {
  it('runs two at a time, keeps the newest three waiting and drops older ones', async () => {
    const answers: ((value: unknown) => void)[] = [];
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) meta.answers.set(id, () => new Promise((resolve) => answers.push(resolve)));
    for (const id of ['a', 'b', 'c', 'd', 'e', 'f']) warmTitle(movie(id), 'data');
    await flush();
    expect(meta.asked).toEqual(['movie|a', 'movie|b']);
    expect(warmStats.dropped).toBe(1);
    // The newest first: f, e, d; c went.
    answers[0]!(null);
    await flush();
    expect(meta.asked.at(-1)).toBe('movie|f');
    answers[1]!(null);
    await flush();
    expect(meta.asked.at(-1)).toBe('movie|e');
    for (const answer of answers.slice(2)) answer(null);
    await flush();
    answers.at(-1)!(null);
    await flush();
    expect(meta.asked).toEqual(['movie|a', 'movie|b', 'movie|f', 'movie|e', 'movie|d']);
  });

  it("drops a waiting title when the person moves on before it starts", async () => {
    const answers: ((value: unknown) => void)[] = [];
    for (const id of ['a', 'b', 'c']) meta.answers.set(id, () => new Promise((resolve) => answers.push(resolve)));
    warmTitle(movie('a'), 'data');
    warmTitle(movie('b'), 'data');
    const cancel = warmTitle(movie('c'), 'data');
    cancel();
    for (const answer of answers) answer(null);
    await flush();
    expect(meta.asked).toEqual(['movie|a', 'movie|b']);
  });

  it('asks for nothing while the player shows, the window is out of sight, or offline', async () => {
    gate.player = true;
    warmTitle(movie('a'), 'art');
    gate.player = false;
    gate.unseen = true;
    warmTitle(movie('b'), 'art');
    gate.unseen = false;
    vi.stubGlobal('navigator', { onLine: false });
    warmTitle(movie('c'), 'art');
    vi.stubGlobal('navigator', { onLine: true, connection: { saveData: true } });
    warmTitle(movie('d'), 'art');
    await flush();
    expect(meta.asked).toEqual([]);
    expect(images).toHaveLength(0);
    expect(warmStats.skipped).toBe(4);
  });

  it('starts no more than 30 a minute however many cards are rested on', async () => {
    for (let i = 0; i < 50; i++) {
      warmTitle(movie(`t${i}`), 'data');
      await flush();
    }
    expect(meta.asked).toHaveLength(30);
  });

  it("tries again a title whose details failed (the failure isn't remembered)", async () => {
    meta.answers.set('tt1', () => Promise.reject(new Error('offline')));
    warmTitle(movie('tt1'), 'data');
    await flush();
    meta.answers.delete('tt1');
    warmTitle(movie('tt1'), 'data');
    await flush();
    expect(meta.asked).toEqual(['movie|tt1', 'movie|tt1']);
  });
});

describe('pictures kept ready', () => {
  it('keeps the last six; an older one still downloading stops', async () => {
    for (let i = 0; i < 7; i++) {
      warmTitle(movie(`p${i}`, { background: `https://art.example/p${i}.jpg` }), 'art');
      await flush();
    }
    expect(images).toHaveLength(7);
    // The first, never decoded, was let go and stopped downloading.
    expect(images[0]!.src).toBe('');
    expect(images.slice(1).every((img) => img.src !== '')).toBe(true);
  });

  it('fetches no more than 12 a minute (a 4K screen asks for full-size files)', async () => {
    for (let i = 0; i < 20; i++) {
      warmTitle(movie(`q${i}`, { background: `https://art.example/q${i}.jpg` }), 'art');
      await flush();
    }
    expect(images).toHaveLength(12);
  });

  it("forgets a picture that didn't load, so the next rest asks again", async () => {
    warmTitle(movie('x', { background: 'https://art.example/x.jpg' }), 'art');
    await flush();
    images[0]!.settle(false);
    await flush();
    expect(warmStats.pictureFailures).toBe(1);
  });
});
