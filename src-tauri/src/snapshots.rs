//! Rolling safety copies of the database, taken just before something rewrites
//! it in bulk: a newer Orbit's schema migrations (its first start after an
//! update) and a backup being restored. If either goes wrong in a way that
//! still commits (a migration that mangles rows, a backup from someone else),
//! the person's library, lists and watch history from just before are in
//! `snapshots/` beside `orbit.db`.
//!
//! A copy is SQLite's own `VACUUM INTO` (consistent even while the WAL holds
//! recent writes), written under a `.part` name, checked with `quick_check`,
//! and only then given its real name, so a half-written file never passes for
//! a snapshot. What Orbit downloads again by itself (TV guides, the Live TV
//! film index, TMDB's cached answers) is left out of the copy: on a big Live TV
//! setup that is most of the file. The newest `KEEP` copies are kept.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, OpenFlags};

pub(crate) const DIR: &str = "snapshots";
/// Copies kept, of every kind together: the oldest beyond this are removed.
pub(crate) const KEEP: usize = 3;
const PREFIX: &str = "orbit-";
const EXT: &str = ".db";
/// Tables Orbit fills again by itself, emptied in the copy.
const REFETCHED: [&str; 5] = ["iptv_programmes", "iptv_programmes_new", "iptv_vod_index", "tmdb_answers", "tmdb_imdb_ids"];

/// Where `conn`'s snapshots go: `snapshots/` beside its file. `None` for an in-memory database.
pub(crate) fn dir_of(conn: &Connection) -> Option<PathBuf> {
    let path = conn.path().filter(|p| !p.is_empty())?;
    Some(Path::new(path).parent()?.join(DIR))
}

/// Copies `conn`'s database into its snapshots folder as `orbit-{label}-{ms}.db`
/// and drops the oldest past `KEEP`. `Ok(None)` for an in-memory database (nothing to keep).
/// Must not run inside a transaction (`VACUUM` can't).
pub(crate) fn take(conn: &Connection, label: &str, now_ms: i64) -> Result<Option<PathBuf>, String> {
    let Some(dir) = dir_of(conn) else { return Ok(None) };
    take_into(conn, &dir, label, now_ms).map(Some)
}

fn take_into(conn: &Connection, dir: &Path, label: &str, now_ms: i64) -> Result<PathBuf, String> {
    if label.is_empty() || !label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
        return Err("bad snapshot label".into());
    }
    std::fs::create_dir_all(dir).map_err(|e| format!("snapshot folder: {e}"))?;
    let name = unique_name(dir, label, now_ms);
    let done = dir.join(&name);
    let part = dir.join(format!("{name}.part"));
    let _ = std::fs::remove_file(&part);
    let result = copy(conn, &part).and_then(|()| std::fs::rename(&part, &done).map_err(|e| format!("snapshot rename: {e}")));
    if let Err(e) = result {
        let _ = std::fs::remove_file(&part);
        return Err(e);
    }
    prune(dir, KEEP);
    Ok(done)
}

/// A name no other snapshot has, even for two taken in the same millisecond.
fn unique_name(dir: &Path, label: &str, now_ms: i64) -> String {
    let at = now_ms.max(0);
    (0..)
        .map(|n| if n == 0 { format!("{PREFIX}{at:013}-{label}{EXT}") } else { format!("{PREFIX}{at:013}-{label}-{n}{EXT}") })
        .find(|name| !dir.join(name).exists())
        .unwrap_or_default()
}

fn copy(conn: &Connection, to: &Path) -> Result<(), String> {
    let target = to.to_str().ok_or("snapshot path isn't text")?;
    conn.execute("VACUUM INTO ?1", [target]).map_err(|e| format!("snapshot copy: {e}"))?;
    let copy = Connection::open_with_flags(to, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| format!("snapshot open: {e}"))?;
    let mut emptied = false;
    for table in REFETCHED {
        let exists: bool = copy
            .query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)", [table], |r| r.get(0))
            .map_err(|e| format!("snapshot trim: {e}"))?;
        if exists {
            copy.execute(&format!("DELETE FROM {table}"), []).map_err(|e| format!("snapshot trim: {e}"))?;
            emptied = true;
        }
    }
    if emptied {
        copy.execute_batch("VACUUM").map_err(|e| format!("snapshot compact: {e}"))?;
    }
    let check: String = copy.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(|e| format!("snapshot check: {e}"))?;
    if check != "ok" {
        return Err(format!("snapshot check: {check}"));
    }
    Ok(())
}

/// Snapshot files in `dir`, oldest first (their names start with the time).
pub(crate) fn list(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut found: Vec<PathBuf> = entries
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(PREFIX) && n.ends_with(EXT)))
        .collect();
    found.sort();
    found
}

/// Removes all but the newest `keep` snapshots, and any `.part` left by a copy that was cut off.
fn prune(dir: &Path, keep: usize) {
    let all = list(dir);
    for old in all.iter().take(all.len().saturating_sub(keep)) {
        let _ = std::fs::remove_file(old);
    }
    if let Ok(entries) = std::fs::read_dir(dir) {
        for entry in entries.filter_map(Result::ok) {
            let path = entry.path();
            if path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(PREFIX) && n.ends_with(".part")) {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

/// Before migrating a database at schema `from` (0 for a new, empty one) to `to`: a
/// snapshot, unless there's nothing to keep. A failure is logged, not fatal: each
/// migration still runs in its own transaction, and refusing to start would keep
/// the person from their data altogether.
pub(crate) fn before_migration(conn: &Connection, from: usize, to: usize) {
    if from == 0 || from >= to {
        return;
    }
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| i64::try_from(d.as_millis()).unwrap_or(i64::MAX));
    match take(conn, &format!("v{from}-before-v{to}"), now) {
        Ok(Some(path)) => crate::diagnostics::info(&format!("database: saved a copy before updating it (v{from} to v{to}): {}", file_name(&path))),
        Ok(None) => {}
        Err(e) => crate::diagnostics::warn(&format!("database: no copy before updating it (v{from} to v{to}): {e}")),
    }
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("orbit-snapshots-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn file_db(dir: &Path) -> Connection {
        let conn = Connection::open(dir.join("orbit.db")).unwrap();
        conn.pragma_update(None, "journal_mode", "WAL").unwrap();
        conn
    }

    #[test]
    fn in_memory_databases_have_nothing_to_keep() {
        let conn = Connection::open_in_memory().unwrap();
        assert_eq!(dir_of(&conn), None);
        assert_eq!(take(&conn, "x", 1).unwrap(), None);
    }

    #[test]
    fn a_snapshot_holds_what_the_wal_has_not_checkpointed_yet() {
        let dir = temp_dir("wal");
        let conn = file_db(&dir);
        conn.pragma_update(None, "wal_autocheckpoint", 0).unwrap();
        conn.execute_batch("CREATE TABLE watch_progress (video_id TEXT PRIMARY KEY, position REAL); INSERT INTO watch_progress VALUES ('tt1', 61.5);").unwrap();
        let path = take(&conn, "restore", 1_000).unwrap().unwrap();
        assert!(path.starts_with(dir.join(DIR)));
        let copy = Connection::open(&path).unwrap();
        let position: f64 = copy.query_row("SELECT position FROM watch_progress", [], |r| r.get(0)).unwrap();
        assert_eq!(position, 61.5);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn refetched_tables_are_left_out_and_the_rest_kept() {
        let dir = temp_dir("trim");
        let conn = file_db(&dir);
        conn.execute_batch(
            "CREATE TABLE iptv_programmes (title TEXT); CREATE TABLE tmdb_answers (body TEXT); CREATE TABLE library (id TEXT);
             INSERT INTO iptv_programmes VALUES ('news'); INSERT INTO tmdb_answers VALUES ('{}'); INSERT INTO library VALUES ('tt1');",
        )
        .unwrap();
        let copy = Connection::open(take(&conn, "x", 5).unwrap().unwrap()).unwrap();
        let count = |table: &str| -> i64 { copy.query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap() };
        assert_eq!((count("iptv_programmes"), count("tmdb_answers"), count("library")), (0, 0, 1));
        // The live database still has them.
        let live: i64 = conn.query_row("SELECT COUNT(*) FROM iptv_programmes", [], |r| r.get(0)).unwrap();
        assert_eq!(live, 1);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn only_the_newest_are_kept_and_cut_off_copies_are_cleared() {
        let dir = temp_dir("roll");
        let conn = file_db(&dir);
        conn.execute_batch("CREATE TABLE t (x INTEGER); INSERT INTO t VALUES (1);").unwrap();
        let snapshots = dir.join(DIR);
        std::fs::create_dir_all(&snapshots).unwrap();
        std::fs::write(snapshots.join("orbit-0000000000001-old.db.part"), b"half").unwrap();
        std::fs::write(snapshots.join("notes.txt"), b"mine").unwrap();
        for at in 1..=5 {
            take(&conn, "restore", at * 1000).unwrap();
        }
        let names: Vec<String> = list(&snapshots).iter().map(|p| file_name(p)).collect();
        assert_eq!(names, ["orbit-0000000003000-restore.db", "orbit-0000000004000-restore.db", "orbit-0000000005000-restore.db"]);
        assert!(!snapshots.join("orbit-0000000000001-old.db.part").exists());
        assert!(snapshots.join("notes.txt").exists(), "files that aren't snapshots are left alone");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn two_in_the_same_millisecond_both_survive() {
        let dir = temp_dir("same");
        let conn = file_db(&dir);
        conn.execute_batch("CREATE TABLE t (x INTEGER);").unwrap();
        let a = take(&conn, "restore", 7).unwrap().unwrap();
        let b = take(&conn, "restore", 7).unwrap().unwrap();
        assert_ne!(a, b);
        assert!(a.exists() && b.exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_failed_copy_leaves_no_snapshot_behind() {
        let dir = temp_dir("fail");
        let conn = file_db(&dir);
        conn.execute_batch("CREATE TABLE t (x INTEGER);").unwrap();
        // The snapshots "folder" is a file: nothing can be written there.
        std::fs::write(dir.join(DIR), b"in the way").unwrap();
        assert!(take(&conn, "restore", 1).is_err());
        assert!(take(&conn, "../escape", 1).is_err(), "labels can't name another folder");
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn nothing_is_copied_for_a_new_database_or_when_no_migration_runs() {
        let dir = temp_dir("skip");
        let conn = file_db(&dir);
        before_migration(&conn, 0, 30);
        before_migration(&conn, 30, 30);
        assert!(list(&dir.join(DIR)).is_empty());
        before_migration(&conn, 29, 30);
        assert_eq!(list(&dir.join(DIR)).len(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }
}
