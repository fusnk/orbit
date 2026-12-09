# Simkl sync

Settings → Accounts & Services → Simkl. Signing in uses Simkl's OAuth device flow (AUTH V2): Orbit asks `POST /oauth2/device` for a code, opens `simkl.com/pin`, and shows the code to type there. The page then asks Rust (`simkl_poll`) at Simkl's interval until the code is approved, runs out (15 minutes) or is cancelled. No client secret is involved, so nothing secret ships in the binary. The `device_code` stays in Rust and is never shown to the page.

## Registering Orbit's client

`CLIENT_ID` in `src-tauri/src/simkl.rs` is Orbit's app, registered at https://simkl.com/settings/developer as an **AUTH V2** "TV, devices & command line" app (device code sign-in, no secret, no redirect URL). A V1 app's id is refused by the device flow, and V1 stops working around April 2027. The client ID is public by design. A fork registers its own app and sets its own id; with it empty, the card says sign-in isn't available in this build, as AniList's does.

Simkl's API rules: free for non-commercial apps; Simkl must be named visibly where its data is used (the Settings card is titled Simkl); 1 POST a second; per user a daily quota (500 requests free, 1,000 PRO, 10,000 VIP) shared by every app that user connected.

## Tokens

The access token lasts 7 days and the refresh token 180 days (sliding, not rotated). Both are kept as one JSON entry per profile in the OS keychain (`simkl-auth.<profile>`). A token within a day of running out is refreshed before use, and a 401 is refreshed and retried once. A refused refresh means the grant is gone: the person is told once to connect again. The scope asked for is `media:read media:write`; a grant without `media:write` (Simkl quietly cuts an unknown scope to read-only) is refused at sign-in. Disconnect revokes the grant on Simkl (best effort) and deletes the keychain entry, as does deleting the profile.

## What is sent

Only what's finished in Orbit after connecting, from the same saved-watch hook AniList uses (not the player, not imports, never history from before). Each film or episode goes once to `POST /sync/history` under `movies` or `shows` → `seasons` → `episodes`, with the title's IMDb, TMDB, Kitsu, MyAnimeList or AniList id. Addon-only ids are skipped, never matched by name. Specials (season 0) are skipped, and Kitsu/MAL/AniList ids send only season 1, since those ids number each season apart. Simkl ignores something already in the history, so a repeat changes nothing. Pausing watch history or turning the switch off stops sending, checked again just before each write. Unmarking a film in Orbit is not sent.

Not done yet: live "Watching now" scrobbles (start/pause/stop), pulling Simkl history or the watchlist into Orbit, and ratings.

## Security

Only Rust contacts `api.simkl.com`, over HTTPS with redirects off, a 10-second timeout and 1 MiB replies. Replies are typed; errors are fixed codes and never echo a body or token. The code page must be `https://simkl.com/…`, and `simkl.com` is added to `open_external`'s fixed host list for the card's "Open simkl.com/pin" button.

Unit tests cover the request bodies, ids, token replies and polling answers. Real sign-in and history writes need the registered client and a test account.
