/**
 * What's on, for a live channel: a live stream has no timeline, so the bar
 * shows the programme in its place, how far through it is, and what's next.
 * The tuning screen shows the same programme (see index.ts `renderRequest`).
 * Looked up again each minute, and when the channel changes.
 */
import { t } from '../../i18n';
import { h } from '../../lib/dom';
import { tvGuide, type TvChannel, type TvGuide } from '../../live/iptv';
import { clock, progressOf } from '../../live/surf';
import type { PlayRequest } from './index';

const REFRESH_MS = 60_000;

/** The channel a live address plays (`orbit-tv://source/key`). */
export function channelOf(url: string): { source: string; key: string } | null {
  const match = /^orbit-tv:\/\/([^/?#]+)\/([^?#]+)$/.exec(url);
  return match ? { source: match[1]!, key: match[2]! } : null;
}

export function createLiveStrip(onGuide: (guide: TvGuide | null) => void = () => {}) {
  const title = h('span', { class: 'live-strip-title' });
  const times = h('span', { class: 'live-strip-times' });
  const fill = h('span', { class: 'live-strip-fill' });
  const track = h('span', { class: 'live-strip-track', 'aria-hidden': 'true' }, fill);
  const next = h('span', { class: 'live-strip-next' });
  const element = h('div', { class: 'player-live-strip' }, h('span', { class: 'live-strip-now' }, h('span', { class: 'live-strip-label' }, t('browse.live.now')), title), track, times, next);
  element.hidden = true;

  let playing = '';
  let guide: TvGuide | null = null;
  let timer: number | undefined;

  function draw(): void {
    const now = guide?.now ?? null;
    element.hidden = !now;
    if (!now) return;
    title.textContent = now.title;
    title.title = now.title;
    times.textContent = `${clock(now.start)}–${clock(now.stop)}`;
    fill.style.setProperty('--fraction', String(progressOf(now)));
    const after = guide?.next;
    next.textContent = after ? t('browse.live.next', { time: clock(after.start), title: after.title }) : '';
    next.hidden = !after;
  }

  async function look(channel: { source: string; key: string }, wanted: string): Promise<void> {
    const [found] = await tvGuide([channel as TvChannel]).catch(() => [] as TvGuide[]);
    if (wanted !== playing) return;
    guide = found ?? null;
    draw();
    onGuide(guide);
  }

  return {
    element,
    guide: () => guide,
    /** The request playing: a live channel's programme is looked up; anything else hides the strip. */
    follow(request: PlayRequest): void {
      const channel = request.live ? channelOf(request.source.url) : null;
      const id = channel ? `${channel.source}/${channel.key}` : '';
      if (id === playing) return;
      playing = id;
      guide = null;
      window.clearInterval(timer);
      timer = undefined;
      draw();
      onGuide(null);
      if (!channel) return;
      void look(channel, id);
      timer = window.setInterval(() => void look(channel, id), REFRESH_MS);
    },
    stop(): void {
      playing = '';
      window.clearInterval(timer);
      timer = undefined;
    },
  };
}
