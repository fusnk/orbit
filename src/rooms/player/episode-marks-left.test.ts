import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Episode, Title } from '../../catalog/titles';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async (cmd: string) => (cmd === 'watch_list' ? { titles: [], progress: [] } : undefined)) }));
vi.mock('../../catalog/service', () => ({ loadMeta: vi.fn() }));

const { episodeState, loadWatch, recordProgress, minutesLeft } = await import('../../library/watch');
const { minutesLeftLabel } = await import('./episode-marks');

const ep: Episode = { id: 'tt5:1:1', number: 1, title: 'Pilot' };
// Listed as 22 minutes, but this file runs 40.
const show: Title = { id: 'tt5', type: 'series', name: 'Show', genres: [], origins: [], runtime: '22 min', seasons: [{ number: 1, episodes: [ep] }] };

beforeEach(async () => {
  await loadWatch();
});

describe('minutes left of an episode part way through', () => {
  it('the player’s Episodes panel says what Continue Watching says (its own file), not the listed runtime', () => {
    recordProgress(show, { season: 1, episode: ep }, 600, 2400);
    const state = episodeState(show, 1, ep);
    expect(minutesLeft(ep.id)).toBe(30);
    expect(minutesLeftLabel(show, state, ep.id)).toMatch(/\b30\b/);
  });

});
