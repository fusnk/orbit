import { expect, it, vi } from 'vitest';

// Each episode's source is still being found until the test answers.
const answers: (() => void)[] = [];
const queueBest = vi.fn<(title: { id: string }) => Promise<unknown>>(() => new Promise((resolve) => answers.push(() => resolve({ kind: 'queued' }))));

vi.stubGlobal('navigator', { onLine: true });
vi.mock('../../catalog/service', () => ({ loadMeta: vi.fn() }));
vi.mock('../../components/toast', () => ({ toast: vi.fn() }));
vi.mock('../../i18n', () => ({ t: (k: string) => k, tn: (k: string) => k, locale: () => 'en' }));
vi.mock('../../lib/ipc', () => ({ settings: { get: vi.fn(async () => 2), set: vi.fn(async () => undefined) } }));
vi.mock('../../library/profiles', () => ({ profileSetting: vi.fn(async () => ({ key: 'k', value: {} })) }));
vi.mock('../../library/downloads', () => ({ allDownloads: () => [], downloadOf: () => undefined, failureText: () => '', removeDownload: vi.fn(), storage: async () => ({ folder: 'D:/x' }) }));
vi.mock('../../library/watch', () => ({ onWatchSaved: () => undefined, watchRecord: () => undefined }));
vi.mock('../player', () => ({ playerOpen: () => false }));
vi.mock('./actions', () => ({ queueBest }));

const { downloadSeason } = await import('./auto');

const show = (id: string) =>
  ({ id, type: 'series', name: id, genres: [], origins: [], seasons: [{ number: 1, episodes: [1, 2].map((n) => ({ id: `${id}:1:${n}`, number: n, title: `E${n}`, released: '2020-01-01T00:00:00.000Z' })) }] }) as never;

it('"Download season" on a second show starts while the first is still being queued, and a second press on the same season does nothing', async () => {
  const first = downloadSeason(show('tt1'), 1);
  // Minutes later, the first season still finding sources: the same season again, then another show's.
  await vi.waitFor(() => expect(queueBest).toHaveBeenCalledTimes(1));
  void downloadSeason(show('tt1'), 1);
  const second = downloadSeason(show('tt2'), 1);
  await vi.waitFor(() => expect(queueBest.mock.calls.map(([title]) => title.id)).toEqual(['tt1', 'tt2']));
  while (answers.length) answers.shift()!();
  await vi.waitFor(async () => {
    while (answers.length) answers.shift()!();
    await Promise.race([Promise.all([first, second]), new Promise((r) => setTimeout(r, 5))]);
    expect(queueBest).toHaveBeenCalledTimes(4);
  });
});
