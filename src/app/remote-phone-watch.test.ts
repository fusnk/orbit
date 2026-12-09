import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoked: [string, Record<string, unknown>][] = [];
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (cmd: string, args: Record<string, unknown>) => void invoked.push([cmd, args]) }));
vi.mock('../catalog/parental', () => ({
  allowedTitles: async (titles: { id: string }[]) => titles.filter((title) => !title.id.startsWith('blocked')),
  verdictFor: async (title: { id: string }) => (title.id.startsWith('blocked') ? 'blocked' : 'allowed'),
}));
vi.mock('../catalog/service', () => ({ usableAddons: async () => [], loadMeta: async () => null }));
vi.mock('../catalog/tmdb', () => ({ tmdbConnected: async () => false }));
vi.mock('../catalog/titles', () => ({ browsableCatalogs: () => [], displayYear: (year?: string) => year, runtimeLabel: (runtime?: string) => runtime }));
vi.mock('../components/toast', () => ({ toast: () => {} }));
vi.mock('../i18n', () => ({ t: (key: string) => key }));
vi.mock('../library/library', () => ({ inLibrary: () => false, toggleLibrary: async () => true }));
vi.mock('../rooms/discover/surprise', () => ({ quickSurprise: async () => ({ pick: null, failed: false }) }));
vi.mock('../rooms/home/chip-rows', () => ({ moodChips: async () => ({ region: '', chips: [] }) }));
vi.mock('../rooms/home/feeds', () => ({ HOME_FEEDS_KNOWN: 'home-feeds-known', homeFeeds: () => null }));
vi.mock('./remote-find', () => ({ findTitles: async () => ({ titles: [show('show-1'), film('film-1')], failed: false }) }));

const recordProgress = vi.fn();
vi.mock('../library/watch', () => ({ recordProgress: (...args: unknown[]) => recordProgress(...args), resumePosition: () => 754 }));
vi.mock('../lib/ipc', () => ({ settings: { get: async (key: string) => ({ 'player.audio-language': 'en', 'player.subtitle-language': ['en'] })[key] } }));
vi.mock('../rooms/player/preferred-language', () => ({
  LANGUAGE_SETTINGS: { audio: 'player.audio-language', subtitle: 'player.subtitle-language', forcedOnly: 'player.subtitle-forced-only' },
  parseAudioLanguage: (value: unknown) => (typeof value === 'string' ? value : ''),
  parseLanguages: (value: unknown) => (Array.isArray(value) ? value : []),
  mpvLanguages: (keys: string | string[]) => [keys].flat().map((key) => `${key},${key}g`).join(','),
}));
const resolveSources = vi.fn();
vi.mock('../rooms/detail/streams', () => ({ resolveSources: (...args: unknown[]) => resolveSources(...args) }));
vi.mock('../rooms/detail/title-actions', () => ({ nextEpisode: () => undefined }));
let torrents = 'off';
vi.mock('../rooms/detail/ranking-prefs', () => ({ torrentMode: () => torrents }));
vi.mock('../lib/torrent-files', () => ({ episodeHint: (_title: unknown, episode?: { season: number; episode: { number: number } }) => (episode ? { season: episode.season, episode: episode.episode.number } : undefined) }));

function film(id: string) {
  return { id, type: 'movie', name: id, genres: [], origins: [] };
}
function show(id: string) {
  return { id, type: 'series', name: id, genres: [], origins: [], seasons: [{ number: 1, episodes: [{ id: `${id}:1:1`, number: 1, name: 'Pilot' }, { id: `${id}:1:2`, number: 2, name: 'Two' }] }] };
}

let runPicker: typeof import('./remote-picker').runPicker;
let phoneProgress: typeof import('./remote-picker').phoneProgress;
const sent = (cmd: string) => invoked.filter(([name]) => name === cmd).map(([, args]) => args);
const play = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  ({ runPicker, phoneProgress } = await import('./remote-picker'));
  invoked.length = 0;
  recordProgress.mockClear();
  resolveSources.mockReset();
  torrents = 'off';
  // A search for the phone fills the search shelf (request 1).
  await runPicker({ kind: 'find', id: 1, query: 'x' }, play);
});

const ask = (index: number, season: number | null, episode: number | null) => runPicker({ kind: 'sources', id: 7, from: 'search', shelf: 1, row: 0, index, season, episode }, play);

describe('watching on the phone', () => {
  it('a search fills the search shelf', () => {
    expect(sent('remote_picker_titles')[0]).toMatchObject({ shelf: 'search', id: 1, failed: false });
  });

  it('sends a show episode’s web sources, its resume point and Orbit’s languages, and no downloads', async () => {
    resolveSources.mockResolvedValue([
      { label: '1080p', meta: 'HEVC', addon: 'A', url: 'https://debrid.example/f.mkv', headers: { 'User-Agent': 'x' } },
      { label: 'Downloaded', meta: '', addon: 'Orbit', url: 'orbit-download://3' },
      { label: '4K', meta: 'Torrent', addon: 'T', url: 'magnet:?xt=urn:btih:abc' },
    ]);
    await ask(0, 1, 2);
    const [title, episode] = resolveSources.mock.calls[0] as [{ id: string }, { season: number; episode: { number: number } }];
    expect([title.id, episode.season, episode.episode.number]).toEqual(['show-1', 1, 2]);
    const [answer] = sent('remote_phone_sources');
    expect(answer).toMatchObject({ id: 7, resume: 754, failed: false, languages: { audio: 'en,eng', subtitles: 'en,eng', forcedOnly: false } });
    // Torrents only when they're allowed (off here).
    expect((answer!.sources as { url: string }[]).map((s) => s.url)).toEqual(['https://debrid.example/f.mkv']);
  });

  it('offers torrents when they’re allowed, with the episode to pick from a pack', async () => {
    torrents = 'share';
    resolveSources.mockResolvedValue([{ label: '4K', meta: 'Torrent', addon: 'T', url: 'magnet:?xt=urn:btih:abc' }]);
    await ask(0, 1, 1);
    expect(sent('remote_phone_sources')[0]!.sources).toEqual([{ label: '4K', meta: 'Torrent', addon: 'T', url: 'magnet:?xt=urn:btih:abc', headers: null, torrent: { upload: true, episode: { season: 1, episode: 1 } } }]);
  });

  it('records the phone’s progress on the movie or episode the sources were for', async () => {
    resolveSources.mockResolvedValue([]);
    await ask(0, 1, 2);
    phoneProgress(7, 600, 2400);
    const [title, episode, position, duration] = recordProgress.mock.calls[0] as [{ id: string }, { episode: { id: string } }, number, number];
    expect([title.id, episode.episode.id, position, duration]).toEqual(['show-1', 'show-1:1:2', 600, 2400]);
    // Another request's progress (one never asked for) records nothing.
    phoneProgress(8, 600, 2400);
    expect(recordProgress).toHaveBeenCalledTimes(1);
  });

  it('a show’s episode that isn’t listed finds nothing', async () => {
    await ask(0, 3, 9);
    expect(resolveSources).not.toHaveBeenCalled();
    expect(sent('remote_phone_sources')[0]).toMatchObject({ failed: true, sources: [] });
  });
});
