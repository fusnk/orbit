/**
 * English strings for watching on the phone itself (the phone remote's
 * sources and video player, see src-tauri/src/remote/phone_stream.rs), handed
 * to the phone page with the rest of `remote.phone.*`. The source every translation follows.
 */
export const remoteWatch = {
  'remote.phone.watch-here': 'Watch on this phone',
  'remote.phone.play-on-pc': 'Play on PC',
  'remote.phone.episode-hint': 'Tap an episode to watch it on this phone.',
  'remote.phone.episode-line': 'S{season} · E{episode}',
  'remote.phone.sources': 'Sources',
  'remote.phone.sources-loading': 'Finding sources…',
  'remote.phone.sources-failed': 'Couldn’t find sources. Try again.',
  'remote.phone.sources-none': 'No sources this PC can stream to a phone. Torrents and downloads play in Orbit only.',
  'remote.phone.watch-starting': 'Starting…',
  'remote.phone.watch-buffering': 'Loading…',
  'remote.phone.watch-tap-play': 'Tap play to start.',
  'remote.phone.watch-failed': 'This source didn’t play. Try another one.',
  'remote.phone.watch-gone': 'The sources changed. Pick one again.',
  'remote.phone.watch-no-ffmpeg': 'To watch on a phone, this PC needs ffmpeg. Install it (winget install ffmpeg), then restart Orbit.',
  'remote.phone.watch-unreachable': 'Orbit couldn’t open this source. Try another one.',
  'remote.phone.watch-unplayable': 'This source has no video a phone can play. Try another one.',
  'remote.phone.watch-slow': 'This source is too slow to start. Try another one.',
  'remote.phone.watch-hint': 'Drag to jump anywhere. A part that isn’t ready yet takes a few seconds to start.',
  'remote.phone.watch-resuming': 'Resuming at {position}',
  'remote.settings.tailnet': 'Away from home: with Tailscale on your phone, open {address} and pair it once with a code. Add that page to your Home Screen to use it anywhere.',
};
