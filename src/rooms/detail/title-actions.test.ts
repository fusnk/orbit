import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

let progress = 0;
let position = 0;
let episodeKind = 'unwatched';
let resuming: string | undefined;
/** Episodes in another state than `episodeKind`. */
let kinds: Record<string, string> = {};
/** What Continue Watching keeps of a title (`watchRecord`). */
let record: { rows: { videoId: string; season: number | null; episode: number | null; position: number }[]; next: { videoId: string; season: number; episode: number } | null; completed: boolean } | undefined;

vi.mock('../../library/watch', () => ({
  movieProgress: () => progress,
  resumePosition: () => position,
  // As the real one: an episode with an air date isn't out yet.
  episodeState: (_title: unknown, _season: number, episode: { id: string; airs?: string }) => (episode.airs ? { kind: 'unaired', airs: episode.airs } : { kind: kinds[episode.id] ?? episodeKind, progress }),
  isWatched: () => false,
  removeFromContinue: () => {},
  resumingVideoId: () => resuming,
  setWatched: () => {},
  watchRecord: () => record,
}));
let startOver = false;
vi.mock('../../library/resume-mode', () => ({ startsOver: () => startOver }));
let airDateHidden = false;
vi.mock('../../library/spoilers', () => ({ hiddenFor: () => ({ title: false, description: false, thumbnail: false, rating: false, airDate: airDateHidden }) }));
let meta: Title | null = null;
vi.mock('../../catalog/service', () => ({ loadMeta: async () => meta }));
vi.mock('./streams', () => ({ playTitle: async () => {} }));
vi.mock('../lists/lists', () => ({ openListPicker: () => {} }));
vi.mock('../collections/picker', () => ({ openCollectionPicker: () => {} }));
vi.mock('../../library/library', () => ({ inLibrary: () => false, toggleLibrary: () => {} }));
const enqueue = vi.fn<(title: unknown, episode: unknown, where: unknown) => Promise<string>>(async () => 'added');
let queued = false;
const dequeueTitle = vi.fn<(id: string) => Promise<string | undefined>>(async () => undefined);
vi.mock('../../library/queue', () => ({ dequeue: () => {}, dequeueTitle, enqueue, episodeQueued: () => false, queueItems: () => [], titleQueued: () => queued }));
const toast = vi.fn();
vi.mock('../../components/toast', () => ({ toast }));
const blocked = new Set<string>();
vi.mock('../../catalog/blocked', () => ({
  MAX_BLOCKED: 250,
  isBlocked: (id: string) => blocked.has(id),
  blockedTitles: () => [...blocked].map((id) => ({ id, type: 'movie', name: id, at: 1 })),
  blockTitle: async (title: { id: string }) => !!blocked.add(title.id),
  unblockTitle: async (id: string) => void blocked.delete(id),
  restoreBlocked: async (entry: { id: string }) => void blocked.add(entry.id),
}));

const { blockItem, nextEpisode, nothingAired, primaryLabel, queueTitle, titleMenu } = await import('./title-actions');

const movie: Title = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] };
const show: Title = { id: 'tt2', type: 'series', name: 'Show', genres: [], origins: [], seasons: [{ number: 1, episodes: [{ id: 'tt2:1:3', number: 3, title: 'Three' }] }] } as Title;

describe('Play button label', () => {
  beforeEach(() => {
    progress = 0;
    position = 0;
    episodeKind = 'unwatched';
  });

  it('says where a movie in progress continues', () => {
    expect(primaryLabel(movie)).toBe('Play');
    progress = 0.36;
    position = 2530;
    expect(primaryLabel(movie)).toBe('Continue at 42:10');
    position = 3725;
    expect(primaryLabel(movie)).toBe('Continue at 1:02:05');
  });

  it('says which episode continues and where', () => {
    expect(primaryLabel(show)).toBe('Play S1 · E3');
    episodeKind = 'in-progress';
    progress = 0.4;
    position = 724;
    expect(primaryLabel(show)).toBe('Continue S1 · E3 at 12:04');
  });

  it('treats another type with episodes (an addon’s "anime") as a show', () => {
    const anime = { ...show, type: 'anime' } as Title;
    expect(primaryLabel(anime)).toBe('Play S1 · E3');
    expect(nothingAired({ ...anime, seasons: [{ number: 1, episodes: [{ id: 'x:1:1', number: 1, title: 'One', airs: 'Mar 3' }] }] } as Title)).toBe(true);
    // Without episodes it plays as a whole.
    expect(primaryLabel({ ...anime, seasons: undefined })).toBe('Play');
  });

  it('falls back to Resume when the spot isn’t known', () => {
    progress = 0.5;
    expect(primaryLabel(movie)).toBe('Resume');
    episodeKind = 'in-progress';
    expect(primaryLabel(show)).toBe('Resume S1 · E3');
  });
});

describe('the episode Play starts', () => {
  const announced: Title = { ...show, id: 'tt3', seasons: [{ number: 1, episodes: [{ id: 'tt3:1:1', number: 1, title: 'One', airs: 'Mar 3' }, { id: 'tt3:1:2', number: 2, title: 'Two', airs: 'Mar 10' }] }] } as Title;
  const airing: Title = { ...show, id: 'tt4', seasons: [{ number: 1, episodes: [{ id: 'tt4:1:1', number: 1, title: 'One' }, { id: 'tt4:1:2', number: 2, title: 'Two', airs: 'Mar 10' }] }] } as Title;
  beforeEach(() => {
    episodeKind = 'unwatched';
  });

  it('is none on a show announced but not yet aired, so Play says so instead of offering one', () => {
    expect(nextEpisode(announced)).toBeUndefined();
    expect(nothingAired(announced)).toBe(true);
    expect(primaryLabel(announced)).toBe('Not yet aired');
  });

  // Dexter: Resurrection, every aired episode watched and E5 out tomorrow, said "Play S1 · E1": a restart.
  it('is none on a show caught up with more still to come, and Play says what’s next instead of restarting', () => {
    episodeKind = 'watched';
    expect(nextEpisode(airing)).toBeUndefined();
    expect(nothingAired(airing)).toBe(true);
    expect(primaryLabel(airing)).toBe('Caught up · S1 · E2 · Mar 10');
    airDateHidden = true;
    try {
      expect(primaryLabel(airing)).toBe('Caught up · next: S1 · E2');
    } finally {
      airDateHidden = false;
    }
  });

  it('is the first one again once a show with nothing more to come is all watched (watching it again)', () => {
    episodeKind = 'watched';
    const ended: Title = { ...show, id: 'tt6', seasons: [{ number: 1, episodes: [{ id: 'tt6:1:1', number: 1, title: 'One' }, { id: 'tt6:1:2', number: 2, title: 'Two' }] }] } as Title;
    expect(nextEpisode(ended)?.episode.number).toBe(1);
    expect(primaryLabel(ended)).toBe('Play S1 · E1');
  });

  it('is the episode being watched again, part-way through, even though it’s marked watched', () => {
    // A rewatch: everything marked watched but one episode later on, and S1 E1 being watched again.
    const rewatch: Title = { ...show, id: 'tt5', seasons: [{ number: 1, episodes: [{ id: 'tt5:1:1', number: 1, title: 'One' }, { id: 'tt5:1:2', number: 2, title: 'Two' }] }] } as Title;
    episodeKind = 'watched';
    kinds = { 'tt5:1:2': 'unwatched' };
    resuming = 'tt5:1:1';
    position = 879;
    try {
      expect(nextEpisode(rewatch)?.episode.id).toBe('tt5:1:1');
      expect(primaryLabel(rewatch)).toBe('Continue S1 · E1 at 14:39');
    } finally {
      resuming = undefined;
      kinds = {};
      position = 0;
    }
  });

  it('leaves a show without an episode list to Play as before', () => {
    expect(nothingAired({ ...show, seasons: undefined })).toBe(false);
  });

  // "Announced, Not Aired": Cinemeta lists a show before any episode is out with an empty episode list. Play said
  // "Play" and asked the addons for the show itself, as if it were a movie.
  it('is none on a show whose details list no episode at all, so Play waits instead of asking for the show as a movie', () => {
    const empty = { ...show, id: 'tt7', seasons: [] } as Title;
    expect(nothingAired(empty)).toBe(true);
    expect(primaryLabel(empty)).toBe('Not yet aired');
    // Its addon names the one video to ask for: that plays.
    expect(nothingAired({ ...empty, defaultVideoId: 'tt7:1' })).toBe(false);
    // An anime film (no episodes) plays as a film.
    expect(nothingAired({ ...empty, type: 'anime' })).toBe(false);
  });
});

// Search's top result, the Home banner, Discover's banner and a card's menu have the catalog's preview of a show (no
// episode list): Play said "Play" while the show's page said "Continue S4 · E3 at 21:50", the episode Play then started.
// With Settings → Playback → Resume on "Start over", Play said "Continue at 42:10", then started from 0:00.
describe('Play button label with Resume set to Start over', () => {
  beforeEach(() => {
    startOver = true;
    position = 2530;
    progress = 0.36;
  });
  afterEach(() => {
    startOver = false;
    episodeKind = 'unwatched';
    record = undefined;
    resuming = undefined;
  });

  it('says Play for a movie part way through', () => {
    expect(primaryLabel(movie)).toBe('Play');
  });

  it('names the episode part way through without where it continues', () => {
    episodeKind = 'in-progress';
    expect(primaryLabel(show)).toBe('Play S1 · E3');
  });

  it('does the same for a show known only from a catalog', () => {
    resuming = 'tt2:1:3';
    record = { rows: [{ videoId: 'tt2:1:3', season: 1, episode: 3, position: 1200 }], next: null, completed: false };
    expect(primaryLabel({ ...show, seasons: undefined } as unknown as Title)).toBe('Play S1 · E3');
  });
});

describe('Play on a show known only from a catalog', () => {
  const preview = { ...show, id: 'tt8', seasons: undefined } as Title;
  afterEach(() => {
    record = undefined;
    resuming = undefined;
  });

  it('says where the episode part way through continues', () => {
    record = { rows: [{ videoId: 'tt8:4:2', season: 4, episode: 2, position: 600 }, { videoId: 'tt8:4:3', season: 4, episode: 3, position: 1310 }], next: { videoId: 'tt8:4:3', season: 4, episode: 3 }, completed: false };
    resuming = 'tt8:4:3';
    expect(primaryLabel(preview)).toBe('Continue S4 · E3 at 21:50');
  });

  it('names the episode up next between episodes', () => {
    record = { rows: [{ videoId: 'tt8:2:4', season: 2, episode: 4, position: 3000 }], next: { videoId: 'tt8:2:5', season: 2, episode: 5 }, completed: false };
    expect(primaryLabel(preview)).toBe('Play S2 · E5');
  });

  it('says Play for a show not started', () => {
    expect(primaryLabel(preview)).toBe('Play');
  });
});

describe('queueing a title', () => {
  beforeEach(() => {
    episodeKind = 'unwatched';
    meta = null;
    enqueue.mockClear();
  });

  it('queues the episode Play would start for another type with episodes (an addon’s "anime")', async () => {
    const anime = { ...show, type: 'anime' } as Title;
    await queueTitle(anime, 'end');
    expect(enqueue.mock.calls[0]?.[1]).toMatchObject({ season: 1, number: 3, videoId: 'tt2:1:3' });
    // From a card, whose preview has no episode list.
    meta = anime;
    await queueTitle({ ...anime, seasons: undefined }, 'end');
    expect(enqueue.mock.calls[1]?.[1]).toMatchObject({ season: 1, number: 3 });
  });

  it('queues a movie, or another type without episodes, whole', async () => {
    await queueTitle(movie, 'end');
    meta = { ...movie, id: 'ch1', type: 'tv' };
    await queueTitle({ ...movie, id: 'ch1', type: 'tv' }, 'end');
    expect(enqueue.mock.calls.map((call) => call[1])).toEqual([null, null]);
  });

  // queue.ts says "Couldn't save your queue" itself; "Added to your queue" over it claimed the opposite.
  it('says nothing more when the queue could not be saved', async () => {
    toast.mockClear();
    enqueue.mockResolvedValueOnce('failed');
    await queueTitle(movie, 'end');
    enqueue.mockResolvedValueOnce('failed');
    await queueTitle(movie, 'next');
    expect(toast).not.toHaveBeenCalled();
    await queueTitle(movie, 'end');
    expect(toast).toHaveBeenCalledWith('Added Film to your queue');
  });

  it('says a title left the queue only when that was saved', async () => {
    queued = true;
    toast.mockClear();
    const remove = () => titleMenu(movie, { play: () => {} }).find((item) => item.label === 'Remove from queue')!.action();
    dequeueTitle.mockResolvedValueOnce('failed');
    remove();
    await new Promise((resolve) => setTimeout(resolve));
    expect(toast).not.toHaveBeenCalled();
    remove();
    await new Promise((resolve) => setTimeout(resolve));
    expect(toast).toHaveBeenCalledWith('Removed Film from your queue');
    queued = false;
  });
});

describe('Shuffle in the title menu', () => {
  const labels = (title: Title) => titleMenu(title, { play: () => {}, shuffle: () => {} }).map((item) => item.label);

  it('is offered for a show, an anime addon\'s "anime" show included, and not for a movie', () => {
    expect(labels(show)).toContain('Shuffle');
    expect(labels({ ...show, id: 'kitsu:1', type: 'anime' })).toContain('Shuffle');
    expect(labels(movie)).not.toContain('Shuffle');
  });
});

describe('Mark as watched in the title menu', () => {
  const labels = (title: Title) => titleMenu(title, { play: () => {} }).map((item) => item.label);

  // An anime show (Kitsu, MAL: typed "anime") was offered the film's Mark as watched, which marked it finished as a
  // whole and dropped it from Continue Watching; an anime film keeps it.
  it("is a film's, an anime film's, and not a show's (an anime one included)", () => {
    expect(labels(movie)).toContain('Mark as watched');
    expect(labels(show)).not.toContain('Mark as watched');
    expect(labels({ ...show, id: 'kitsu:1', type: 'anime' })).not.toContain('Mark as watched');
    expect(labels({ ...movie, id: 'kitsu:2', type: 'anime', seasons: [] })).toContain('Mark as watched');
  });
});

describe('Block in the title menu', () => {
  const item = (label: string) => [blockItem(movie)].find((i) => i.label === label);

  it('blocks a title, with Undo, and offers Unblock once it is blocked', async () => {
    blocked.clear();
    toast.mockClear();
    item('Block')!.action();
    await vi.waitFor(() => expect(blocked.has('tt1')).toBe(true));
    expect(toast).toHaveBeenCalledWith('“Film” is blocked and won’t show up in Orbit again.', expect.objectContaining({ action: expect.objectContaining({ label: 'Undo' }) }));
    expect(item('Block')).toBeUndefined();
    item('Unblock')!.action();
    await vi.waitFor(() => expect(blocked.has('tt1')).toBe(false));
  });
});
