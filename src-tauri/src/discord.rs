//! Discord Rich Presence (Settings → Integrations, off by default): shows
//! "Watching <title>" on the person's Discord profile while Orbit plays, and
//! what they're doing (browsing movies, a title's page…) the rest of the time.
//! It talks only to the Discord app on this PC, over its local pipe; Discord
//! then shares it with the person's friends. Discord being closed is normal,
//! so failures stay quiet.

use std::collections::HashMap;
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use discord_rich_presence::activity::{Activity, ActivityType, Assets, Button, StatusDisplayType, Timestamps};
use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use tauri::State;

/// Orbit's application on the Discord Developer Portal. Public, not a secret:
/// it only names the app (and "Orbit" in "Watching Orbit").
const APP_ID: &str = "1555736136205344880";
/// The Orbit logo, uploaded to that application as a Rich Presence asset.
const LOGO: &str = "orbit";
/// Discord's limits: text fields take 2–128 characters, image URLs up to 256.
const MAX_TEXT: usize = 128;
const MAX_IMAGE_URL: usize = 256;

/// What's happening, as the page describes it.
#[derive(serde::Deserialize)]
pub struct Presence {
    /// The movie or show, or what they're doing ("Browsing movies").
    title: String,
    /// E.g. "S1 · E2 · Pilot", "Paused", or the title whose page is open.
    state: String,
    /// The poster (or a channel's logo), if it's an https image; an http one is tried over https.
    image: Option<String>,
    /// Unix seconds: when playback (as if from the start) or browsing began, and when playback will end.
    start: Option<i64>,
    end: Option<i64>,
    /// The title's IMDb id ("tt0096697"), for a button to its IMDb page, with the button's label.
    #[serde(default)]
    imdb: Option<String>,
    #[serde(default, rename = "imdbLabel")]
    imdb_label: Option<String>,
}

enum Message {
    Set(Presence),
    Clear,
}

pub struct Discord(Mutex<Sender<Message>>);

impl Discord {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        // Pipe I/O blocks, so it gets its own thread and commands return at once.
        if let Err(e) = std::thread::Builder::new().name("discord".into()).spawn(move || run(&rx)) {
            crate::diagnostics::warn(&format!("discord: {e}"));
        }
        Self(Mutex::new(tx))
    }

    fn send(&self, message: Message) -> Result<(), String> {
        self.0.lock().map_err(|_| "Discord unavailable")?.send(message).map_err(|_| "Discord unavailable".into())
    }
}

fn run(rx: &Receiver<Message>) {
    let mut client: Option<DiscordIpcClient> = None;
    let mut upgraded = HashMap::new();
    while let Ok(mut message) = rx.recv() {
        // Only the newest matters, and Discord rate-limits updates.
        while let Ok(newer) = rx.try_recv() {
            message = newer;
        }
        if let Message::Set(presence) = &mut message {
            presence.image = presence.image.take().and_then(|url| shareable(url, &mut upgraded));
        }
        // One retry: the first failure may just mean Discord restarted since the last update.
        for _ in 0..2 {
            if client.is_none() {
                // Nothing to clear if we aren't connected.
                if matches!(message, Message::Clear) {
                    break;
                }
                let mut fresh = DiscordIpcClient::new(APP_ID);
                if fresh.connect().is_err() {
                    break; // Discord isn't running.
                }
                client = Some(fresh);
            }
            let Some(connected) = client.as_mut() else { break };
            let sent = match &message {
                Message::Set(presence) => connected.set_activity(activity(presence)),
                Message::Clear => connected.clear_activity(),
            };
            if sent.is_ok() {
                break;
            }
            let _ = connected.close();
            client = None;
        }
    }
}

fn activity(p: &Presence) -> Activity<'_> {
    let title = text(&p.title);
    let image = p.image.as_deref().filter(|url| poster_ok(url));
    let mut assets = Assets::new().large_image(image.unwrap_or(LOGO));
    if let Some(title) = title.clone() {
        assets = assets.large_text(title);
    }
    // A poster or channel logo keeps Orbit's logo, small in its corner.
    if image.is_some() {
        assets = assets.small_image(LOGO).small_text("Orbit");
    }
    // Discord's only fitting verb is "Watching" (the profile reads "Watching Orbit").
    // The member list shows the details, not just "Orbit": the title playing, or
    // what they're doing ("Browsing movies", "Searching").
    let mut activity = Activity::new()
        .activity_type(ActivityType::Watching)
        .status_display_type(StatusDisplayType::Details)
        .assets(assets);
    if let Some(title) = title {
        activity = activity.details(title);
    }
    if let Some(state) = text(&p.state) {
        activity = activity.state(state);
    }
    if p.start.is_some() || p.end.is_some() {
        let mut times = Timestamps::new();
        if let Some(start) = p.start {
            times = times.start(start);
        }
        if let Some(end) = p.end {
            times = times.end(end);
        }
        activity = activity.timestamps(times);
    }
    if let Some(button) = imdb_button(p) {
        activity = activity.buttons(vec![button]);
    }
    activity
}

/// "View on IMDb", for friends who see the presence (Discord doesn't let the person click their own).
/// The address is built here from a bare IMDb id, so nothing else can be linked.
fn imdb_button(p: &Presence) -> Option<Button<'static>> {
    let id = p.imdb.as_deref()?;
    let digits = id.strip_prefix("tt")?;
    if !(1..=12).contains(&digits.len()) || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let label = p.imdb_label.as_deref().map(str::trim).filter(|l| !l.is_empty())?;
    // Discord's limit for a button's label: 32 characters.
    Some(Button::new(label.chars().take(32).collect::<String>(), format!("https://www.imdb.com/title/{id}/")))
}

/// Text Discord will accept: trimmed, at least 2 and at most 128 characters.
fn text(value: &str) -> Option<String> {
    let value = value.trim();
    (value.chars().count() >= 2).then(|| value.chars().take(MAX_TEXT).collect())
}

/// Posters come from addons: only plain https URLs Discord can fetch go through.
/// Discord passes the address on to everyone who sees the presence, so one
/// that may carry a secret stays home (the Orbit logo shows instead): a login,
/// a query (where tokens and keys usually sit), RPDB's (its key is in the
/// path, and catalog addons hand such posters out), or a host on this machine
/// or the LAN (a media server's address).
fn poster_ok(url: &str) -> bool {
    if !url.starts_with("https://") || url.len() > MAX_IMAGE_URL || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    reqwest::Url::parse(url).is_ok_and(|u| {
        u.username().is_empty()
            && u.password().is_none()
            && u.query().is_none()
            && !u.host_str().is_some_and(|h| h.eq_ignore_ascii_case(crate::rpdb::HOST))
            && !crate::addons::net::is_private_host(&u)
    })
}

/// The image Discord can be given for `url`. IPTV providers often list channel
/// logos over plain http, which Discord won't show: the same address over https
/// is used instead when it answers with an image (looked up once per address;
/// `upgraded` remembers the answer). Otherwise none, and the Orbit logo shows.
fn shareable(url: String, upgraded: &mut HashMap<String, Option<String>>) -> Option<String> {
    if poster_ok(&url) {
        return Some(url);
    }
    let https = format!("https://{}", url.strip_prefix("http://")?);
    if !poster_ok(&https) {
        return None;
    }
    if let Some(known) = upgraded.get(&url) {
        return known.clone();
    }
    let answer = tauri::async_runtime::block_on(serves_image(&https)).then_some(https);
    if upgraded.len() >= 256 {
        upgraded.clear();
    }
    upgraded.insert(url, answer.clone());
    answer
}

/// Whether `url` answers with an image, without following redirects (Discord may not).
/// The address is a provider's (a channel logo), so a name leading into this machine or
/// the LAN is refused when it's looked up, as for any address an addon or provider names.
async fn serves_image(url: &str) -> bool {
    static CLIENT: LazyLock<Option<reqwest::Client>> = LazyLock::new(|| {
        crate::addons::net::guard_lan(reqwest::Client::builder()).https_only(true).timeout(Duration::from_secs(4)).redirect(reqwest::redirect::Policy::none()).build().ok()
    });
    let Some(client) = CLIENT.as_ref() else { return false };
    client.head(url).send().await.is_ok_and(|r| {
        r.status().is_success() && r.headers().get(reqwest::header::CONTENT_TYPE).and_then(|t| t.to_str().ok()).is_some_and(|t| t.starts_with("image/"))
    })
}

#[tauri::command]
pub fn discord_set_activity(discord: State<'_, Discord>, presence: Presence) -> Result<(), String> {
    discord.send(Message::Set(presence))
}

#[tauri::command]
pub fn discord_clear(discord: State<'_, Discord>) -> Result<(), String> {
    discord.send(Message::Clear)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn member_list_shows_what_they_are_doing_not_just_orbit() {
        for title in ["Browsing movies", "Sky Sports Main Event"] {
            let p = Presence { title: title.into(), state: String::new(), image: None, start: None, end: None, imdb: None, imdb_label: None };
            let sent = serde_json::to_value(activity(&p)).unwrap();
            // 2 = Details: Discord's member list reads the title line, not the app's name.
            assert_eq!((sent["status_display_type"].as_u64(), sent["details"].as_str()), (Some(2), Some(title)));
        }
    }

    #[test]
    fn imdb_button_links_only_a_bare_imdb_id() {
        let with = |imdb: &str| Presence { title: "The Simpsons".into(), state: String::new(), image: None, start: None, end: None, imdb: Some(imdb.into()), imdb_label: Some("View on IMDb".into()) };
        let sent = serde_json::to_value(activity(&with("tt0096697"))).unwrap();
        assert_eq!(sent["buttons"][0]["label"], "View on IMDb");
        assert_eq!(sent["buttons"][0]["url"], "https://www.imdb.com/title/tt0096697/");
        for bad in ["tmdb:456", "tt", "tt123/../x", "https://evil.example/tt1", "tt1234567890123"] {
            assert!(serde_json::to_value(activity(&with(bad))).unwrap().get("buttons").is_none(), "{bad}");
        }
        let unlabelled = Presence { imdb_label: None, ..with("tt0096697") };
        assert!(serde_json::to_value(activity(&unlabelled)).unwrap().get("buttons").is_none());
    }

    /// A logo's name that leads into the LAN is refused before anything is sent there.
    #[test]
    fn logo_check_stays_off_the_lan() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let port = listener.local_addr().unwrap().port();
        let url = format!("https://{}:{port}/logo.png", crate::addons::net::tests::LAN_NAME);
        assert!(!tauri::async_runtime::block_on(serves_image(&url)));
        assert!(listener.accept().is_err(), "nothing connected to the LAN address");
    }

    #[test]
    fn text_fits_discord_limits() {
        assert_eq!(text(" x "), None);
        assert_eq!(text("Up").as_deref(), Some("Up"));
        assert_eq!(text(&"é".repeat(200)).map(|t| t.chars().count()), Some(MAX_TEXT));
    }

    #[test]
    fn only_plain_https_posters() {
        assert!(poster_ok("https://images.metahub.space/poster/medium/tt0903747/img"));
        assert!(!poster_ok("http://example.com/a.jpg"));
        assert!(!poster_ok("https://example.com/a b.jpg"));
        assert!(!poster_ok(&format!("https://example.com/{}", "a".repeat(300))));
    }

    #[test]
    fn http_logos_are_only_tried_over_https_when_shareable() {
        let mut upgraded = HashMap::new();
        // Already fine: passed through, nothing looked up.
        assert_eq!(shareable("https://logos.example/a.png".into(), &mut upgraded).as_deref(), Some("https://logos.example/a.png"));
        // Over https they would still carry a secret or a LAN address, so they're never looked up.
        assert_eq!(shareable("http://192.168.1.20:8080/images/a.png".into(), &mut upgraded), None);
        assert_eq!(shareable("http://logos.example/a.png?token=SECRET".into(), &mut upgraded), None);
        assert_eq!(shareable("ftp://logos.example/a.png".into(), &mut upgraded), None);
        assert!(upgraded.is_empty());
        // A known answer is reused.
        upgraded.insert("http://logos.example/b.png".into(), Some("https://logos.example/b.png".into()));
        upgraded.insert("http://logos.example/c.png".into(), None);
        assert_eq!(shareable("http://logos.example/b.png".into(), &mut upgraded).as_deref(), Some("https://logos.example/b.png"));
        assert_eq!(shareable("http://logos.example/c.png".into(), &mut upgraded), None);
    }

    #[test]
    fn posters_that_carry_secrets_or_private_hosts_stay_home() {
        // Discord shows the address to everyone who sees the presence: no keys, logins, tokens or LAN hosts.
        assert!(!poster_ok("https://api.ratingposterdb.com/t1-SECRETkey/imdb/poster-default/tt0903747.jpg"));
        assert!(!poster_ok("https://user:pw@posters.example.com/a.jpg"));
        assert!(!poster_ok("https://posters.example.com/a.jpg?api_key=SECRET"));
        assert!(!poster_ok("https://192.168.1.20:8096/Items/1/Images/Primary"));
        assert!(!poster_ok("https://localhost/a.jpg"));
        assert!(poster_ok("https://image.tmdb.org/t/p/w500/abc.jpg"));
    }
}
