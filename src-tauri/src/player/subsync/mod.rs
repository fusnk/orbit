//! "Sync automatically" for an added subtitle (from an addon or a file):
//! re-times it to match the video and adds the result as a new track,
//! leaving the original in the list.
//!
//! What the timing is matched against, cheapest first:
//! 1. The video's own text subtitles (any language), read from a Matroska
//!    file's index with a few small range reads (mkv.rs). Works for streams.
//! 2. For a video on this PC only (a download, a dropped file), the speech in
//!    its soundtrack (audio.rs + vad.rs). For a stream that would mean
//!    downloading all of it, so it's never done there.
//!
//! alass does the matching (align.rs). Everything runs on background tasks,
//! never on mpv's event thread; a newer sync, a cancel, or another file
//! opening makes a running one stop and drop its result.

mod align;
mod audio;
mod hash;
mod mkv;
mod source;
mod subs;
mod vad;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use super::mpv::Mpv;
use super::{MAX_SUBTITLE_BYTES, PlayerState, clean_label};

const EVENT: &str = "player://sync";
/// Tracks looked through at most (a file with more is unusual).
const MAX_TRACKS: usize = 200;
/// mpv's names for text subtitle codecs (image ones have no lines to time).
const TEXT_CODECS: &[&str] = &["subrip", "ass", "ssa", "webvtt", "text", "mov_text"];
/// A move smaller than this isn't worth a second copy of the subtitle.
const NEGLIGIBLE_MS: i64 = 60;
/// After alignment, at least this share of the subtitle's time must coincide
/// with the reference, or the match is too doubtful to apply. Two subtitles
/// of the same video overlap well; detected speech less so.
const MIN_OVERLAP_SUBTITLE: f64 = 0.3;
const MIN_OVERLAP_SPEECH: f64 = 0.2;

/// What the video playing is, as far as reading it goes. Set when a file opens.
#[derive(Clone)]
pub(crate) enum Media {
    /// A web stream (debrid, Orbit's torrent server). The address stays in Rust.
    Web(String),
    /// A file on this PC, and the subtitle files Orbit saved beside it.
    File { path: PathBuf, subtitles: Vec<String> },
}

/// The sync running, if any: a newer one, a cancel or another file stops it.
#[derive(Default)]
pub struct Syncs {
    run: AtomicU64,
    cancel: Mutex<Arc<AtomicBool>>,
}

impl Syncs {
    /// Starts a run, stopping the one before: its number and its cancel flag.
    pub(super) fn start(&self) -> (u64, Arc<AtomicBool>) {
        let flag = Arc::new(AtomicBool::new(false));
        if let Ok(mut current) = self.cancel.lock() {
            current.store(true, Ordering::SeqCst);
            *current = flag.clone();
        }
        (self.run.fetch_add(1, Ordering::SeqCst) + 1, flag)
    }

    /// Whether `run` is still the latest (no newer run or cancel since).
    pub(super) fn is_current(&self, run: u64) -> bool {
        self.run.load(Ordering::SeqCst) == run
    }

    pub fn cancel(&self) {
        self.run.fetch_add(1, Ordering::SeqCst);
        if let Ok(current) = self.cancel.lock() {
            current.store(true, Ordering::SeqCst);
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub(super) enum SyncError {
    /// No subtitle chosen, or it's one of the video's own (already in time).
    NoSubtitle,
    Embedded,
    /// Its file couldn't be read again, or isn't SubRip, WebVTT or ASS.
    Unreadable,
    Unsupported,
    /// Nothing correctly timed to match against.
    NoReference,
    /// A match was found, but not a convincing one.
    Uncertain,
    Cancelled,
}

impl SyncError {
    /// What the page shows a message for.
    pub(super) const fn code(&self) -> &'static str {
        match self {
            Self::NoSubtitle => "no-subtitle",
            Self::Embedded => "embedded",
            Self::Unreadable => "unreadable",
            Self::Unsupported => "unsupported",
            Self::NoReference => "no-reference",
            Self::Uncertain => "uncertain",
            Self::Cancelled => "cancelled",
        }
    }
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Synced {
    /// How far the lines moved (typically), in seconds; positive is later.
    shift: f64,
    /// "subtitle" (the video's own) or "speech" (its soundtrack).
    reference: &'static str,
    /// A frame-rate mismatch was corrected.
    framerate: bool,
    /// Different parts moved by different amounts.
    split: bool,
    /// The re-timed track mpv now shows; None when it was already in time.
    track: Option<i64>,
}

#[derive(Serialize, Clone)]
struct Progress {
    run: u64,
    /// The page's number for this run, given back so it can tell its own run's progress from an older one's.
    ticket: u64,
    /// "reading", "listening" (with `progress`) or "aligning".
    stage: &'static str,
    progress: Option<f64>,
}

/// The subtitle track mpv shows now.
pub(super) struct Selected {
    pub(super) title: Option<String>,
    pub(super) lang: Option<String>,
    /// hex:// contents, a web address, or a path Orbit gave mpv.
    pub(super) file: String,
}

pub(super) fn selected_subtitle(mpv: &Mpv) -> Result<Selected, SyncError> {
    let sid: i64 = mpv.get_string("sid").and_then(|s| s.parse().ok()).ok_or(SyncError::NoSubtitle)?;
    let count: usize = mpv.get_string("track-list/count").and_then(|c| c.parse().ok()).unwrap_or(0);
    for i in 0..count.min(MAX_TRACKS) {
        let get = |key: &str| mpv.get_string(&format!("track-list/{i}/{key}"));
        if get("type").as_deref() != Some("sub") || get("id").and_then(|id| id.parse::<i64>().ok()) != Some(sid) {
            continue;
        }
        if get("external").as_deref() != Some("yes") {
            return Err(SyncError::Embedded);
        }
        let file = get("external-filename").ok_or(SyncError::Unreadable)?;
        return Ok(Selected { title: get("title").filter(|t| !t.is_empty()), lang: get("lang").filter(|l| !l.is_empty()), file });
    }
    Err(SyncError::NoSubtitle)
}

/// Whether the video has text subtitles of its own (worth reading its index for).
fn has_text_subtitles(mpv: &Mpv) -> bool {
    let count: usize = mpv.get_string("track-list/count").and_then(|c| c.parse().ok()).unwrap_or(0);
    (0..count.min(MAX_TRACKS)).any(|i| {
        let get = |key: &str| mpv.get_string(&format!("track-list/{i}/{key}"));
        get("type").as_deref() == Some("sub") && get("external").as_deref() == Some("no") && get("codec").is_some_and(|c| TEXT_CODECS.contains(&c.as_str()))
    })
}

/// The timing of the video's own text subtitles, read from its index (a few small reads), if it has any.
async fn embedded_timings(mpv: &Mpv, media: Option<&Media>) -> Option<Vec<(i64, i64)>> {
    if !has_text_subtitles(mpv) {
        return None;
    }
    match media? {
        Media::Web(url) => mkv::subtitle_timings(&mut source::Web::new(url).ok()?).await.ok(),
        Media::File { path, .. } => mkv::subtitle_timings(&mut source::File(path.clone())).await.ok(),
    }
}

fn decode_hex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) || text.len() > MAX_SUBTITLE_BYTES * 2 {
        return None;
    }
    let digit = |b: u8| (b as char).to_digit(16);
    text.as_bytes().as_chunks::<2>().0.iter().map(|p| Some((digit(p[0])? * 16 + digit(p[1])?) as u8)).collect()
}

/// The chosen subtitle's contents again: from memory (an uploaded or synced
/// one), its addon address (addon network rules), or a file Orbit saved
/// beside a download. Never any other local path.
pub(super) async fn subtitle_bytes(file: &str, media: Option<&Media>) -> Result<Vec<u8>, SyncError> {
    if let Some(hex) = file.strip_prefix("hex://") {
        return decode_hex(hex).ok_or(SyncError::Unreadable);
    }
    if file.starts_with("https://") || file.starts_with("http://") {
        let url = tauri::Url::parse(file).map_err(|_| SyncError::Unreadable)?;
        let (bytes, _) = crate::addons::net::fetch_bytes(url, MAX_SUBTITLE_BYTES, Duration::from_secs(20)).await.map_err(|_| SyncError::Unreadable)?;
        return Ok(bytes);
    }
    match media {
        Some(Media::File { subtitles, .. }) if subtitles.iter().any(|s| s == file) => {
            let path = PathBuf::from(file);
            let size = tokio::fs::metadata(&path).await.map_err(|_| SyncError::Unreadable)?.len();
            if size > MAX_SUBTITLE_BYTES as u64 {
                return Err(SyncError::Unreadable);
            }
            // Bound the read itself: a file may grow after the metadata check.
            use tokio::io::AsyncReadExt;
            let file = tokio::fs::File::open(path).await.map_err(|_| SyncError::Unreadable)?;
            let mut bytes = Vec::new();
            file.take(MAX_SUBTITLE_BYTES as u64 + 1).read_to_end(&mut bytes).await.map_err(|_| SyncError::Unreadable)?;
            if bytes.len() > MAX_SUBTITLE_BYTES { return Err(SyncError::Unreadable); }
            Ok(bytes)
        }
        _ => Err(SyncError::Unreadable),
    }
}

/// Whether the result is good enough to apply.
fn judge(result: &align::Alignment, speech: bool) -> Result<bool, SyncError> {
    let minimum = if speech { MIN_OVERLAP_SPEECH } else { MIN_OVERLAP_SUBTITLE };
    if result.overlap_after < minimum || result.overlap_after + 1e-9 < result.overlap_before {
        return Err(SyncError::Uncertain);
    }
    // Already in time: nothing to add.
    Ok(result.shift_ms.abs() >= NEGLIGIBLE_MS || result.split || result.scale != 1.0)
}

/// Re-times the subtitle shown now and shows the result. `audio`: the
/// soundtrack may be used (a video on this PC only; the page asks for it
/// when the person asks to sync, not for automatic syncs). `label` names the
/// new track ("Synced", in the person's language).
#[tauri::command]
pub async fn player_sync_subtitle(app: AppHandle, state: State<'_, PlayerState>, audio: bool, label: String, ticket: Option<u64>) -> Result<Synced, String> {
    let (run, cancel) = state.sync.start();
    let ticket = ticket.unwrap_or(0);
    let opens = state.opens.load(Ordering::SeqCst);
    let current = || run == state.sync.run.load(Ordering::SeqCst) && opens == state.opens.load(Ordering::SeqCst) && !cancel.load(Ordering::SeqCst);
    let emit = |stage: &'static str, progress: Option<f64>| {
        let _ = app.emit(EVENT, Progress { run, ticket, stage, progress });
    };
    sync(&app, &state, Run { id: run, ticket, cancel: &cancel, current: &current, emit: &emit }, audio, &label).await.map_err(|e| e.code().to_string())
}

/// One sync: its number, how to tell it's still wanted, and how to report progress.
struct Run<'a> {
    id: u64,
    ticket: u64,
    cancel: &'a Arc<AtomicBool>,
    current: &'a (dyn Fn() -> bool + Sync),
    emit: &'a (dyn Fn(&'static str, Option<f64>) + Sync),
}

/// Stops the sync running, if any.
#[tauri::command]
pub async fn player_sync_cancel(state: State<'_, PlayerState>) -> Result<(), String> {
    state.sync.cancel();
    Ok(())
}

async fn sync(app: &AppHandle, state: &PlayerState, this: Run<'_>, audio: bool, label: &str) -> Result<Synced, SyncError> {
    let Run { id: run, ticket, cancel, current, emit } = this;
    let mpv = state.engine.lock().ok().and_then(|e| e.as_ref().map(|e| e.mpv.clone())).ok_or(SyncError::NoSubtitle)?;
    let media = state.media.lock().ok().and_then(|m| m.clone());
    let started = mpv.get_string("sid");
    let chosen = selected_subtitle(&mpv)?;
    emit("reading", None);
    let raw = subtitle_bytes(&chosen.file, media.as_ref()).await?;
    let subtitle = tauri::async_runtime::spawn_blocking(move || subs::Subtitle::parse(&raw)).await.map_err(|_| SyncError::Unreadable)?.map_err(|e| match e {
        subs::ParseError::Unsupported => SyncError::Unsupported,
        _ => SyncError::Unreadable,
    })?;
    if !current() {
        return Err(SyncError::Cancelled);
    }

    // The reference: the video's own subtitles if it has any (cheap), else its speech (local files only).
    let mut reference = embedded_timings(&mpv, media.as_ref()).await.map(|spans| (spans, false));
    if reference.is_none()
        && audio
        && let Some(Media::File { path, .. }) = &media
    {
        let library = app.path().resource_dir().map(|r| super::libmpv_in(&r)).map_err(|_| SyncError::NoReference)?;
        let cache = app.path().app_cache_dir().map_err(|_| SyncError::NoReference)?.join("subsync");
        // Left over from a run cut short (the app closed mid-way).
        let _ = std::fs::remove_dir_all(&cache);
        let video = path.to_str().ok_or(SyncError::NoReference)?.to_string();
        let aid = mpv.get_string("aid").and_then(|a| a.parse::<u32>().ok());
        emit("listening", Some(0.0));
        let (flag, app) = (cancel.clone(), app.clone());
        let energies = tauri::async_runtime::spawn_blocking(move || {
            let progress = |p: f64| {
                let _ = app.emit(EVENT, Progress { run, ticket, stage: "listening", progress: Some(p) });
            };
            audio::energies(&library, &cache, &video, aid, &flag, &progress)
        })
        .await
        .map_err(|_| SyncError::NoReference)?
        .map_err(|e| if e == audio::AudioError::Cancelled { SyncError::Cancelled } else { SyncError::NoReference })?;
        reference = Some((vad::speech_spans(&energies), true));
    }
    let (reference, speech) = reference.ok_or(SyncError::NoReference)?;
    if !current() {
        return Err(SyncError::Cancelled);
    }

    emit("aligning", None);
    let lines = subtitle.spans();
    let result = tauri::async_runtime::spawn_blocking(move || align::align(&reference, &lines))
        .await
        .map_err(|_| SyncError::Uncertain)?
        .map_err(|e| match e {
            align::AlignError::TooShort => SyncError::NoReference,
            align::AlignError::TooLong => SyncError::Unsupported,
        })?;
    let changed = judge(&result, speech)?;
    if !current() {
        return Err(SyncError::Cancelled);
    }
    let mut synced = Synced { shift: result.shift_ms as f64 / 1000.0, reference: if speech { "speech" } else { "subtitle" }, framerate: result.scale != 1.0, split: result.split, track: None };
    if !changed {
        synced.shift = 0.0;
        return Ok(synced);
    }
    let bytes = subtitle.retimed(|i, _, _| result.spans[i]);
    // Added as a file, so placement tags come out here as for other added files (mpv's strip doesn't apply to it).
    let bytes = super::keep_at_bottom(state, &bytes).unwrap_or(bytes);
    let name = clean_label(&format!("{} · {label}", chosen.title.as_deref().or(chosen.lang.as_deref()).unwrap_or("Subtitle")));
    // Checked again under the lock `player_open` hands mpv a file with: another file can't open between
    // the check and the hand-over, so the copy can't land on the next episode.
    let _handing = state.current.lock().map_err(|_| SyncError::Cancelled)?;
    // Another subtitle (or none) picked while it ran is the person's choice: the copy doesn't replace it.
    if !current() || mpv.get_string("sid") != started {
        return Err(SyncError::Cancelled);
    }
    super::add_subtitle_hex(&mpv, &bytes, &name, chosen.lang.as_deref())?;
    synced.track = mpv.get_string("sid").and_then(|s| s.parse().ok());
    Ok(synced)
}

/// Subtitles checked at most per ask: each is downloaded and lined up (about a second).
const MAX_CHECKS: usize = 5;
/// Each third of a subtitle must have at least this share of its lines start with
/// one of the video's own (see `align::fit`) for it to count as made for this cut.
/// Made for it, nearly all do; another cut's or film's, about one in five.
const MIN_FIT: f64 = 0.5;

/// How a subtitle an addon offers fits the video playing (see `player_check_subtitles`).
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    url: String,
    /// "in-sync": timed for this video as it is. "fits": made for it, off by one shift
    /// (or a frame rate) that syncing corrects. "mismatch": for another cut or video.
    /// "unknown": it couldn't be read or has too few lines to tell.
    verdict: &'static str,
    /// The shift that lines it up, in seconds; positive is later.
    shift: f64,
}

fn verdict(fit: &align::Fit) -> &'static str {
    if fit.thirds.iter().any(|&t| t < MIN_FIT) {
        "mismatch"
    } else if fit.shift_ms.abs() < NEGLIGIBLE_MS && fit.scale == 1.0 {
        "in-sync"
    } else {
        "fits"
    }
}

/// Tests addon subtitles (their addresses, best first) against the video's
/// own subtitles before one is shown, as a sync would, without adding any to
/// mpv. Only for a video with text subtitles of its own: "no-reference"
/// otherwise, and "cancelled" if another file opens meanwhile.
#[tauri::command]
pub async fn player_check_subtitles(state: State<'_, PlayerState>, urls: Vec<String>) -> Result<Vec<Check>, String> {
    let opens = state.opens.load(Ordering::SeqCst);
    let current = || opens == state.opens.load(Ordering::SeqCst);
    let mpv = state.engine.lock().ok().and_then(|e| e.as_ref().map(|e| e.mpv.clone())).ok_or(SyncError::NoReference.code())?;
    let media = state.media.lock().ok().and_then(|m| m.clone());
    let reference = Arc::new(embedded_timings(&mpv, media.as_ref()).await.ok_or(SyncError::NoReference.code())?);
    let mut checks = Vec::new();
    for url in urls.into_iter().filter(|u| u.starts_with("https://") || u.starts_with("http://")).take(MAX_CHECKS) {
        if !current() {
            return Err(SyncError::Cancelled.code().to_string());
        }
        let fit = match subtitle_bytes(&url, media.as_ref()).await {
            Ok(raw) => {
                let reference = reference.clone();
                tauri::async_runtime::spawn_blocking(move || align::fit(&reference, &subs::Subtitle::parse(&raw).ok()?.spans()).ok()).await.ok().flatten()
            }
            Err(_) => None,
        };
        let (verdict, shift) = fit.map_or(("unknown", 0.0), |f| (verdict(&f), f.shift_ms as f64 / 1000.0));
        checks.push(Check { url, verdict, shift });
    }
    if !current() {
        return Err(SyncError::Cancelled.code().to_string());
    }
    Ok(checks)
}

/// How long the hash may take before the subtitle addons are asked without it.
const HASH_TIMEOUT: Duration = Duration::from_secs(5);

/// The OpenSubtitles hash and size of a web stream (see hash.rs), for the
/// subtitle addons to match subtitles made for this exact file. `None` when
/// the server doesn't serve parts of the file or doesn't answer in time.
/// Errors never carry the address (it can hold a debrid token).
#[tauri::command]
pub async fn player_video_hash(url: String) -> Result<Option<(String, u64)>, String> {
    match tokio::time::timeout(HASH_TIMEOUT, hash::web_hash(&url)).await {
        Ok(Ok(found)) => Ok(Some(found)),
        _ => Ok(None),
    }
}

impl From<String> for SyncError {
    /// mpv refused the re-timed copy.
    fn from(_: String) -> Self {
        Self::Unreadable
    }
}

#[cfg(any(test, fuzzing))]
pub(crate) fn fuzz_input(data: &[u8]) {
    subs::fuzz_input(data);
    mkv::fuzz_input(data);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hex_round_trips_and_rejects_junk() {
        assert_eq!(decode_hex("00ff7a"), Some(vec![0, 255, 0x7a]));
        assert_eq!(decode_hex("0"), None);
        assert_eq!(decode_hex("zz"), None);
        assert_eq!(decode_hex(&"0".repeat(MAX_SUBTITLE_BYTES * 2 + 2)), None);
    }

    #[test]
    fn reads_subtitles_only_from_allowed_places() {
        let run = |file: &str, media: Option<&Media>| tauri::async_runtime::block_on(subtitle_bytes(file, media));
        assert_eq!(run("hex://6869", None), Ok(b"hi".to_vec()));
        // A path mpv lists is read only if Orbit saved it beside the download playing.
        let path = std::env::temp_dir().join(format!("orbit-subsync-{}.srt", std::process::id()));
        std::fs::write(&path, b"x").unwrap();
        let text = path.to_string_lossy().into_owned();
        let download = Media::File { path: PathBuf::from("video.mkv"), subtitles: vec![text.clone()] };
        assert_eq!(run(&text, Some(&download)), Ok(b"x".to_vec()));
        assert_eq!(run(&text, None), Err(SyncError::Unreadable));
        assert_eq!(run(&text, Some(&Media::File { path: PathBuf::from("video.mkv"), subtitles: vec![] })), Err(SyncError::Unreadable));
        assert_eq!(run("C:\\Windows\\win.ini", Some(&download)), Err(SyncError::Unreadable));
        // Plain http to a public host is against the addon rules.
        assert_eq!(run("http://subs.example/a.srt", None), Err(SyncError::Unreadable));
        assert_eq!(run("memory://x", None), Err(SyncError::Unreadable));
        let _ = std::fs::remove_file(path);
    }

    fn result(shift_ms: i64, before: f64, after: f64) -> align::Alignment {
        align::Alignment { spans: vec![], shift_ms, scale: 1.0, split: false, overlap_before: before, overlap_after: after }
    }

    #[test]
    fn applies_only_convincing_changes() {
        assert_eq!(judge(&result(1400, 0.1, 0.8), false), Ok(true));
        assert_eq!(judge(&result(20, 0.8, 0.8), false), Ok(false));
        assert_eq!(judge(&result(1400, 0.1, 0.25), false), Err(SyncError::Uncertain));
        assert_eq!(judge(&result(1400, 0.1, 0.25), true), Ok(true));
        assert_eq!(judge(&result(1400, 0.6, 0.5), false), Err(SyncError::Uncertain));
        assert_eq!(judge(&align::Alignment { scale: 25.0 / 23.976, ..result(0, 0.2, 0.8) }, false), Ok(true));
    }

    #[test]
    fn speech_in_the_soundtrack_times_a_late_subtitle() {
        // Ten minutes with 60 lines of "dialogue" (a tone over faint noise) at irregular times.
        let mut seed = 7u64;
        let mut next = |n: u64| {
            seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            ((seed >> 33) % n) as i64
        };
        let mut at = 5000;
        let mut speech = Vec::new();
        for _ in 0..60 {
            at += 1500 + next(5000);
            let line = (at, at + 800 + next(3000));
            at = line.1;
            speech.push(line);
        }
        let mut framer = vad::Framer::default();
        let samples = (at as usize + 5000) * vad::SAMPLE_RATE / 1000;
        let bytes: Vec<u8> = (0..samples)
            .flat_map(|n| {
                let ms = (n * 1000 / vad::SAMPLE_RATE) as i64;
                let noise = if n % 3 == 0 { 0.002 } else { -0.001 };
                let talking = speech.iter().any(|&(s, e)| (s..e).contains(&ms));
                let tone = if talking { 0.2 * (n as f64 * 0.37).sin() } else { 0.0 };
                (((noise + tone) * 32767.0) as i16).to_le_bytes()
            })
            .collect();
        framer.push_bytes(&bytes);
        let found = vad::speech_spans(&framer.frames);
        let late: Vec<_> = speech.iter().map(|(s, e)| (s + 1700, e + 1700)).collect();
        let result = align::align(&found, &late).unwrap();
        assert!((result.shift_ms + 1700).abs() <= 30, "{}", result.shift_ms);
        assert_eq!(judge(&result, true), Ok(true));
    }

    #[test]
    fn a_newer_sync_or_cancel_stops_the_running_one() {
        let syncs = Syncs::default();
        let (first, flag) = syncs.start();
        let (second, newer) = syncs.start();
        assert!(flag.load(Ordering::SeqCst) && !newer.load(Ordering::SeqCst) && second == first + 1);
        syncs.cancel();
        assert!(newer.load(Ordering::SeqCst) && syncs.run.load(Ordering::SeqCst) != second);
    }

    #[test]
    fn tells_a_subtitle_for_this_cut_from_one_for_another() {
        let fit = |shift_ms, scale, thirds| align::Fit { shift_ms, scale, thirds };
        assert_eq!(verdict(&fit(20, 1.0, [0.9, 0.95, 0.85])), "in-sync");
        assert_eq!(verdict(&fit(-2300, 1.0, [0.9, 0.95, 0.85])), "fits");
        assert_eq!(verdict(&fit(0, 25.0 / 23.976, [0.9, 0.95, 0.85])), "fits");
        // Lines up at the start only: an extra scene later on.
        assert_eq!(verdict(&fit(0, 1.0, [0.95, 0.55, 0.1])), "mismatch");
        assert_eq!(verdict(&fit(0, 1.0, [0.2, 0.15, 0.2])), "mismatch");
        let json = serde_json::to_value(Check { url: "https://a/b.srt".into(), verdict: "fits", shift: -2.3 }).unwrap();
        assert_eq!(json, serde_json::json!({"url": "https://a/b.srt", "verdict": "fits", "shift": -2.3}));
    }

    #[test]
    fn errors_have_codes_for_the_page() {
        assert_eq!(SyncError::NoReference.code(), "no-reference");
        let json = serde_json::to_value(Synced { shift: 1.4, reference: "subtitle", framerate: false, split: true, track: Some(5) }).unwrap();
        assert_eq!(json, serde_json::json!({"shift": 1.4, "reference": "subtitle", "framerate": false, "split": true, "track": 5}));
    }
}
