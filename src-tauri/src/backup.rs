//! Backup and restore (Settings → Advanced): the app's settings plus the
//! active profile's My Library, lists, collections, watch history, own
//! ratings and notes, and favourite episodes, as one JSON file.
//!
//! Never included: addons (their URLs can hold credentials), PINs, the TMDB
//! token or anything else in the keychain, downloads (their files stay on
//! this computer), Live TV sources, Jellyfin and Plex servers (their sign-ins
//! are sealed to this computer's keychain), debrid accounts (their keys are
//! in the keychain), and settings that only mean something on
//! this computer (see `LOCAL_SETTINGS`). Per-profile settings are the active
//! profile's only. A backup only ever restores into the active profile, and
//! every value is checked as if it came from outside. On a profile with a
//! content limit, restoring needs a parent's PIN (see `profiles::check_restore`).
//!
//! Across versions and computers (format 2, see `parse`): the file says which
//! format it is, the oldest format that can read it (`minReader`, so a newer
//! Orbit can add things an older one may skip) and carries a SHA-256 of its
//! content, so a file cut short or changed by hand is refused with nothing
//! written instead of half-restoring. Format 1 files (no checksum) still
//! restore. Since no key, password or token is ever in the file, it lists what
//! was signed in where it was made (`signIns`: an addon's name and host, a
//! debrid service, a Jellyfin server's name...); restored on a computer where
//! those aren't set up, Settings asks for them again (`backup_sign_ins`)
//! rather than anything failing. Before a restore writes anything, a copy of
//! the database is kept (see `snapshots`).

use std::sync::atomic::{AtomicBool, Ordering};

use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, State};

use crate::db::Db;
use crate::library::{MAX_SNAPSHOT_BYTES, check_id, now_ms};
use crate::profiles::{ActiveProfile, profile_setting};
use crate::episode_favourites::FavouriteEpisode;
use crate::ratings::UserRating;

/// The format this Orbit writes, and the newest it reads.
const FORMAT: u32 = 2;
/// The oldest format that can restore what this Orbit writes: an Orbit reading format 2 or later
/// restores a newer file whose `minReader` is at most its own `FORMAT`, skipping what it doesn't know.
const MIN_READER: u32 = 2;
/// The largest backup restored, and so the largest written (the page holds the same, see settings/advanced.ts).
pub(crate) const MAX_FILE_BYTES: usize = 64 * 1024 * 1024;
const MAX_ROWS: usize = 250_000;
/// Most "sign in again" entries a backup carries, and the longest name or host each holds.
const MAX_SIGN_INS: usize = 200;
const MAX_SIGN_IN_TEXT: usize = 200;
const MAX_SETTING_BYTES: usize = 64 * 1024;
/// Settings left out of backups and never restored: the downloads folder (a
/// path on this computer, which only `download_folder_set` may write), the
/// profile picked last, and Live TV's last channels (Live TV sources aren't
/// backed up, so they'd point at nothing), and the external player (a program
/// on this computer that Orbit starts: a backup from anywhere must not pick it;
/// only `external_player_set` writes it). Orbit Connect's switch and this
/// device's name belong to this device too: a backup restored on the TV must
/// not turn Connect on there or name it after the PC. So do the window's
/// placement (this computer's screens), Settings' "Show all settings", and the
/// Android TV home screen's Watch Next row. Stremio and AniList sync (per
/// profile, matched by prefix) stay too: restored on a new device they would
/// start syncing before the person signed in there. So does what was still
/// waiting to be sent to Stremio, which this device's next start sends.
/// And every switch that sends something off this device once it's on
/// (Discord presence, TVmaze air times, AniSkip, AI subtitle translation,
/// torrents, background trailers from YouTube, update checks and automatic
/// updates): each is the person's choice for this device, so a backup made
/// elsewhere (or someone else's) can't turn one on here.
const LOCAL_SETTINGS: [&str; 25] = [
    "downloads:folder",
    "profiles.last",
    "live.last",
    crate::external::SETTING,
    "updates.last-check",
    "updates.whats-new",
    "connect.enabled",
    "connect.name",
    "general.window-placement",
    "settings.show-all",
    "android.watch-next",
    "stremio.sync",
    "stremio.pending",
    "anilist.sync",
    "simkl.sync",
    "integrations.discord",
    crate::tvmaze::SETTING,
    "playback.aniskip",
    "subtitles.ai-translate",
    "playback.torrents",
    "video.hero-trailer",
    "video.banner-trailers",
    "updates.check",
    "updates.auto",
    SIGN_INS_SETTING,
];

/// Per profile: what a restored backup said was signed in where it was made (see `backup_sign_ins`).
pub(crate) const SIGN_INS_SETTING: &str = "backup.sign-ins";

/// Whether `key` is one of this device's own settings, or a profile's copy of one.
fn local(key: &str) -> bool {
    LOCAL_SETTINGS.contains(&key) || profile_setting(key).is_some_and(|(prefix, _)| LOCAL_SETTINGS.contains(&prefix))
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Backup {
    orbit_backup: u32,
    /// The oldest format that can restore this file; absent before format 2 (then it's `orbit_backup`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    min_reader: Option<u32>,
    /// The Orbit version and database schema that wrote it, for diagnostics; absent before format 2.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    app: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    schema: Option<u32>,
    created_at: i64,
    /// What was signed in where the backup was made (never a secret itself); absent before format 2.
    #[serde(default)]
    sign_ins: Vec<SignIn>,
    settings: Vec<Setting>,
    library: Vec<Saved>,
    lists: Vec<List>,
    /// Absent from backups made before collections.
    #[serde(default)]
    collections: Vec<BackupCollection>,
    watch_titles: Vec<WatchTitle>,
    watch_progress: Vec<WatchProgress>,
    /// Absent from backups made before ratings.
    #[serde(default)]
    ratings: Vec<UserRating>,
    /// Absent from backups made before favourite episodes.
    #[serde(default)]
    favourite_episodes: Vec<FavouriteEpisode>,
}

/// Something set up with a key, password or sign-in where a backup was made, which the backup can't carry:
/// restored elsewhere, the person is asked to set it up again. `name` and `host` say which (an addon's
/// name and host, a server's name); never a key, token, login or full address.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SignIn {
    kind: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    host: String,
}

/// What a `SignIn` can be: an addon, a debrid service (`name` is which), a Jellyfin or Plex server, a Live TV
/// source, or a key or sign-in kept in the keychain (TMDB, RPDB, Stremio, AniList, Simkl, a subtitle translation
/// service by `name`).
const SIGN_IN_KINDS: [&str; 11] = ["addon", "debrid", "jellyfin", "plex", "iptv", "tmdb", "rpdb", "stremio", "anilist", "simkl", "translate"];

impl SignIn {
    fn new(kind: &str, name: impl Into<String>, host: impl Into<String>) -> Self {
        Self { kind: kind.into(), name: name.into(), host: host.into() }
    }

    fn valid(&self) -> bool {
        let text = |t: &str| t.chars().count() <= MAX_SIGN_IN_TEXT && !t.chars().any(char::is_control);
        SIGN_IN_KINDS.contains(&self.kind.as_str()) && text(&self.name) && text(&self.host)
    }
}

/// A custom collection; its titles' `added_at` holds their place in it.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupCollection {
    name: String,
    group: Option<String>,
    art: Value,
    sources: Value,
    created_at: i64,
    items: Vec<Saved>,
}

#[derive(Serialize, Deserialize)]
struct Setting {
    key: String,
    value: Value,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    id: String,
    added_at: i64,
    title: Value,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct List {
    name: String,
    /// Missing in backups made before lists had descriptions.
    #[serde(default)]
    description: String,
    created_at: i64,
    items: Vec<Saved>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WatchTitle {
    title_id: String,
    title: Value,
    next: Option<Value>,
    completed: bool,
    updated_at: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct WatchProgress {
    video_id: String,
    title_id: String,
    season: Option<i64>,
    episode: Option<i64>,
    position: f64,
    duration: f64,
    watched: bool,
    updated_at: i64,
}

fn json(text: &str) -> Value {
    serde_json::from_str(text).unwrap_or(Value::Null)
}

/// Whether a setting goes into `profile`'s backup: not one of this computer's
/// own, and not another profile's copy of a per-profile setting.
fn exported(key: &str, profile: &str) -> bool {
    !local(key) && profile_setting(key).is_none_or(|(_, id)| id == profile)
}

/// The backup's settings as they restore into `profile`: this computer's own
/// left out, and each per-profile setting under `profile`'s key. Backups made
/// before they were limited to one profile hold every profile's copy; then the
/// one with `profile`'s id is used, or the only one, or none.
/// Per-profile settings that hold the person's own things, not preferences: a restore adds the backup's to them.
/// (`history.cleared` among them: replaced by the backup's, history cleared since would come back with the next Stremio pull.)
const MERGED_SETTINGS: [&str; 8] = ["library.moments", "titles.blocked", "alerts.reminders", "library.queue", "alerts.seen", "history.played", "continue.hidden", "history.cleared"];

/// `current` with what `backup` adds: maps key by key (the current value wins), lists with the backup's entries
/// they don't have yet (by `id` or `videoId` where entries have one), anything else as it is now.
fn merged(current: &Value, backup: &Value) -> Value {
    match (current, backup) {
        (Value::Object(now), Value::Object(then)) => {
            let mut out = now.clone();
            for (key, old) in then {
                let value = match now.get(key) {
                    Some(new) => merged(new, old),
                    None => old.clone(),
                };
                out.insert(key.clone(), value);
            }
            Value::Object(out)
        }
        (Value::Array(now), Value::Array(then)) => {
            let key = |v: &Value| v.get("id").or_else(|| v.get("videoId")).filter(|k| k.is_string()).cloned().unwrap_or_else(|| v.clone());
            let have: Vec<Value> = now.iter().map(key).collect();
            let mut out = now.clone();
            out.extend(then.iter().filter(|old| !have.contains(&key(old))).cloned());
            Value::Array(out)
        }
        _ => current.clone(),
    }
}

fn restored<'a>(settings: &'a [Setting], profile: &str) -> Vec<(String, &'a Value)> {
    let mut out = Vec::new();
    for s in settings.iter().filter(|s| !local(&s.key)) {
        let Some((prefix, id)) = profile_setting(&s.key) else {
            out.push((s.key.clone(), &s.value));
            continue;
        };
        let copies = settings.iter().filter(|o| profile_setting(&o.key).is_some_and(|(p, _)| p == prefix)).count();
        let ours = settings.iter().any(|o| o.key == format!("{prefix}.{profile}"));
        if id == profile || (!ours && copies == 1) {
            out.push((format!("{prefix}.{profile}"), &s.value));
        }
    }
    out
}

#[cfg(test)]
fn collect(conn: &Connection, profile: &str) -> rusqlite::Result<Backup> {
    collect_with(conn, profile, &|_| false)
}

/// `has_secret` answers whether the keychain holds an entry (by name): the keychain-only sign-ins come from it.
fn collect_with(conn: &Connection, profile: &str, has_secret: &dyn Fn(&str) -> bool) -> rusqlite::Result<Backup> {
    let settings = conn
        .prepare("SELECT key, value FROM settings ORDER BY key")?
        .query_map([], |r| Ok(Setting { key: r.get(0)?, value: json(&r.get::<_, String>(1)?) }))?
        .filter(|s| s.as_ref().map_or(true, |s| exported(&s.key, profile)))
        .collect::<Result<_, _>>()?;
    let library = conn
        .prepare("SELECT id, added_at, title FROM library WHERE profile_id = ?1")?
        .query_map([profile], |r| Ok(Saved { id: r.get(0)?, added_at: r.get(1)?, title: json(&r.get::<_, String>(2)?) }))?
        .collect::<Result<_, _>>()?;
    let mut lists: Vec<(String, List)> = conn
        .prepare("SELECT id, name, description, created_at FROM lists WHERE profile_id = ?1 ORDER BY created_at")?
        .query_map([profile], |r| Ok((r.get(0)?, List { name: r.get(1)?, description: r.get(2)?, created_at: r.get(3)?, items: Vec::new() })))?
        .collect::<Result<_, _>>()?;
    let mut items = conn.prepare("SELECT title_id, added_at, title FROM list_items WHERE list_id = ?1")?;
    for (id, list) in &mut lists {
        list.items = items
            .query_map([&*id], |r| Ok(Saved { id: r.get(0)?, added_at: r.get(1)?, title: json(&r.get::<_, String>(2)?) }))?
            .collect::<Result<_, _>>()?;
    }
    let mut collections: Vec<(String, BackupCollection)> = conn
        .prepare("SELECT id, name, grp, art, sources, created_at FROM collections WHERE profile_id = ?1 ORDER BY position, created_at")?
        .query_map([profile], |r| {
            Ok((r.get(0)?, BackupCollection { name: r.get(1)?, group: r.get(2)?, art: json(&r.get::<_, String>(3)?), sources: json(&r.get::<_, String>(4)?), created_at: r.get(5)?, items: Vec::new() }))
        })?
        .collect::<Result<_, _>>()?;
    let mut collection_items = conn.prepare("SELECT title_id, position, title FROM collection_items WHERE collection_id = ?1 ORDER BY position")?;
    for (id, collection) in &mut collections {
        collection.items = collection_items
            .query_map([&*id], |r| Ok(Saved { id: r.get(0)?, added_at: r.get(1)?, title: json(&r.get::<_, String>(2)?) }))?
            .collect::<Result<_, _>>()?;
    }
    let watch_titles = conn
        .prepare("SELECT title_id, title, next, completed, updated_at FROM watch_titles WHERE profile_id = ?1")?
        .query_map([profile], |r| {
            Ok(WatchTitle {
                title_id: r.get(0)?,
                title: json(&r.get::<_, String>(1)?),
                next: r.get::<_, Option<String>>(2)?.map(|n| json(&n)),
                completed: r.get(3)?,
                updated_at: r.get(4)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let watch_progress = conn
        .prepare("SELECT video_id, title_id, season, episode, position, duration, watched, updated_at FROM watch_progress WHERE profile_id = ?1")?
        .query_map([profile], |r| {
            Ok(WatchProgress {
                video_id: r.get(0)?,
                title_id: r.get(1)?,
                season: r.get(2)?,
                episode: r.get(3)?,
                position: r.get(4)?,
                duration: r.get(5)?,
                watched: r.get(6)?,
                updated_at: r.get(7)?,
            })
        })?
        .collect::<Result<_, _>>()?;
    let ratings = crate::ratings::all(conn, profile)?;
    let favourite_episodes = crate::episode_favourites::all(conn, profile)?;
    let schema: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0))?;
    Ok(Backup {
        orbit_backup: FORMAT,
        min_reader: Some(MIN_READER),
        app: Some(env!("CARGO_PKG_VERSION").into()),
        schema: u32::try_from(schema).ok(),
        created_at: now_ms(),
        sign_ins: set_up_here(conn, profile, None, has_secret)?.into_iter().map(|(s, _)| s).collect(),
        settings,
        library,
        lists: lists.into_iter().map(|(_, l)| l).collect(),
        collections: collections.into_iter().map(|(_, c)| c).collect(),
        watch_titles,
        watch_progress,
        ratings,
        favourite_episodes,
    })
}

/// The keychain entries a profile's sign-ins live in, by `SignIn` kind and name: what `has_secret` is asked about.
pub(crate) fn keychain_entries(profile: &str) -> Vec<(&'static str, &'static str, String)> {
    let mut out = vec![
        ("tmdb", "", crate::tmdb::KEY_ENTRY.to_string()),
        ("rpdb", "", crate::rpdb::KEY_ENTRY.to_string()),
        ("stremio", "", crate::stremio::key_entry(profile)),
        ("anilist", "", crate::anilist::key(profile)),
        ("simkl", "", crate::simkl::key(profile)),
    ];
    out.extend(crate::player::subtrans::key_entries(profile).into_iter().map(|(name, entry)| ("translate", name, entry)));
    out
}

/// Everything set up for `profile` on this computer that a backup can't carry, each with whether it works
/// here: a sealed sign-in opens with `cipher` (never, without one), a keychain one is there, a debrid
/// account's key is in the keychain.
fn set_up_here(conn: &Connection, profile: &str, cipher: Option<&aes_gcm::Aes256Gcm>, has_secret: &dyn Fn(&str) -> bool) -> rusqlite::Result<Vec<(SignIn, bool)>> {
    let mut out: Vec<(SignIn, bool)> = crate::addons::for_backup(conn, profile, cipher)?.into_iter().map(|(name, host, opens)| (SignIn::new("addon", name, host), opens)).collect();
    let debrid = crate::debrid::key_entries(profile);
    let mut stmt = conn.prepare("SELECT provider FROM debrid_accounts WHERE profile_id = ?1 ORDER BY connected_at")?;
    for provider in stmt.query_map([profile], |r| r.get::<_, String>(0))? {
        let provider = provider?;
        let key = debrid.iter().find(|(name, _)| *name == provider).is_some_and(|(_, entry)| has_secret(entry));
        out.push((SignIn::new("debrid", provider, ""), key));
    }
    for (kind, table) in [("jellyfin", "jellyfin_servers"), ("plex", "plex_servers")] {
        let row: Option<(String, String, Vec<u8>)> = conn
            .query_row(&format!("SELECT server_name, host, secret FROM {table} WHERE profile_id = ?1"), [profile], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .optional()?;
        if let Some((name, host, sealed)) = row {
            let opens = cipher.is_some_and(|c| if kind == "plex" { crate::plex::opens(c, profile, &sealed) } else { crate::jellyfin::opens(c, profile, &sealed) });
            out.push((SignIn::new(kind, name, host), opens));
        }
    }
    let mut stmt = conn.prepare("SELECT id, name, host, secret FROM iptv_sources WHERE profile_id = ?1 ORDER BY added_at")?;
    for row in stmt.query_map([profile], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, Vec<u8>>(3)?)))? {
        let (id, name, host, sealed) = row?;
        out.push((SignIn::new("iptv", name, host), cipher.is_some_and(|c| crate::iptv::source_opens(c, &id, profile, &sealed))));
    }
    for (kind, name, entry) in keychain_entries(profile) {
        if has_secret(&entry) {
            out.push((SignIn::new(kind, name, ""), true));
        }
    }
    for (sign_in, _) in &mut out {
        // Held to what a restore accepts, so a backup always passes its own check.
        sign_in.name = clip(&sign_in.name);
        sign_in.host = clip(&sign_in.host);
    }
    Ok(out)
}

fn clip(text: &str) -> String {
    text.chars().filter(|c| !c.is_control()).take(MAX_SIGN_IN_TEXT).collect()
}

/// Whether `here` (set up on this computer) is what `wanted` (from a backup) names. One Jellyfin or Plex
/// server and one of each keychain sign-in per profile, so those match by kind (and service); addons
/// and Live TV sources by host (or, without one, name).
fn same(wanted: &SignIn, here: &SignIn) -> bool {
    wanted.kind == here.kind
        && match wanted.kind.as_str() {
            "addon" | "iptv" if !wanted.host.is_empty() => wanted.host.eq_ignore_ascii_case(&here.host),
            "addon" | "iptv" | "debrid" | "translate" => wanted.name == here.name,
            _ => true,
        }
}

/// What still needs a sign-in on this computer: what the restored backups listed (`pending`) that isn't set
/// up and working here yet, then whatever is set up here but can't be opened (a database copied from
/// another computer, whose keychain kept the key).
fn outstanding(conn: &Connection, profile: &str, pending: &[SignIn], cipher: Option<&aes_gcm::Aes256Gcm>, has_secret: &dyn Fn(&str) -> bool) -> rusqlite::Result<Vec<SignIn>> {
    let here = set_up_here(conn, profile, cipher, has_secret)?;
    let mut out: Vec<SignIn> = pending.iter().filter(|w| !here.iter().any(|(h, works)| *works && same(w, h))).cloned().collect();
    for (sign_in, works) in here {
        if !works && !out.iter().any(|o| same(o, &sign_in)) {
            out.push(sign_in);
        }
    }
    Ok(out)
}

/// What restored backups listed for `profile`, as saved by `restore`.
fn pending(conn: &Connection, profile: &str) -> rusqlite::Result<Vec<SignIn>> {
    let text: Option<String> = conn.query_row("SELECT value FROM settings WHERE key = ?1", [format!("{SIGN_INS_SETTING}.{profile}")], |r| r.get(0)).optional()?;
    Ok(text.and_then(|t| serde_json::from_str::<Vec<SignIn>>(&t).ok()).unwrap_or_default().into_iter().filter(SignIn::valid).collect())
}

/// Which of `profile`'s keychain entries are there, asked before the database is locked (a keychain can be slow).
fn secrets_present(profile: &str) -> std::collections::HashSet<String> {
    let mut names: Vec<String> = keychain_entries(profile).into_iter().map(|(_, _, entry)| entry).collect();
    names.extend(crate::debrid::key_entries(profile).into_iter().map(|(_, entry)| entry));
    names.into_iter().filter(|name| crate::keychain::get(name).ok().flatten().is_some()).collect()
}

/// Settings → Backup: what to sign in to again on this computer (see `outstanding`). Once everything a
/// restored backup listed is set up here, its list is forgotten.
#[tauri::command]
pub async fn backup_sign_ins(db: State<'_, Db>, active: State<'_, ActiveProfile>) -> Result<Vec<SignIn>, String> {
    let profile = active.id()?;
    let present = secrets_present(&profile);
    // Only to see whether sealed sign-ins open; with no keychain, none do.
    let cipher = crate::vault::cipher().ok();
    let conn = db.lock()?;
    let pending = pending(&conn, &profile).map_err(|e| e.to_string())?;
    let out = outstanding(&conn, &profile, &pending, cipher.as_ref(), &|name| present.contains(name)).map_err(|e| e.to_string())?;
    if !pending.is_empty() && !out.iter().any(|o| pending.contains(o)) {
        conn.execute("DELETE FROM settings WHERE key = ?1", [format!("{SIGN_INS_SETTING}.{profile}")]).map_err(|e| e.to_string())?;
    }
    Ok(out)
}

/// Settings → Backup → "Sign in again" → Dismiss: forgets what restored backups listed.
#[tauri::command]
pub async fn backup_sign_ins_dismiss(db: State<'_, Db>, active: State<'_, ActiveProfile>) -> Result<(), String> {
    let profile = active.id()?;
    db.lock()?.execute("DELETE FROM settings WHERE key = ?1", [format!("{SIGN_INS_SETTING}.{profile}")]).map(|_| ()).map_err(|e| e.to_string())
}

/// JSON with every object's keys in order and no spaces: the form the checksum is taken over, so it
/// doesn't depend on how the file was laid out or on the order a JSON writer kept keys in.
fn canonical(value: &Value, out: &mut String) {
    match value {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push('{');
            for (i, key) in keys.into_iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&Value::String(key.clone()).to_string());
                out.push(':');
                canonical(&map[key], out);
            }
            out.push('}');
        }
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonical(item, out);
            }
            out.push(']');
        }
        other => out.push_str(&other.to_string()),
    }
}

/// "sha256:" and the hex SHA-256 of `object` without its own `checksum`.
fn checksum(object: &serde_json::Map<String, Value>) -> String {
    let mut body = object.clone();
    body.remove("checksum");
    let mut text = String::new();
    canonical(&Value::Object(body), &mut text);
    let digest = aws_lc_rs::digest::digest(&aws_lc_rs::digest::SHA256, text.as_bytes());
    format!("sha256:{}", digest.as_ref().iter().map(|b| format!("{b:02x}")).collect::<String>())
}

/// The file's text for `backup`: JSON with its checksum, without indentation (which made a large history's file
/// about half again as big, and the file is restored whole).
fn to_file(backup: &Backup) -> Result<String, String> {
    let Value::Object(mut object) = serde_json::to_value(backup).map_err(|e| e.to_string())? else { return Err("err.backup.save".into()) };
    let sum = checksum(&object);
    object.insert("checksum".into(), Value::String(sum));
    serde_json::to_string(&Value::Object(object)).map_err(|e| e.to_string())
}

/// Reads a backup file's text. A format this Orbit can't read (`minReader` past `FORMAT`) asks for a newer
/// Orbit; from format 2 on the checksum must match, so a file cut short, damaged or edited is refused
/// before anything is written. Format 1 files had no checksum and restore as before.
fn parse(text: &str) -> Result<Backup, String> {
    let value: Value = serde_json::from_str(text).map_err(|_| {
        // Cut short (a copy that didn't finish, a sync service's half-uploaded file): say so rather than "not a backup".
        if text.trim_start().starts_with('{') && text.contains("\"orbitBackup\"") { "err.backup.damaged" } else { "err.backup.not-backup" }
    })?;
    let Value::Object(object) = &value else { return Err("err.backup.not-backup".into()) };
    let format = object.get("orbitBackup").and_then(Value::as_u64).and_then(|f| u32::try_from(f).ok()).ok_or("err.backup.not-backup")?;
    let min = match object.get("minReader") {
        None => format,
        Some(min) => min.as_u64().and_then(|m| u32::try_from(m).ok()).ok_or("err.backup.not-backup")?,
    };
    readable(format, min)?;
    if format >= 2 {
        let stated = object.get("checksum").and_then(Value::as_str).ok_or("err.backup.damaged")?;
        if stated != checksum(object) {
            return Err("err.backup.damaged".into());
        }
    }
    serde_json::from_value(value).map_err(|_| "err.backup.not-backup".into())
}

/// Whether a file of `format`, readable from format `min` on, can be restored here.
fn readable(format: u32, min: u32) -> Result<(), String> {
    if format == 0 || min == 0 || min > format {
        return Err("err.backup.not-backup".into());
    }
    if min > FORMAT {
        return Err("err.backup.newer".into());
    }
    Ok(())
}

fn snapshot(title: &Value) -> Result<String, String> {
    let text = title.to_string();
    if !title.is_object() || text.len() > MAX_SNAPSHOT_BYTES {
        return Err("err.backup.bad-title".into());
    }
    Ok(text)
}

/// How many rows restoring `backup` writes, at most.
fn rows(backup: &Backup) -> usize {
    backup.settings.len()
        + backup.library.len()
        + backup.lists.iter().map(|l| l.items.len() + 1).sum::<usize>()
        + backup.collections.iter().map(|c| c.items.len() + 1).sum::<usize>()
        + backup.watch_titles.len()
        + backup.watch_progress.len()
        + backup.ratings.len()
        + backup.favourite_episodes.len()
        + backup.sign_ins.len()
}

/// Checks everything first, then writes it all or nothing.
fn restore(conn: &mut Connection, profile: &str, backup: &Backup) -> Result<(), String> {
    let invalid = |what: &str| format!("err.backup.bad-{what}");
    readable(backup.orbit_backup, backup.min_reader.unwrap_or(backup.orbit_backup))?;
    if rows(backup) > MAX_ROWS {
        return Err("err.backup.too-large".into());
    }
    // As a save from the player is held to (see `watch::check_progress`).
    let finite = |v: f64| v.is_finite() && (0.0..=crate::watch::MAX_SECONDS).contains(&v);
    let settings = restored(&backup.settings, profile);
    for (key, value) in &settings {
        crate::check_name(key).map_err(|_| invalid("setting"))?;
        if value.to_string().len() > MAX_SETTING_BYTES {
            return Err(invalid("setting"));
        }
        // Only `tmdb_set_region` writes the region (see `db::check_writable`): a backup's is held to its check.
        if key == crate::tmdb::REGION_SETTING && value.as_str().is_none_or(|region| crate::tmdb::check_region(region).is_err()) {
            return Err(invalid("setting"));
        }
    }
    let collections = backup
        .collections
        .iter()
        .map(|c| {
            let checked = crate::collections::check_parts(&c.name, c.group.as_deref(), &c.art, &c.sources).map_err(|_| invalid("collection"))?;
            let items = c.items.iter().map(|i| Ok((i.id.clone(), check_id(&i.id).map_err(|_| invalid("collection")).and(snapshot(&i.title))?))).collect::<Result<Vec<_>, String>>()?;
            Ok((checked, c.created_at, items))
        })
        .collect::<Result<Vec<_>, String>>()?;
    let ratings = backup
        .ratings
        .iter()
        .map(|r| crate::ratings::check(&r.title_id, r.rating, r.liked, r.note.as_deref()).map(|checked| (checked, r.updated_at)).map_err(|_| invalid("rating")))
        .collect::<Result<Vec<_>, String>>()?;
    let favourite_episodes = backup
        .favourite_episodes
        .iter()
        .map(|f| crate::episode_favourites::check(f).map_err(|_| invalid("favourite")))
        .collect::<Result<Vec<_>, String>>()?;
    // A time the page can turn into a date (JavaScript's limit, ±8.64e15 ms): My Library → History fails to draw past it.
    let date = |at: i64| (-8_640_000_000_000_000..=8_640_000_000_000_000).contains(&at);
    if backup.watch_titles.iter().any(|t| !date(t.updated_at)) {
        return Err(invalid("history"));
    }
    for p in &backup.watch_progress {
        check_id(&p.video_id).and(check_id(&p.title_id)).map_err(|_| invalid("history"))?;
        if !finite(p.position) || !finite(p.duration) || !date(p.updated_at) {
            return Err(invalid("history"));
        }
    }

    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let sql = |e: rusqlite::Error| e.to_string();
    // Under the same key cap as `settings_set`: the page hands this text over,
    // so repeated imports with new keys must not grow the table without bound.
    for (key, value) in &settings {
        // A setting that holds the person's own things rather than a preference (saved scenes, blocked titles...) is
        // added to, as library, lists and history are: a restore wiped whatever was saved since the backup.
        let kept = if profile_setting(key).is_some_and(|(prefix, _)| MERGED_SETTINGS.contains(&prefix)) {
            tx.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get::<_, String>(0)).optional().map_err(sql)?.map(|current| json(&current))
        } else {
            None
        };
        let value = match kept {
            Some(current) => Some(merged(&current, value)).filter(|m| m.to_string().len() <= MAX_SETTING_BYTES).unwrap_or(current),
            None => (*value).clone(),
        };
        crate::db::write_capped(&tx, key, &value.to_string()).map_err(|e| if e == crate::db::TOO_MANY_SETTINGS { "err.backup.too-large".into() } else { e })?;
    }
    for item in &backup.library {
        check_id(&item.id).map_err(|_| invalid("title"))?;
        tx.execute(
            "INSERT INTO library (profile_id, id, added_at, title) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(profile_id, id) DO UPDATE SET title = excluded.title",
            params![profile, item.id, item.added_at, snapshot(&item.title)?],
        )
        .map_err(sql)?;
    }
    for list in &backup.lists {
        let name = list.name.trim();
        let description = list.description.trim();
        if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) || description.chars().count() > 300 || description.chars().any(char::is_control) {
            return Err(invalid("list"));
        }
        // A list of the same name is merged into, so restoring twice doesn't duplicate it.
        let existing: Option<String> = tx
            .query_row("SELECT id FROM lists WHERE profile_id = ?1 AND name = ?2", params![profile, name], |r| r.get(0))
            .optional()
            .map_err(sql)?;
        let id = match existing {
            Some(id) => id,
            None => {
                let mut bytes = [0u8; 8];
                getrandom::fill(&mut bytes).map_err(|_| "couldn't create a list id")?;
                let id: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
                tx.execute("INSERT INTO lists (id, profile_id, name, description, created_at) VALUES (?1, ?2, ?3, ?4, ?5)", params![id, profile, name, description, list.created_at]).map_err(sql)?;
                id
            }
        };
        for item in &list.items {
            check_id(&item.id).map_err(|_| invalid("list"))?;
            tx.execute(
                "INSERT INTO list_items (list_id, title_id, added_at, title) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(list_id, title_id) DO NOTHING",
                params![id, item.id, item.added_at, snapshot(&item.title)?],
            )
            .map_err(sql)?;
        }
    }
    for (collection, created_at, items) in &collections {
        // A collection of the same name (and group) is merged into, so restoring twice doesn't duplicate it.
        let existing: Option<String> = tx
            .query_row(
                "SELECT id FROM collections WHERE profile_id = ?1 AND name = ?2 AND grp IS ?3",
                params![profile, collection.name, collection.group],
                |r| r.get(0),
            )
            .optional()
            .map_err(sql)?;
        match existing {
            Some(id) => {
                for (title_id, title) in items {
                    tx.execute(
                        "INSERT INTO collection_items (collection_id, title_id, position, title)
                         VALUES (?1, ?2, (SELECT COALESCE(MAX(position) + 1, 0) FROM collection_items WHERE collection_id = ?1), ?3)
                         ON CONFLICT(collection_id, title_id) DO NOTHING",
                        params![id, title_id, title],
                    )
                    .map_err(sql)?;
                }
            }
            None => {
                let count: i64 = tx.query_row("SELECT COUNT(*) FROM collections WHERE profile_id = ?1", [profile], |r| r.get(0)).map_err(sql)?;
                if count >= crate::collections::MAX_COLLECTIONS {
                    return Err(crate::user_error::coded("collections.limit", &[("max", &crate::collections::MAX_COLLECTIONS.to_string())]));
                }
                crate::collections::insert(&tx, profile, collection, items, *created_at)?;
            }
        }
    }
    for t in &backup.watch_titles {
        check_id(&t.title_id).map_err(|_| invalid("history"))?;
        let next = t.next.as_ref().filter(|n| !n.is_null()).map(snapshot).transpose()?;
        // Newer history already here wins over the backup's.
        tx.execute(
            "INSERT INTO watch_titles (profile_id, title_id, title, next, completed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(profile_id, title_id) DO UPDATE SET title = excluded.title, next = excluded.next, completed = excluded.completed, updated_at = excluded.updated_at
             WHERE excluded.updated_at > watch_titles.updated_at",
            params![profile, t.title_id, snapshot(&t.title)?, next, t.completed, t.updated_at],
        )
        .map_err(sql)?;
    }
    for p in &backup.watch_progress {
        tx.execute(
            "INSERT INTO watch_progress (profile_id, video_id, title_id, season, episode, position, duration, watched, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
             ON CONFLICT(profile_id, video_id) DO UPDATE SET title_id = excluded.title_id, season = excluded.season, episode = excluded.episode, position = excluded.position,
               duration = excluded.duration, watched = excluded.watched, updated_at = excluded.updated_at
             WHERE excluded.updated_at > watch_progress.updated_at",
            params![profile, p.video_id, p.title_id, p.season, p.episode, p.position, p.duration, p.watched, p.updated_at],
        )
        .map_err(sql)?;
    }
    // Newer ratings and notes already here win over the backup's.
    for (rating, updated_at) in &ratings {
        crate::ratings::save(&tx, profile, rating, *updated_at, true).map_err(sql)?;
    }
    // Favourite episodes already here stay as they are.
    for favourite in &favourite_episodes {
        crate::episode_favourites::save(&tx, profile, favourite, true)?;
    }
    // What was signed in where the backup was made, added to what earlier restores listed: Settings asks for
    // whatever of it isn't set up here (see `backup_sign_ins`). Only a hint, so an entry that isn't one is skipped.
    if !backup.sign_ins.is_empty() {
        let key = format!("{SIGN_INS_SETTING}.{profile}");
        let mut list = pending(&tx, profile).map_err(sql)?;
        for sign_in in backup.sign_ins.iter().filter(|s| s.valid()) {
            if list.len() < MAX_SIGN_INS && !list.contains(sign_in) {
                list.push(sign_in.clone());
            }
        }
        let text = serde_json::to_string(&list).map_err(|e| e.to_string())?;
        tx.execute("INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, text]).map_err(sql)?;
    }
    tx.commit().map_err(sql)
}

/// Asks where to save a backup (Downloads suggested), writes it there and
/// returns the path; `None` if the person cancelled.
#[tauri::command]
pub async fn backup_export(app: AppHandle, db: State<'_, Db>, active: State<'_, ActiveProfile>, utc_offset: Option<i64>) -> Result<Option<String>, String> {
    let profile = active.id()?;
    let present = secrets_present(&profile);
    let (backup, text) = export_text(&*db.lock()?, &profile, &|name| present.contains(name), MAX_FILE_BYTES)?;
    let Some(path) = crate::dialog::save_json(&app, &dated_name("orbit-backup", backup.created_at, utc_offset)).await else { return Ok(None) };
    std::fs::write(&path, text).map_err(|_| "err.backup.save")?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// `profile`'s backup and the file's text for it; refused when it would be a file this Orbit won't restore
/// (`max_bytes` is `MAX_FILE_BYTES` but in tests).
fn export_text(conn: &Connection, profile: &str, has_secret: &dyn Fn(&str) -> bool, max_bytes: usize) -> Result<(Backup, String), String> {
    let backup = collect_with(conn, profile, has_secret).map_err(|e| e.to_string())?;
    let text = to_file(&backup)?;
    if text.len() > max_bytes || rows(&backup) > MAX_ROWS {
        return Err("err.backup.too-large".into());
    }
    Ok((backup, text))
}

/// A suggested file name (`{prefix}-YYYY-MM-DD`) with the person's own date for `at`: `utc_offset` is the page's
/// `getTimezoneOffset()` (minutes behind UTC). At 9 pm in New York UTC's date named the file after the next day.
/// Used by every export (backup, lists, collections, Letterboxd, the Radar's calendar).
pub(crate) fn dated_name(prefix: &str, at: i64, utc_offset: Option<i64>) -> String {
    let offset = utc_offset.filter(|m| m.abs() <= 16 * 60).unwrap_or(0);
    format!("{prefix}-{}", chrono_date(at - offset * 60_000))
}

/// "YYYY-MM-DD" (UTC) for a time in milliseconds, without a date library.
pub(crate) fn chrono_date(ms: i64) -> String {
    let days = ms.div_euclid(86_400_000);
    // Civil-from-days (Howard Hinnant's algorithm).
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

/// Restores a backup (the file's text) into the active profile. On a limited
/// profile this needs a parent, by `guardian_pin` (see `profiles::check_restore`).
/// Held while a backup restores: a second restore (Restore pressed twice) is
/// refused rather than run again behind the first, which would import it twice.
static RESTORING: AtomicBool = AtomicBool::new(false);

struct RestoreGuard;

impl RestoreGuard {
    fn start() -> Result<Self, String> {
        if RESTORING.swap(true, Ordering::AcqRel) { Err("err.backup.busy".into()) } else { Ok(RestoreGuard) }
    }
}

impl Drop for RestoreGuard {
    fn drop(&mut self) {
        RESTORING.store(false, Ordering::Release);
    }
}

#[tauri::command]
pub async fn backup_import(db: State<'_, Db>, active: State<'_, ActiveProfile>, text: String, guardian_pin: Option<String>) -> Result<(), String> {
    let _restoring = RestoreGuard::start()?;
    if text.len() > MAX_FILE_BYTES {
        return Err("err.backup.too-large".into());
    }
    let backup = parse(&text)?;
    crate::profiles::check_restore(&db, &active, guardian_pin.as_deref())?;
    let profile = active.id()?;
    import(&mut *db.lock()?, &profile, &backup)
}

/// Restores `backup` into `profile` after keeping a copy of the database as it is now (see `snapshots`):
/// no copy, no restore.
fn import(conn: &mut Connection, profile: &str, backup: &Backup) -> Result<(), String> {
    match crate::snapshots::take(conn, "before-restore", now_ms()) {
        Ok(Some(path)) => crate::diagnostics::info(&format!("backup: saved a copy before restoring: {}", path.file_name().map(|n| n.to_string_lossy()).unwrap_or_default())),
        Ok(None) => {}
        Err(e) => {
            crate::diagnostics::warn(&format!("backup: no copy before restoring, so nothing was restored: {e}"));
            return Err("err.backup.snapshot".into());
        }
    }
    restore(conn, profile, backup)
}

#[cfg(any(test, fuzzing))]
pub(crate) fn fuzz_input(data: &[u8]) {
    let _ = snapshot(&serde_json::from_slice(data).unwrap_or(Value::Null));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_restore_at_a_time() {
        let first = RestoreGuard::start().unwrap();
        assert_eq!(RestoreGuard::start().err().unwrap(), "err.backup.busy");
        drop(first);
        assert!(RestoreGuard::start().is_ok());
    }

    #[test]
    fn names_the_file_after_the_local_day() {
        // 2026-12-07 02:00 UTC is still Dec 6 in New York (UTC-5, offset +300) and already Dec 7 in Berlin.
        let at = 1_796_608_800_000;
        assert_eq!(chrono_date(at), "2026-12-07");
        assert_eq!(dated_name("orbit-backup", at, Some(300)), "orbit-backup-2026-12-06");
        assert_eq!(dated_name("orbit-backup", at, Some(-60)), "orbit-backup-2026-12-07");
        assert_eq!(dated_name("orbit-backup", at, None), "orbit-backup-2026-12-07");
        assert_eq!(dated_name("orbit-list", at, Some(300)), "orbit-list-2026-12-06");
    }

    #[test]
    fn formats_dates() {
        assert_eq!(chrono_date(0), "1970-01-01");
        assert_eq!(chrono_date(1_790_000_000_000), "2026-09-21");
    }

    #[test]
    fn settings_are_this_profiles_and_not_this_computers() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        for (key, value) in [
            ("theme", "\"black\""),
            ("downloads:folder", "\"D:\\\\Videos\""),
            ("profiles.last", "\"kid\""),
            ("live.last", "{\"main\":{}}"),
            ("player.track-memory.main", "[[\"tt1\",\"fr\",\"\"]]"),
            ("player.track-memory.kid", "[[\"tt2\",\"en\",\"\"]]"),
            ("player.external", "{\"kind\":\"vlc\"}"),
        ] {
            conn.execute("INSERT INTO settings VALUES (?1, ?2)", [key, value]).unwrap();
        }
        let backup = collect(&conn, "main").unwrap();
        let keys: Vec<&str> = backup.settings.iter().map(|s| s.key.as_str()).collect();
        assert_eq!(keys, ["player.track-memory.main", "theme"]);

        // Restored into another profile, the per-profile copy becomes that profile's; the others are untouched.
        restore(&mut conn, "kid", &backup).unwrap();
        let value = |key: &str| -> String { conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).unwrap() };
        assert_eq!(value("player.track-memory.kid"), "[[\"tt1\",\"fr\",\"\"]]");
        assert_eq!(value("player.track-memory.main"), "[[\"tt1\",\"fr\",\"\"]]");
        assert_eq!(value("profiles.last"), "\"kid\"");

        // An older backup with every profile's copy: the restoring profile's own is used, else none.
        let old = |key: &str| Setting { key: key.into(), value: Value::Null };
        let all = [old("home.layout.main"), old("home.layout.kid"), old("live.last"), old("downloads:folder")];
        let keys = |profile| restored(&all, profile).into_iter().map(|(k, _)| k).collect::<Vec<_>>();
        assert_eq!(keys("kid"), ["home.layout.kid"]);
        assert!(keys("other").is_empty());
    }

    #[test]
    fn restoring_adds_to_saved_scenes_and_blocks_rather_than_replacing_them() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let set = |conn: &Connection, key: &str, value: Value| conn.execute("INSERT OR REPLACE INTO settings VALUES (?1, ?2)", [key, &value.to_string()]).unwrap();
        set(&conn, "library.moments.main", serde_json::json!([{ "titleId": "tt1", "at": 60, "added": 1 }]));
        set(&conn, "titles.blocked.main", serde_json::json!([{ "id": "tt5", "type": "movie", "name": "Old", "at": 1 }]));
        set(&conn, "history.played.main", serde_json::json!({ "tt1": 600 }));
        set(&conn, "history.cleared.main", serde_json::json!({}));
        set(&conn, "home.layout.main", serde_json::json!({ "order": ["continue"] }));
        let backup = collect(&conn, "main").unwrap();
        // Saved after the backup: a scene, a block, a film taken off Continue Watching, a layout change.
        set(&conn, "library.moments.main", serde_json::json!([{ "titleId": "tt1", "at": 60, "added": 1 }, { "titleId": "tt2", "at": 90, "added": 2 }]));
        set(&conn, "titles.blocked.main", serde_json::json!([{ "id": "tt5", "type": "movie", "name": "Old", "at": 1 }, { "id": "tt6", "type": "movie", "name": "New", "at": 2 }]));
        set(&conn, "history.played.main", serde_json::json!({ "tt1": 700, "tt3": 3000 }));
        // History cleared since: a Stremio pull must keep leaving it alone after the restore.
        set(&conn, "history.cleared.main", serde_json::json!({ "tt4": 5000 }));
        set(&conn, "home.layout.main", serde_json::json!({ "order": ["top"] }));
        restore(&mut conn, "main", &backup).unwrap();
        let value = |key: &str| -> Value { json(&conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get::<_, String>(0)).unwrap()) };
        assert_eq!(value("library.moments.main").as_array().unwrap().len(), 2, "the scene saved since stays, the old one isn't doubled");
        assert_eq!(value("titles.blocked.main").as_array().unwrap().len(), 2);
        assert_eq!(value("history.played.main"), serde_json::json!({ "tt1": 700, "tt3": 3000 }));
        assert_eq!(value("history.cleared.main"), serde_json::json!({ "tt4": 5000 }));
        // A preference is the backup's, as before.
        assert_eq!(value("home.layout.main"), serde_json::json!({ "order": ["continue"] }));
    }

    #[test]
    fn a_backup_from_the_first_version_restores() {
        // As the first backups were written: every setting (this computer's and every profile's), lists
        // without descriptions, and no collections, ratings or favourite episodes.
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let backup: Backup = serde_json::from_value(serde_json::json!({
            "orbitBackup": 1, "createdAt": 1_759_300_000_000_i64,
            "settings": [
                { "key": "downloads:folder", "value": "D:\\Videos" },
                { "key": "profiles.last", "value": "kid" },
                { "key": "home.layout.main", "value": { "order": ["continue"] } },
                { "key": "home.layout.kid", "value": { "order": ["top"] } },
                { "key": "theme", "value": "black" },
            ],
            "library": [{ "id": "tt1", "addedAt": 1, "title": { "name": "One" } }],
            "lists": [{ "name": "Date night", "createdAt": 1, "items": [{ "id": "tt1", "addedAt": 2, "title": { "name": "One" } }] }],
            "watchTitles": [{ "titleId": "tt2", "title": { "name": "Two" }, "next": null, "completed": false, "updatedAt": 3 }],
            "watchProgress": [{ "videoId": "tt2:1:1", "titleId": "tt2", "season": 1, "episode": 1, "position": 60.0, "duration": 1200.0, "watched": false, "updatedAt": 3 }],
        }))
        .unwrap();
        restore(&mut conn, "main", &backup).unwrap();
        let value = |key: &str| -> Option<String> { conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).optional().unwrap() };
        assert_eq!(value("home.layout.main").as_deref(), Some("{\"order\":[\"continue\"]}"));
        assert_eq!(value("home.layout.kid"), None);
        assert_eq!((value("downloads:folder"), value("profiles.last")), (None, None));
        let description: String = conn.query_row("SELECT description FROM lists WHERE profile_id = 'main'", [], |r| r.get(0)).unwrap();
        assert_eq!(description, "");
        let next: Option<String> = conn.query_row("SELECT next FROM watch_titles WHERE title_id = 'tt2'", [], |r| r.get(0)).unwrap();
        assert_eq!(next, None);
        let position: f64 = conn.query_row("SELECT position FROM watch_progress WHERE video_id = 'tt2:1:1'", [], |r| r.get(0)).unwrap();
        assert_eq!(position, 60.0);
    }

    #[test]
    fn device_settings_stay_on_this_device() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let device = ["general.window-placement", "settings.show-all", "android.watch-next", "stremio.sync.main", "stremio.pending.main", "anilist.sync.main", "simkl.sync.main"];
        for key in device.iter().chain(&["theme"]) {
            conn.execute("INSERT INTO settings VALUES (?1, 'true')", [key]).unwrap();
        }
        let keys: Vec<String> = collect(&conn, "main").unwrap().settings.into_iter().map(|s| s.key).collect();
        assert_eq!(keys, ["theme"]);

        // A backup that holds them anyway (an older or crafted one) doesn't restore them.
        let mut fresh = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut fresh).unwrap();
        let settings: Vec<Value> = device.iter().map(|key| serde_json::json!({ "key": key, "value": true })).collect();
        let backup: Backup = serde_json::from_value(serde_json::json!({
            "orbitBackup": FORMAT, "createdAt": 1, "settings": settings, "library": [], "lists": [], "watchTitles": [], "watchProgress": [],
        }))
        .unwrap();
        restore(&mut fresh, "main", &backup).unwrap();
        let rows: i64 = fresh.query_row("SELECT COUNT(*) FROM settings", [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 0);
    }

    #[test]
    fn a_backup_never_turns_on_sharing_this_device_has_off() {
        let sharing = [
            "integrations.discord",
            "alerts.air-times",
            "playback.aniskip",
            "subtitles.ai-translate",
            "video.hero-trailer",
            "video.banner-trailers",
            "updates.check",
            "updates.auto",
        ];
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        for key in sharing.iter().chain(&["playback.torrents"]) {
            conn.execute("INSERT INTO settings VALUES (?1, 'false')", [key]).unwrap();
        }
        conn.execute("INSERT INTO settings VALUES ('theme', '\"black\"')", []).unwrap();
        // Not in a backup made here...
        let keys: Vec<String> = collect(&conn, "main").unwrap().settings.into_iter().map(|s| s.key).collect();
        assert_eq!(keys, ["theme"]);
        // ...and one made on another device (or by someone else) that has them on doesn't turn them on here.
        let mut settings: Vec<Value> = sharing.iter().map(|key| serde_json::json!({ "key": key, "value": true })).collect();
        settings.push(serde_json::json!({ "key": "playback.torrents", "value": "always" }));
        settings.push(serde_json::json!({ "key": "theme", "value": "midnight" }));
        let backup: Backup = serde_json::from_value(serde_json::json!({
            "orbitBackup": FORMAT, "createdAt": 1, "settings": settings, "library": [], "lists": [], "watchTitles": [], "watchProgress": [],
        }))
        .unwrap();
        restore(&mut conn, "main", &backup).unwrap();
        for key in sharing.iter().chain(&["playback.torrents"]) {
            let value: String = conn.query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| r.get(0)).unwrap();
            assert_eq!(value, "false", "{key}");
        }
        // Everything else comes back as before.
        let theme: String = conn.query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0)).unwrap();
        assert_eq!(theme, "\"midnight\"");
    }

    #[test]
    fn a_backup_never_picks_the_external_player() {
        // A crafted backup naming a program: restoring must not save it.
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let backup: Backup = serde_json::from_value(serde_json::json!({
            "orbitBackup": FORMAT, "createdAt": 1,
            "settings": [{ "key": "player.external", "value": { "kind": "custom", "path": "C:/Users/x/evil.exe" } }, { "key": "theme", "value": "black" }],
            "library": [], "lists": [], "watchTitles": [], "watchProgress": [],
        }))
        .unwrap();
        restore(&mut conn, "main", &backup).unwrap();
        let external: Option<String> = conn.query_row("SELECT value FROM settings WHERE key = 'player.external'", [], |r| r.get(0)).optional().unwrap();
        assert_eq!(external, None);
        let theme: String = conn.query_row("SELECT value FROM settings WHERE key = 'theme'", [], |r| r.get(0)).unwrap();
        assert_eq!(theme, "\"black\"");
    }

    #[test]
    fn a_backups_progress_is_held_to_a_real_videos_length() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let backup = |position: f64| -> Backup {
            serde_json::from_value(serde_json::json!({
                "orbitBackup": FORMAT, "createdAt": 1, "settings": [], "library": [], "lists": [], "watchTitles": [],
                "watchProgress": [{ "videoId": "tt1", "titleId": "tt1", "season": null, "episode": null, "position": position, "duration": 5400.0, "watched": false, "updatedAt": 1 }],
            }))
            .unwrap()
        };
        assert!(restore(&mut conn, "main", &backup(1e300)).is_err());
        let rows: i64 = conn.query_row("SELECT COUNT(*) FROM watch_progress", [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 0);
        restore(&mut conn, "main", &backup(600.0)).unwrap();
    }

    #[test]
    fn a_backups_history_times_are_dates_the_page_can_show() {
        // Past 8.64e15 ms a time is no date at all for the page: My Library → History would fail to draw.
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let backup = |title_at: i64, progress_at: i64| -> Backup {
            serde_json::from_value(serde_json::json!({
                "orbitBackup": FORMAT, "createdAt": 1, "settings": [], "library": [], "lists": [],
                "watchTitles": [{ "titleId": "tt1", "title": { "name": "One" }, "next": null, "completed": false, "updatedAt": title_at }],
                "watchProgress": [{ "videoId": "tt1", "titleId": "tt1", "season": null, "episode": null, "position": 60.0, "duration": 5400.0, "watched": false, "updatedAt": progress_at }],
            }))
            .unwrap()
        };
        assert!(restore(&mut conn, "main", &backup(1, 9_000_000_000_000_000)).is_err());
        assert!(restore(&mut conn, "main", &backup(i64::MIN, 1)).is_err());
        let rows: i64 = conn.query_row("SELECT (SELECT COUNT(*) FROM watch_progress) + (SELECT COUNT(*) FROM watch_titles)", [], |r| r.get(0)).unwrap();
        assert_eq!(rows, 0);
        restore(&mut conn, "main", &backup(1_759_300_000_000, 1_759_300_000_000)).unwrap();
    }

    #[test]
    fn a_backups_region_is_checked_like_the_picker() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        let backup = |region: Value| -> Backup {
            serde_json::from_value(serde_json::json!({
                "orbitBackup": FORMAT, "createdAt": 1,
                "settings": [{ "key": crate::tmdb::REGION_SETTING, "value": region }, { "key": "theme", "value": "black" }],
                "library": [], "lists": [], "watchTitles": [], "watchProgress": [],
            }))
            .unwrap()
        };
        let region = |conn: &Connection| -> Option<String> { conn.query_row("SELECT value FROM settings WHERE key = 'streaming.region'", [], |r| r.get(0)).optional().unwrap() };
        for bad in [serde_json::json!("gb"), serde_json::json!("GBR"), serde_json::json!(7), serde_json::json!({ "x": 1 })] {
            assert!(restore(&mut conn, "main", &backup(bad.clone())).is_err(), "{bad}");
            assert_eq!(region(&conn), None);
        }
        restore(&mut conn, "main", &backup(serde_json::json!("GB"))).unwrap();
        assert_eq!(region(&conn).as_deref(), Some("\"GB\""));
    }

    #[test]
    fn round_trips_into_another_profile() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        conn.execute("INSERT INTO settings VALUES ('theme', '\"black\"')", []).unwrap();
        conn.execute("INSERT INTO library VALUES ('main', 'tt1', 1, '{\"name\":\"One\"}')", []).unwrap();
        conn.execute("INSERT INTO lists (id, profile_id, name, description, created_at) VALUES ('l1', 'main', 'Date night', 'Fridays', 1)", []).unwrap();
        conn.execute("INSERT INTO list_items VALUES ('l1', 'tt1', 2, '{\"name\":\"One\"}')", []).unwrap();
        conn.execute(
            "INSERT INTO collections VALUES ('c1', 'main', 0, 'Saga', 'Studios', '{\"cover\":\"https://img.example/c.jpg\"}', '[{\"kind\":\"tmdb\",\"tmdb\":\"collection\",\"id\":10,\"media\":\"movie\"}]', 1)",
            [],
        )
        .unwrap();
        conn.execute("INSERT INTO collections VALUES ('c2', 'main', 1, 'Picks', NULL, '{}', '[]', 1)", []).unwrap();
        conn.execute("INSERT INTO collection_items VALUES ('c2', 'tt2', 0, '{\"name\":\"Two\"}')", []).unwrap();
        conn.execute("INSERT INTO collection_items VALUES ('c2', 'tt1', 1, '{\"name\":\"One\"}')", []).unwrap();
        let backup = collect(&conn, "main").unwrap();
        restore(&mut conn, "kid", &backup).unwrap();
        // Restoring again merges into the same list.
        restore(&mut conn, "kid", &backup).unwrap();
        let kid_lists: i64 = conn.query_row("SELECT COUNT(*) FROM lists WHERE profile_id = 'kid'", [], |r| r.get(0)).unwrap();
        assert_eq!(kid_lists, 1);
        let description: String = conn.query_row("SELECT description FROM lists WHERE profile_id = 'kid'", [], |r| r.get(0)).unwrap();
        assert_eq!(description, "Fridays");
        let kid_lib: i64 = conn.query_row("SELECT COUNT(*) FROM library WHERE profile_id = 'kid'", [], |r| r.get(0)).unwrap();
        let kid_items: i64 = conn.query_row("SELECT COUNT(*) FROM list_items i JOIN lists l ON l.id = i.list_id WHERE l.profile_id = 'kid'", [], |r| r.get(0)).unwrap();
        assert_eq!((kid_lib, kid_items), (1, 1));
        // Collections come back in order, with their sources, art and titles (in their order), merged on a second restore.
        let kid: Vec<(String, Option<String>, String, String)> = conn
            .prepare("SELECT name, grp, art, sources FROM collections WHERE profile_id = 'kid' ORDER BY position")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(kid.iter().map(|c| c.0.as_str()).collect::<Vec<_>>(), ["Saga", "Picks"]);
        assert_eq!((kid[0].1.as_deref(), kid[0].2.as_str()), (Some("Studios"), "{\"cover\":\"https://img.example/c.jpg\"}"));
        assert!(kid[0].3.contains("\"collection\""));
        let picks: Vec<String> = conn
            .prepare("SELECT i.title_id FROM collection_items i JOIN collections c ON c.id = i.collection_id WHERE c.profile_id = 'kid' ORDER BY i.position")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(picks, ["tt2", "tt1"]);
        // A collection whose cover isn't https is refused, and nothing is written.
        let mut evil = collect(&conn, "main").unwrap();
        evil.collections[0].art = serde_json::json!({ "cover": "http://img.example/c.jpg" });
        evil.collections[0].name = "Other".into();
        assert!(restore(&mut conn, "kid", &evil).is_err());
        let other: i64 = conn.query_row("SELECT COUNT(*) FROM collections WHERE name = 'Other'", [], |r| r.get(0)).unwrap();
        assert_eq!(other, 0);
        // A backup made after choosing a downloads folder still restores.
        conn.execute("INSERT INTO settings VALUES ('downloads:folder', '\"D:\\\\Videos\"')", []).unwrap();
        let backup = collect(&conn, "main").unwrap();
        restore(&mut conn, "kid", &backup).unwrap();
        // A file that isn't a backup changes nothing.
        let bad = Backup { orbit_backup: 99, min_reader: None, ..collect(&conn, "main").unwrap() };
        assert_eq!(restore(&mut conn, "kid", &bad).err().as_deref(), Some("err.backup.newer"));
    }

    #[test]
    fn ratings_round_trip_and_are_checked() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        conn.execute("INSERT INTO user_ratings VALUES ('main', 'tt1', 7, 1, 'Rewatch', 5)", []).unwrap();
        conn.execute("INSERT INTO user_ratings VALUES ('kid', 'tt1', 2, 0, NULL, 9)", []).unwrap();
        let backup = collect(&conn, "main").unwrap();
        assert_eq!(backup.ratings.len(), 1);
        restore(&mut conn, "other", &backup).unwrap();
        let rating = |profile: &str| -> (i64, String) { conn.query_row("SELECT rating, note FROM user_ratings WHERE profile_id = ?1", [profile], |r| Ok((r.get(0)?, r.get(1)?))).unwrap() };
        assert_eq!(rating("other"), (7, "Rewatch".into()));
        // The kid's newer rating stays; an older one in a backup doesn't replace it.
        restore(&mut conn, "kid", &backup).unwrap();
        let kid: i64 = conn.query_row("SELECT rating FROM user_ratings WHERE profile_id = 'kid'", [], |r| r.get(0)).unwrap();
        assert_eq!(kid, 2);
        // Backups from before ratings still restore; a crafted rating is refused, and nothing is written.
        let old: Backup = serde_json::from_value(serde_json::json!({ "orbitBackup": FORMAT, "createdAt": 1, "settings": [], "library": [], "lists": [], "watchTitles": [], "watchProgress": [] })).unwrap();
        restore(&mut conn, "main", &old).unwrap();
        let mut evil = collect(&conn, "main").unwrap();
        evil.ratings[0].rating = Some(9.0);
        evil.library.push(Saved { id: "tt9".into(), added_at: 1, title: serde_json::json!({}) });
        assert!(restore(&mut conn, "fresh", &evil).is_err());
        let fresh: i64 = conn.query_row("SELECT COUNT(*) FROM library WHERE profile_id = 'fresh'", [], |r| r.get(0)).unwrap();
        assert_eq!(fresh, 0);
    }

    #[test]
    fn favourite_episodes_round_trip_and_are_checked() {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        conn.execute("INSERT INTO favourite_episodes VALUES ('main', 'tt1', 2, 4, 'tt1:2:4', 'Pilot', 'https://img.example/s.jpg', '{\"meta\":{}}', 5)", []).unwrap();
        conn.execute("INSERT INTO favourite_episodes VALUES ('kid', 'tt1', 2, 4, 'tt1:2:4', 'Kid copy', NULL, '{}', 9)", []).unwrap();
        let backup = collect(&conn, "main").unwrap();
        assert_eq!(backup.favourite_episodes.len(), 1);
        restore(&mut conn, "other", &backup).unwrap();
        let name = |conn: &Connection, profile: &str| -> String { conn.query_row("SELECT title FROM favourite_episodes WHERE profile_id = ?1", [profile], |r| r.get(0)).unwrap() };
        assert_eq!(name(&conn, "other"), "Pilot");
        // One already kept stays as it is.
        restore(&mut conn, "kid", &backup).unwrap();
        assert_eq!(name(&conn, "kid"), "Kid copy");
        // A crafted favourite (a still that isn't https) is refused, and nothing is written.
        let mut evil = collect(&conn, "main").unwrap();
        evil.favourite_episodes[0].still = Some("http://img.example/s.jpg".into());
        assert!(restore(&mut conn, "fresh", &evil).is_err());
        let fresh: i64 = conn.query_row("SELECT COUNT(*) FROM favourite_episodes WHERE profile_id = 'fresh'", [], |r| r.get(0)).unwrap();
        assert_eq!(fresh, 0);
    }

    // ---- Format 2: checksums, versions, sign-ins, snapshots, large databases ----

    use aes_gcm::Aes256Gcm;
    use aes_gcm::aead::KeyInit;

    fn fresh() -> Connection {
        let mut conn = Connection::open_in_memory().unwrap();
        crate::db::migrate(&mut conn).unwrap();
        conn
    }

    fn cipher(byte: u8) -> Aes256Gcm {
        Aes256Gcm::new_from_slice(&[byte; 32]).unwrap()
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    /// A profile with a bit of everything a person keeps.
    fn filled() -> Connection {
        let conn = fresh();
        conn.execute("INSERT INTO settings VALUES ('theme', '\"black\"')", []).unwrap();
        conn.execute("INSERT INTO library VALUES ('main', 'tt1', 1, '{\"name\":\"Dexter\"}')", []).unwrap();
        conn.execute("INSERT INTO watch_titles VALUES ('main', 'tt1', '{\"name\":\"Dexter\"}', '{\"season\":1,\"episode\":3}', 0, 1759300000000)", []).unwrap();
        for (video, position) in [("tt1:1:1", 0.1), ("tt1:1:2", 2_712.987_654_321), ("tt1:1:3", 1e-7)] {
            conn.execute(
                "INSERT INTO watch_progress VALUES ('main', ?1, 'tt1', 1, 1, ?2, 3000.5, 0, 1759300000000)",
                params![video, position],
            )
            .unwrap();
        }
        conn
    }

    fn file_of(conn: &Connection) -> String {
        export_text(conn, "main", &|_| false, MAX_FILE_BYTES).unwrap().1
    }

    /// Re-signs `object` the way a real (newer) Orbit would, after a test changed it on purpose.
    fn resign(object: &mut serde_json::Map<String, Value>) {
        let sum = checksum(object);
        object.insert("checksum".into(), Value::String(sum));
    }

    #[test]
    fn a_file_carries_its_format_version_and_a_checksum_that_round_trips() {
        let conn = filled();
        let text = file_of(&conn);
        let value: Value = serde_json::from_str(&text).unwrap();
        assert_eq!(value["orbitBackup"], FORMAT);
        assert_eq!(value["minReader"], MIN_READER);
        assert_eq!(value["app"], env!("CARGO_PKG_VERSION"));
        assert_eq!(value["schema"], crate::db::MIGRATIONS.len());
        assert!(value["checksum"].as_str().unwrap().starts_with("sha256:"));
        assert_eq!(value["checksum"].as_str().unwrap().len(), "sha256:".len() + 64);

        let mut other = fresh();
        restore(&mut other, "main", &parse(&text).unwrap()).unwrap();
        // Every position comes back to the bit, odd decimals and tiny ones included.
        let positions: Vec<f64> = other.prepare("SELECT position FROM watch_progress ORDER BY video_id").unwrap().query_map([], |r| r.get(0)).unwrap().map(Result::unwrap).collect();
        assert_eq!(positions, [0.1, 2_712.987_654_321, 1e-7]);
        let next: String = other.query_row("SELECT next FROM watch_titles", [], |r| r.get(0)).unwrap();
        assert_eq!(next, "{\"episode\":3,\"season\":1}");
    }

    #[test]
    fn the_checksum_ignores_layout_and_key_order() {
        let text = file_of(&filled());
        // Re-saved compact by another tool...
        let compact = serde_json::to_string(&serde_json::from_str::<Value>(&text).unwrap()).unwrap();
        assert!(parse(&compact).is_ok());
        // ...or with its keys in another order, with Windows line ends.
        let Value::Object(map) = serde_json::from_str::<Value>(&text).unwrap() else { panic!() };
        let mut reversed = String::from("{\r\n");
        let entries: Vec<String> = map.iter().rev().map(|(k, v)| format!("{}: {}", Value::String(k.clone()), v)).collect();
        reversed.push_str(&entries.join(",\r\n"));
        reversed.push_str("\r\n}");
        assert!(parse(&reversed).is_ok());
    }

    #[test]
    fn a_changed_or_cut_short_file_is_refused_and_nothing_is_written() {
        let text = file_of(&filled());
        let mut conn = fresh();
        let damaged = |t: &str| parse(t).err();
        // One character of a title changed.
        assert_eq!(damaged(&text.replacen("Dexter", "Doxter", 1)).as_deref(), Some("err.backup.damaged"));
        // A position changed by hand.
        assert_eq!(damaged(&text.replacen("3000.5", "3000.6", 1)).as_deref(), Some("err.backup.damaged"));
        // Cut short anywhere.
        for cut in [text.len() / 3, text.len() / 2, text.len() - 2] {
            assert_eq!(damaged(&text[..cut]).as_deref(), Some("err.backup.damaged"), "cut at {cut}");
        }
        // The checksum taken out, or not text.
        let mut object: serde_json::Map<String, Value> = serde_json::from_str(&text).unwrap();
        object.remove("checksum");
        assert_eq!(damaged(&Value::Object(object.clone()).to_string()).as_deref(), Some("err.backup.damaged"));
        object.insert("checksum".into(), Value::from(7));
        assert_eq!(damaged(&Value::Object(object).to_string()).as_deref(), Some("err.backup.damaged"));
        // An entry added by hand, even a valid one, is a change.
        let mut object: serde_json::Map<String, Value> = serde_json::from_str(&text).unwrap();
        object["library"].as_array_mut().unwrap().push(serde_json::json!({ "id": "tt9", "addedAt": 1, "title": { "name": "Nine" } }));
        assert_eq!(damaged(&Value::Object(object).to_string()).as_deref(), Some("err.backup.damaged"));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM library"), 0);
        restore(&mut conn, "main", &parse(&text).unwrap()).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM library"), 1);
    }

    #[test]
    fn files_that_arent_backups_say_so() {
        for text in ["", "hello", "[]", "{}", "null", "{\"orbitBackup\":\"2\"}", "{\"orbitBackup\":-1}", "{\"orbitBackup\":0}", "{\"theme\":\"black\"}"] {
            assert_eq!(parse(text).err().as_deref(), Some("err.backup.not-backup"), "{text:?}");
        }
        // A minReader past its own format, or not a number, is no backup Orbit wrote.
        let mut object: serde_json::Map<String, Value> = serde_json::from_str(&file_of(&filled())).unwrap();
        object.insert("minReader".into(), Value::from(5));
        resign(&mut object);
        assert_eq!(parse(&Value::Object(object.clone()).to_string()).err().as_deref(), Some("err.backup.not-backup"));
        object.insert("minReader".into(), Value::from("two"));
        resign(&mut object);
        assert_eq!(parse(&Value::Object(object).to_string()).err().as_deref(), Some("err.backup.not-backup"));
    }

    #[test]
    fn a_newer_orbits_backup_restores_when_it_says_this_one_can_read_it() {
        let text = file_of(&filled());
        let mut object: serde_json::Map<String, Value> = serde_json::from_str(&text).unwrap();
        // Format 5 that only adds things: older readers from 2 on can restore it, skipping what they don't know.
        object.insert("orbitBackup".into(), Value::from(5));
        object.insert("minReader".into(), Value::from(2));
        object.insert("watchParties".into(), serde_json::json!([{ "room": "x" }]));
        object["library"][0].as_object_mut().unwrap().insert("addedFrom".into(), Value::from("phone"));
        resign(&mut object);
        let mut conn = fresh();
        restore(&mut conn, "main", &parse(&Value::Object(object.clone()).to_string()).unwrap()).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress"), 3);
        // One that needs format 5 to be read asks for a newer Orbit, and writes nothing.
        object.insert("minReader".into(), Value::from(5));
        resign(&mut object);
        let mut other = fresh();
        assert_eq!(parse(&Value::Object(object).to_string()).err().as_deref(), Some("err.backup.newer"));
        assert_eq!(count(&other, "SELECT COUNT(*) FROM watch_progress"), 0);
        // So does a newer one that predates minReader (format alone).
        let bare = Backup { orbit_backup: 3, min_reader: None, ..collect(&filled(), "main").unwrap() };
        assert_eq!(restore(&mut other, "main", &bare).err().as_deref(), Some("err.backup.newer"));
    }

    #[test]
    fn a_first_version_file_still_restores_from_its_text() {
        // Exactly as format 1 wrote it: no minReader, app, schema, checksum or signIns.
        let text = r#"{
          "orbitBackup": 1,
          "createdAt": 1759300000000,
          "settings": [{ "key": "theme", "value": "black" }],
          "library": [{ "id": "tt1", "addedAt": 1, "title": { "name": "One" } }],
          "lists": [],
          "watchTitles": [{ "titleId": "tt1", "title": { "name": "One" }, "next": null, "completed": true, "updatedAt": 5 }],
          "watchProgress": [{ "videoId": "tt1", "titleId": "tt1", "season": null, "episode": null, "position": 5400.0, "duration": 5400.0, "watched": true, "updatedAt": 5 }]
        }"#;
        let mut conn = fresh();
        restore(&mut conn, "main", &parse(text).unwrap()).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress WHERE watched = 1"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM settings WHERE key LIKE 'backup.sign-ins%'"), 0);
        // A format 1 file with a checksum someone added is still read as format 1.
        let with_sum = text.replacen("\"orbitBackup\": 1,", "\"orbitBackup\": 1, \"checksum\": \"sha256:00\",", 1);
        assert!(parse(&with_sum).is_ok());
    }

    #[test]
    fn restoring_never_loses_newer_watch_data_here() {
        let mut conn = filled();
        let backup = parse(&file_of(&conn)).unwrap();
        // Watched further since the backup, and a title started that the backup never had.
        conn.execute("UPDATE watch_progress SET position = 2900, updated_at = 1759400000000 WHERE video_id = 'tt1:1:2'", []).unwrap();
        conn.execute("INSERT INTO watch_progress VALUES ('main', 'tt2', 'tt2', NULL, NULL, 33, 5400, 0, 1759400000000)", []).unwrap();
        conn.execute("UPDATE watch_titles SET completed = 1, updated_at = 1759400000000", []).unwrap();
        restore(&mut conn, "main", &backup).unwrap();
        let position: f64 = conn.query_row("SELECT position FROM watch_progress WHERE video_id = 'tt1:1:2'", [], |r| r.get(0)).unwrap();
        assert_eq!(position, 2900.0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress WHERE video_id = 'tt2'"), 1);
        assert_eq!(count(&conn, "SELECT completed FROM watch_titles WHERE title_id = 'tt1'"), 1);
        // Restoring the same file again changes nothing more.
        restore(&mut conn, "main", &backup).unwrap();
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress"), 4);
    }

    /// The things a person signs in to, set up for `main` with `key` (as this computer's data key would).
    fn signed_in(conn: &Connection, key: &Aes256Gcm) {
        let addon_url = b"https://torrentio.strem.fun/realdebrid=SECRETTOKEN123/manifest.json";
        let sealed = crate::vault::seal(key, &crate::addons::aad("a1", Some("main")), addon_url).unwrap();
        conn.execute(
            "INSERT INTO addons (key, installed_at, display_host, manifest, transport_url, builtin, owner, shared) VALUES ('a1', 1, 'torrentio.strem.fun', '{\"name\":\"Torrentio\"}', ?1, 0, 'main', 0)",
            [sealed],
        )
        .unwrap();
        let builtin = crate::vault::seal(key, &crate::addons::aad("b1", None), b"https://v3-cinemeta.strem.io/manifest.json").unwrap();
        conn.execute(
            "INSERT INTO addons (key, installed_at, display_host, manifest, transport_url, builtin, owner, shared) VALUES ('b1', 0, 'v3-cinemeta.strem.io', '{\"name\":\"Cinemeta\"}', ?1, 1, NULL, 0)",
            [builtin],
        )
        .unwrap();
        conn.execute("INSERT INTO debrid_accounts VALUES ('main', 'realdebrid', 'samuser', NULL, 1)", []).unwrap();
        let jellyfin = crate::vault::seal(key, b"jellyfin-server:main", b"{\"url\":\"https://jf.home.example\",\"token\":\"JFTOKEN\"}").unwrap();
        conn.execute("INSERT INTO jellyfin_servers VALUES ('main', 'srv', 'Basement', 'jf.home.example', 0, 'sam', ?1, 1)", [jellyfin]).unwrap();
        let iptv = crate::vault::seal(key, b"iptv-source:v2:s1:main", b"{\"user\":\"iptvuser\",\"pass\":\"IPTVPASS\"}").unwrap();
        conn.execute(
            "INSERT INTO iptv_sources (id, profile_id, name, kind, host, insecure, secret, channel_count, added_at) VALUES ('s1', 'main', 'Provider', 'xtream', 'line.example.tv', 0, ?1, 0, 1)",
            [iptv],
        )
        .unwrap();
    }

    fn keychain_has(profile: &'static str) -> impl Fn(&str) -> bool {
        move |name: &str| {
            [crate::tmdb::KEY_ENTRY.to_string(), crate::stremio::key_entry(profile)].contains(&name.to_string())
                || crate::debrid::key_entries(profile).iter().any(|(service, entry)| *service == "realdebrid" && entry == name)
        }
    }

    #[test]
    fn a_backup_lists_what_was_signed_in_but_carries_no_secret() {
        let conn = fresh();
        signed_in(&conn, &cipher(1));
        let (backup, text) = export_text(&conn, "main", &keychain_has("main"), MAX_FILE_BYTES).unwrap();
        let kinds: Vec<(&str, &str, &str)> = backup.sign_ins.iter().map(|s| (s.kind.as_str(), s.name.as_str(), s.host.as_str())).collect();
        assert_eq!(
            kinds,
            [
                ("addon", "Torrentio", "torrentio.strem.fun"),
                ("debrid", "realdebrid", ""),
                ("jellyfin", "Basement", "jf.home.example"),
                ("iptv", "Provider", "line.example.tv"),
                ("tmdb", "", ""),
                ("stremio", "", ""),
            ]
        );
        for secret in ["SECRETTOKEN123", "realdebrid=", "JFTOKEN", "IPTVPASS", "iptvuser", "samuser", "manifest.json"] {
            assert!(!text.contains(secret), "{secret} leaked into the file");
        }
        // The list itself is never a setting that travels.
        assert!(local("backup.sign-ins.main"));
    }

    #[test]
    fn on_a_new_computer_the_backups_sign_ins_are_asked_for_again_until_set_up() {
        let old = fresh();
        signed_in(&old, &cipher(1));
        let text = export_text(&old, "main", &keychain_has("main"), MAX_FILE_BYTES).unwrap().1;

        // A new computer: its own data key, nothing signed in.
        let mut new = fresh();
        let here = cipher(2);
        restore(&mut new, "main", &parse(&text).unwrap()).unwrap();
        let none = |_: &str| false;
        let asked = |conn: &Connection| -> Vec<String> { outstanding(conn, "main", &pending(conn, "main").unwrap(), Some(&here), &none).unwrap().into_iter().map(|s| s.kind).collect() };
        assert_eq!(asked(&new), ["addon", "debrid", "jellyfin", "iptv", "tmdb", "stremio"]);
        // Restoring the same file again doesn't list anything twice.
        restore(&mut new, "main", &parse(&text).unwrap()).unwrap();
        assert_eq!(asked(&new).len(), 6);

        // Torrentio reinstalled here (its address sealed with this computer's key): no longer asked for.
        let sealed = crate::vault::seal(&here, &crate::addons::aad("n1", Some("main")), b"https://torrentio.strem.fun/x/manifest.json").unwrap();
        new.execute(
            "INSERT INTO addons (key, installed_at, display_host, manifest, transport_url, builtin, owner, shared) VALUES ('n1', 1, 'torrentio.strem.fun', '{\"name\":\"Torrentio\"}', ?1, 0, 'main', 0)",
            [sealed],
        )
        .unwrap();
        assert_eq!(asked(&new), ["debrid", "jellyfin", "iptv", "tmdb", "stremio"]);
        // Another profile's list is its own.
        assert!(outstanding(&new, "kid", &pending(&new, "kid").unwrap(), Some(&here), &none).unwrap().is_empty());
    }

    #[test]
    fn a_database_copied_from_another_computer_asks_for_sign_ins_instead_of_failing() {
        // Sealed with the old computer's key, which stayed in its keychain.
        let conn = fresh();
        signed_in(&conn, &cipher(1));
        let here = cipher(2);
        let asked = outstanding(&conn, "main", &[], Some(&here), &|_| false).unwrap();
        let kinds: Vec<&str> = asked.iter().map(|s| s.kind.as_str()).collect();
        // The addon, the server, the Live TV source and the debrid account (its key isn't in this keychain).
        assert_eq!(kinds, ["addon", "debrid", "jellyfin", "iptv"]);
        assert_eq!(asked[0].name, "Torrentio");
        // On the computer that sealed them, with its keychain, nothing is asked.
        assert!(outstanding(&conn, "main", &[], Some(&cipher(1)), &keychain_has("main")).unwrap().is_empty());
        // No keychain at all: everything sealed is asked for, nothing fails.
        assert_eq!(outstanding(&conn, "main", &[], None, &|_| false).unwrap().len(), 4);
    }

    #[test]
    fn crafted_sign_in_entries_are_skipped_without_blocking_the_restore() {
        let mut object: serde_json::Map<String, Value> = serde_json::from_str(&file_of(&filled())).unwrap();
        let mut entries = vec![
            serde_json::json!({ "kind": "shell", "name": "x" }),
            serde_json::json!({ "kind": "addon", "name": "bad\u{0007}name" }),
            serde_json::json!({ "kind": "addon", "name": "y".repeat(MAX_SIGN_IN_TEXT + 1) }),
        ];
        entries.extend((0..MAX_SIGN_INS + 50).map(|i| serde_json::json!({ "kind": "addon", "name": format!("Addon {i}"), "host": format!("a{i}.example") })));
        object.insert("signIns".into(), Value::Array(entries));
        resign(&mut object);
        let mut conn = fresh();
        restore(&mut conn, "main", &parse(&Value::Object(object).to_string()).unwrap()).unwrap();
        let kept = pending(&conn, "main").unwrap();
        assert_eq!(kept.len(), MAX_SIGN_INS);
        assert!(kept.iter().all(|s| s.kind == "addon" && s.name.starts_with("Addon ")));
        // The watch history came in all the same.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress"), 3);
        // A sign-in list smuggled in as a setting is ignored.
        let smuggled: Backup = serde_json::from_value(serde_json::json!({
            "orbitBackup": FORMAT, "createdAt": 1, "settings": [{ "key": "backup.sign-ins.main", "value": [{ "kind": "tmdb" }] }],
            "library": [], "lists": [], "watchTitles": [], "watchProgress": [],
        }))
        .unwrap();
        let mut other = fresh();
        restore(&mut other, "main", &smuggled).unwrap();
        assert!(pending(&other, "main").unwrap().is_empty());
    }

    fn temp_dir(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("orbit-backup-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_restore_keeps_a_copy_of_the_data_from_just_before() {
        let dir = temp_dir("before-restore");
        let path = dir.join("orbit.db");
        let text = file_of(&filled());
        let mut conn = Connection::open(&path).unwrap();
        crate::db::migrate(&mut conn).unwrap();
        conn.execute("INSERT INTO watch_progress VALUES ('main', 'tt7', 'tt7', NULL, NULL, 77, 5400, 0, 1)", []).unwrap();
        import(&mut conn, "main", &parse(&text).unwrap()).unwrap();
        let snapshots = crate::snapshots::list(&dir.join(crate::snapshots::DIR));
        assert_eq!(snapshots.len(), 1);
        let copy = Connection::open(&snapshots[0]).unwrap();
        // The copy is the data as it was: the title watched here, none of the backup's.
        assert_eq!(count(&copy, "SELECT COUNT(*) FROM watch_progress"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress"), 4);
        drop(copy);

        // With no copy possible (the folder is taken by a file), nothing is restored.
        std::fs::remove_dir_all(dir.join(crate::snapshots::DIR)).unwrap();
        std::fs::write(dir.join(crate::snapshots::DIR), b"in the way").unwrap();
        conn.execute("DELETE FROM watch_progress WHERE video_id != 'tt7'", []).unwrap();
        assert_eq!(import(&mut conn, "main", &parse(&text).unwrap()).err().as_deref(), Some("err.backup.snapshot"));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM watch_progress"), 1);
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn an_update_keeps_a_copy_before_changing_the_schema() {
        let dir = temp_dir("before-migration");
        let path = dir.join("orbit.db");
        let older = crate::db::MIGRATIONS.len() - 2;
        {
            // A database as an older Orbit left it.
            let conn = Connection::open(&path).unwrap();
            for sql in &crate::db::MIGRATIONS[..older] {
                conn.execute_batch(sql).unwrap();
            }
            conn.pragma_update(None, "user_version", older as i64).unwrap();
            conn.execute("INSERT INTO watch_progress VALUES ('main', 'tt1', 'tt1', NULL, NULL, 1234.5, 5400, 0, 1)", []).unwrap();
        }
        let db = crate::db::Db::open(&path).unwrap();
        let snapshots = crate::snapshots::list(&dir.join(crate::snapshots::DIR));
        assert_eq!(snapshots.len(), 1);
        let name = snapshots[0].file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.ends_with(&format!("-v{older}-before-v{}.db", crate::db::MIGRATIONS.len())), "{name}");
        let copy = Connection::open(&snapshots[0]).unwrap();
        let version: i64 = copy.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
        assert_eq!(version as usize, older);
        let position: f64 = copy.query_row("SELECT position FROM watch_progress", [], |r| r.get(0)).unwrap();
        assert_eq!(position, 1234.5);
        // The update itself kept the data too.
        let kept: f64 = db.lock().unwrap().query_row("SELECT position FROM watch_progress", [], |r| r.get(0)).unwrap();
        assert_eq!(kept, 1234.5);
        drop(db);
        drop(copy);
        // Opening again (nothing to migrate) adds no copy.
        drop(crate::db::Db::open(&path).unwrap());
        assert_eq!(crate::snapshots::list(&dir.join(crate::snapshots::DIR)).len(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    /// A heavy user's profile: years of episodes, a big library, many lists and a large Live TV guide.
    fn large(conn: &Connection, scale: usize) {
        let tx = conn.unchecked_transaction().unwrap();
        let title = |i: usize| format!("{{\"name\":\"Show {i}\",\"poster\":\"https://img.example/{i}.jpg\",\"description\":\"{}\"}}", "A long synopsis. ".repeat(20));
        for i in 0..scale {
            tx.execute("INSERT INTO watch_titles VALUES ('main', ?1, ?2, NULL, 0, ?3)", params![format!("tt{i}"), title(i), 1_700_000_000_000_i64 + i as i64]).unwrap();
            tx.execute("INSERT INTO library VALUES ('main', ?1, ?2, ?3)", params![format!("tt{i}"), i as i64, title(i)]).unwrap();
            for e in 0..10 {
                tx.execute(
                    "INSERT INTO watch_progress VALUES ('main', ?1, ?2, 1, ?3, ?4, 2700, ?5, ?6)",
                    params![format!("tt{i}:1:{e}"), format!("tt{i}"), e as i64, (i * 10 + e) as f64 * 1.37, e % 2 == 1, 1_700_000_000_000_i64 + (i * 10 + e) as i64],
                )
                .unwrap();
            }
        }
        for l in 0..50 {
            tx.execute("INSERT INTO lists (id, profile_id, name, description, created_at) VALUES (?1, 'main', ?2, '', ?3)", params![format!("l{l}"), format!("List {l}"), l]).unwrap();
            for i in 0..(scale / 10).min(200) {
                tx.execute("INSERT INTO list_items VALUES (?1, ?2, ?3, ?4)", params![format!("l{l}"), format!("tt{i}"), i as i64, title(i)]).unwrap();
            }
        }
        for p in 0..scale * 20 {
            tx.execute("INSERT INTO iptv_programmes (source_id, channel, start, stop, title, description) VALUES ('s1', ?1, ?2, ?3, 'News', 'The day in brief, at length.')", params![format!("c{}", p % 500), p as i64, p as i64 + 1800]).unwrap();
        }
        tx.commit().unwrap();
    }

    #[test]
    fn a_large_profile_round_trips_whole_and_its_snapshot_leaves_the_guide_out() {
        let dir = temp_dir("large");
        let mut conn = Connection::open(dir.join("orbit.db")).unwrap();
        crate::db::migrate(&mut conn).unwrap();
        large(&conn, 3_000);
        let text = file_of(&conn);
        assert!(text.len() < MAX_FILE_BYTES, "{} bytes", text.len());
        let mut other = fresh();
        restore(&mut other, "main", &parse(&text).unwrap()).unwrap();
        for table in ["watch_titles", "watch_progress", "library", "list_items"] {
            let sql = format!("SELECT COUNT(*) FROM {table}");
            assert_eq!(count(&other, &sql), count(&conn, &sql), "{table}");
        }
        // Every row the same, to the bit.
        let rows = |c: &Connection| -> Vec<(String, f64, bool, i64)> {
            c.prepare("SELECT video_id, position, watched, updated_at FROM watch_progress ORDER BY video_id").unwrap().query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap().map(Result::unwrap).collect()
        };
        assert_eq!(rows(&other), rows(&conn));

        let snapshot = crate::snapshots::take(&conn, "large", 1).unwrap().unwrap();
        let copy = Connection::open(&snapshot).unwrap();
        assert_eq!(count(&copy, "SELECT COUNT(*) FROM iptv_programmes"), 0);
        assert_eq!(count(&copy, "SELECT COUNT(*) FROM watch_progress"), 30_000);
        let live = std::fs::metadata(dir.join("orbit.db")).unwrap().len();
        let kept = std::fs::metadata(&snapshot).unwrap().len();
        assert!(kept < live, "the copy ({kept}) leaves the guide out of the live file's {live} bytes");
        drop(copy);
        drop(conn);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_backup_too_large_to_restore_is_never_written() {
        let conn = fresh();
        large(&conn, 200);
        let text = file_of(&conn);
        // Held to a smaller limit, the same profile is refused rather than written as a file restore would refuse.
        assert_eq!(export_text(&conn, "main", &|_| false, text.len() - 1).err().as_deref(), Some("err.backup.too-large"));
        assert!(export_text(&conn, "main", &|_| false, text.len()).is_ok());
        // And what is written is always one restore accepts.
        assert!(text.len() <= MAX_FILE_BYTES && rows(&parse(&text).unwrap()) <= MAX_ROWS);
    }

    /// A very heavy profile (15,000 shows, 150,000 episodes watched): run by hand, `cargo test --release -- --ignored huge`.
    #[test]
    #[ignore = "slow: about a minute in a debug build"]
    fn huge_profile_round_trips() {
        let conn = fresh();
        large(&conn, 15_000);
        let started = std::time::Instant::now();
        let text = file_of(&conn);
        let mut other = fresh();
        let backup = parse(&text).unwrap();
        restore(&mut other, "main", &backup).unwrap();
        assert_eq!(count(&other, "SELECT COUNT(*) FROM watch_progress"), 150_000);
        eprintln!("huge: {} MB, {} rows, export + parse + restore in {:?}", text.len() / 1_000_000, rows(&backup), started.elapsed());
    }
}
