import { expect, it, vi } from 'vitest';

const toast = vi.fn();
const removeDownload = vi.fn(async () => Promise.reject(new Error('locked')));
vi.mock('../../components/toast', () => ({ toast }));
vi.mock('../../i18n', () => ({ t: (k: string) => k, tn: (k: string) => k, locale: () => 'en' }));
vi.mock('../../library/downloads', () => ({
  blockReason: () => '',
  downloadOf: () => ({ id: 'd1', state: 'done' }),
  failureText: (err: unknown) => `couldn't: ${(err as Error).message}`,
  isLiveType: () => false,
  onDownloadProgress: () => () => undefined,
  removeDownload,
}));
vi.mock('../../library/auto-downloads', () => ({ keepNextOf: () => null }));
vi.mock('./actions', () => ({ downloadChoices: () => [] }));
vi.mock('./auto', () => ({ downloadSeason: vi.fn(), seasonEpisodes: () => [], setKeepNextFor: vi.fn() }));
vi.mock('./title-downloads.css', () => ({}));

const { downloadMenuItems } = await import('./title-downloads');

// Deleting a download from a title page's ⋯ menu failed silently (file in use, no permission): the Downloads page's
// own Delete says why.
it('says so when deleting a download from the title menu fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const film = { id: 'tt1', type: 'movie', name: 'Film', genres: [], origins: [] } as unknown as Parameters<typeof downloadMenuItems>[0];
  const remove = downloadMenuItems(film, undefined, {} as Parameters<typeof downloadMenuItems>[2]).find((item) => item.label === 'downloads.menu.delete')!;
  remove.action!();
  await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("couldn't: locked"));
  expect(removeDownload).toHaveBeenCalledWith('d1');
});
