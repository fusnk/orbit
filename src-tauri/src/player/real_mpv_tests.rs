//! Playback failures as the real libmpv reports them, against a local fake
//! server (never the internet): what a dead, refused or rate-limited stream
//! looks like to Orbit, and that the options Orbit sends are ones this mpv
//! takes. Linux only, where the system libmpv is linked in (see mpv.rs); the
//! Windows build bundles its own libmpv, which these don't cover.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

use super::mpv::{self, Mpv, event};
use super::{HTTP_STATUS_WAIT, add_fetched_subtitle, apply_quality, quality_options, REQUIRED_OPTIONS, STREAM_HARDENING, has_track, http_status_in, select_track};

/// Two seconds of silence as a WAV file: something real to play, made here (no media files in the repository).
fn silence() -> Vec<u8> {
    let (rate, seconds) = (8000u32, 2u32);
    let data = rate * seconds * 2;
    let mut wav = Vec::new();
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&1u16.to_le_bytes()); // mono
    wav.extend_from_slice(&rate.to_le_bytes());
    wav.extend_from_slice(&(rate * 2).to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data.to_le_bytes());
    wav.resize(wav.len() + data as usize, 0);
    wav
}

/// A server on this machine that answers each path with a fixed status, or a page that isn't video.
fn fake_server() -> String {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind");
    let address = format!("http://{}", listener.local_addr().expect("address"));
    let own = address.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else { continue };
            let mut buf = [0u8; 2048];
            let n = stream.read(&mut buf).unwrap_or(0);
            let request = String::from_utf8_lossy(&buf[..n]);
            let path = request.split_whitespace().nth(1).unwrap_or("/");
            if path == "/silence.wav" {
                let body = silence();
                let _ = stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: audio/wav\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).as_bytes());
                let _ = stream.write_all(&body);
                continue;
            }
            let reply = match path.trim_start_matches('/') {
                "403" => "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
                "429" => "HTTP/1.1 429 Too Many Requests\r\nRetry-After: 30\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
                "503" => "HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
                "redirect" => format!("HTTP/1.1 302 Found\r\nLocation: {own}/silence.wav\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"),
                "hang" => {
                    // A host that never answers: held open, never replied to.
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs(90));
                        drop(stream);
                    });
                    continue;
                }
                "page" => {
                    let body = "<html>Not ready yet</html>";
                    format!("HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len())
                }
                _ => "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".to_string(),
            };
            let _ = stream.write_all(reply.as_bytes());
        }
    });
    address
}

/// An mpv set up as the player's (no window, no sound card: this runs headless).
fn player() -> Option<Mpv> {
    let mpv = Mpv::load(std::path::Path::new("")).ok()?;
    for (name, value) in STREAM_HARDENING.iter().chain(REQUIRED_OPTIONS).chain(&[("vo", "null"), ("ao", "null")]) {
        mpv.set_option(name, value).unwrap_or_else(|e| panic!("mpv option {name}: {e}"));
    }
    mpv.initialize().expect("initialize");
    mpv.request_log_messages("warn").expect("log messages");
    Some(mpv)
}

/// What mpv said about one file: its error text, and the HTTP status its log gave (with how long after the error).
struct Outcome {
    error: Option<String>,
    status: Option<u16>,
    status_after_error: Option<Duration>,
}

fn open(mpv: &Mpv, url: &str, options: &str) -> Outcome {
    mpv.loadfile(url, "replace", options).expect("loadfile");
    let mut outcome = Outcome { error: None, status: None, status_after_error: None };
    let mut errored_at = None;
    let until = Instant::now() + Duration::from_secs(10);
    // On past the error a little: the log line can come after it (separate queues).
    while Instant::now() < until && errored_at.is_none_or(|at: Instant| at.elapsed() < Duration::from_secs(1)) {
        let ev = mpv.wait_event(0.2);
        match ev.event_id {
            event::LOG_MESSAGE => {
                // SAFETY: as in the player's event loop.
                let log = unsafe { &*(ev.data as *const mpv::EventLogMessage) };
                let text = unsafe { std::ffi::CStr::from_ptr(log.text) }.to_string_lossy();
                if let Some(status) = http_status_in(&text) {
                    outcome.status = Some(status);
                    outcome.status_after_error = errored_at.map(|at: Instant| at.elapsed());
                }
            }
            event::END_FILE => {
                // SAFETY: as in the player's event loop.
                let end = unsafe { &*(ev.data as *const mpv::EventEndFile) };
                if end.reason == mpv::end_reason::ERROR {
                    outcome.error = Some(mpv.error_text(end.error));
                    errored_at = Some(Instant::now());
                }
            }
            _ => {}
        }
    }
    outcome
}

/// Whether `url` opens (mpv loaded it) rather than ending with an error.
fn loads(mpv: &Mpv, url: &str, options: &str) -> bool {
    mpv.loadfile(url, "replace", options).expect("loadfile");
    let until = Instant::now() + Duration::from_secs(10);
    while Instant::now() < until {
        let ev = mpv.wait_event(0.2);
        match ev.event_id {
            event::FILE_LOADED => return true,
            event::END_FILE => {
                // SAFETY: as in the player's event loop.
                let end = unsafe { &*(ev.data as *const mpv::EventEndFile) };
                if end.reason == mpv::end_reason::ERROR {
                    return false;
                }
            }
            _ => {}
        }
    }
    false
}

/// The per-file options `player_open` sends for an addon's stream (resumed, subtitles on).
const FILE_OPTIONS: &str = "sub-visibility=yes,start=12.000,sid=auto,aid=auto,secondary-sid=no";

/// One test, one mpv: FFmpeg's log goes to the first mpv alive in the process only (mpv's av_log.c),
/// so parallel tests each with their own would see each other's lines, or none. The player is that first
/// mpv in the app (Linux makes it at start; Windows when something first plays, before previews or sync).
#[test]
fn failures_reach_orbit_as_the_real_mpv_reports_them() {
    let Some(mpv) = player() else {
        eprintln!("no libmpv here: skipped");
        return;
    };
    let server = fake_server();

    // The per-file options (aid=auto and secondary-sid=no came 12-07): one this mpv didn't know would refuse the whole file.
    mpv.loadfile(&format!("{server}/404"), "replace", FILE_OPTIONS).expect("per-file options accepted");
    let _ = open(&mpv, &format!("{server}/404"), FILE_OPTIONS);

    // A refused or rate-limited stream: mpv says only "loading failed"; its log has the server's status.
    for status in [403u16, 429, 503, 404] {
        let outcome = open(&mpv, &format!("{server}/{status}"), FILE_OPTIONS);
        assert_eq!(outcome.error.as_deref(), Some("loading failed"), "{status}");
        assert_eq!(outcome.status, Some(status), "the log said which status ({status})");
        // When the line came after the error, it came within the wait the event loop gives it.
        if let Some(late) = outcome.status_after_error {
            assert!(late < HTTP_STATUS_WAIT, "{status}: the status came {late:?} after the error");
        }
    }

    // A web page where video was expected (a host's "not ready" page): a format error, with no status.
    let outcome = open(&mpv, &format!("{server}/page"), FILE_OPTIONS);
    assert_eq!(outcome.error.as_deref(), Some("unrecognized file format"));
    assert_eq!(outcome.status, None);

    // A track the file doesn't have: mpv itself would turn the sound off ("success", and silence)...
    mpv.loadfile(&format!("{server}/silence.wav"), "replace", FILE_OPTIONS).expect("loadfile");
    let until = Instant::now() + Duration::from_secs(10);
    while Instant::now() < until && mpv.wait_event(0.2).event_id != event::PLAYBACK_RESTART {}
    assert_eq!(mpv.get_string("aid").as_deref(), Some("1"));
    mpv.set_property("aid", "5").expect("mpv takes any number");
    assert_eq!(mpv.get_string("aid").as_deref(), Some("no"), "mpv turned the sound off");
    // ...so Orbit leaves a pick made for another file alone, and still makes real ones.
    select_track(&mpv, "audio", Some(1)).expect("its own track");
    assert_eq!(mpv.get_string("aid").as_deref(), Some("1"));
    select_track(&mpv, "audio", Some(5)).expect("left alone");
    assert_eq!(mpv.get_string("aid").as_deref(), Some("1"), "the sound stays on");
    select_track(&mpv, "sub", Some(3)).expect("left alone");
    select_track(&mpv, "sub", None).expect("subtitles off");
    assert_eq!(mpv.get_string("sid").as_deref(), Some("no"));

    // A subtitle mpv fetches from a host that never answers: it waits (up to its 60 s network timeout)...
    let mpv = std::sync::Arc::new(mpv);
    let fetching = {
        let (mpv, url) = (mpv.clone(), format!("{server}/hang"));
        std::thread::spawn(move || {
            let started = Instant::now();
            let added = add_fetched_subtitle(&mpv, || true, &url, "Subtitle", "en");
            (added, started.elapsed())
        })
    };
    std::thread::sleep(Duration::from_millis(500));
    // ...but nothing else does: another file opens at once, and mpv drops the download for the old one.
    let opening = Instant::now();
    mpv.loadfile(&format!("{server}/silence.wav"), "replace", FILE_OPTIONS).expect("loadfile");
    assert!(opening.elapsed() < Duration::from_secs(1), "the next file waited on the subtitle");
    let (added, took) = fetching.join().expect("fetch thread");
    assert!(took < Duration::from_secs(5), "the download stopped with its file ({took:?})");
    assert!(added.is_err(), "nothing was added");
    let until = Instant::now() + Duration::from_secs(10);
    while Instant::now() < until && mpv.wait_event(0.2).event_id != event::PLAYBACK_RESTART {}
    assert!(!has_track(&mpv, "sub", 1), "no subtitle reached the next file");

    // Settings → Video → Hardware decoding, both ways; with no GPU here, mpv decodes in software.
    mpv.set_property("hwdec", "no").expect("hwdec off");
    mpv.set_property("hwdec", "auto-safe").expect("hwdec auto");

    // Through the same-route relay (same_route.rs), as `player_open` sends an addon's https stream: a plain
    // http address on the way (an https link redirecting to one, an https playlist's http segments) reaches the
    // relay as a plain proxy request, not CONNECT. No TLS server here: the first address is http too, which
    // libavformat asks the proxy for in the same way, and so is the address it's redirected to.
    // (FFmpeg goes direct for the hosts in `no_proxy`, which some machines set for 127.0.0.1.)
    if std::env::var_os("no_proxy").is_some() {
        eprintln!("no_proxy is set: the relay check is skipped");
    } else {
        let proxy = tauri::async_runtime::block_on(super::same_route::proxy()).expect("relay");
        let wrong = proxy.replacen("orbit:", "orbit:not", 1);
        assert!(!loads(&mpv, &format!("{server}/redirect"), &format!("{FILE_OPTIONS},http-proxy=%{}%{wrong}", wrong.len())), "mpv used the proxy");
        assert!(loads(&mpv, &format!("{server}/redirect"), &format!("{FILE_OPTIONS},http-proxy=%{}%{proxy}", proxy.len())), "played through the relay");
    }

    // Settings → Video → Picture quality: every preset applies whole on this mpv...
    // (mpv writes numbers its own way, and keeps some as floats: 99.995 as "99.995003".)
    let same = |got: &str, set: &str| got == set || got.parse::<f64>().ok().zip(set.parse::<f64>().ok()).is_some_and(|(a, b)| (a - b).abs() <= 1e-4 * b.abs().max(1.0));
    for preset in ["fast", "high", "balanced"] {
        let options = quality_options(preset).unwrap().unwrap_or_default();
        apply_quality(&mpv, options).expect(preset);
        for (name, value) in options {
            let got = mpv.get_string(name).unwrap_or_default();
            assert!(same(&got, value), "{preset}: {name} is {got}");
        }
    }
    // ...and on an older one too, without the options it doesn't have yet (the Mac's libmpv is 0.36, from before
    // `hdr-peak-percentile`): the others still apply, and the player doesn't report the preset as failed.
    apply_quality(&mpv, &[("not-in-this-mpv", "1"), ("deband", "yes")]).expect("an option this mpv lacks is left out");
    assert_eq!(mpv.get_string("deband").as_deref(), Some("yes"));
}
