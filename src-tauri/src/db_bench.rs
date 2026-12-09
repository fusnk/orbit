//! Database timings on a large made-up database (a heavy user's: years of
//! watch history, a big library and two IPTV sources with a full guide), for
//! checking launch and Library speed before and after a schema change. Not
//! part of the normal run: `cargo test --release db_bench -- --ignored --nocapture`.
//! `ORBIT_BENCH_DB` keeps the made-up database at that path between runs.

use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use rusqlite::{Connection, params};

use crate::db::Db;

const PROFILES: [&str; 3] = ["main", "kid", "guest"];

/// A title snapshot about the size the page saves (name, poster, backdrop, logo, genres, overview…).
fn snapshot(i: usize) -> String {
    format!(
        r#"{{"id":"tt{i:07}","type":"series","name":"Title number {i}","poster":"https://images.example/p/{i}.jpg","background":"https://images.example/b/{i}.jpg","logo":"https://images.example/l/{i}.png","genres":["Drama","Crime","Thriller"],"releaseInfo":"2006-2013","imdbRating":"8.6","description":"{}"}}"#,
        "A long overview of the plot that goes on for a while. ".repeat(14)
    )
}

/// Builds (or reuses) the made-up database: every row goes through the real migrations' schema.
pub(crate) fn big_db() -> PathBuf {
    let path = std::env::var_os("ORBIT_BENCH_DB").map_or_else(|| std::env::temp_dir().join("orbit-bench.db"), PathBuf::from);
    if path.exists() {
        return path;
    }
    let started = Instant::now();
    let db = Db::open(&path).unwrap();
    let mut conn = db.lock().unwrap();
    let tx = conn.transaction().unwrap();
    for (n, p) in PROFILES.iter().enumerate().skip(1) {
        tx.execute("INSERT INTO profiles (id, name, color, position, created_at) VALUES (?1, ?1, '#fff', ?2, 0)", params![p, n as i64]).unwrap();
    }
    for i in 0..600 {
        tx.execute("INSERT INTO settings (key, value) VALUES (?1, ?2)", params![format!("setting.{i}"), format!("{{\"v\":{i}}}")]).unwrap();
    }
    // Watch history: the main profile is the heavy one (≈ 8 years of shows), the others lighter.
    for (p, titles, eps) in [("main", 3000usize, 14usize), ("kid", 600, 10), ("guest", 200, 6)] {
        let mut t = tx.prepare("INSERT INTO watch_titles (profile_id, title_id, title, next, completed, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)").unwrap();
        let mut w = tx.prepare("INSERT INTO watch_progress (profile_id, video_id, title_id, season, episode, position, duration, watched, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)").unwrap();
        let mut l = tx.prepare("INSERT INTO library (profile_id, id, added_at, title) VALUES (?1, ?2, ?3, ?4)").unwrap();
        let mut r = tx.prepare("INSERT INTO user_ratings (profile_id, title_id, rating, liked, note, updated_at) VALUES (?1, ?2, ?3, 0, NULL, ?4)").unwrap();
        for i in 0..titles {
            let id = format!("tt{i:07}");
            let at = 1_500_000_000_000i64 + (i as i64 * 7_919_000) % 250_000_000_000;
            let next = (i % 3 == 0).then(|| format!(r#"{{"videoId":"{id}:2:1","season":2,"episode":1,"name":"Next one"}}"#));
            t.execute(params![p, id, snapshot(i), next, i % 4 == 0, at]).unwrap();
            for e in 0..eps {
                let watched = e + 1 < eps || i % 5 == 0;
                w.execute(params![p, format!("{id}:{}:{}", 1 + e / 10, 1 + e % 10), id, (1 + e / 10) as i64, (1 + e % 10) as i64, 1500.0, 2700.0, watched, at - (eps - e) as i64 * 86_400_000]).unwrap();
            }
            if i % 2 == 0 {
                l.execute(params![p, id, at, snapshot(i)]).unwrap();
            }
            if i % 3 == 0 {
                r.execute(params![p, id, 1 + (i % 10) as i64, at]).unwrap();
            }
        }
    }
    for list in 0..30 {
        let id = format!("list-{list}");
        tx.execute("INSERT INTO lists (id, profile_id, name, created_at) VALUES (?1, 'main', ?1, ?2)", params![id, list as i64]).unwrap();
        for i in 0..80 {
            tx.execute("INSERT INTO list_items (list_id, title_id, added_at, title) VALUES (?1, ?2, ?3, ?4)", params![id, format!("tt{:07}", (list * 97 + i * 13) % 3000), i as i64, snapshot(i)]).unwrap();
        }
    }
    for i in 0..300 {
        tx.execute(
            "INSERT INTO favourite_episodes (profile_id, series_id, season, episode, video_id, title, still, show, added_at) VALUES ('main', ?1, 1, ?2, ?3, 'Ep', NULL, ?4, ?5)",
            params![format!("tt{:07}", i % 60), i as i64, format!("tt{:07}:1:{i}", i % 60), snapshot(i), i as i64],
        )
        .unwrap();
    }
    // TMDB's kept answers: a little over the kept cap, as after weeks of browsing.
    for i in 0..12_000i64 {
        tx.execute("INSERT INTO tmdb_imdb_ids (tv, tmdb_id, imdb_id, seen_at) VALUES (?1, ?2, ?3, ?4)", params![i % 2, i, format!("tt{i:07}"), (i * 7_919) % 1_000_003]).unwrap();
        tx.execute("INSERT INTO title_ratings (imdb_id, certs, adult, fetched_at) VALUES (?1, '{\"US\":\"TV-MA\"}', 0, ?2)", params![format!("tt{i:07}"), i]).unwrap();
    }
    // Live TV: two big sources (≈ 25k channels) with a week's guide: the bulk of a real 250 MB file.
    for (s, channels) in [("src-a", 15_000usize), ("src-b", 10_000)] {
        tx.execute(
            "INSERT INTO iptv_sources (id, profile_id, name, kind, host, insecure, secret, channel_count, added_at) VALUES (?1, 'main', ?1, 'xtream', 'h', 0, x'00', ?2, 0)",
            params![s, channels as i64],
        )
        .unwrap();
        let mut c = tx.prepare("INSERT INTO iptv_channels (source_id, key, position, name, logo, grp, tvg_id, epg_id, stream_id, sealed) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7, ?2, x'0011223344556677')").unwrap();
        let mut g = tx.prepare("INSERT INTO iptv_programmes (source_id, channel, start, stop, title, description, gen) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 0)").unwrap();
        for i in 0..channels {
            let epg = format!("{s}.ch{i}");
            c.execute(params![s, format!("k{i}"), i as i64, format!("Channel {i}"), format!("https://logos.example/{i}.png"), format!("Group {}", i % 120), epg]).unwrap();
            // Only about a third of channels have a guide, as with real panels.
            if i % 3 == 0 {
                for slot in 0..170i64 {
                    g.execute(params![s, epg, 1_700_000_000 + slot * 3600, 1_700_003_600 + slot * 3600, "Some programme title", "What the programme is about, in a sentence or two of the guide."]).unwrap();
                }
            }
        }
    }
    for i in 0..300 {
        tx.execute("INSERT INTO iptv_favourites (profile_id, source_id, key, position) VALUES ('main', 'src-a', ?1, ?2)", params![format!("k{}", i * 7), i]).unwrap();
    }
    tx.commit().unwrap();
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
    drop(conn);
    drop(db);
    let mb = std::fs::metadata(&path).map_or(0, |m| m.len()) / 1_000_000;
    eprintln!("made-up database: {mb} MB in {:.1} s at {}", started.elapsed().as_secs_f64(), path.display());
    path
}

/// Median and slowest of `runs` timings of `f`, in ms.
fn time(runs: usize, mut f: impl FnMut()) -> (f64, f64) {
    let mut ms: Vec<f64> = (0..runs)
        .map(|_| {
            let t = Instant::now();
            f();
            t.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    ms.sort_by(f64::total_cmp);
    (ms[ms.len() / 2], ms[ms.len() - 1])
}

fn rows(conn: &Connection, sql: &str, args: impl rusqlite::Params) -> usize {
    let mut stmt = conn.prepare_cached(sql).unwrap();
    let mut rows = stmt.query(args).unwrap();
    let mut n = 0;
    while rows.next().unwrap().is_some() {
        n += 1;
    }
    n
}

/// What the page reads while it starts and opens Home, Continue Watching,
/// My Library (Release Radar, History, lists) and Live TV: the app's own SQL.
const READS: &[(&str, &str)] = &[
    ("profiles", "SELECT id, name, color, avatar, addons_from, content_limit, limit_unrated, limit_live_tv FROM profiles ORDER BY position, created_at"),
    ("setting", "SELECT value FROM settings WHERE key = 'setting.300'"),
    ("watch titles (CW, Radar)", "SELECT title_id, title, next, completed, updated_at FROM watch_titles WHERE profile_id = 'main'"),
    ("watch progress (CW, History)", "SELECT video_id, title_id, season, episode, position, duration, watched, updated_at FROM watch_progress WHERE profile_id = 'main'"),
    ("library (Library, Radar)", "SELECT id, added_at, title FROM library WHERE profile_id = 'main' ORDER BY added_at DESC"),
    ("lists", "SELECT id, name, description, created_at FROM lists WHERE profile_id = 'main' ORDER BY created_at"),
    ("one list's items", "SELECT title_id, added_at, title FROM list_items WHERE list_id = 'list-3' ORDER BY added_at DESC"),
    ("ratings", "SELECT title_id, rating, liked, note, updated_at FROM user_ratings WHERE profile_id = 'main'"),
    ("favourite episodes", "SELECT series_id, season, episode, video_id, title, still, show, added_at FROM favourite_episodes WHERE profile_id = 'main' ORDER BY added_at DESC, series_id, season, episode"),
    (
        "live TV channels",
        "SELECT c.source_id, c.key, c.name, c.logo, c.grp, f.key IS NOT NULL,
                EXISTS (SELECT 1 FROM iptv_programmes p WHERE p.source_id = c.source_id AND p.gen = s.guide_gen AND p.channel = c.epg_id), c.archive_days, f.position
         FROM iptv_channels c JOIN iptv_sources s ON s.id = c.source_id
         LEFT JOIN iptv_favourites f ON f.profile_id = s.profile_id AND f.source_id = c.source_id AND f.key = c.key
         LEFT JOIN iptv_groups g ON g.profile_id = s.profile_id AND g.name = c.grp
         WHERE s.profile_id = 'main' AND NOT COALESCE(g.hidden, 0) AND (1 OR NOT COALESCE(g.locked, 0))
         ORDER BY s.added_at, c.position",
    ),
    ("live TV groups", "SELECT c.grp FROM iptv_channels c JOIN iptv_sources s ON s.id = c.source_id WHERE s.profile_id = 'main' AND c.grp IS NOT NULL ORDER BY s.added_at, c.position"),
];

/// A fresh copy of the made-up database under a new name, with no log files beside it.
fn copy_of(path: &Path) -> PathBuf {
    static N: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let copy = path.with_extension(format!("copy{}.db", N.fetch_add(1, std::sync::atomic::Ordering::Relaxed)));
    remove(&copy);
    std::fs::copy(path, &copy).unwrap();
    copy
}

/// A database file and its WAL log and shared-memory files.
fn remove(db: &Path) {
    for suffix in ["", "-wal", "-shm"] {
        let mut name = db.as_os_str().to_owned();
        name.push(suffix);
        let _ = std::fs::remove_file(PathBuf::from(name));
    }
}

#[test]
#[ignore = "benchmark: builds a large database"]
fn db_bench() {
    let path = big_db();
    // Opening (migrations included) on a copy, so the made-up database stays as built.
    let copy = copy_of(&path);
    let (open_med, open_max) = time(5, || drop(Db::open(&copy).unwrap()));
    eprintln!("{:<32} median {open_med:>8.2} ms  slowest {open_max:>8.2} ms", "open + migrate");
    let db = Db::open(&copy).unwrap();
    {
        let conn = db.lock().unwrap();
        for (name, sql) in READS {
            let n = rows(&conn, sql, []);
            let (med, max) = time(15, || {
                rows(&conn, sql, []);
            });
            eprintln!("{name:<32} median {med:>8.2} ms  slowest {max:>8.2} ms  ({n} rows)");
        }
    }
    // The launch-time trim of TMDB's kept IMDb ids (tmdb::init), on a fresh copy each time.
    let mut trims = Vec::new();
    for _ in 0..5 {
        let fresh = copy_of(&path);
        // Migrated first, as at launch: `init` runs after `Db::open`.
        drop(Db::open(&fresh).unwrap());
        let conn = Connection::open(&fresh).unwrap();
        let t = Instant::now();
        crate::tmdb::bench_kept_imdb_ids(&conn);
        trims.push(t.elapsed().as_secs_f64() * 1000.0);
        drop(conn);
        remove(&fresh);
    }
    trims.sort_by(f64::total_cmp);
    eprintln!("{:<32} median {:>8.2} ms  slowest {:>8.2} ms", "launch: TMDB id trim + load", trims[2], trims[4]);
    contention(&db);
    drop(db);
    remove(&copy);
}

/// How long the page's launch reads wait while a Live TV guide is being written
/// in the background (5,000 programmes per transaction, as `stage_guide` does).
fn contention(db: &Db) {
    let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    std::thread::scope(|s| {
        let writing = stop.clone();
        s.spawn(move || {
            let mut generation = 100i64;
            while !writing.load(std::sync::atomic::Ordering::Relaxed) {
                let mut conn = db.lock().unwrap();
                let tx = conn.transaction().unwrap();
                {
                    let mut stmt = tx.prepare_cached("INSERT INTO iptv_programmes (source_id, channel, start, stop, title, description, gen) VALUES ('src-a', ?1, ?2, ?3, 'New', 'About it', ?4)").unwrap();
                    for i in 0..5000i64 {
                        stmt.execute(params![format!("src-a.ch{}", i % 5000), i, i + 1, generation]).unwrap();
                    }
                }
                tx.commit().unwrap();
                drop(conn);
                generation += 1;
                std::thread::sleep(Duration::from_millis(1));
            }
        });
        std::thread::sleep(Duration::from_millis(200));
        // Continue Watching's read, again and again while the guide is written:
        // how long until a connection is had, and until the rows are read.
        let (mut waits, mut totals) = (Vec::new(), Vec::new());
        for _ in 0..150 {
            let t = Instant::now();
            let conn = db.read().unwrap();
            waits.push(t.elapsed().as_secs_f64() * 1000.0);
            rows(&conn, READS[2].1, []);
            totals.push(t.elapsed().as_secs_f64() * 1000.0);
            drop(conn);
            std::thread::sleep(Duration::from_millis(3));
        }
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        for (name, mut ms) in [("CW read during guide write: wait", waits), ("CW read during guide write: total", totals)] {
            ms.sort_by(f64::total_cmp);
            eprintln!("{name:<32} median {:>8.2} ms  p90 {:>8.2} ms  slowest {:>8.2} ms", ms[ms.len() / 2], ms[ms.len() * 9 / 10], ms[ms.len() - 1]);
        }
    });
}


#[test]
#[ignore = "benchmark: builds a large database"]
fn db_bench_migration_keeps_every_row() {
    let path = big_db();
    let copy = copy_of(&path);
    let counts = |conn: &Connection| -> Vec<(String, i64)> {
        let tables: Vec<String> = conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").unwrap().query_map([], |r| r.get(0)).unwrap().collect::<Result<_, _>>().unwrap();
        tables.into_iter().map(|t| {
            let n = conn.query_row(&format!("SELECT COUNT(*) FROM \"{t}\""), [], |r| r.get(0)).unwrap();
            (t, n)
        }).collect()
    };
    let (version, before): (i64, _) = {
        let conn = Connection::open(&copy).unwrap();
        (conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap(), counts(&conn))
    };
    let t = Instant::now();
    let db = Db::open(&copy).unwrap();
    let took = t.elapsed().as_secs_f64() * 1000.0;
    let conn = db.lock().unwrap();
    let after: i64 = conn.pragma_query_value(None, "user_version", |r| r.get(0)).unwrap();
    assert_eq!(counts(&conn), before);
    let check: String = conn.query_row("PRAGMA integrity_check", [], |r| r.get(0)).unwrap();
    assert_eq!(check, "ok");
    eprintln!("v{version} -> v{after}: {took:.1} ms, {} tables, every row kept, integrity ok", before.len());
    drop(conn);
    drop(db);
    remove(&copy);
}
