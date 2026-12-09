import { describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

// Gotham S1 E1 stopped at 22:22 of a 50:04 file: 28 minutes are left, though the show says its episodes run 45.
vi.mock('../../library/watch', () => ({
  episodeState: () => ({ kind: 'in-progress', progress: 1342 / 3004 }),
  movieProgress: () => 0,
  isWatched: () => false,
  minutesLeft: (id: string) => (id === 'tt2:1:1' ? 28 : id === 'tt3:2:4' ? 12 : undefined),
  resumingVideoId: (id: string) => (id === 'tt3' ? 'tt3:2:4' : undefined),
  watchRecord: () => undefined,
}));
// Caught up with the next episode still to come (or none out yet): nothing for Play to start.
let waiting = false;
vi.mock('./title-actions', () => ({
  nextEpisode: (title: Title) => (waiting ? undefined : { season: 1, episode: title.seasons![0]!.episodes[0]! }),
  nothingAired: () => waiting,
  primaryLabel: () => 'Continue S1 · E1 at 22:22',
}));

// Settings → Playback → Resume.
let startOver = false;
vi.mock('../../library/resume-mode', () => ({ startsOver: () => startOver }));

const { primaryAction, minutesToWatch, minutesLeftOf } = await import('./showcase-hero');

const show = { id: 'tt2', type: 'series', name: 'Show', genres: [], origins: [], runtime: '45 min', seasons: [{ number: 1, episodes: [{ id: 'tt2:1:1', number: 1, title: 'Pilot' }] }] } as unknown as Title;

describe('the Play button on a title in progress', () => {
  it("says what's left of the file playing, as Continue Watching does", () => {
    expect(primaryAction(show).sub).toBe('28 min left');
    expect(minutesToWatch(show)).toBe(28);
  });
});

describe('minutes left of a season with an episode part way through', () => {
  it('counts that episode by its own file, as Continue Watching does, not the listed runtime', () => {
    expect(minutesLeftOf(show, [{ season: 1, episode: show.seasons![0]!.episodes[0]! }])).toBe(28);
  });
});

// Tonight's shows after a restart come from Continue Watching alone, with no episode list.
const bare = { id: 'tt3', type: 'series', name: 'Bare', genres: [], origins: [], runtime: '45 min' } as unknown as Title;

describe('the Play button on a show with no episode list yet', () => {
  it('continues where Continue Watching left it, not Play and the full runtime', () => {
    expect(primaryAction(bare)).toEqual({ label: 'Continue S1 · E1 at 22:22', sub: '12 min left' });
    expect(minutesToWatch(bare)).toBe(12);
  });
});

// With Resume on "Start over" the player starts at 0:00: Play's label says "Play" (title-actions), and the
// line under it and "Ends at" mustn't count only what's left of where it stopped.
describe('the Play button with Resume set to Start over', () => {
  it("says nothing of what's left, and counts the whole episode", () => {
    startOver = true;
    try {
      expect(primaryAction(show).sub).toBeUndefined();
      expect(minutesToWatch(show)).toBe(45);
      expect(primaryAction(bare).sub).toBeUndefined();
      expect(minutesToWatch(bare)).toBe(45);
    } finally {
      startOver = false;
    }
  });
});

// Play waits ("Caught up · S1 · E5 · Airs tomorrow", "Not yet aired"): "Ends at" said when a whole episode would end.
describe('a show with nothing out to play', () => {
  it('has no minutes to watch, so nothing ends and Tonight has no time for it', () => {
    waiting = true;
    try {
      expect(minutesToWatch(show)).toBe(0);
      startOver = true;
      expect(minutesToWatch(show)).toBe(0);
    } finally {
      waiting = false;
      startOver = false;
    }
  });
});
