/**
 * When a source fails — it won't open, errors while playing, shows no
 * picture within 45 seconds, stalls for 20 seconds, or keeps stuttering (plays
 * a few seconds, buffers, over and over: see `STUTTERS`) — the player moves to
 * the next best source (Settings → Playback → When a source fails), keeping
 * the viewer's place. A debrid placeholder (a short clip saying the torrent
 * is being downloaded) counts as a failure too, and so does a file far longer
 * than the episode (two episodes in one, see `looksTooLong`). Up to three automatic tries per movie or episode, so a
 * dead title can't cycle through every addon forever. Failed sources are
 * also remembered for a while (see failed-sources.ts), so the next attempt
 * ranks them last, and so are their hosts (see host-health.ts).
 */
import { runtimeMinutes } from '../../catalog/runtime';
import { toast } from '../../components/toast';
import { t } from '../../i18n';
import { hostHealth, hostOf, unhealthyLast } from '../../lib/host-health';
import { errorCode, SIGN_IN_CODES } from '../../lib/user-error';
import { failedRecently, loadFailures, markFailed, markPlayed, whereKey, type FailureReason } from './failed-sources';
import type { PlayRequest } from './index';
import { nextSource } from './next-up';
import type { PlayableSource } from './panels';
import { isTorrent } from './torrent';

/** No picture this long after asking for a web source counts as a failure. */
const START_TIMEOUT_MS = 45_000;
/** Buffering this long while playing counts as a failure. */
const STALL_MS = 20_000;
/**
 * Buffering this many times within `STUTTER_WINDOW_MS`, each time where it was playing (not after a seek),
 * counts as a stall too: a source that plays a few seconds, buffers, and does it again never buffers
 * `STALL_MS` in one go, so it would loop on until the player is closed.
 */
export const STUTTERS = 4;
export const STUTTER_WINDOW_MS = 60_000;
/** Buffering that starts or ends further than this (seconds) from where it was playing is a seek's, not a stutter. */
const SEEK_JUMP_S = 3;
/** Buffering that starts this soon (ms) after a seek was asked for is that seek's, however short the jump. */
const SEEK_GRACE_MS = 2_000;
export const MAX_AUTO_SWITCHES = 3;
/** Moves past files that run too long, apart from the tries above: they open fine, so trying them costs a moment each. */
export const MAX_LENGTH_SWITCHES = 4;
/**
 * Two long files this close in length (seconds) say the episode really is that long ("Goodbye, Michael" runs ~50
 * minutes in a 22-minute show, and so do double-length pilots and finales): the player stops moving on.
 */
const AGREE_S = 3 * 60;

/** Why a source gave way, for the note about the next one. */
const WHY = { failed: 'player.failover.failed', slow: 'player.failover.slow', stalled: 'player.failover.stalled', placeholder: 'player.failover.placeholder', 'too-long': 'player.failover.too-long' } as const satisfies Record<FailureReason, string>;

/** The longest a debrid "not ready yet" clip runs: ElfHosted's slate and AIOStreams' downloading clip are two minutes. */
export const SLATE_MAX_S = 5 * 60;
/** A clip this many times shorter than the title's runtime is no cut of it: a 2-minute file for a 53-minute episode. */
const SLATE_RATIO = 4;
/**
 * No real video runs this many bits a second (UHD Blu-ray tops out near 130 Mbps): a listed size that would
 * take more to fit the file's length means the file isn't the one listed (4.2 GB listed, a 2-minute clip played).
 */
const MAX_REAL_BPS = 200e6;

/**
 * Whether a file `duration` seconds long is a debrid service's placeholder
 * rather than the movie or episode: a torrent they haven't cached is answered
 * with a clip saying so (ElfHosted's "Not ready yet · MEDIA_NOT_CACHED_YET"
 * slate, AIOStreams' downloading clip: two minutes each). Under a minute for
 * an episode or five for a movie always is one, unless the title's runtime says
 * it's that short; up to five minutes is one when the runtime is several times
 * longer, or when the size the addon listed can't fit in that little time.
 */
export function looksLikePlaceholder(request: Pick<PlayRequest, 'title' | 'episode' | 'live' | 'replay' | 'trailer' | 'local' | 'link'> & { source?: { videoSize?: number | undefined } }, duration: number): boolean {
  if (request.live || request.replay || request.trailer || request.local || request.link || !(duration > 0)) return false;
  const shortest = request.episode ? 60 : 300;
  const runtime = runtimeMinutes(request.title.runtime) * 60;
  if (duration < shortest && !(runtime > 0 && runtime <= shortest)) return true;
  if (duration > SLATE_MAX_S) return false;
  if (runtime > 0 && runtime >= duration * SLATE_RATIO) return true;
  const size = request.source?.videoSize ?? 0;
  return size > 0 && (size * 8) / duration > MAX_REAL_BPS;
}

/** A file this many times the episode's runtime, and at least `LONGER_BY_S` over it, is too long. */
const TOO_LONG_RATIO = 1.6;
const LONGER_BY_S = 8 * 60;

/**
 * Whether an episode's file runs far longer than the show's episodes: two
 * episodes in one, or an hour-long one that another catalog numbers as two
 * (The Office S4: a 42-minute file offered as a 22-minute episode). Picked
 * automatically, the player moves on to the next source. Movies, a source
 * picked by hand, and shows with no runtime are left alone.
 */
export function looksTooLong(request: Pick<PlayRequest, 'title' | 'episode' | 'live' | 'replay' | 'trailer' | 'local' | 'link' | 'byHand'>, duration: number): boolean {
  if (!request.episode || request.byHand || request.live || request.replay || request.trailer || request.local || request.link || !(duration > 0)) return false;
  const runtime = runtimeMinutes(request.title.runtime) * 60;
  return runtime > 0 && duration >= runtime * TOO_LONG_RATIO && duration - runtime >= LONGER_BY_S;
}

/**
 * An end this close to a known length (seconds) is the real end: mpv stops
 * within a frame or so of it. Anything earlier is the stream dropping, even
 * in the last half minute, where a sitcom's last scene can be (The Office).
 * A file whose length is overstated stops twice at the same moment (see
 * `endsHere`), and that is its end.
 */
const END_SLACK_S = 5;
/** Where the last stretch starts: a file stopping twice at the same moment past here really ends there. */
const LAST_STRETCH = 0.85;
/** Two stops this many seconds apart are at the same moment. */
const SAME_SPOT_S = 5;

/**
 * Whether mpv reaching the end at `timePos` of `duration` is a stream that
 * stopped early (a debrid or streaming-server session dropped mid-file, so
 * mpv's reconnect hit an error and it read that as the end) rather than the
 * movie or episode ending. Once known credits have started (`inCredits`) it's
 * the end. Live TV, catch-up, trailers, files on this PC, pasted links and
 * downloads end where they end.
 */
export function endedEarly(request: Pick<PlayRequest, 'live' | 'replay' | 'trailer' | 'local' | 'link'> & { source: { url: string } }, timePos: number | null, duration: number | null, inCredits = false): boolean {
  if (request.live || request.replay || request.trailer || request.local || request.link || request.source.url.startsWith('orbit-download:')) return false;
  if (inCredits || timePos === null || !duration || !(duration > 0)) return false;
  return timePos < duration - END_SLACK_S;
}

/**
 * What mpv reaching the end of a file means: a debrid placeholder clip no
 * other source replaced (`placeholder`, see `looksLikePlaceholder`), a stream
 * that stopped early (see `endedEarly`), or the movie or episode's real end.
 * Only `done` marks it watched or lets anything play next.
 */
export function endOfFile(request: Parameters<typeof endedEarly>[0], placeholder: boolean, timePos: number | null, duration: number | null, inCredits = false): 'placeholder' | 'early' | 'done' {
  if (placeholder) return 'placeholder';
  return endedEarly(request, timePos, duration, inCredits) ? 'early' : 'done';
}

/** Played this far (seconds) past where a stopped stream was reopened, it counts as healthy again. */
export const EARLY_RETRY_RESET_S = 10 * 60;

/**
 * One reopen for a stream that stopped early (see `endedEarly`), per source
 * (by title, episode and address): a second stop soon after gives up on it.
 * A stop after `EARLY_RETRY_RESET_S` of playing on past the reopen (a session
 * dropping again hours later) gets a reopen of its own.
 */
export function createEarlyStopRetry() {
  let last: { key: string; at: number } | null = null;
  return {
    /** The stream `key` stopped early at `at` seconds: true to reopen it there, false to give up. */
    reopen(key: string, at: number): boolean {
      if (last?.key === key && at < last.at + EARLY_RETRY_RESET_S) return false;
      last = { key, at };
      return true;
    },
    /**
     * The stream `key` stopped again in the last stretch of `duration`, at the
     * moment it was reopened from: the file really ends there (its length was
     * overstated), so it's the end rather than a failure.
     */
    endsHere(key: string, at: number, duration: number): boolean {
      return last?.key === key && at >= duration * LAST_STRETCH && Math.abs(at - last.at) <= SAME_SPOT_S;
    },
  };
}

/**
 * Who a failure is down to, which decides what failover remembers:
 * - `source`: the source itself (a dead link, a 403 or 404, a format mpv can't read). It's marked
 *   failed for six hours (failed-sources.ts) and counts against its host (host-health.ts).
 * - `busy`: its host asked Orbit to slow down (a debrid 429, a stream host's 429 or 503). The next
 *   source plays; the host counts a failure, but the source isn't buried for six hours over a moment's limit.
 * - `account`: a sign-in that's gone (debrid). The next source may play from elsewhere; neither the
 *   source nor its host did anything wrong, and both rank as before once the person signs in again.
 * - `player`: this PC (libmpv missing, the sound or video output failing, the player broken). Every
 *   source would fail the same way: no source is tried, marked or counted, and the error says so at once.
 */
export type FailureBlame = 'source' | 'busy' | 'account' | 'player';

/** Coded Rust errors that are the player's own (see player/mpv.rs, surface.rs). */
const PLAYER_CODES = new Set(['player.libmpv', 'player.output', 'player.unavailable']);
/** Rust's and mpv's own words for the player (not the source) failing: mpv_error_string's output failures among them. */
const PLAYER_TEXT = /^player unavailable$|isn't available on this platform|^couldn't load libmpv|^mpv option |output initialization failed/i;
/** The sound output failing: the PC's, unless sound is passed through to a receiver, which may refuse one source's format. */
const AUDIO_OUTPUT = /audio output initialization failed/i;
/** Rate-limit codes from Orbit's own requests (debrid/mod.rs). */
const BUSY_CODES = new Set(['debrid.busy']);
/** A stream host's answer that says it's busy, not that the stream is gone. */
const BUSY_HTTP = new Set([429, 503]);
const HTTP_STATUS = /\(HTTP (\d{3})\)$/;

/** mpv's error text with the HTTP status the stream's server answered (from mpv's log, see player/mod.rs), if any. */
export function withHttpStatus(message: string, status: number | null | undefined): string {
  return status ? `${message} (HTTP ${status})` : message;
}

/** `passthrough`: Settings → Audio passthrough is on (a receiver refusing TrueHD is the source's format, not the PC). */
export function failureBlame(reason: unknown, { passthrough = false }: { passthrough?: boolean } = {}): FailureBlame {
  const text = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
  const code = errorCode(text);
  if (code) {
    if (PLAYER_CODES.has(code.name)) return 'player';
    if (SIGN_IN_CODES[code.name] === 'debrid') return 'account';
    if (BUSY_CODES.has(code.name)) return 'busy';
    return 'source';
  }
  if (PLAYER_TEXT.test(text)) return passthrough && AUDIO_OUTPUT.test(text) ? 'source' : 'player';
  const status = Number(HTTP_STATUS.exec(text)?.[1] ?? 0);
  return BUSY_HTTP.has(status) ? 'busy' : 'source';
}

/**
 * Where the movie or episode has got to, for going on from another source (or the same one
 * again) after a failure. From the moment a file is asked for it's where that file was asked
 * to start: a torrent can fail before its file ever reaches the player. Once it plays, it's
 * mpv's position; a file that ends with an error then reports none, and the last one is kept.
 */
export function createPlace() {
  let at: number | undefined;
  return {
    /** A file is being asked for, from `from` (undefined: the start). */
    asked(from: number | undefined): void {
      at = from;
    },
    /** mpv's position while the file plays. */
    played(timePos: number | null): void {
      if (timePos !== null) at = timePos;
    },
    at: () => at,
  };
}

export interface FailoverHost {
  /** Settings → Playback: try the next source (default) or show the error. */
  enabled(): boolean;
  request(): PlayRequest;
  /** Where to pick up: the playing position, or where the failed source was asked to start. */
  position(): number | undefined;
  switchTo(source: PlayableSource, at: number | undefined): void;
  /** A stall no other source could take over from (a live channel has none): the player may reconnect. */
  stalled?(): void;
  /** No first frame in time and no other source to move to: the player says so rather than spin on. */
  slow?(): void;
  /** A live channel stuttering again and again: the player may move to another feed of it (see live-recovery.ts). */
  liveStutter?(): void;
  /** Offline, and the source needs the connection (not a download or a file on this PC). */
  offline?(): boolean;
}

/**
 * A source as failover remembers it: by addon and address, not id, since late
 * sources renumber the list (see late-sources.ts).
 */
const sourceKey = (s: PlayableSource) => `${s.addon}\n${s.url}`;

export function createFailover(host: FailoverHost) {
  let tried = new Set<string>();
  let key = '';
  let switches = 0;
  /** Moves past files that ran too long, counted apart (see MAX_LENGTH_SWITCHES). */
  let lengthSwitches = 0;
  /**
   * This episode's files passed over for running long, with their lengths: remembered as failed only once a file
   * of the episode's own length plays, since until then they may be what the episode is (see `lengthCheck`).
   */
  let longFiles: { source: PlayableSource; duration: number }[] = [];
  let startTimer: number | undefined;
  let stallTimer: number | undefined;
  /** This file's stall already counted as a failure: it isn't counted again every 20 s while it stays stalled. */
  let stalledOut = false;
  /** Running while a stalled-out file plays smoothly again: a whole STALL_MS of it ends that stall, so a later one counts. */
  let recoveredTimer: number | undefined;
  /** This file is a debrid placeholder: its clip showing a frame isn't the source playing. */
  let placeholder = false;
  /**
   * This file's failure has been counted (marked failed, held against its host): a source called slow with nowhere
   * to go, that mpv then gives up on too (its own 60-second network timeout), is still one failure, not two.
   */
  let counted = false;
  /** When this file's recent stutters ended (ms), within `STUTTER_WINDOW_MS`. */
  let stutters: number[] = [];
  /** The position playback last reached, and where the buffering under way began (undefined: none, or a seek's). */
  let playedTo: number | undefined;
  let bufferingAt: number | undefined;
  let bufferingSince = false;
  /** When a seek was last asked for (ms): buffering starting soon after is that seek's. */
  let seekedAt = -Infinity;

  const forgetStutters = () => {
    stutters = [];
    playedTo = bufferingAt = undefined;
    bufferingSince = false;
  };

  /** Follows buffering while playing; true when it stuttered `STUTTERS` times within the window. */
  function stuttered(buffering: boolean, timePos: number): boolean {
    if (buffering) {
      if (!bufferingSince) {
        bufferingSince = true;
        // A seek just asked for is no stutter, however short (the 1-second . and , keys land within SEEK_JUMP_S).
        const seeking = Date.now() - seekedAt <= SEEK_GRACE_MS;
        bufferingAt = !seeking && playedTo !== undefined && Math.abs(timePos - playedTo) <= SEEK_JUMP_S ? playedTo : undefined;
      }
      return false;
    }
    const resumedNearby = bufferingSince && bufferingAt !== undefined && Math.abs(timePos - bufferingAt) <= SEEK_JUMP_S;
    bufferingSince = false;
    bufferingAt = undefined;
    playedTo = timePos;
    if (!resumedNearby) return false;
    const now = Date.now();
    stutters = [...stutters.filter((at) => now - at < STUTTER_WINDOW_MS), now];
    if (stutters.length < STUTTERS) return false;
    stutters = [];
    return true;
  }

  const clear = () => {
    window.clearTimeout(startTimer);
    window.clearTimeout(stallTimer);
    window.clearTimeout(recoveredTimer);
    startTimer = stallTimer = recoveredTimer = undefined;
  };

  const where = (request: PlayRequest) => whereKey(request.title.id, request.episode?.episode.id);
  /** Live channels, catch-up, trailers, files from this PC and pasted links have no other sources to rank. */
  const remembers = (request: PlayRequest) => !request.live && !request.replay && !request.trailer && !request.local && !request.link;

  /**
   * Moves to the next source; false if switching is off, used up, or there's nowhere to go. `blame`: who
   * the failure is down to (see `failureBlame`): only a source's own failure marks it failed, and a
   * signed-out account doesn't count against the host either. A player fault is never passed here.
   */
  function recover(why: keyof typeof WHY, blame: Exclude<FailureBlame, 'player'> = 'source'): boolean {
    const request = host.request();
    if (why === 'placeholder') placeholder = true;
    const long = why === 'too-long';
    // Offline, a stall or a slow start is the connection's, not the source's (as `fail` in index.ts):
    // nothing is marked failed or moved past, and the player's error waits for the connection.
    if ((why === 'stalled' || why === 'slow') && host.offline?.()) {
      clear();
      return false;
    }
    // A file that runs long opened and played: its host is fine, and it's remembered later, if at all (see `lengthCheck`).
    if (remembers(request) && !long && !counted) {
      counted = true;
      if (blame === 'source') markFailed(where(request), request.source, why);
      if (blame !== 'account') hostHealth.failed(hostOf(request.source.url, request.source.addon));
    }
    // Counted once: a source that stays on screen with its error mustn't also fail as slow or stalled later
    // (a second failure would mark its host unhealthy, see host-health.ts). A long file plays on, watched as any other.
    if (!long) clear();
    if (!host.enabled() || request.live || request.replay || request.local || request.link) return false;
    if (long ? lengthSwitches >= MAX_LENGTH_SWITCHES : switches >= MAX_AUTO_SWITCHES) return false;
    const triedIds = new Set(request.sources.filter((s) => tried.has(sourceKey(s))).map((s) => s.id));
    // A host that keeps failing (twice in half an hour, see host-health.ts) goes after the others here too,
    // not only when the list is first ranked: three sources on one dead host would otherwise use up every try.
    const ranked = unhealthyLast(request.sources, (s) => s);
    const next = nextSource(ranked, request.source, triedIds, failedRecently(where(request)));
    if (!next) return false;
    if (long) lengthSwitches++;
    else switches++;
    const place = request.sources.indexOf(next) + 1;
    toast(t(WHY[why], { addon: next.addon, place, total: request.sources.length }));
    host.switchTo(next, host.position());
    return true;
  }

  /**
   * The playing file's length is known: an automatically picked episode file far longer than the show's episodes
   * (see `looksTooLong`) gives way to the next source, unless an earlier one ran about as long (then the episode is
   * that long, and this one plays). True when it moved on. Once a file of the episode's length plays, the long ones
   * passed over are remembered, so they rank last next time.
   */
  function lengthCheck(duration: number): boolean {
    const request = host.request();
    if (request.byHand || !(duration > 0)) return false;
    if (!looksTooLong(request, duration)) {
      if (remembers(request)) for (const passed of longFiles) markFailed(where(request), passed.source, 'too-long');
      longFiles = [];
      return false;
    }
    if (longFiles.some((passed) => Math.abs(passed.duration - duration) <= AGREE_S)) {
      longFiles = [];
      return false;
    }
    longFiles.push({ source: request.source, duration });
    return recover('too-long');
  }

  return {
    recover,
    lengthCheck,
    /** A source is being opened. A new movie or episode starts a fresh set of tries. */
    opening(): void {
      clear();
      stalledOut = false;
      placeholder = false;
      counted = false;
      forgetStutters();
      const { title, episode, source, sources } = host.request();
      const now = `${title.id}/${episode?.episode.id ?? ''}`;
      if (now !== key) {
        key = now;
        tried = new Set();
        switches = 0;
        lengthSwitches = 0;
        longFiles = [];
      }
      // As playing, and as listed (picking another file of a torrent changes its address but keeps its id).
      tried.add(sourceKey(source));
      for (const listed of sources) if (listed.id === source.id) tried.add(sourceKey(listed));
      void loadFailures();
    },
    /**
     * The source is being handed to the player: from here, no first frame in time counts as slow. This is
     * separate from `opening` so the clock doesn't run while the resume prompt waits for the person's answer.
     */
    waiting(): void {
      window.clearTimeout(startTimer);
      startTimer = undefined;
      const { source, live, replay, local } = host.request();
      // Torrents wait for peers on their own terms (see torrent.rs).
      if (!live && !replay && !local && !isTorrent(source.url)) startTimer = window.setTimeout(() => recover('slow') || host.slow?.(), START_TIMEOUT_MS);
    },
    /** The first frame showed. */
    started(): void {
      window.clearTimeout(startTimer);
      startTimer = undefined;
      stalledOut = false;
      // It played after all (a slow source that came through): a later failure is a new one.
      counted = false;
    },
    /**
     * The first frame showed and the file's length says it's the movie or episode, not a placeholder (see
     * `looksLikePlaceholder`): only then is the source remembered as played and its host as healthy. A placeholder
     * with nowhere to switch to stays on screen with its error; it stays failed too.
     */
    playing(): void {
      const request = host.request();
      if (remembers(request) && !placeholder) {
        markPlayed(where(request), request.source);
        hostHealth.succeeded(hostOf(request.source.url, request.source.addon));
      }
    },
    /** Playback status: a long stall, or stuttering again and again (not a pause, not seeking), counts as a failure. `timePos`: mpv's position. */
    status(started: boolean, buffering: boolean, paused: boolean, timePos: number | null = null): void {
      // Paused, or no position: whatever buffering was under way isn't a stutter.
      if (!started || paused || timePos === null) {
        bufferingSince = false;
        bufferingAt = undefined;
      } else if (!stalledOut && stuttered(buffering, timePos)) {
        // A live channel's: another feed of it may play better (reopening the same one would only add a hiccup).
        if (host.request().live) return host.liveStutter?.();
        stalledOut = true;
        if (!recover('stalled')) host.stalled?.();
        return;
      }
      if (!(started && !buffering && !paused)) {
        window.clearTimeout(recoveredTimer);
        recoveredTimer = undefined;
      } else if (stalledOut) {
        recoveredTimer ??= window.setTimeout(() => {
          recoveredTimer = undefined;
          stalledOut = false;
          counted = false;
        }, STALL_MS);
      }
      if (started && buffering && !paused) {
        if (stalledOut) return;
        stallTimer ??= window.setTimeout(() => {
          stallTimer = undefined;
          stalledOut = true;
          if (!recover('stalled')) host.stalled?.();
        }, STALL_MS);
      } else if (stallTimer !== undefined) {
        window.clearTimeout(stallTimer);
        stallTimer = undefined;
      }
    },
    /** The person (or a skip) asked mpv to seek: the buffering that follows is the seek's, even close by. */
    seeked(): void {
      seekedAt = Date.now();
    },
    stop: clear,
  };
}
