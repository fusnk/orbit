import { describe, expect, it, vi } from 'vitest';
import type { Title } from '../../catalog/titles';

// A film stopped at 40% (50 of 125 min left).
vi.mock('../../library/watch', () => ({
  episodeState: () => ({ kind: 'unwatched' }),
  isWatched: () => false,
  minutesLeft: () => 75,
  movieProgress: () => 0.4,
}));
vi.mock('./showcase-hero', () => ({ primaryAction: () => ({ label: 'Play' }), resumeProgress: () => null }));
vi.mock('./title-actions', () => ({ nextEpisode: () => undefined, nothingAired: () => false, playIcon: () => null }));
// Settings → Playback → Resume.
let startOver = false;
vi.mock('../../library/resume-mode', () => ({ startsOver: () => startOver }));

const { resumeState } = await import('./panel-hero');

const film = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [], runtime: '125 min' } as unknown as Title;

describe("the Panel title page's Resume and progress line", () => {
  it('show where a film stopped', () => {
    expect(resumeState(film)).toEqual({ progress: 0.4, left: 75 });
  });

  // Play starts the film from 0:00 then: it said "Resume" over a line saying 75 min left.
  it('stay away with Resume set to Start over', () => {
    startOver = true;
    try {
      expect(resumeState(film)).toBeNull();
    } finally {
      startOver = false;
    }
  });
});
