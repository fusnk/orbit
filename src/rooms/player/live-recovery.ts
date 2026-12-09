/**
 * Keeping a live channel on air. When its stream drops (mpv reaches an end, or
 * buffers on for the stall limit), won't open, shows no picture in time, or
 * keeps stuttering, the player lets go of the provider's connection, waits,
 * and opens it again, or moves to another feed of the same channel (see
 * live/feeds.ts). Only past all of that does the error show.
 *
 * What it waits for, and why (learned on Relay, the Shield's IPTV player):
 * - Many providers allow one connection per login. The old connection is
 *   closed before the new one is asked for (mpv stops first), or the reconnect
 *   looks like a second login and is refused.
 * - A provider that refuses has often not yet seen the old connection go: it
 *   is tried again quietly after 5, 15 and 30 seconds rather than at once.
 * - Only an empty buffer counts (mpv pauses for the cache once it has run
 *   dry): a hiccup it plays through is left alone.
 */
import { t } from '../../i18n';
import { tvChannels, type TvChannel } from '../../live/iptv';
import { otherFeeds } from '../../live/feeds';
import { channelOf } from './live-strip';
import type { PlayRequest } from './index';
import type { PlayableSource } from './panels';

/** After a drop, the first reconnect waits this long: the provider sees the old connection go. */
export const FIRST_RECONNECT_MS = 1_000;
/** A feed that keeps failing is tried again after these waits (Relay's numbers). */
export const QUIET_RETRIES_MS = [5_000, 15_000, 30_000] as const;
/** Another feed of the channel is opened after this wait. */
export const FEED_WAIT_MS = 5_000;
/** A stuttering feed gives way to another this soon. */
const STUTTER_WAIT_MS = 1_000;
/** No picture this long after asking for a channel counts as a failure to open. */
export const LIVE_START_TIMEOUT_MS = 20_000;
/** Drops within this window are counted: a feed that keeps dropping gives way to another, and past `MAX_DROPS` the channel is down. */
export const DROP_WINDOW_MS = 5 * 60_000;
export const FLAKY_DROPS = 3;
export const MAX_DROPS = 6;

export type Trouble = 'dropped' | 'failed' | 'stuttered';
/** An open to make: after `wait` ms, the source at `feed` (an index into the request's sources). */
export interface Step {
  wait: number;
  feed: number;
}

/**
 * The opens to try, in order, for trouble with the feed at `current` of
 * `count` sources (the channel's feeds), with `drops` drops in the window.
 * Empty: nothing to do (a stutter with no other feed plays on).
 */
export function plan(trouble: Trouble, current: number, count: number, drops = 0): Step[] {
  const others = Array.from({ length: count }, (_, i) => i).filter((i) => i !== current);
  const [soon, later, last] = QUIET_RETRIES_MS.map((wait): Step => ({ wait, feed: current })) as [Step, Step, Step];
  const again = [soon, later, last];
  const feeds = (wait: number) => others.map((feed) => ({ wait, feed }));
  if (trouble === 'stuttered') return others.length ? [...feeds(STUTTER_WAIT_MS), ...again] : [];
  if (trouble === 'failed') return [soon, ...feeds(FEED_WAIT_MS), later, last];
  // Dropped: once more at once, unless this feed keeps dropping and there's another.
  if (drops >= FLAKY_DROPS && others.length) return [...feeds(FEED_WAIT_MS), ...again];
  return [{ wait: FIRST_RECONNECT_MS, feed: current }, soon, ...feeds(FEED_WAIT_MS), later, last];
}

export interface LiveHost {
  request(): PlayRequest;
  /** The channel's feeds as its sources (the source list and "Another source" offer them too). */
  setSources(sources: PlayableSource[]): void;
  /** Stops mpv, closing the provider's connection, and shows the waiting screen. */
  release(): void;
  /** What the waiting screen says. */
  note(text: string): void;
  /** Opens `source` (the player's load, as if picked). */
  open(source: PlayableSource): void;
  /** Nothing left to try: the error, with Try again. */
  giveUp(): void;
}

const feedSource = (c: TvChannel): PlayableSource => ({ id: `live:${c.source}/${c.key}`, url: `orbit-tv://${c.source}/${c.key}`, addon: c.name, label: t('browse.live.live'), meta: '' });

export function createLiveRecovery(host: LiveHost, channels: () => Promise<readonly TvChannel[]> = tvChannels) {
  /** The channel (title id) the person last opened: a new one starts afresh. */
  let channel = '';
  let drops: number[] = [];
  /** When stuttering last moved the channel to another feed: once per `DROP_WINDOW_MS`, so a slow provider's feeds aren't swapped back and forth. */
  let stutterMoved = -Infinity;
  /** The opens left to try for the trouble under way; null while it plays (or before any trouble). */
  let steps: Step[] | null = null;
  /** Whether the open under way showed a picture. */
  let playing = false;
  /** Whether the next open is one of ours, not the person's. */
  let ours = false;
  /** Trouble with the open under way is being handled: more of it (mpv's error, then its end) is the same trouble. */
  let handling = false;
  /** Whether the channel's other feeds were looked for. */
  let feedsFound = false;
  let waitTimer: number | undefined;
  let tickTimer: number | undefined;
  let startTimer: number | undefined;
  /** Bumped by anything that makes a pending step stale (another channel, closing, the person trying again). */
  let run = 0;

  const clearTimers = () => {
    window.clearTimeout(waitTimer);
    window.clearInterval(tickTimer);
    window.clearTimeout(startTimer);
    waitTimer = tickTimer = startTimer = undefined;
  };

  /** The channel's feeds (the one picked first), once per channel; the request keeps them as its sources. */
  async function feeds(): Promise<readonly PlayableSource[]> {
    const request = host.request();
    if (feedsFound) return request.sources;
    feedsFound = true;
    const playingNow = channelOf(request.sources[0]?.url ?? request.source.url);
    if (!playingNow) return request.sources;
    const all = await channels().catch(() => [] as readonly TvChannel[]);
    const self = all.find((c) => c.source === playingNow.source && c.key === playingNow.key);
    if (!self) return request.sources;
    const sources = [request.sources[0] ?? request.source, ...otherFeeds(self, all).map(feedSource)];
    host.setSources(sources);
    return sources;
  }

  /** Waits out `step` with the screen saying what's next, then opens it. */
  function take(step: Step, sources: readonly PlayableSource[], current: number): void {
    const mine = run;
    const target = sources[step.feed];
    if (!target) return giveUp();
    const until = Date.now() + step.wait;
    const say = () => {
      const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (step.feed !== current) host.note(t('livetv.recover.feed', { name: target.addon }));
      else host.note(left > 2 ? t('livetv.recover.again-in', { seconds: left }) : t('livetv.recover.reconnecting'));
    };
    say();
    tickTimer = window.setInterval(say, 1000);
    waitTimer = window.setTimeout(() => {
      window.clearInterval(tickTimer);
      waitTimer = tickTimer = undefined;
      if (mine !== run) return;
      ours = true;
      host.open(target);
    }, step.wait);
  }

  function giveUp(): void {
    clearTimers();
    steps = null;
    host.giveUp();
  }

  async function trouble(kind: Trouble): Promise<void> {
    if (handling) return;
    // A stutter while already recovering changes nothing.
    if (kind === 'stuttered' && (steps || Date.now() - stutterMoved < DROP_WINDOW_MS)) return;
    const mine = ++run;
    window.clearTimeout(startTimer);
    if (kind !== 'stuttered') handling = true;
    if (kind !== 'stuttered') host.release();
    const sources = await feeds();
    if (mine !== run) return;
    const request = host.request();
    const current = Math.max(0, sources.findIndex((s) => s.url === request.source.url));
    if (!steps) {
      if (kind === 'dropped') {
        const now = Date.now();
        drops = [...drops.filter((at) => now - at < DROP_WINDOW_MS), now];
        if (drops.length > MAX_DROPS) return giveUp();
      }
      steps = plan(kind, current, sources.length, drops.length);
      if (!steps.length) {
        steps = null;
        return;
      }
      if (kind === 'stuttered') {
        stutterMoved = Date.now();
        handling = true;
        host.release();
      }
    }
    const step = steps.shift();
    if (!step) return giveUp();
    take(step, sources, current);
  }

  return {
    /** A source is being opened (by the person, or by a step here). */
    opened(): void {
      const request = host.request();
      window.clearTimeout(startTimer);
      playing = false;
      handling = false;
      if (!request.live) {
        // Something else took the player (a film sent from the phone): the channel's pending reconnect is stale.
        run++;
        clearTimers();
        steps = null;
        return;
      }
      const mine = ours;
      ours = false;
      if (!mine) {
        // The person's: another channel starts afresh; the same one again (Try again) gets everything back.
        run++;
        clearTimers();
        steps = null;
        if (request.title.id !== channel) {
          channel = request.title.id;
          drops = [];
          stutterMoved = -Infinity;
          feedsFound = false;
        } else drops = [];
      }
      startTimer = window.setTimeout(() => void trouble('failed'), LIVE_START_TIMEOUT_MS);
    },
    /** The first frame showed: the trouble is over. */
    started(): void {
      window.clearTimeout(startTimer);
      playing = true;
      steps = null;
    },
    /** The stream ended or stalled out. */
    dropped(): void {
      void trouble(playing ? 'dropped' : 'failed');
    },
    /** It wouldn't open, or failed while playing. True when this handles it (a live channel always is). */
    failed(): boolean {
      if (!host.request().live) return false;
      void trouble(playing ? 'dropped' : 'failed');
      return true;
    },
    /** It keeps stuttering: another feed, if there is one. */
    stuttered(): void {
      void trouble('stuttered');
    },
    /** The player closed, or moved off live TV. */
    stop(): void {
      run++;
      clearTimers();
      steps = null;
      handling = false;
    },
  };
}
