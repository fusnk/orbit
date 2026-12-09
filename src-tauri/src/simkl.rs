//! Simkl (Settings → Accounts & Services): sign in with a code typed at
//! simkl.com/pin (OAuth device flow, no client secret), then add what's
//! finished in Orbit to the Simkl history. Tokens stay per profile in the OS
//! keychain and only Rust talks to api.simkl.com: fixed HTTPS endpoints, no
//! redirects, bounded typed replies, and errors that never echo a body.
//! See docs/simkl.md.
use crate::{db::Db, keychain, profiles::ActiveProfile};
use reqwest::{Client, Method, Url};
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use std::sync::LazyLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::State;

// Orbit's public Simkl app (simkl.com/settings/developer: AUTH V2, "TV, devices
// & command line"). A client ID is public by design; the device flow needs no
// client secret. A fork registers its own; empty, sign-in says the build isn't configured.
const CLIENT_ID: &str = "ada6e8c12ca2ad92db89cedf03a665c383579b66098c368c87bdad0e7ae5ee67";
const API: &str = "https://api.simkl.com";
const SCOPE: &str = "media:read media:write";
const LIMIT: usize = 1024 * 1024;
/// Refresh a sign-in this long before Simkl's 7-day access token runs out.
const EARLY: u64 = 24 * 60 * 60;
/// Most items one history write carries.
const MAX_ITEMS: usize = 500;

#[derive(Default)]
pub struct Simkl {
    gate: tokio::sync::Mutex<()>,
    /// The sign-in waiting for its code to be approved: never shown to the page.
    pending: std::sync::Mutex<Option<Pending>>,
}
struct Pending {
    profile: String,
    device_code: String,
    until: u64,
}
pub(crate) fn key(profile: &str) -> String {
    format!("simkl-auth.{profile}")
}
pub(crate) fn forget(profile: &str) -> Result<(), String> {
    keychain::delete(&key(profile))
}
fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}
fn client() -> Result<Client, String> {
    static CLIENT: LazyLock<Option<Client>> = LazyLock::new(|| {
        Client::builder()
            .https_only(true)
            .user_agent(concat!("Orbit/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(10))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .ok()
    });
    CLIENT.clone().ok_or_else(|| "network".into())
}
/// `path` on the API with the query every request carries.
fn url(path: &str) -> Result<Url, String> {
    let mut url = Url::parse(API).and_then(|u| u.join(path)).map_err(|_| "invalid-data")?;
    url.query_pairs_mut()
        .append_pair("client_id", CLIENT_ID)
        .append_pair("app-name", "orbit")
        .append_pair("app-version", env!("CARGO_PKG_VERSION"));
    Ok(url)
}
/// A form body (`a=1&b=2`), without pulling in reqwest's form feature.
fn form(pairs: &[(&str, &str)]) -> String {
    let mut url = Url::parse("https://form.invalid/").expect("fixed URL");
    url.query_pairs_mut().extend_pairs(pairs);
    url.query().unwrap_or("").to_owned()
}
/// A reply's status and its body, read up to `LIMIT`.
async fn read(mut response: reqwest::Response) -> Result<(u16, Vec<u8>), String> {
    let status = response.status().as_u16();
    if response.content_length().is_some_and(|n| n > LIMIT as u64) {
        return Err("invalid-data".into());
    }
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "network")? {
        if body.len() + chunk.len() > LIMIT {
            return Err("invalid-data".into());
        }
        body.extend_from_slice(&chunk);
    }
    Ok((status, body))
}
fn checked(status: u16) -> Result<(), String> {
    match status {
        200..=299 => Ok(()),
        401 | 403 => Err("denied".into()),
        412 => Err("unconfigured".into()),
        429 => Err("rate-limited".into()),
        _ => Err("network".into()),
    }
}
async fn post_form(path: &str, pairs: &[(&str, &str)]) -> Result<(u16, Vec<u8>), String> {
    let response = client()?
        .post(url(path)?)
        .header(reqwest::header::CONTENT_TYPE, "application/x-www-form-urlencoded")
        .body(form(pairs))
        .send()
        .await
        .map_err(|_| "network")?;
    read(response).await
}

/// What Simkl answers a token request with; `error` while a code waits.
#[derive(Deserialize, Default)]
struct TokenReply {
    access_token: Option<String>,
    refresh_token: Option<String>,
    expires_in: Option<u64>,
    scope: Option<String>,
    error: Option<String>,
}
/// A saved sign-in.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Tokens {
    access: String,
    refresh: String,
    /// Unix seconds when `access` stops working.
    expires: u64,
}
/// Simkl's tokens are 43 letters, digits and `_` (`simkl_at_…`, `simkl_rt_…`);
/// anything that could mean something in a header is refused.
fn valid_token(token: &str) -> bool {
    (16..=512).contains(&token.len()) && token.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
}
/// The sign-in a token reply gives, if it's whole and may write history.
/// `previous`: the refresh token sent, kept when a reply leaves it out.
fn tokens_from(reply: &TokenReply, previous: Option<&str>, at: u64) -> Result<Tokens, String> {
    let access = reply.access_token.as_deref().filter(|t| valid_token(t)).ok_or("invalid-data")?;
    let refresh = reply.refresh_token.as_deref().or(previous).filter(|t| valid_token(t)).ok_or("invalid-data")?;
    // An unknown scope is quietly cut to read-only: without write, nothing can be sent.
    if let Some(scope) = &reply.scope
        && !scope.split([' ', ',']).any(|s| s == "media:write")
    {
        return Err("denied".into());
    }
    let lifetime = reply.expires_in.unwrap_or(7 * 24 * 60 * 60).clamp(60, 365 * 24 * 60 * 60);
    Ok(Tokens { access: access.to_owned(), refresh: refresh.to_owned(), expires: at + lifetime })
}
fn load(profile: &str) -> Result<Option<Tokens>, String> {
    let Some(text) = keychain::get(&key(profile)).map_err(|_| "keychain")? else { return Ok(None) };
    // A sign-in that can't be read is as good as none: connect again.
    Ok(serde_json::from_str::<Tokens>(&text).ok().filter(|t| valid_token(&t.access) && valid_token(&t.refresh)))
}
fn store(profile: &str, tokens: &Tokens) -> Result<(), String> {
    keychain::set(&key(profile), &serde_json::to_string(tokens).map_err(|_| "invalid-data")?).map_err(|_| "keychain".into())
}
async fn refresh(tokens: &Tokens) -> Result<Tokens, String> {
    let (status, body) = post_form("/oauth2/token", &[("grant_type", "refresh_token"), ("client_id", CLIENT_ID), ("refresh_token", &tokens.refresh)]).await?;
    if status == 400 {
        // The grant is gone (revoked, or unused for 180 days).
        return Err("denied".into());
    }
    checked(status)?;
    tokens_from(&serde_json::from_slice(&body).map_err(|_| "invalid-data")?, Some(&tokens.refresh), now())
}
/// `profile`'s sign-in, refreshed (and saved) first if it's about to run out.
async fn current(profile: &str) -> Result<Option<Tokens>, String> {
    let Some(tokens) = load(profile)? else { return Ok(None) };
    if tokens.expires > now() + EARLY {
        return Ok(Some(tokens));
    }
    let fresh = refresh(&tokens).await?;
    store(profile, &fresh)?;
    Ok(Some(fresh))
}
/// A signed-in JSON request. A refused token is refreshed and tried once more
/// (Simkl's own advice for a 401: the access token may have run out early).
async fn call(profile: &str, tokens: &mut Tokens, method: Method, path: &str, body: Option<&Value>) -> Result<Vec<u8>, String> {
    for attempt in 0..2 {
        let mut request = client()?.request(method.clone(), url(path)?).bearer_auth(&tokens.access);
        if let Some(body) = body {
            request = request.json(body);
        }
        let (status, reply) = read(request.send().await.map_err(|_| "network")?).await?;
        if status == 401 && attempt == 0 {
            *tokens = refresh(tokens).await?;
            store(profile, tokens)?;
            continue;
        }
        checked(status)?;
        return Ok(reply);
    }
    Err("denied".into())
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Account {
    name: String,
}
#[derive(Deserialize)]
struct SettingsUser {
    name: Option<String>,
}
#[derive(Deserialize)]
struct SettingsReply {
    user: Option<SettingsUser>,
}
fn account(body: &[u8]) -> Result<Account, String> {
    let reply: SettingsReply = serde_json::from_slice(body).map_err(|_| "invalid-data")?;
    let name = reply.user.and_then(|u| u.name).map(|n| n.trim().to_owned()).filter(|n| !n.is_empty() && n.chars().count() <= 200).ok_or("invalid-data")?;
    Ok(Account { name })
}
async fn whoami(profile: &str, tokens: &mut Tokens) -> Result<Account, String> {
    account(&call(profile, tokens, Method::GET, "/users/settings", None).await?)
}

fn setting(db: &Db, prefix: &str, profile: &str) -> Result<bool, String> {
    Ok(db
        .lock()?
        .query_row("SELECT value FROM settings WHERE key=?1", [format!("{prefix}.{profile}")], |r| r.get::<_, String>(0))
        .optional()
        .map_err(|_| "invalid-data")?
        .as_deref()
        == Some("true"))
}
fn enabled(db: &Db, profile: &str, on: bool) -> Result<(), String> {
    db.lock()?
        .execute(
            "INSERT INTO settings(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![format!("simkl.sync.{profile}"), if on { "true" } else { "false" }],
        )
        .map_err(|_| "invalid-data")?;
    Ok(())
}

#[derive(Serialize)]
pub struct Status {
    configured: bool,
    connected: bool,
    error: Option<String>,
    account: Option<Account>,
    enabled: bool,
}
#[tauri::command]
pub async fn simkl_status(active: State<'_, ActiveProfile>, db: State<'_, Db>, state: State<'_, Simkl>) -> Result<Status, String> {
    let profile = active.id()?;
    let (connected, account, error) = {
        let _guard = state.gate.lock().await;
        match current(&profile).await {
            Ok(Some(mut tokens)) => match whoami(&profile, &mut tokens).await {
                Ok(account) => (true, Some(account), None),
                Err(error) => (true, None, Some(error)),
            },
            Ok(None) => (false, None, None),
            // A refresh that failed still leaves a saved sign-in to disconnect.
            Err(error) => (keychain::get(&key(&profile)).ok().flatten().is_some(), None, Some(error)),
        }
    };
    if active.id()? != profile {
        return Err("signed-out".into());
    }
    Ok(Status { configured: !CLIENT_ID.is_empty(), connected, error, account, enabled: setting(&db, "simkl.sync", &profile)? })
}

#[derive(Deserialize)]
struct DeviceReply {
    device_code: String,
    user_code: String,
    verification_uri: Option<String>,
    expires_in: Option<u64>,
    interval: Option<u64>,
}
/// What the page shows while a sign-in waits: the code to type, and where.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Code {
    user_code: String,
    url: String,
    interval: u64,
    expires_in: u64,
}
/// The code Simkl gave, if it's one to show: a short code (`XXXX-YYYY`), and
/// simkl.com's own page to type it at.
fn code(reply: &DeviceReply) -> Option<Code> {
    let user_code = reply.user_code.trim();
    if !(4..=16).contains(&user_code.len()) || !user_code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return None;
    }
    if !(16..=512).contains(&reply.device_code.len()) || reply.device_code.bytes().any(|b| !b.is_ascii_graphic()) {
        return None;
    }
    let page = reply.verification_uri.as_deref().unwrap_or("https://simkl.com/pin");
    let url = Url::parse(page).ok().filter(|u| {
        u.scheme() == "https" && matches!(u.host_str(), Some("simkl.com" | "www.simkl.com")) && u.port().is_none() && u.username().is_empty() && u.password().is_none()
    })?;
    Some(Code {
        user_code: user_code.to_owned(),
        url: url.to_string(),
        interval: reply.interval.unwrap_or(5).clamp(1, 60),
        expires_in: reply.expires_in.unwrap_or(900).clamp(60, 1800),
    })
}
/// Starts signing in: asks Simkl for a code and opens its page to type it at.
#[tauri::command]
pub async fn simkl_begin(active: State<'_, ActiveProfile>, state: State<'_, Simkl>) -> Result<Code, String> {
    if CLIENT_ID.is_empty() {
        return Err("unconfigured".into());
    }
    let profile = active.id()?;
    let (status, body) = post_form("/oauth2/device", &[("client_id", CLIENT_ID), ("scope", SCOPE)]).await?;
    checked(status)?;
    let reply: DeviceReply = serde_json::from_slice(&body).map_err(|_| "invalid-data")?;
    let shown = code(&reply).ok_or("invalid-data")?;
    if active.id()? != profile {
        return Err("signed-out".into());
    }
    *state.pending.lock().map_err(|_| "failed")? = Some(Pending { profile, device_code: reply.device_code, until: now() + shown.expires_in });
    // The code is on screen too, so a browser that doesn't open costs nothing.
    if let Ok(page) = Url::parse(&shown.url) {
        let _ = crate::browser::open_in_browser(&page);
    }
    Ok(shown)
}
/// What one look at a waiting sign-in found.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Poll {
    Pending,
    SlowDown,
    Expired,
    Connected,
}
fn poll_outcome(status: u16, reply: &TokenReply) -> Result<Option<Poll>, String> {
    match (status, reply.error.as_deref()) {
        (200, _) => Ok(None),
        (400, Some("authorization_pending")) => Ok(Some(Poll::Pending)),
        (400, Some("slow_down")) => Ok(Some(Poll::SlowDown)),
        (400, Some("expired_token" | "invalid_grant")) => Ok(Some(Poll::Expired)),
        (401, _) => Err("unconfigured".into()),
        (status, _) => checked(status).and(Err("invalid-data".into())),
    }
}
/// Looks once whether the code was approved; the page asks again after `interval`.
#[tauri::command]
pub async fn simkl_poll(active: State<'_, ActiveProfile>, db: State<'_, Db>, state: State<'_, Simkl>) -> Result<Poll, String> {
    let _guard = state.gate.lock().await;
    let profile = active.id()?;
    let device_code = {
        let mut pending = state.pending.lock().map_err(|_| "failed")?;
        match pending.as_ref() {
            Some(p) if p.profile == profile && p.until > now() => p.device_code.clone(),
            _ => {
                *pending = None;
                return Ok(Poll::Expired);
            }
        }
    };
    let (status, body) = post_form("/oauth2/token", &[("grant_type", "urn:ietf:params:oauth:grant-type:device_code"), ("client_id", CLIENT_ID), ("device_code", &device_code)]).await?;
    let reply: TokenReply = serde_json::from_slice(&body).unwrap_or_default();
    if let Some(outcome) = poll_outcome(status, &reply)? {
        if outcome == Poll::Expired {
            *state.pending.lock().map_err(|_| "failed")? = None;
        }
        return Ok(outcome);
    }
    *state.pending.lock().map_err(|_| "failed")? = None;
    let mut tokens = tokens_from(&reply, None, now())?;
    whoami(&profile, &mut tokens).await?;
    if active.id()? != profile {
        return Err("signed-out".into());
    }
    store(&profile, &tokens)?;
    enabled(&db, &profile, true)?;
    Ok(Poll::Connected)
}
/// Gives up on a sign-in still waiting for its code.
#[tauri::command]
pub fn simkl_cancel(state: State<'_, Simkl>) -> Result<(), String> {
    *state.pending.lock().map_err(|_| "failed")? = None;
    Ok(())
}
#[tauri::command]
pub async fn simkl_disconnect(active: State<'_, ActiveProfile>, db: State<'_, Db>, state: State<'_, Simkl>) -> Result<(), String> {
    let profile = active.id()?;
    enabled(&db, &profile, false)?;
    let _guard = state.gate.lock().await;
    enabled(&db, &profile, false)?;
    // Ends the grant on Simkl too (it always answers 200, so there's nothing to check).
    if let Ok(Some(tokens)) = load(&profile) {
        let _ = post_form("/oauth2/revoke", &[("client_id", CLIENT_ID), ("token", &tokens.refresh)]).await;
    }
    forget(&profile).map_err(|_| "keychain".into())
}
#[tauri::command]
pub async fn simkl_set_enabled(active: State<'_, ActiveProfile>, db: State<'_, Db>, on: bool) -> Result<(), String> {
    enabled(&db, &active.id()?, on)
}

/// A finished film or episode, by the id Orbit plays it under.
#[derive(Deserialize, Debug, Clone)]
pub struct Watched {
    id: String,
    season: Option<u32>,
    episode: Option<u32>,
}
fn positive(text: &str) -> Option<u64> {
    (text.len() <= 12).then(|| text.parse().ok()).flatten().filter(|n| *n > 0)
}
/// The ids Simkl matches `id` by: IMDb, TMDB, Kitsu, MyAnimeList or AniList.
/// Anything else (an addon's own ids) is left out rather than matched by name.
fn ids(id: &str) -> Option<Value> {
    if let Some(digits) = id.strip_prefix("tt")
        && (1..=16).contains(&digits.len())
        && digits.bytes().all(|b| b.is_ascii_digit())
    {
        return Some(json!({ "imdb": id }));
    }
    let (namespace, rest) = id.split_once(':')?;
    let rest = rest.strip_prefix("anime:").unwrap_or(rest);
    let name = match namespace {
        "tmdb" => "tmdb",
        "kitsu" => "kitsu",
        "mal" => "mal",
        "anilist" => "anilist",
        _ => return None,
    };
    Some(json!({ name: positive(rest)? }))
}
/// Anime ids number each season apart: their episodes are all season 1 to Simkl.
fn anime(id: &str) -> bool {
    ["kitsu:", "mal:", "anilist:"].iter().any(|p| id.starts_with(p))
}
/// A show in a history write: Orbit's id, Simkl's ids, and its seasons' episode numbers.
type Show = (String, Value, Vec<(u32, Vec<u32>)>);
/// The /sync/history body for `items`: films under `movies`, episodes grouped
/// by show and season under `shows`. Items Simkl couldn't match are dropped.
fn history_body(items: &[Watched]) -> Option<Value> {
    let mut movies = Vec::new();
    // Kept in the order first seen, so the body is the same for the same items.
    let mut shows: Vec<Show> = Vec::new();
    for item in items.iter().take(MAX_ITEMS) {
        let Some(ids) = ids(&item.id) else { continue };
        match (item.season, item.episode) {
            (None, None) => movies.push(json!({ "ids": ids })),
            (Some(season), Some(episode)) if (1..=1000).contains(&season) && (1..=100_000).contains(&episode) => {
                if anime(&item.id) && season != 1 {
                    continue;
                }
                let at = match shows.iter().position(|(id, _, _)| *id == item.id) {
                    Some(at) => at,
                    None => {
                        shows.push((item.id.clone(), ids, Vec::new()));
                        shows.len() - 1
                    }
                };
                let seasons = &mut shows[at].2;
                match seasons.iter_mut().find(|(n, _)| *n == season) {
                    Some((_, episodes)) if !episodes.contains(&episode) => episodes.push(episode),
                    Some(_) => {}
                    None => seasons.push((season, vec![episode])),
                }
            }
            _ => {}
        }
    }
    if movies.is_empty() && shows.is_empty() {
        return None;
    }
    let shows: Vec<Value> = shows
        .into_iter()
        .map(|(_, ids, seasons)| {
            let seasons: Vec<Value> = seasons
                .into_iter()
                .map(|(number, episodes)| json!({ "number": number, "episodes": episodes.into_iter().map(|n| json!({ "number": n })).collect::<Vec<_>>() }))
                .collect();
            json!({ "ids": ids, "seasons": seasons })
        })
        .collect();
    let mut body = Map::new();
    if !movies.is_empty() {
        body.insert("movies".into(), Value::Array(movies));
    }
    if !shows.is_empty() {
        body.insert("shows".into(), Value::Array(shows));
    }
    Some(Value::Object(body))
}
fn permitted(active: &ActiveProfile, db: &Db, p: &str) -> Result<bool, String> {
    Ok(active.id()? == p && setting(db, "simkl.sync", p)? && !setting(db, "history.paused", p)?)
}
/// Adds what was just finished in Orbit to the Simkl history. Simkl ignores
/// what's already there, so sending something twice changes nothing.
#[tauri::command]
pub async fn simkl_add_history(active: State<'_, ActiveProfile>, db: State<'_, Db>, state: State<'_, Simkl>, items: Vec<Watched>) -> Result<(), String> {
    let _guard = state.gate.lock().await;
    let p = active.id()?;
    if !permitted(&active, &db, &p)? || items.iter().any(|i| i.id.len() > 64) {
        return Ok(());
    }
    let Some(body) = history_body(&items) else { return Ok(()) };
    let Some(mut tokens) = current(&p).await? else { return Ok(()) };
    // Checked again after the refresh wait, so a pending write can't cross profiles.
    if !permitted(&active, &db, &p)? {
        return Ok(());
    }
    call(&p, &mut tokens, Method::POST, "/sync/history", Some(&body)).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn item(id: &str, season: Option<u32>, episode: Option<u32>) -> Watched {
        Watched { id: id.into(), season, episode }
    }
    #[test]
    fn ids_cover_stable_namespaces_only() {
        assert_eq!(ids("tt0903747"), Some(json!({ "imdb": "tt0903747" })));
        assert_eq!(ids("tmdb:1396"), Some(json!({ "tmdb": 1396 })));
        assert_eq!(ids("kitsu:anime:12"), Some(json!({ "kitsu": 12 })));
        assert_eq!(ids("mal:21"), Some(json!({ "mal": 21 })));
        assert_eq!(ids("anilist:1"), Some(json!({ "anilist": 1 })));
        for bad in ["tt", "ttabc", "tmdb:0", "tmdb:-1", "tmdb:1x", "yt:abc", "local:file", "kitsu:", "tt1\"x"] {
            assert_eq!(ids(bad), None, "{bad}");
        }
    }
    #[test]
    fn a_body_groups_episodes_by_show_and_season() {
        let body = history_body(&[
            item("tt0903747", Some(1), Some(1)),
            item("tt0903747", Some(1), Some(2)),
            item("tt0903747", Some(1), Some(2)),
            item("tt0903747", Some(2), Some(1)),
            item("tt0133093", None, None),
        ])
        .unwrap();
        assert_eq!(
            body,
            json!({
                "movies": [{ "ids": { "imdb": "tt0133093" } }],
                "shows": [{ "ids": { "imdb": "tt0903747" }, "seasons": [
                    { "number": 1, "episodes": [{ "number": 1 }, { "number": 2 }] },
                    { "number": 2, "episodes": [{ "number": 1 }] },
                ] }],
            })
        );
    }
    #[test]
    fn specials_unknown_ids_and_later_anime_seasons_are_left_out() {
        assert_eq!(history_body(&[item("tt1", Some(0), Some(1)), item("yt:abc", None, None), item("kitsu:12", Some(2), Some(1)), item("tt1", Some(1), None)]), None);
        assert_eq!(history_body(&[item("kitsu:12", Some(1), Some(3))]).unwrap(), json!({ "shows": [{ "ids": { "kitsu": 12 }, "seasons": [{ "number": 1, "episodes": [{ "number": 3 }] }] }] }));
    }
    #[test]
    fn a_token_reply_without_write_access_is_refused() {
        let reply = |scope: Option<&str>| TokenReply { access_token: Some("simkl_at_".to_owned() + &"a".repeat(34)), refresh_token: Some("simkl_rt_".to_owned() + &"b".repeat(34)), expires_in: Some(604_800), scope: scope.map(Into::into), error: None };
        assert_eq!(tokens_from(&reply(Some("media:read")), None, 0), Err("denied".into()));
        let tokens = tokens_from(&reply(Some("media:read media:write")), None, 10).unwrap();
        assert_eq!(tokens.expires, 604_810);
    }
    #[test]
    fn a_refresh_reply_without_a_refresh_token_keeps_the_old_one() {
        let reply = TokenReply { access_token: Some("simkl_at_".to_owned() + &"c".repeat(34)), ..Default::default() };
        let old = "simkl_rt_".to_owned() + &"d".repeat(34);
        assert_eq!(tokens_from(&reply, Some(&old), 0).unwrap().refresh, old);
        assert_eq!(tokens_from(&TokenReply { access_token: Some("bad token\r\n".into()), ..Default::default() }, Some(&old), 0), Err("invalid-data".into()));
    }
    #[test]
    fn only_simkls_own_page_is_shown_for_the_code() {
        let reply = |uri: &str, code: &str| DeviceReply { device_code: "d".repeat(40), user_code: code.into(), verification_uri: Some(uri.into()), expires_in: Some(900), interval: Some(5) };
        assert_eq!(code(&reply("https://simkl.com/pin", "ABCD-EFGH")).map(|c| c.url), Some("https://simkl.com/pin".into()));
        assert!(code(&reply("https://evil.example/pin", "ABCD-EFGH")).is_none());
        assert!(code(&reply("http://simkl.com/pin", "ABCD-EFGH")).is_none());
        assert!(code(&reply("https://simkl.com/pin", "<script>")).is_none());
    }
    #[test]
    fn polling_reads_simkls_waiting_answers() {
        let with = |error: &str| TokenReply { error: Some(error.into()), ..Default::default() };
        assert_eq!(poll_outcome(400, &with("authorization_pending")), Ok(Some(Poll::Pending)));
        assert_eq!(poll_outcome(400, &with("slow_down")), Ok(Some(Poll::SlowDown)));
        assert_eq!(poll_outcome(400, &with("expired_token")), Ok(Some(Poll::Expired)));
        assert_eq!(poll_outcome(401, &with("invalid_client")), Err("unconfigured".into()));
        assert_eq!(poll_outcome(200, &TokenReply::default()), Ok(None));
        assert_eq!(poll_outcome(500, &TokenReply::default()), Err("network".into()));
    }
    #[test]
    fn a_form_body_is_encoded() {
        assert_eq!(form(&[("a", "b c"), ("d", "e&f=g")]), "a=b+c&d=e%26f%3Dg");
    }
}
