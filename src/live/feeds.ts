/**
 * Other feeds of the channel playing: providers list one channel several
 * times ("UK: BBC One HD", "UK | BBC ONE FHD", "UK: BBC One (Backup)"), and
 * a person may have more than one source. When a feed fails, the player
 * moves to one of these (see rooms/player/live-recovery.ts).
 *
 * Names are compared with the picture quality and backup tags taken out;
 * everything else stays, so "+1" channels, regional versions and another
 * country's channel of the same name ("US: Fox", "UK: Fox") don't match.
 */
import type { TvChannel } from './iptv';

/** Words about the feed rather than the channel. */
const FEED_WORDS = new Set(['hd', 'fhd', 'uhd', 'sd', 'hq', 'lq', '4k', '8k', 'hevc', 'h264', 'h265', 'x264', 'x265', 'avc', '1080p', '1080i', '720p', '576p', '480p', '1080', '720', '50fps', '60fps', 'fps', 'backup', 'alt', 'raw']);

/** The channel's name as its feeds share it, or '' when nothing is left to compare. */
export function feedName(name: string): string {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\p{M}/gu, '')
    .replace(/\+/g, ' plus ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word && !FEED_WORDS.has(word))
    .join(' ');
}

/** At most this many other feeds are tried. */
export const MAX_FEEDS = 4;

const same = (a: TvChannel, b: TvChannel) => a.source === b.source && a.key === b.key;

/**
 * The channel's other feeds in `all`, those from its own source first (in
 * list order), then the other sources'. Hidden groups, and locked ones until
 * opened, never reach the page (see iptv/mod.rs), so they are never offered.
 */
export function otherFeeds(channel: TvChannel, all: readonly TvChannel[]): TvChannel[] {
  const name = feedName(channel.name);
  if (!name) return [];
  const found = all.filter((c) => !same(c, channel) && feedName(c.name) === name);
  return [...found.filter((c) => c.source === channel.source), ...found.filter((c) => c.source !== channel.source)].slice(0, MAX_FEEDS);
}
