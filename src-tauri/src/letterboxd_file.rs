//! Settings → Export → To Letterboxd: the page builds the CSV for
//! Letterboxd's importer (src/catalog/letterboxd-export.ts), split into
//! parts of at most 1 MB, the most Letterboxd takes at once; this checks each
//! is one and writes it where the person chose. Nothing is fetched or sent.

use std::path::{Path, PathBuf};

use tauri::AppHandle;

use crate::backup::dated_name;
use crate::library::now_ms;

const HEADER: &str = "imdbID,Title,Year,Rating,WatchedDate\n";
/// Letterboxd's import limit per file.
const MAX_BYTES: usize = 1_000_000;
/// Fifty files of films is far more history than anyone has.
const MAX_PARTS: usize = 50;

/// Whether `text` has the export's shape: the header, then lines with no
/// other control characters, ending in a newline.
fn is_export(text: &str) -> bool {
    text.len() <= MAX_BYTES && text.starts_with(HEADER) && text.ends_with('\n') && text.lines().all(|line| !line.chars().any(char::is_control))
}

/// Where each part goes: the chosen file for the first, then `{stem}-2.csv`,
/// `{stem}-3.csv`… beside it.
fn part_paths(first: &Path, count: usize) -> Vec<PathBuf> {
    let stem = first.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "letterboxd".into());
    (0..count).map(|i| if i == 0 { first.to_path_buf() } else { first.with_file_name(format!("{stem}-{}.csv", i + 1)) }).collect()
}

/// Asks where to save the export (Downloads suggested), writes every part,
/// and returns the first one's path, or `None` if the person cancelled.
#[tauri::command]
/// `utc_offset`: the page's `getTimezoneOffset()`, so the file is named after the person's day.
pub async fn letterboxd_export_save(app: AppHandle, parts: Vec<String>, utc_offset: Option<i64>) -> Result<Option<String>, String> {
    if parts.is_empty() || parts.len() > MAX_PARTS || !parts.iter().all(|p| is_export(p)) {
        return Err("invalid export".into());
    }
    let Some(path) = crate::dialog::save_csv(&app, &dated_name("orbit-letterboxd", now_ms(), utc_offset)).await else { return Ok(None) };
    for (target, text) in part_paths(&path, parts.len()).iter().zip(&parts) {
        std::fs::write(target, text).map_err(|_| "err.file.save")?;
    }
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_an_export() {
        assert!(is_export("imdbID,Title,Year,Rating,WatchedDate\ntt0111161,The Shawshank Redemption,1994,4.5,2026-10-20\n"));
        assert!(is_export("imdbID,Title,Year,Rating,WatchedDate\ntt1,\"Crouching Tiger, Hidden Dragon\",2000,,\n"));
        for bad in [
            "",
            "imdbID,Title\ntt1,A\n",
            "{\"json\":true}",
            "imdbID,Title,Year,Rating,WatchedDate\ntt1,A\u{0}B,,,\n",
            "imdbID,Title,Year,Rating,WatchedDate\ntt1,A,,,",
        ] {
            assert!(!is_export(bad), "{bad:?}");
        }
        let huge = format!("{HEADER}{}", "tt1,A,,,\n".repeat(MAX_BYTES / 9));
        assert!(!is_export(&huge));
    }

    #[test]
    fn later_parts_sit_beside_the_first() {
        let paths = part_paths(Path::new("/home/me/Downloads/films.csv"), 3);
        assert_eq!(paths, ["/home/me/Downloads/films.csv", "/home/me/Downloads/films-2.csv", "/home/me/Downloads/films-3.csv"].map(PathBuf::from));
    }
}
