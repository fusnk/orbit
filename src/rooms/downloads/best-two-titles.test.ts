import { expect, it, vi } from 'vitest';

// Sources are looked for until the test answers: both presses happen while the first is still looking.
const answers: ((sources: unknown[]) => void)[] = [];
const rankedSources = vi.fn<(title: { id: string }) => Promise<unknown[]>>(() => new Promise((resolve) => answers.push(resolve)));

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock('../../catalog/service', () => ({ loadMeta: vi.fn(), loadSubtitles: vi.fn(), streamRequest: () => ({ id: 'x' }) }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../i18n', () => ({ t: (k: string) => k }));
vi.mock('../../lib/ipc', () => ({ settings: { get: vi.fn(async () => '') } }));
vi.mock('../../library/downloads', () => ({
  blockReason: () => '',
  downloadBlock: () => null,
  downloadCandidates: (ranked: unknown[]) => ranked,
  downloadedSource: vi.fn(),
  downloadOf: () => undefined,
  episodeOf: vi.fn(),
  failureText: () => '',
  isWrongContent: () => false,
  loadDownloads: async () => undefined,
  onDownloadsChange: () => () => undefined,
  onDownloadProgress: () => () => undefined,
  parseMaxQuality: () => null,
  QUALITY_KEY: 'q',
  streamIdentity: async () => null,
}));
vi.mock('../../library/snapshot', () => ({ snapshot: (title: unknown) => title }));
vi.mock('../detail/page-left', () => ({ pageLeft: () => () => false }));
vi.mock('../detail/ranking-prefs', () => ({ torrentMode: () => 'off' }));
vi.mock('../detail/streams', () => ({ openStreams: vi.fn(), rankedSources, subtitlesOf: () => [] }));
vi.mock('../player', () => ({ openPlayer: vi.fn() }));
vi.mock('../player/preferred-language', () => ({ LANGUAGE_SETTINGS: { subtitle: 's' }, mpvLanguages: () => '', parseLanguages: () => [] }));

const { downloadBest } = await import('./actions');

const film = (id: string) => ({ id, type: 'movie', name: id, genres: [], origins: [] }) as never;

it('"Best source" on a second title still looks while the first is looking, and a second press on the same title does nothing', async () => {
  const first = downloadBest(film('tt1'));
  void downloadBest(film('tt1'));
  const second = downloadBest(film('tt2'));
  await vi.waitFor(() => expect(rankedSources).toHaveBeenCalledTimes(2));
  for (const answer of answers) answer([]);
  await Promise.all([first, second]);
  expect(rankedSources.mock.calls.map(([title]) => title.id)).toEqual(['tt1', 'tt2']);
});
