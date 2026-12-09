/** What a download's own button says of it (title pages): its share done, or what it's doing. */
import { locale, t } from '../../i18n';
import { hourLabel } from '../../library/download-schedule';
import { formatBytes, waitingForWindow, type DownloadItem } from '../../library/downloads';

export const percent = (item: DownloadItem, short = false) => {
  // A download that never said its size: how much has come so far.
  if (!item.totalBytes) return short || !item.doneBytes ? '…' : formatBytes(item.doneBytes);
  // Whole percents, rounded down (from the bytes: 0.29 * 100 is 28.999…): rounded, 99.6% said "100%" while the
  // last of it was still coming.
  return new Intl.NumberFormat(locale(), { style: 'percent' }).format(Math.min(100, Math.floor((item.doneBytes * 100) / item.totalBytes)) / 100);
};

/**
 * "Downloading 40%" while it runs; otherwise what it's doing ("Paused", "Link expired"), and "Waiting for
 * 01:00" outside Settings → Downloads → "Only download between", as the Downloads page says.
 */
export function progressText(item: DownloadItem): string {
  const waitFor = item.state === 'queued' ? waitingForWindow(item) : null;
  if (waitFor) return t('downloads.schedule.waiting', { time: hourLabel(waitFor.start) });
  // Waiting its turn (only a few run at once) isn't downloading: "Waiting", as the Downloads page says.
  return item.state === 'running' ? t('downloads.action.downloading', { percent: percent(item) }) : t(`downloads.state.${item.state}`);
}
