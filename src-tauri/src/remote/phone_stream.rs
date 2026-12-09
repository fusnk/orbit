//! Watching on the phone: the phone picks a title and one of its sources, and
//! this PC streams it to the phone's own browser.
//!
//! The page finds the sources (the same ranked list Play uses, see
//! src/app/remote-picker.ts) and hands them over here; the phone sees only
//! their labels, never an address (debrid links carry tokens). When the phone
//! picks one, ffmpeg (installed on this PC, found on PATH) reads it and
//! writes HLS, which every phone browser plays (iPhone Safari natively): the
//! video copied as it is when phones play it (H.264, HEVC), converted to
//! H.264 otherwise; the audio always converted to stereo AAC. One audio track
//! and one text subtitle track (converted to WebVTT, which the phone's own
//! player shows) go along: the phone picks them, and a new pick starts the
//! stream again where it was. The files go in
//! a folder of their own under Orbit's cache, served at `/watch/<token>/…`
//! (a fresh random token per stream, as a phone's video player can't be
//! counted on to send the session cookie), and removed when the stream stops.
//!
//! A torrent (when Settings → Playback allows them) plays through Orbit's own
//! torrent engine (torrent.rs), as on the PC: ffmpeg reads it from there.
//!
//! One stream at a time: a new one (or a jump past what's ready) replaces it.
//! It stops when the phone says so, when it hasn't been watched for a while,
//! and when the remote is turned off.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::io::AsyncReadExt;
use tokio::process::{Child, Command};

use super::{MAX_TEXT_CHARS, clean};

/// Sources the phone gets for one title.
pub const MAX_SOURCES: usize = 30;
const MAX_URL: usize = 8 * 1024;
const MAX_HEADERS: usize = 16;
const MAX_HEADER_VALUE: usize = 2048;
/// How long finding out what a source holds may take.
const PROBE_TIMEOUT: Duration = Duration::from_secs(30);
/// How long the first few seconds of video may take to be ready.
const FIRST_SEGMENT_TIMEOUT: Duration = Duration::from_secs(45);
/// A stream nobody has asked anything of for this long stops (the phone closed, or slept).
const IDLE: Duration = Duration::from_secs(10 * 60);
const IDLE_CHECK: Duration = Duration::from_secs(30);
/// Seconds of video in each piece.
const SEGMENT_SECONDS: &str = "4";

/// A source as the page hands it over.
#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PhoneSource {
    label: String,
    meta: String,
    addon: String,
    /// Never sent to the phone.
    url: String,
    #[serde(default)]
    headers: Option<BTreeMap<String, String>>,
    /// A torrent's: whether to share it while it plays, and the episode to pick from a pack.
    #[serde(default)]
    torrent: Option<TorrentWish>,
}

#[derive(Deserialize, Clone)]
#[serde(deny_unknown_fields)]
pub struct TorrentWish {
    upload: bool,
    episode: Option<crate::episode_files::Wanted>,
}

/// The latest request for sources and its answer.
#[derive(Default)]
pub struct Sources {
    pub id: u64,
    /// Waiting for or holding request `id`'s answer: not cleared since.
    asked: bool,
    done: bool,
    failed: bool,
    list: Vec<PhoneSource>,
    /// Where Orbit stopped in this movie or episode last time, in seconds.
    resume: Option<f64>,
    /// Orbit's audio and subtitle languages (Settings → Audio & Subtitles), for a phone that hasn't picked its own.
    languages: Option<Languages>,
}

#[derive(Deserialize, Serialize, Clone, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Languages {
    audio: String,
    subtitles: String,
    forced_only: bool,
}

impl Languages {
    /// Codes only ("en,eng"): letters, hyphens and commas, short.
    fn checked(self) -> Option<Self> {
        let ok = |s: &str| s.len() <= 200 && s.bytes().all(|b| b.is_ascii_lowercase() || b == b'-' || b == b',');
        (ok(&self.audio) && ok(&self.subtitles)).then_some(self)
    }
}

impl Sources {
    pub fn begin(&mut self, id: u64) {
        *self = Self { id, asked: true, ..Default::default() };
    }

    /// Forgets the sources (they were another profile's); the id stays, so the next request's is newer.
    pub fn clear(&mut self) {
        *self = Self { id: self.id, ..Default::default() };
    }

    /// Keeps request `id`'s sources; false (nothing changes) for an older request.
    pub fn set(&mut self, id: u64, sources: Vec<PhoneSource>, resume: Option<f64>, languages: Option<Languages>, failed: bool) -> Result<bool, String> {
        if sources.len() > MAX_SOURCES {
            return Err("too many sources".into());
        }
        if self.id != id || !self.asked || self.done {
            return Ok(false);
        }
        self.list = sources.into_iter().filter_map(PhoneSource::checked).collect();
        self.done = true;
        self.failed = failed;
        self.resume = resume.filter(|r| r.is_finite() && *r > 0.0);
        self.languages = languages.and_then(Languages::checked);
        Ok(true)
    }

    /// What the phone sees: labels only.
    pub fn json(&self) -> Option<serde_json::Value> {
        self.asked.then(|| {
            let list: Vec<_> = self.list.iter().map(|s| serde_json::json!({ "label": s.label, "meta": s.meta, "addon": s.addon })).collect();
            serde_json::json!({ "id": self.id, "loading": !self.done, "failed": self.failed, "list": list, "resume": self.resume, "languages": self.languages })
        })
    }

    /// Whether request `id`'s sources are the ones held (what the phone watches is reported against them).
    pub fn holds(&self, id: u64) -> bool {
        self.asked && self.done && self.id == id
    }

    fn get(&self, id: u64, index: usize) -> Option<&PhoneSource> {
        (self.id == id && self.done).then(|| self.list.get(index)).flatten()
    }
}

/// A header an addon asks for with its stream: a plain name, and a value on one line.
fn header_ok(name: &str, value: &str) -> bool {
    !name.is_empty() && name.len() <= 64 && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') && value.len() <= MAX_HEADER_VALUE && !value.chars().any(char::is_control)
}

impl PhoneSource {
    /// Cleaned text, and only a web address ffmpeg may read (no files, no other protocols).
    fn checked(self) -> Option<Self> {
        let mut url = self.url.trim().to_owned();
        let plain = url.len() <= MAX_URL && !url.chars().any(|c| c.is_control() || c.is_whitespace());
        // A web address, or a torrent's magnet link (only as a torrent, which the torrent engine opens). The page
        // accepts "HTTPS://" too (a scheme's case doesn't matter): written in small letters for ffmpeg.
        let scheme = ["https://", "http://"].into_iter().find(|s| url.get(..s.len()).is_some_and(|start| start.eq_ignore_ascii_case(s)));
        if let Some(scheme) = scheme {
            url.replace_range(..scheme.len(), scheme);
        }
        let web = scheme.is_some();
        let magnet = url.starts_with("magnet:?") && self.torrent.is_some();
        let headers = self.headers.unwrap_or_default();
        if !plain || !(web || magnet) || headers.len() > MAX_HEADERS || !headers.iter().all(|(k, v)| header_ok(k, v)) {
            return None;
        }
        Some(Self { label: clean(&self.label, 80), meta: clean(&self.meta, MAX_TEXT_CHARS), addon: clean(&self.addon, 80), url, headers: Some(headers), torrent: self.torrent.filter(|_| magnet) })
    }

    /// ffmpeg's `-headers` value.
    fn header_lines(&self) -> Option<String> {
        let headers = self.headers.as_ref().filter(|h| !h.is_empty())?;
        Some(headers.iter().map(|(k, v)| format!("{k}: {v}\r\n")).collect())
    }
}

/// A stream being made for the phone. Dropping it stops ffmpeg and removes its files.
pub struct Session {
    token: String,
    dir: PathBuf,
    ffmpeg: Child,
    last_used: Instant,
    /// Plays from the torrent engine: the open's run number (see torrent.rs). That torrent stops with it
    /// (`end`), unless the PC has opened or stopped one since.
    torrent: Option<u64>,
}

impl Drop for Session {
    fn drop(&mut self) {
        // Windows won't remove a file ffmpeg still holds, so it's stopped first.
        let _ = self.ffmpeg.start_kill();
        let dir = self.dir.clone();
        std::thread::spawn(move || {
            for _ in 0..10 {
                if std::fs::remove_dir_all(&dir).is_ok() || !dir.exists() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(500));
            }
        });
    }
}

impl Session {
    /// The folder of stream `token`'s files, as it's used (which keeps it going).
    pub fn folder_for(&mut self, token: &str, now: Instant) -> Option<PathBuf> {
        if !super::guard::same(token, &self.token) {
            return None;
        }
        self.last_used = now;
        Some(self.dir.clone())
    }

    pub fn idle(&self, now: Instant) -> bool {
        now.saturating_duration_since(self.last_used) >= IDLE
    }

    pub fn token(&self) -> &str {
        &self.token
    }
}

/// Which start of a stream is the latest, so one overtaken while it waits (by another start, a stop, a
/// profile switch, the remote turning off) gives up instead of putting its stream in place; and a torrent
/// opened by a start still under way, so it isn't left running when that start gives up.
#[derive(Default)]
pub struct Turns {
    latest: u64,
    /// The start that is opening (or opened) a torrent and hasn't finished, and its open's run number. A later
    /// start takes it over (`begin`).
    torrent: Option<(u64, u64)>,
}

impl Turns {
    /// A new start; and the run of the torrent one before it, still under way, had opened (now this one's to keep
    /// or stop).
    fn begin(&mut self) -> (u64, Option<u64>) {
        self.latest += 1;
        (self.latest, self.torrent.take().map(|(_, run)| run))
    }

    /// A stop: a start still under way gives up. The run of the torrent it had claimed, to stop now (which also
    /// calls off an open still waiting for the torrent's details) rather than once that start notices.
    pub fn stop(&mut self) -> Option<u64> {
        self.latest += 1;
        self.torrent.take().map(|(_, run)| run)
    }

    fn current(&self, turn: u64) -> bool {
        self.latest == turn
    }

    /// Start `turn` opens a torrent: claimed as the open begins (`open` gives its run number), so a start that
    /// comes while it opens takes it over (and, if that one isn't a torrent, stops it, which the engine also takes
    /// as calling the open off). None, and nothing opened, if it has been overtaken already.
    fn claim_torrent(&mut self, turn: u64, open: impl FnOnce() -> u64) -> Option<u64> {
        if !self.current(turn) {
            return None;
        }
        let run = open();
        self.torrent = Some((turn, run));
        Some(run)
    }

    /// Start `turn` is done: its stream in place (`kept`), or given up. The run of its torrent if that must stop
    /// (it gave up, and no later start took the torrent over).
    fn finish(&mut self, turn: u64, kept: bool) -> Option<u64> {
        let owned = self.torrent.filter(|&(owner, _)| owner == turn);
        if owned.is_some() {
            self.torrent = None;
        }
        owned.filter(|_| !kept).map(|(_, run)| run)
    }
}

/// Stops what the phone watches, and its torrent if it was one (not the PC's own: the engine plays one at a time).
/// A start still under way gives up (and stops the torrent it opened).
pub fn end(app: &AppHandle, inner: &mut super::Inner) {
    let starting = inner.turns.stop();
    for run in [inner.watching.take().and_then(|s| s.torrent), starting].into_iter().flatten() {
        stop_torrent(app, run);
    }
}

/// Stops the torrent of open `run`, if the PC hasn't opened or stopped one since (see `torrent::stop_run`).
fn stop_torrent(app: &AppHandle, run: u64) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        crate::torrent::stop_run(&app, run).await;
    });
}

/// The file names ffmpeg writes, and their types: nothing else is served.
pub fn file_type(name: &str) -> Option<&'static str> {
    if matches!(name, "index.m3u8" | "media.m3u8" | "media_vtt.m3u8") {
        return Some("application/vnd.apple.mpegurl");
    }
    if let Some(number) = name.strip_prefix("media").and_then(|n| n.strip_suffix(".vtt")) {
        return (!number.is_empty() && number.len() <= 6 && number.bytes().all(|b| b.is_ascii_digit())).then_some("text/vtt; charset=utf-8");
    }
    if name == "init.mp4" {
        return Some("video/mp4");
    }
    let number = name.strip_prefix("seg")?.strip_suffix(".m4s")?;
    (!number.is_empty() && number.len() <= 6 && number.bytes().all(|b| b.is_ascii_digit())).then_some("video/iso.segment")
}

/// A stream's token in an address: 64 hex characters.
pub fn token_ok(token: &str) -> bool {
    token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit())
}

// ── What a source holds ──

#[derive(Deserialize, Default)]
struct Probe {
    #[serde(default)]
    streams: Vec<ProbeStream>,
    #[serde(default)]
    format: ProbeFormat,
}

#[derive(Deserialize, Default)]
struct ProbeFormat {
    duration: Option<String>,
}

#[derive(Deserialize, Default)]
struct ProbeStream {
    index: u32,
    codec_type: Option<String>,
    codec_name: Option<String>,
    profile: Option<String>,
    pix_fmt: Option<String>,
    #[serde(default)]
    disposition: BTreeMap<String, i64>,
    #[serde(default)]
    side_data_list: Vec<serde_json::Value>,
    /// `language` ("eng") and `title`, as the file names them.
    #[serde(default)]
    tags: BTreeMap<String, String>,
}

/// An audio or subtitle track the phone may pick, by its stream number in the source.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Track {
    index: u32,
    lang: Option<String>,
    title: Option<String>,
}

/// The tracks the phone asks for: by number (from the lists it was sent), or else by language: codes
/// in order ("en,eng"), what it picked before or Orbit's own languages. An empty subtitle language means none.
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TrackWish {
    pub audio: Option<u32>,
    pub subtitle: Option<u32>,
    pub audio_lang: Option<String>,
    pub subtitle_lang: Option<String>,
    /// Orbit's "only forced subtitles when the audio is in the subtitle language".
    #[serde(default)]
    pub forced_only: bool,
}

/// Subtitle formats that become WebVTT; pictures (Blu-ray's PGS, DVD's) can't.
const TEXT_SUBTITLES: [&str; 6] = ["subrip", "ass", "ssa", "webvtt", "mov_text", "text"];

/// How a source becomes HLS.
#[derive(Debug, PartialEq)]
struct Plan {
    video: u32,
    /// Copied as it is (the tag phones need, `avc1` or `hvc1`), or converted to H.264.
    copy: Option<&'static str>,
    audio: Option<u32>,
    subtitle: Option<u32>,
    duration: Option<f64>,
    audios: Vec<Track>,
    subtitles: Vec<Track>,
}

/// A language code as files name them, and nothing that could break ffmpeg's options: 2 or 3 letters.
fn language(stream: &ProbeStream) -> Option<String> {
    let lang = stream.tags.get("language").or_else(|| stream.tags.get("LANGUAGE"))?.to_ascii_lowercase();
    (matches!(lang.len(), 2 | 3) && lang.bytes().all(|b| b.is_ascii_lowercase()) && lang != "und").then_some(lang)
}

fn track(stream: &ProbeStream) -> Track {
    let title = stream.tags.get("title").or_else(|| stream.tags.get("TITLE")).map(|t| clean(t, 80)).filter(|t| !t.is_empty());
    Track { index: stream.index, lang: language(stream), title }
}

/// Dolby Vision without an HDR10 base (profile 5): copied, it shows in the wrong colours.
fn dolby_vision_only(stream: &ProbeStream) -> bool {
    stream.side_data_list.iter().any(|d| d.get("dv_profile").and_then(serde_json::Value::as_i64) == Some(5))
}

fn plan<'a>(probe: &'a Probe, wish: &TrackWish) -> Option<Plan> {
    let is = |s: &ProbeStream, kind: &str| s.codec_type.as_deref() == Some(kind);
    let default = |s: &ProbeStream| s.disposition.get("default") == Some(&1);
    let forced = |s: &ProbeStream| s.disposition.get("forced") == Some(&1);
    // Not a cover picture an MKV carries as a video stream.
    let videos: Vec<_> = probe.streams.iter().filter(|s| is(s, "video") && s.disposition.get("attached_pic") != Some(&1)).collect();
    let video = videos.iter().find(|s| default(s)).or(videos.first())?;
    let audios: Vec<_> = probe.streams.iter().filter(|s| is(s, "audio")).collect();
    // A wish's codes, in order ("en,eng"), and the first track in the first of them a track is in.
    let codes = |lang: &Option<String>| lang.as_deref().unwrap_or("").to_ascii_lowercase().split(',').map(str::trim).filter(|c| !c.is_empty()).map(str::to_owned).collect::<Vec<_>>();
    let first_in = |list: &[&'a ProbeStream], codes: &[String]| codes.iter().find_map(|code| list.iter().find(|s| language(s).as_deref() == Some(code.as_str())).copied());
    let audio = audios
        .iter()
        .find(|s| Some(s.index) == wish.audio)
        .copied()
        .or_else(|| first_in(&audios, &codes(&wish.audio_lang)))
        .or_else(|| audios.iter().find(|s| default(s)).copied())
        .or(audios.first().copied())
        .map(|s| s.index);
    let texts: Vec<_> = probe.streams.iter().filter(|s| is(s, "subtitle") && s.codec_name.as_deref().is_some_and(|c| TEXT_SUBTITLES.contains(&c))).collect();
    // A full track in the language before a forced one (signs and foreign lines only).
    let subtitle = texts.iter().find(|s| Some(s.index) == wish.subtitle).copied().or_else(|| {
        let code = language(first_in(&texts, &codes(&wish.subtitle_lang))?)?;
        let mut matching = texts.iter().filter(|s| language(s).as_deref() == Some(code.as_str()));
        // Audio already in that language: its forced track only (signs, foreign lines), with "forced only" on.
        let audio_lang = audio.and_then(|i| audios.iter().find(|s| s.index == i)).and_then(|s| language(s));
        if wish.forced_only && audio_lang.is_some_and(|a| codes(&wish.subtitle_lang).contains(&a)) {
            return matching.find(|s| forced(s)).copied();
        }
        matching.clone().find(|s| !forced(s)).or_else(|| matching.next()).copied()
    });
    let pix = video.pix_fmt.as_deref().unwrap_or("");
    let profile = video.profile.as_deref().unwrap_or("").to_ascii_lowercase();
    let copy = match video.codec_name.as_deref() {
        // 8-bit 4:2:0 only: phones don't play High 10 (much anime) or 4:2:2.
        Some("h264") if matches!(pix, "yuv420p" | "yuvj420p") && !profile.contains("10") && !profile.contains("4:2") => Some("avc1"),
        Some("hevc") if matches!(pix, "yuv420p" | "yuv420p10le") && !dolby_vision_only(video) => Some("hvc1"),
        _ => None,
    };
    let duration = probe.format.duration.as_deref().and_then(|d| d.parse::<f64>().ok()).filter(|d| d.is_finite() && *d > 0.0);
    Some(Plan { video: video.index, copy, audio, subtitle: subtitle.map(|s| s.index), duration, audios: audios.iter().map(|s| track(s)).collect(), subtitles: texts.iter().map(|s| track(s)).collect() })
}

// ── ffmpeg ──

fn exe(name: &str) -> String {
    if cfg!(windows) { format!("{name}.exe") } else { name.to_owned() }
}

/// ffmpeg and ffprobe, from PATH (winget's links folder too, which a running app's PATH may predate).
fn tools() -> Option<(PathBuf, PathBuf)> {
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join("Microsoft").join("WinGet").join("Links"));
    }
    // An app opened from the Finder gets only the system's PATH, never Homebrew's or MacPorts'.
    #[cfg(target_os = "macos")]
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin"].map(PathBuf::from));
    dirs.into_iter().find_map(|dir| {
        let (ffmpeg, ffprobe) = (dir.join(exe("ffmpeg")), dir.join(exe("ffprobe")));
        (ffmpeg.is_file() && ffprobe.is_file()).then_some((ffmpeg, ffprobe))
    })
}

fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]
    {
        // No console window flashing up.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Options before `-i` that every web source gets: network protocols only (as mpv's
/// `STREAM_HARDENING`: a playlist the source serves can't have ffmpeg read files off
/// this PC), its headers, and reconnecting after a dropped connection.
fn input_args(source: &PhoneSource) -> Vec<String> {
    let mut args = vec!["-protocol_whitelist".to_owned(), "http,https,tls,tcp,crypto,data,httpproxy".to_owned()];
    if let Some(lines) = source.header_lines() {
        args.extend(["-headers".to_owned(), lines]);
    }
    args.extend(["-reconnect", "1", "-reconnect_on_network_error", "1", "-reconnect_delay_max", "10"].map(str::to_owned));
    args
}

/// A torrent's first pieces take a while to arrive.
fn patience(source: &PhoneSource, wait: Duration) -> Duration {
    if source.torrent.is_some() { wait * 3 } else { wait }
}

async fn probe(ffprobe: &Path, source: &PhoneSource) -> Result<Probe, String> {
    let mut cmd = command(ffprobe);
    cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"]).args(input_args(source)).arg("-i").arg(&source.url);
    cmd.stdout(Stdio::piped()).stderr(Stdio::null());
    let output = tokio::time::timeout(patience(source, PROBE_TIMEOUT), cmd.output()).await.map_err(|_| "unreachable")?.map_err(|_| "no-ffmpeg")?;
    if !output.status.success() {
        return Err("unreachable".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|_| "unreachable".into())
}

/// ffmpeg's arguments for `plan`, from `start` seconds in (`encoder`: when converting).
fn ffmpeg_args(source: &PhoneSource, plan: &Plan, start: f64, encoder: &str) -> Vec<String> {
    let mut args: Vec<String> = ["-nostdin", "-hide_banner", "-loglevel", "error"].map(str::to_owned).to_vec();
    args.extend(input_args(source));
    if start > 0.0 {
        args.extend(["-ss".to_owned(), format!("{start:.3}")]);
    }
    args.extend(["-i".to_owned(), source.url.clone(), "-map".to_owned(), format!("0:{}", plan.video)]);
    if let Some(audio) = plan.audio {
        args.extend(["-map".to_owned(), format!("0:{audio}"), "-c:a".to_owned(), "aac".to_owned(), "-ac".to_owned(), "2".to_owned(), "-b:a".to_owned(), "192k".to_owned()]);
    }
    if let Some(subtitle) = plan.subtitle {
        args.extend(["-map".to_owned(), format!("0:{subtitle}"), "-c:s".to_owned(), "webvtt".to_owned()]);
    }
    match plan.copy {
        Some(tag) => args.extend(["-c:v", "copy", "-tag:v", tag].map(str::to_owned)),
        None => {
            // H.264 at up to 1080p, a key frame at each piece's start.
            args.extend(["-vf", "scale='min(1920,iw)':-2,format=yuv420p", "-c:v", encoder].map(str::to_owned));
            if encoder == "libx264" {
                args.extend(["-preset", "veryfast", "-crf", "21"].map(str::to_owned));
            } else {
                args.extend(["-preset", "p4", "-forced-idr", "1", "-rc", "vbr", "-cq", "23", "-b:v", "8M", "-maxrate", "12M", "-bufsize", "16M"].map(str::to_owned));
            }
            args.extend(["-profile:v", "high", "-force_key_frames", "expr:gte(t,n_forced*4)"].map(str::to_owned));
        }
    }
    if plan.subtitle.is_none() {
        args.push("-sn".to_owned());
    }
    args.extend(["-dn", "-map_metadata", "-1", "-max_muxing_queue_size", "4096"].map(str::to_owned));
    args.extend(["-f", "hls", "-hls_time", SEGMENT_SECONDS, "-hls_list_size", "0", "-hls_playlist_type", "event", "-hls_segment_type", "fmp4", "-hls_fmp4_init_filename", "init.mp4", "-hls_flags", "independent_segments+temp_file"].map(str::to_owned));
    // Names only: ffmpeg runs in the stream's folder (`run`), where it writes the init file whatever path it's given.
    args.extend(["-hls_segment_filename", "seg%05d.m4s"].map(str::to_owned));
    match plan.subtitle {
        // With subtitles, index.m3u8 lists the video's playlist (media.m3u8) and the subtitles' (media_vtt.m3u8).
        Some(subtitle) => {
            let lang = plan.subtitles.iter().find(|t| t.index == subtitle).and_then(|t| t.lang.as_deref()).map(|l| format!(",language:{l}")).unwrap_or_default();
            let audio = if plan.audio.is_some() { "a:0," } else { "" };
            args.extend(["-var_stream_map".to_owned(), format!("v:0,{audio}s:0,sgroup:subs{lang}"), "-master_pl_name".to_owned(), "index.m3u8".to_owned(), "media.m3u8".to_owned()]);
        }
        None => args.push("index.m3u8".to_owned()),
    }
    args
}

/// The last thing ffmpeg wrote (its error output), redacted as the log is: ffmpeg names its input in an
/// error ("https://…/KEY/film.mkv: Server returned 403"), and a debrid or addon link carries the account's key.
fn last_line(output: &[u8]) -> Option<String> {
    String::from_utf8_lossy(output).lines().rev().find(|l| !l.trim().is_empty()).map(crate::diagnostics::redact)
}

/// Starts ffmpeg in `dir` and waits for its first pieces (`playlist` lists them); the child once they're ready.
async fn run(ffmpeg: &Path, args: &[String], dir: &Path, playlist: &str, wait: Duration) -> Result<Child, String> {
    let mut child = command(ffmpeg).args(args).current_dir(dir).stdout(Stdio::null()).stderr(Stdio::piped()).spawn().map_err(|_| "no-ffmpeg")?;
    let playlist = dir.join(playlist);
    let waited = Instant::now();
    loop {
        if tokio::fs::metadata(&playlist).await.is_ok() {
            // Its errors are read from here on (only the last is kept, for the log): unread, they'd fill
            // the pipe and ffmpeg would wait on it, stopping the stream.
            if let Some(mut err) = child.stderr.take() {
                tauri::async_runtime::spawn(async move {
                    let mut buf = vec![0u8; 4096];
                    let mut last = Vec::new();
                    while let Ok(n @ 1..) = err.read(&mut buf).await {
                        last.extend_from_slice(&buf[..n]);
                        if last.len() > 8192 {
                            last.drain(..last.len() - 4096);
                        }
                    }
                    if let Some(line) = last_line(&last) {
                        // ffmpeg names the address it read (a debrid link, key and all): `warn` redacts it.
                        crate::diagnostics::warn(&format!("phone stream: ffmpeg said: {line}"));
                    }
                });
            }
            return Ok(child);
        }
        if let Ok(Some(_)) = child.try_wait() {
            let mut problem = String::new();
            if let Some(mut err) = child.stderr.take() {
                let _ = err.read_to_string(&mut problem).await;
            }
            crate::diagnostics::warn(&format!("phone stream: ffmpeg stopped: {}", last_line(problem.as_bytes()).unwrap_or_default()));
            return Err("failed".into());
        }
        if waited.elapsed() > wait {
            return Err("slow".into());
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// What the phone gets back when its stream is ready.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Started {
    playlist: String,
    /// Where in the video the stream begins, in seconds.
    start: f64,
    duration: Option<f64>,
    /// Converted rather than copied (it takes this PC more work, and starts slower).
    converted: bool,
    /// The source's tracks to pick from, and the ones playing.
    audio: Vec<Track>,
    subtitles: Vec<Track>,
    audio_track: Option<u32>,
    subtitle_track: Option<u32>,
}

/// Starts a stream of source `index` of sources request `id`, from `start` seconds. Replaces any stream before.
pub async fn start(app: &AppHandle, id: u64, index: usize, start: f64, wish: &TrackWish) -> Result<Started, String> {
    let remote = app.state::<super::Remote>();
    let streams = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("phone-stream");
    // Streams from an earlier run (Orbit closed mid-stream) go, once: later, another start's folder could be in use.
    static EARLIER_RUN: std::sync::Once = std::sync::Once::new();
    EARLIER_RUN.call_once(|| {
        let _ = std::fs::remove_dir_all(&streams);
    });
    let (source, torrent_before, turn) = {
        let mut inner = remote.lock()?;
        let source = inner.sources.get(id, index).cloned().ok_or("gone")?;
        // The stream before stops now, not once this one's ready: both would load this PC and the network.
        let (turn, torrent_starting) = inner.turns.begin();
        let watched = inner.watching.take().and_then(|s| s.torrent);
        (source, torrent_starting.or(watched), turn)
    };
    let made = make(app, source, torrent_before, turn, &streams, start, wish).await;
    let mut inner = remote.lock()?;
    let kept = made.is_ok() && inner.turns.current(turn);
    let stop_its_torrent = inner.turns.finish(turn, kept);
    let (session, started) = match made {
        Ok(made) if kept => made,
        // Failed, or overtaken while it got ready: dropping it stops its ffmpeg and removes its files.
        made => {
            drop(inner);
            if let Some(run) = stop_its_torrent {
                stop_torrent(app, run);
            }
            return Err(made.err().unwrap_or_else(|| "gone".into()));
        }
    };
    let token = session.token.clone();
    inner.watching = Some(session);
    drop(inner);
    tauri::async_runtime::spawn(stop_when_idle(app.clone(), token));
    Ok(started)
}

/// `start`'s stream, ready to put in place.
async fn make(app: &AppHandle, mut source: PhoneSource, torrent_before: Option<u64>, turn: u64, streams: &Path, start: f64, wish: &TrackWish) -> Result<(Session, Started), String> {
    let remote = app.state::<super::Remote>();
    let (ffmpeg, ffprobe) = tools().ok_or("no-ffmpeg")?;
    let mut opened = None;
    // A torrent plays from the torrent engine's own address on this PC (the same torrent again, after a jump, carries on).
    if let Some(wish) = source.torrent.clone() {
        let claimed = match crate::torrent::parse_magnet(&source.url) {
            Ok(link) => remote.lock()?.turns.claim_torrent(turn, || crate::torrent::begin_open(app, &link)).map(|run| (link, run)).ok_or("gone"),
            Err(_) => Err("unreachable"),
        };
        let (link, run) = match claimed {
            Ok(claimed) => claimed,
            // Nothing opens, so nothing takes the torrent before over: it stops.
            Err(err) => {
                if let Some(run) = torrent_before {
                    stop_torrent(app, run);
                }
                return Err(err.into());
            }
        };
        let local = crate::torrent::open_begun(app, link, run, wish.upload, wish.episode).await.map_err(|_| "unreachable")?;
        source.url = local;
        source.headers = None;
        opened = Some(run);
    } else if let Some(run) = torrent_before {
        stop_torrent(app, run);
    }
    let plan = plan(&probe(&ffprobe, &source).await?, wish).ok_or("unplayable")?;
    if !remote.lock()?.turns.current(turn) {
        return Err("gone".into());
    }
    let start = plan.duration.map_or(start, |d| start.min((d - 5.0).max(0.0))).max(0.0);
    let token = super::random_hex()?;
    let dir = streams.join(&token);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut ffmpeg_child = Err(String::new());
    // NVIDIA's encoder when converting, or the CPU's when there's no NVIDIA card.
    for encoder in if plan.copy.is_some() { &["copy"][..] } else { &["h264_nvenc", "libx264"][..] } {
        ffmpeg_child = run(&ffmpeg, &ffmpeg_args(&source, &plan, start, encoder), &dir, if plan.subtitle.is_some() { "media.m3u8" } else { "index.m3u8" }, patience(&source, FIRST_SEGMENT_TIMEOUT)).await;
        if ffmpeg_child.is_ok() {
            break;
        }
    }
    let child = match ffmpeg_child {
        Ok(child) => child,
        Err(err) => {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(err);
        }
    };
    let session = Session { token: token.clone(), dir, ffmpeg: child, last_used: Instant::now(), torrent: opened };
    let started = Started {
        playlist: format!("/watch/{token}/index.m3u8"),
        start,
        duration: plan.duration,
        converted: plan.copy.is_none(),
        audio_track: plan.audio,
        subtitle_track: plan.subtitle,
        audio: plan.audios,
        subtitles: plan.subtitles,
    };
    Ok((session, started))
}

/// Stops stream `token` once nobody has watched it for a while; ends when another stream replaces it.
async fn stop_when_idle(app: AppHandle, token: String) {
    loop {
        tokio::time::sleep(IDLE_CHECK).await;
        let remote = app.state::<super::Remote>();
        let Ok(mut inner) = remote.lock() else { return };
        match inner.watching.as_ref() {
            Some(s) if s.token() == token => {
                if s.idle(Instant::now()) {
                    end(&app, &mut inner);
                    return;
                }
            }
            _ => return,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn source(url: &str) -> PhoneSource {
        PhoneSource { label: "1080p".into(), meta: "HEVC · 5.1".into(), addon: "Addon".into(), url: url.into(), headers: None, torrent: None }
    }

    fn probe(json: &str) -> Probe {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn only_web_addresses_are_kept_and_never_shown() {
        let mut sources = Sources::default();
        sources.begin(2);
        let kept = sources.set(2, vec![source("https://debrid.example/dl/secret-token/film.mkv"), source("file:///C:/Windows/win.ini"), source("concat:a|b"), source("http://192.168.1.5:8096/v")], Some(83.5), None, false).unwrap();
        assert!(kept);
        assert_eq!(sources.list.len(), 2);
        let json = sources.json().unwrap().to_string();
        assert!(!json.contains("secret-token") && !json.contains("192.168"), "{json}");
        // An older request's answer is dropped; so is a second answer.
        assert!(json.contains(r#""resume":83.5"#), "{json}");
        assert!(sources.holds(2) && !sources.holds(1));
        assert!(!sources.set(1, vec![], None, None, false).unwrap());
        assert!(!sources.set(2, vec![], None, None, false).unwrap());
        assert!(sources.get(2, 1).is_some() && sources.get(2, 2).is_none() && sources.get(1, 0).is_none());
        // A profile switch: nothing shown, and a late answer to the same request doesn't land.
        sources.clear();
        assert!(sources.json().is_none() && sources.get(2, 0).is_none());
        assert!(!sources.set(2, vec![source("https://a.example/v")], None, None, false).unwrap());
    }

    #[test]
    fn a_web_address_in_capitals_is_kept_as_the_page_counted_it() {
        // The page sends at most 30 and counts "HTTPS://" as a web address: dropped here, the phone got fewer.
        let kept = source("HTTPS://Debrid.example/Film.mkv").checked().map(|s| s.url);
        assert_eq!(kept.as_deref(), Some("https://Debrid.example/Film.mkv"));
        assert_eq!(source("Http://a.example/v").checked().map(|s| s.url).as_deref(), Some("http://a.example/v"));
        assert!(source("HTTPX://a.example/v").checked().is_none());
    }

    #[test]
    fn a_magnet_link_is_kept_only_as_a_torrent() {
        let magnet = "magnet:?xt=urn:btih:0123456789abcdef0123456789abcdef01234567";
        assert!(source(magnet).checked().is_none(), "not marked as a torrent");
        let mut torrent = source(magnet);
        torrent.torrent = Some(TorrentWish { upload: false, episode: None });
        assert!(torrent.checked().is_some_and(|s| s.torrent.is_some()));
        // A web address marked as a torrent is just a web address.
        let mut web = source("https://a.example/v");
        web.torrent = Some(TorrentWish { upload: true, episode: None });
        assert!(web.checked().is_some_and(|s| s.torrent.is_none()));
    }

    #[test]
    fn ffmpegs_last_words_lose_the_streams_address() {
        // ffmpeg names its input in an error, and a debrid or addon link carries the account's key.
        let said = b"[https @ 0x55] HTTP error 403 Forbidden\nhttps://dl.debrid.example/d/SECRETKEY/Film.mkv?token=abc: Server returned 403 Forbidden (access denied)\n\n";
        let line = last_line(said).unwrap();
        assert!(!line.contains("SECRETKEY") && !line.contains("token=abc"), "{line}");
        assert!(line.contains("Server returned 403 Forbidden"), "{line}");
        assert_eq!(last_line(b" \n"), None);
    }

    #[test]
    fn headers_stay_on_one_line() {
        assert!(header_ok("User-Agent", "Mozilla/5.0"));
        assert!(!header_ok("X-Bad", "a\r\nHost: evil"));
        assert!(!header_ok("Bad Name", "x"));
        let mut s = source("https://a.example/v");
        s.headers = Some(BTreeMap::from([("Referer".into(), "https://a.example/\r\nX: y".into())]));
        assert!(s.checked().is_none());
    }

    #[test]
    fn only_the_stream_files_are_served() {
        assert_eq!(file_type("index.m3u8"), Some("application/vnd.apple.mpegurl"));
        assert_eq!(file_type("init.mp4"), Some("video/mp4"));
        assert_eq!(file_type("seg00012.m4s"), Some("video/iso.segment"));
        assert_eq!(file_type("media_vtt.m3u8"), Some("application/vnd.apple.mpegurl"));
        assert_eq!(file_type("media12.vtt"), Some("text/vtt; charset=utf-8"));
        for name in ["../index.m3u8", "seg.m4s", "seg1.m4s.tmp", "seg..m4s", "other.mp4", "seg1/2.m4s", "media.vtt", "media1.vtt.tmp", ""] {
            assert_eq!(file_type(name), None, "{name}");
        }
        assert!(token_ok(&"a1".repeat(32)));
        assert!(!token_ok("../../x") && !token_ok(&"g".repeat(64)));
    }

    #[test]
    fn phones_get_hevc_and_8_bit_h264_as_they_are() {
        let hevc = probe(r#"{"streams":[{"index":0,"codec_type":"video","codec_name":"hevc","profile":"Main 10","pix_fmt":"yuv420p10le"},{"index":1,"codec_type":"audio","codec_name":"eac3"},{"index":2,"codec_type":"audio","codec_name":"aac","disposition":{"default":1}},{"index":3,"codec_type":"subtitle"}],"format":{"duration":"5400.5"}}"#);
        let p = plan(&hevc, &TrackWish::default()).unwrap();
        assert_eq!((p.video, p.copy, p.audio, p.subtitle, p.duration), (0, Some("hvc1"), Some(2), None, Some(5400.5)));
        let h264 = probe(r#"{"streams":[{"index":0,"codec_type":"video","codec_name":"h264","profile":"High","pix_fmt":"yuv420p"}]}"#);
        let p = plan(&h264, &TrackWish::default()).unwrap();
        assert_eq!((p.copy, p.audio, p.duration), (Some("avc1"), None, None));
    }

    #[test]
    fn the_rest_is_converted() {
        for video in [
            r#"{"index":0,"codec_type":"video","codec_name":"h264","profile":"High 10","pix_fmt":"yuv420p10le"}"#,
            r#"{"index":0,"codec_type":"video","codec_name":"av1","pix_fmt":"yuv420p10le"}"#,
            r#"{"index":0,"codec_type":"video","codec_name":"hevc","pix_fmt":"yuv420p10le","side_data_list":[{"side_data_type":"DOVI configuration record","dv_profile":5}]}"#,
        ] {
            let p = plan(&probe(&format!(r#"{{"streams":[{video}]}}"#)), &TrackWish::default()).unwrap();
            assert_eq!(p.copy, None, "{video}");
        }
        // A cover picture isn't the video; with nothing else, there's nothing to play.
        assert_eq!(plan(&probe(r#"{"streams":[{"index":0,"codec_type":"video","codec_name":"mjpeg","disposition":{"attached_pic":1}}]}"#), &TrackWish::default()), None);
    }

    #[test]
    fn tracks_are_picked_by_number_then_language() {
        let file = probe(
            r#"{"streams":[
                {"index":0,"codec_type":"video","codec_name":"h264","pix_fmt":"yuv420p"},
                {"index":1,"codec_type":"audio","tags":{"language":"jpn"},"disposition":{"default":1}},
                {"index":2,"codec_type":"audio","tags":{"language":"eng","title":"English 5.1"}},
                {"index":3,"codec_type":"subtitle","codec_name":"ass","tags":{"language":"eng","title":"Signs"},"disposition":{"forced":1}},
                {"index":4,"codec_type":"subtitle","codec_name":"subrip","tags":{"language":"eng"}},
                {"index":5,"codec_type":"subtitle","codec_name":"hdmv_pgs_subtitle","tags":{"language":"fre"}}
            ]}"#,
        );
        let none = plan(&file, &TrackWish::default()).unwrap();
        assert_eq!((none.audio, none.subtitle), (Some(1), None), "the file's default audio, no subtitles");
        // Pictures can't be WebVTT: not offered.
        assert_eq!(none.subtitles.iter().map(|t| t.index).collect::<Vec<_>>(), vec![3, 4]);
        assert_eq!(none.audios[1], Track { index: 2, lang: Some("eng".into()), title: Some("English 5.1".into()) });
        let by_lang = plan(&file, &TrackWish { audio_lang: Some("ENG".into()), subtitle_lang: Some("eng".into()), ..Default::default() }).unwrap();
        assert_eq!((by_lang.audio, by_lang.subtitle), (Some(2), Some(4)), "a full track before a forced one");
        let by_number = plan(&file, &TrackWish { audio: Some(1), subtitle: Some(3), audio_lang: Some("eng".into()), subtitle_lang: Some("eng".into()), forced_only: false }).unwrap();
        assert_eq!((by_number.audio, by_number.subtitle), (Some(1), Some(3)));
        // Orbit's codes in order: the first one the file has.
        let listed = plan(&file, &TrackWish { audio_lang: Some("de,ger,en,eng".into()), subtitle_lang: Some("fr,fre,en,eng".into()), ..Default::default() }).unwrap();
        assert_eq!((listed.audio, listed.subtitle), (Some(2), Some(4)));
        // English audio with English subtitles and "forced only": the forced track.
        let forced = plan(&file, &TrackWish { audio_lang: Some("eng".into()), subtitle_lang: Some("eng".into()), forced_only: true, ..Default::default() }).unwrap();
        assert_eq!(forced.subtitle, Some(3));
        // A number that isn't a text subtitle's falls back to the language, or none.
        let picture = plan(&file, &TrackWish { subtitle: Some(5), ..Default::default() }).unwrap();
        assert_eq!(picture.subtitle, None);
        let args = ffmpeg_args(&source("https://a.example/v"), &by_lang, 0.0, "copy");
        assert!(args.contains(&"v:0,a:0,s:0,sgroup:subs,language:eng".to_owned()) && !args.contains(&"-sn".to_owned()));
        assert_eq!(args.last().unwrap(), "media.m3u8");
    }

    /// ffmpeg writes its errors as it goes (a damaged source: one per broken frame). Unread, they fill the pipe
    /// (a few KB on Windows) and ffmpeg waits on it: the phone's stream stops. Here a stand-in writes its
    /// playlist, then a lot of errors, then a file saying it carried on.
    #[cfg(windows)]
    #[tokio::test]
    async fn ffmpeg_keeps_going_however_much_it_complains() {
        let dir = std::env::temp_dir().join(format!("orbit-phone-stderr-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let shell = Path::new(&std::env::var_os("SystemRoot").unwrap()).join("System32").join("WindowsPowerShell").join("v1.0").join("powershell.exe");
        let script = "Set-Content index.m3u8 x; Start-Sleep -Milliseconds 300; [Console]::Error.Write('e' * 262144); Set-Content done x";
        let args = ["-NoProfile", "-NonInteractive", "-Command", script].map(str::to_owned);
        let mut child = run(&shell, &args, &dir, "index.m3u8", Duration::from_secs(30)).await.unwrap();
        let went_on = async {
            while !dir.join("done").exists() {
                tokio::time::sleep(Duration::from_millis(100)).await;
            }
        };
        let carried_on = tokio::time::timeout(Duration::from_secs(20), went_on).await.is_ok();
        let _ = child.start_kill();
        let _ = child.wait().await;
        let _ = std::fs::remove_dir_all(&dir);
        assert!(carried_on, "ffmpeg stalled on its unread error output");
    }

    #[test]
    fn a_start_overtaken_while_it_gets_ready_gives_up() {
        // The phone stops (or the profile switches, or the remote turns off) while a stream still starts.
        let mut turns = Turns::default();
        let (a, _) = turns.begin();
        turns.stop();
        assert!(!turns.current(a), "it mustn't put its stream in place");
        // Another start meanwhile: only the later one is kept.
        let (b, _) = turns.begin();
        let (c, _) = turns.begin();
        assert!(!turns.current(b) && turns.current(c));
        assert_eq!(turns.finish(b, false), None);
        assert_eq!(turns.finish(c, true), None);
    }

    #[test]
    fn a_torrent_opened_by_a_start_that_gives_up_stops() {
        // Opened, then the probe fails (or the phone stopped while it opened): nothing would play it.
        let mut turns = Turns::default();
        let (a, _) = turns.begin();
        assert_eq!(turns.claim_torrent(a, || 11), Some(11));
        assert_eq!(turns.finish(a, false), Some(11), "a failed start's torrent stops");
        let (b, _) = turns.begin();
        assert_eq!(turns.claim_torrent(b, || 12), Some(12));
        assert_eq!(turns.stop(), Some(12), "stopped while its torrent opens: stopped at once");
        assert_eq!(turns.finish(b, false), None, "and only once");
        // Kept: it plays on (and stops with the stream, see `end`).
        let (c, _) = turns.begin();
        assert_eq!(turns.claim_torrent(c, || 13), Some(13));
        assert_eq!(turns.finish(c, true), None);
    }

    #[test]
    fn a_later_start_takes_over_the_torrent_of_one_still_starting() {
        let mut turns = Turns::default();
        let (a, _) = turns.begin();
        assert_eq!(turns.claim_torrent(a, || 21), Some(21));
        // The phone jumps ahead before the first is ready: the second is told a torrent is open (to keep, if it's
        // the same one, or to stop), and the first, giving up, leaves it alone.
        let (b, torrent_before) = turns.begin();
        assert_eq!(torrent_before, Some(21));
        assert_eq!(turns.finish(a, false), None);
        assert_eq!(turns.claim_torrent(b, || 22), Some(22));
        assert_eq!(turns.finish(b, true), None);
        // Overtaken while its torrent still opens: the later start is told (an HTTP one stops it, calling the
        // open off), and the first leaves it alone.
        let (c, _) = turns.begin();
        assert_eq!(turns.claim_torrent(c, || 23), Some(23));
        let (_d, torrent_before) = turns.begin();
        assert_eq!(torrent_before, Some(23));
        assert_eq!(turns.finish(c, false), None);
        // Overtaken before it got to open one: it doesn't (and no open begins).
        let (e, _) = turns.begin();
        let (_f, _) = turns.begin();
        assert_eq!(turns.claim_torrent(e, || unreachable!("no open for an overtaken start")), None);
        assert_eq!(turns.finish(e, false), None);
    }

    #[test]
    fn ffmpeg_is_given_names_not_paths() {
        let mut s = source("https://a.example/film.mkv");
        s.headers = Some(BTreeMap::from([("User-Agent".into(), "Orbit".into())]));
        let p = Plan { video: 0, copy: Some("hvc1"), audio: Some(1), subtitle: None, duration: None, audios: vec![], subtitles: vec![] };
        let args = ffmpeg_args(&s, &p, 90.0, "copy");
        let at = |flag: &str| args.iter().position(|a| a == flag).unwrap();
        assert!(at("-headers") < at("-i") && at("-ss") < at("-i"));
        // Only network protocols, before the input it applies to.
        assert!(at("-protocol_whitelist") < at("-i") && !args[at("-protocol_whitelist") + 1].contains("file"));
        assert_eq!(args[at("-ss") + 1], "90.000");
        assert_eq!(args.last().unwrap(), "index.m3u8");
        assert!(args.contains(&"hvc1".to_owned()));
    }
}
