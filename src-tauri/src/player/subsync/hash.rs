//! The OpenSubtitles hash of the video playing: what subtitle addons (the
//! OpenSubtitles one above all) match subtitles made for this exact file by.
//! Stremio works it out itself for every stream; most debrid addons don't
//! send it, so without this the addons only know the show and episode, and
//! offer subtitles timed for any release of it.
//!
//! The hash is the file's size plus every 8-byte word (little-endian) of its
//! first and last 64 KiB, wrapping. Two small range reads.

use super::source::{Source, SourceError, Web};

const CHUNK: usize = 64 * 1024;

/// The hash from the size and the file's first and last 64 KiB; None for a file too small to have one.
pub fn opensubtitles_hash(size: u64, head: &[u8], tail: &[u8]) -> Option<String> {
    if size < CHUNK as u64 || head.len() != CHUNK || tail.len() != CHUNK {
        return None;
    }
    let sum = |bytes: &[u8]| bytes.as_chunks::<8>().0.iter().fold(0u64, |acc, w| acc.wrapping_add(u64::from_le_bytes(*w)));
    Some(format!("{:016x}", size.wrapping_add(sum(head)).wrapping_add(sum(tail))))
}

/// A web stream's hash (and size): the first read tells the size.
pub async fn web_hash(url: &str) -> Result<(String, u64), SourceError> {
    let mut web = Web::new(url)?;
    let head = web.read(0, CHUNK).await?;
    let size = web.total().ok_or(SourceError::NoRanges)?;
    let tail = web.read(size.saturating_sub(CHUNK as u64), CHUNK).await?;
    opensubtitles_hash(size, &head, &tail).map(|h| (h, size)).ok_or(SourceError::Failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_empty_file_s_hash_is_its_size() {
        let zeros = vec![0u8; CHUNK];
        assert_eq!(opensubtitles_hash(4_295_000_000, &zeros, &zeros), Some(format!("{:016x}", 4_295_000_000u64)));
    }

    #[test]
    fn sums_words_little_endian_and_wraps() {
        let mut head = vec![0u8; CHUNK];
        head[0] = 1; // word 0 = 1
        head[8..16].copy_from_slice(&u64::MAX.to_le_bytes()); // + MAX wraps to 0
        let mut tail = vec![0u8; CHUNK];
        tail[CHUNK - 8] = 0x10; // last word = 16
        assert_eq!(opensubtitles_hash(CHUNK as u64, &head, &tail).as_deref(), Some(format!("{:016x}", CHUNK as u64 + 16).as_str()));
    }

    #[test]
    fn too_small_files_have_none() {
        assert_eq!(opensubtitles_hash(100, &[0; 100], &[0; 100]), None);
    }

    #[test]
    fn a_stream_hashes_from_two_range_reads() {
        use std::io::{BufRead, BufReader, Write};
        let mut file = vec![0u8; CHUNK * 3];
        file[0] = 2;
        *file.last_mut().unwrap() = 1; // the last word's top byte
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let served = file.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let mut reader = BufReader::new(&stream);
                let (mut line, mut range) = (String::new(), String::new());
                while reader.read_line(&mut line).is_ok_and(|n| n > 2) {
                    if let Some(r) = line.to_ascii_lowercase().strip_prefix("range: bytes=") {
                        range = r.trim().to_string();
                    }
                    line.clear();
                }
                let (from, to) = range.split_once('-').map(|(a, b)| (a.parse::<usize>().unwrap(), b.parse::<usize>().unwrap())).unwrap();
                let to = to.min(served.len() - 1);
                let part = &served[from..=to];
                let head = format!("HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {from}-{to}/{}\r\nConnection: close\r\n\r\n", part.len(), served.len());
                let _ = (&stream).write_all(&[head.as_bytes(), part].concat());
            }
        });
        let (hash, size) = tauri::async_runtime::block_on(web_hash(&format!("http://127.0.0.1:{port}/v.mkv"))).unwrap();
        assert_eq!(size, file.len() as u64);
        assert_eq!(hash, format!("{:016x}", (CHUNK * 3) as u64 + 2 + (1u64 << 56)));
    }
}
