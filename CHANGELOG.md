# Changelog

All notable changes to Orbit are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Orbit uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.2.0] - 2026-12-09

### Added

- **Player:** Stage, the new default player, plus Bar, Pills and Reel styles in Settings → Player. About this title over the video (A): plot, cast with photos and More like this. A content advisory as a title starts, a pause screen with a title card, the title's logo in the controls, and Skip intro, recap and credits with an ✕ to let a segment play on.
- **Moments:** save a scene with B, see it on the seek bar and the title page, and find every saved moment under My Library → Moments.
- **Phone remote:** watch on the phone itself (torrents included), with subtitle and audio picks, Continue Watching and resume; also reachable over Tailscale.
- **Simkl** sign-in and history sync. **Letterboxd** export of watched films and ratings.
- **Continue Watching:** Hide for now. **Block** a movie or show on a profile.
- **Discover:** themed rows with spotlights, genre rows and browse by platform. **Home:** Picks rows, Build your own rows, Mix up my Home and Because you watched rows.
- **Title pages:** taglines, title logos, an episode ratings strip, season and midseason finale tags, time left for a season or show, per-season watched progress, and a full-window artwork view (⤢).
- **Subtitles:** a preferred subtitle addon. Language flags in the player and Settings.
- **Command palette:** filter chips, keycaps and the current title's actions first; Start on a controller opens it.
- Drag-to-scroll rows, Ember and Marquee top bars for Afterglow and Premiere, a badge pack, Glass tint sliders, a redesigned Stats page, seasonal touches, a launch ident, and the episode score and an IMDb button in Discord.
- **Christmas:** snow falling over the page in December, with snow caps on cards, and a Holiday effects switch in Quick settings to turn the season's touches off.
- **macOS:** every release now comes with a universal `.dmg` for Apple silicon and Intel Macs (macOS 11 or later). It isn't notarized yet, and Mac updates are downloaded by hand for now.

### Changed

- **Looks:** Orbit Arc is the default for a new install, with a floating bar and inset banner. Glass was rebuilt as clear glass on the Arc bar.
- **Player:** updating moves every player to Stage, keeping the switches changed by hand.
- **Playback:** sources from another show, double-episode files, undecodable files and uncached debrid sources are ranked last; automatic picks wait for the preferred quality; a stuttering source hands over to the next one.
- **Subtitles:** addons get the file's OpenSubtitles hash, and the best matches are listed first.
- **Speed:** smoother scrolling on Discover and endless grids, title pages readied on hover, kept TMDB answers, a faster launch, and lighter Glass and Crimson.
- **Episode dates** follow the streaming release day in the local time zone. Search ranks the titles being watched first.
- **Backups** carry a checksum, work across versions, and a safety copy is made before migrations and restores.
- Menus with icons and sections, Quick settings as tiles, Downloads as a shelf, Live TV as one list, and larger layouts from 2000px.

### Removed

- **Looks:** Orbit, Marquee, Aurora and Couch. Five Looks remain: Orbit Arc, Crimson, Premiere, Glass and Afterglow. Their menus, banners, players, themes, fonts and the 150% scale stay in Settings to pick by hand. Couch's TV mode went with it. Someone on a cut Look moves to Orbit Arc once, keeping anything changed by hand.

### Fixed

- Streams that stop near the end no longer count as finished; a late Stremio push no longer rolls back progress from another device.
- A debrid "Not ready yet" clip never plays as the episode; season packs play the right episode.
- Continue Watching keeps a rewatch stopped part way; a caught-up show opens the coming season.
- Picture in picture, muted volume, Esc, and settings changed just before quitting.
- Offline Simkl, AniList and Stremio changes are sent once back online; stalled torrent downloads let go of their slot.
- A crashed page reloads instead of freezing the window; a failed start says why; a malformed Stremio date can't crash sync.
- An IMDb link to a title without a TMDB match no longer opens a different film.
- Many layout, focus, contrast and translation fixes across every Look, window size and scale.

### Security

- Logs redact header-style secrets and quoted tokens, and ffmpeg errors go through the redacting log.
- A local address allowed for one service no longer opens every port on that machine to addons.
- Phone streaming's ffmpeg opens network protocols only.

## [0.1.0] - 2026-10-22

Orbit's first public release, for Windows 10 and 11 (64-bit). Orbit bundles no content and no content addons: it ships with Cinemeta for catalogs and metadata and OpenSubtitles for subtitles, and plays what your own addons, services, media servers and files provide.

### Added

- **Browsing:** a cinematic Home with Continue Watching and rows you can edit; Movies, TV Shows and an optional Anime tab; genre pickers, Discover filters, search with recent searches, and Surprise Me. Today on Orbit plays trailers of what's trending, one per screen, and Tonight picks three things for the time and mood you have. With your own TMDB token: trending titles, recommendations, cast pages, streaming-service pages and metadata in your language.
- **Addons:** install from a manifest URL or `stremio://` link, or import from a Stremio account. See what an addon provides before installing it, then reorder, turn off or share addons between profiles. Manifests and answers are checked, size-capped and time-limited.
- **Playback** with libmpv: sources ranked with a "Why?" breakdown and your own source rules, automatic failover, resume, Next Up and autoplay limits, picture in picture, chapters, speed, a sleep timer, picture settings (quality, decoding, HDR and smooth motion), nine player layouts (Orbit, Minimal, Streaming, Theatre, Cinema, Compact, Floating, TV and Arc), and the option to open a source in another player on your PC.
- **Subtitles and audio:** embedded, addon and local subtitles, a second subtitle, styling and accessible subtitle fonts, timing adjustment and automatic subtitle sync, a searchable transcript, and optional AI translation with your own key or a local model. Audio and subtitle choices are remembered per title. An output device, volume levelling and passthrough. Intro, recap and credits skipping from chapters and, optionally, TheIntroDB and AniSkip.
- **Library:** watchlists, custom lists and collections, history, ratings and notes, episode ratings and favourites, viewing stats, spoiler controls, and Release Radar with optional exact air times from TVmaze, new-episode alerts and episode reminders.
- **Profiles:** separate libraries, history and addons, avatars, optional PINs, and content limits by age rating.
- **Looks and Theme Studio:** nine Looks (Orbit, Crimson, Marquee, Premiere, Glass, Aurora, Couch, Afterglow and Orbit Arc) that each restyle the whole app in one tap; 16 colour themes, font pairs, wallpaper, card shape, corners and interface scale; an ambient mode for when you've stepped away; Theme Studio with live preview while you browse, a seek bar editor and filtered custom CSS; theme import and export.
- **Live TV:** M3U and Xtream Codes providers, channel groups and favourites, XMLTV guides, catch-up where the provider supports it, and channel surfing in the player.
- **Your own media:** Jellyfin and Plex libraries, video and subtitle files dropped onto the window, and Real-Debrid and TorBox cloud files.
- **Downloads:** films, episodes and whole seasons, with storage management and optional removal of watched episodes.
- **Integrations:** Stremio sign-in with optional two-way Continue Watching and watched sync, Letterboxd watchlist and diary rows, Letterboxd, Trakt and AniList imports, AniList sync of the episodes you watch, optional RPDB posters, trailers through yt-dlp, optional Discord Rich Presence, opt-in torrent playback, a phone remote on the same Wi-Fi, and Orbit Connect to control one Orbit from another.
- **Input and accessibility:** keyboard, remote and controller navigation, configurable shortcuts, a command palette (Ctrl+K), and high-contrast states that follow the system's contrast settings (increased contrast and Windows contrast themes).
- **Languages:** English, Spanish, French, Portuguese, German, Italian, Dutch, Polish, Czech, Swedish, Indonesian, Japanese, Korean, Russian, Ukrainian, Turkish, Simplified Chinese, Arabic and Hebrew (the last two right to left).
- **Backup** of settings and a profile's library, lists and history, to restore on another PC.
- **Updates:** a daily check against this repository's releases, signed downloads, and "Restart to update". Automatic checks and installing on quit can each be turned off.

### Security

- Secrets are kept in Windows Credential Manager, or encrypted with AES-256-GCM under a key held there. Only Rust can decrypt them, and the interface can never read them back.
- Addons must use HTTPS, except local ones on `127.0.0.1`. Redirects from a public host into this PC or the home network are blocked.
- The interface runs under a strict content security policy, with no HTML injection of addon text and devtools off in release builds. Addon configure pages open in your own browser, never inside Orbit.
- No telemetry or analytics. Logs and crash reports stay on your PC and are redacted. Everything Orbit talks to is listed in [docs/PRIVACY.md](docs/PRIVACY.md).

### Known limitations

- Windows only. macOS and Linux playback aren't implemented yet, and the Android TV build is still in development and not part of this release.
- The installer isn't code-signed yet, so Windows SmartScreen shows a warning on first install. See [docs/INSTALL.md](docs/INSTALL.md).
- Whether a title plays, downloads or has subtitles depends on the addons and services you add. Orbit itself provides none.

[0.2.0]: https://github.com/fusnk/orbit/releases/tag/v0.2.0
[0.1.0]: https://github.com/fusnk/orbit/releases/tag/v0.1.0
