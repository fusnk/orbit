/**
 * Notes in the log file (Settings → General → Backup & help → "Open log
 * folder") each time the window stalls while someone's using it, with where
 * they were and what held it up, so a hitch too rare to show on demand can
 * still be traced afterwards:
 *
 * - a frame the page took long over (Chromium's long animation frames): the
 *   scripts that ran in it, and how long style, layout and drawing took;
 * - frames that stopped coming although the page wasn't busy: the stall was
 *   in drawing or the GPU, outside anything the page ran.
 *
 * Frames are only counted for a moment after a click, key or scroll, so an
 * idle window isn't kept drawing. Nothing about titles or addresses is
 * written: pages are named by their ids, scripts by their file and function.
 */
import { isMac } from '../lib/platform';
import { reportError } from './errors';

/** A frame at least this long is noted: well past anything someone would read as smooth. */
export const STALL_MS = 250;
/** How long frames are counted after someone clicks, presses a key or scrolls. */
const WATCH_MS = 2500;
/** At most one note this often, so a bad stretch doesn't fill the log. */
const GAP_MS = 5000;

/** What a long animation frame (PerformanceLongAnimationFrameTiming) says, as far as it's used here. */
export interface SlowFrame {
  startTime: number;
  duration: number;
  blockingDuration?: number;
  renderStart?: number;
  styleAndLayoutStart?: number;
  scripts?: readonly { invoker?: string; sourceURL?: string; sourceFunctionName?: string; duration: number }[];
}

/** Where someone is: the page shown, the Settings category if that's it, and the Look's layout. */
export function whereNow(doc: Document = document): string {
  const shown = doc.querySelector<HTMLElement>('.outlet > .view-shown');
  const page = [...(shown?.classList ?? [])].find((name) => name !== 'room' && name !== 'view-shown') ?? 'none';
  const category = shown?.matches('.settings') ? doc.querySelector<HTMLElement>('.settings-nav-item.active')?.dataset.category : undefined;
  const root = doc.documentElement.dataset;
  return [category ? `${page}/${category}` : page, `nav ${root.nav ?? '?'}`, `theme ${root.themeStyle ?? root.theme ?? '?'}`, `effects ${root.effects ?? '?'}`].join(', ');
}

const file = (url = '') => url.split(/[?#]/)[0]!.split('/').pop() || 'page';

/** One line for a slow frame: its length, then where the time went. */
export function describeFrame(frame: SlowFrame): string {
  const end = frame.startTime + frame.duration;
  const parts: string[] = [];
  const since = (start = end) => Math.round(end - (start || end));
  if (since(frame.styleAndLayoutStart)) parts.push(`style+layout ${since(frame.styleAndLayoutStart)} ms`);
  if (since(frame.renderStart)) parts.push(`render ${since(frame.renderStart)} ms`);
  const scripts = [...(frame.scripts ?? [])].sort((a, b) => b.duration - a.duration).slice(0, 3);
  // "fn in file", not "fn@file": the log file would take that for an email address and hide it.
  for (const s of scripts) parts.push(`${s.invoker ?? 'script'} ${s.sourceFunctionName || '(anonymous)'} in ${file(s.sourceURL)} ${Math.round(s.duration)} ms`);
  return `${Math.round(frame.duration)} ms frame${parts.length ? ` (${parts.join('; ')})` : ''}`;
}

/** On a Mac, a frame gap at least this long is the window having been hidden (see `tick`). */
const MAC_HIDDEN_MS = 5000;

/** Starts noting stalls. `log`, `now` and `mac` are for tests. */
export function installStallLog(log: (message: string) => void = (message) => reportError('Window stalled', message, 'warn'), now = () => performance.now(), mac = isMac): () => void {
  let lastNote = -Infinity;
  const note = (message: string) => {
    if (now() - lastNote < GAP_MS) return;
    lastNote = now();
    log(`${message} on ${whereNow()}`);
  };

  let watchFrom = Infinity;
  let watchUntil = 0;
  let frame = 0;
  let last = 0;
  /** Slow frames seen lately, so a gap in frames they explain isn't noted twice. */
  const slow: SlowFrame[] = [];
  let observer: PerformanceObserver | null = null;
  if (PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
    observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as SlowFrame[]) {
        // Only while someone's using the window: startup and background work aren't what they felt.
        if (entry.duration < STALL_MS || entry.startTime + entry.duration < watchFrom || entry.startTime > watchUntil) continue;
        slow.push(entry);
        if (slow.length > 20) slow.shift();
        note(describeFrame(entry));
      }
    });
    observer.observe({ type: 'long-animation-frame', buffered: false });
  }

  const tick = (time: number) => {
    const gap = time - last;
    // A hidden window (minimised, in the tray) draws nothing on purpose. A Mac's WebView doesn't always say it
    // was hidden (closed to the menu bar with Cmd+W, then back): a gap of many seconds there is that, not a stall.
    if (last && gap >= STALL_MS && !document.hidden && !(mac && gap >= MAC_HIDDEN_MS)) {
      const from = last;
      // A moment later, once the page's own slow frame (if it was the page) has been reported.
      window.setTimeout(() => {
        const busy = slow.some((f) => f.startTime < time && f.startTime + f.duration > from);
        if (!busy) note(`No frame for ${Math.round(gap)} ms with the page idle (drawing or the GPU stalled)`);
      }, 1000);
    }
    last = time;
    frame = now() < watchUntil ? requestAnimationFrame(tick) : 0;
  };
  const watch = () => {
    if (now() > watchUntil) watchFrom = now();
    watchUntil = now() + WATCH_MS;
    if (frame) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  };
  const events = ['pointerdown', 'keydown', 'wheel'] as const;
  for (const type of events) window.addEventListener(type, watch, { capture: true, passive: true });
  return () => {
    observer?.disconnect();
    for (const type of events) window.removeEventListener(type, watch, { capture: true });
    if (frame) cancelAnimationFrame(frame);
  };
}
