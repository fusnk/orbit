//! Content advisory at the start of playback (Settings → Player): how much
//! nudity, violence, profanity, alcohol/drugs and frightening scenes a title
//! has, from the votes on IMDb's parents guide.
//!
//! IMDb's public GraphQL endpoint answers with one rated severity per
//! category. Only the IMDb id is sent, as a GraphQL variable. A title read is
//! kept for a week; one IMDb has no votes for, for a day. A failed request is
//! not kept, so the next playback asks again.

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::skip::check_imdb_id;

const API: &str = "https://caching.graphql.imdb.com/";
/// IMDb's endpoint refuses requests that don't name a client.
const CLIENT_NAME: &str = "orbit";
const QUERY: &str = "query ($id: ID!) { title(id: $id) { parentsGuide { categories { category { id } severity { id } } } } }";
/// The answer is under a kilobyte.
const LIMIT: usize = 64 * 1024;
/// Short: the overlay only shows if the answer is in by the first seconds of playback.
const TIMEOUT: Duration = Duration::from_secs(8);
const KEEP: Duration = Duration::from_secs(7 * 24 * 60 * 60);
const KEEP_EMPTY: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_CACHED: usize = 500;

/// One category IMDb's voters rated above None.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Advisory {
    /// "nudity", "violence", "profanity", "alcohol" or "frightening".
    category: &'static str,
    /// "mild", "moderate" or "severe".
    severity: &'static str,
}

type Cache = HashMap<String, (Instant, Vec<Advisory>)>;
static CACHE: LazyLock<Mutex<Cache>> = LazyLock::new(Default::default);

fn client() -> Result<Client, String> {
    static CLIENT: LazyLock<Option<Client>> =
        LazyLock::new(|| Client::builder().https_only(true).timeout(TIMEOUT).redirect(reqwest::redirect::Policy::none()).build().ok());
    CLIENT.clone().ok_or_else(|| "network".into())
}

#[derive(Deserialize)]
struct Reply {
    data: Option<Data>,
}
#[derive(Deserialize)]
struct Data {
    title: Option<TitleData>,
}
#[derive(Deserialize)]
struct TitleData {
    #[serde(rename = "parentsGuide")]
    parents_guide: Option<Guide>,
}
#[derive(Deserialize)]
struct Guide {
    categories: Option<Vec<Category>>,
}
#[derive(Deserialize)]
struct Category {
    category: Option<Id>,
    severity: Option<Id>,
}
#[derive(Deserialize)]
struct Id {
    id: String,
}

fn category(id: &str) -> Option<&'static str> {
    Some(match id {
        "NUDITY" => "nudity",
        "VIOLENCE" => "violence",
        "PROFANITY" => "profanity",
        "ALCOHOL" => "alcohol",
        "FRIGHTENING" => "frightening",
        _ => return None,
    })
}

fn severity(id: &str) -> Option<&'static str> {
    Some(match id {
        "mildVotes" => "mild",
        "moderateVotes" => "moderate",
        "severeVotes" => "severe",
        // "noneVotes", and anything IMDb adds later.
        _ => return None,
    })
}

/// The rated categories in IMDb's answer, each once, in IMDb's order (the page sorts them).
fn parse(body: &[u8]) -> Result<Vec<Advisory>, String> {
    let reply: Reply = serde_json::from_slice(body).map_err(|_| "invalid-data")?;
    let categories = reply.data.ok_or("invalid-data")?.title.and_then(|t| t.parents_guide).and_then(|g| g.categories).unwrap_or_default();
    let mut found: Vec<Advisory> = Vec::new();
    for item in categories {
        let (Some(c), Some(s)) = (item.category, item.severity) else { continue };
        let (Some(category), Some(severity)) = (category(&c.id), severity(&s.id)) else { continue };
        if !found.iter().any(|a| a.category == category) {
            found.push(Advisory { category, severity });
        }
    }
    Ok(found)
}

fn cached(id: &str) -> Option<Vec<Advisory>> {
    let cache = CACHE.lock().ok()?;
    let (at, found) = cache.get(id)?;
    let keep = if found.is_empty() { KEEP_EMPTY } else { KEEP };
    (at.elapsed() < keep).then(|| found.clone())
}

fn remember(id: &str, found: &[Advisory]) {
    let Ok(mut cache) = CACHE.lock() else { return };
    if cache.len() >= MAX_CACHED {
        cache.retain(|_, (at, found)| at.elapsed() < if found.is_empty() { KEEP_EMPTY } else { KEEP });
        if cache.len() >= MAX_CACHED {
            cache.clear();
        }
    }
    cache.insert(id.to_owned(), (Instant::now(), found.to_vec()));
}

async fn fetch(id: &str) -> Result<Vec<Advisory>, String> {
    let mut response = client()?
        .post(API)
        .header("x-imdb-client-name", CLIENT_NAME)
        .json(&json!({ "query": QUERY, "variables": { "id": id } }))
        .send()
        .await
        .map_err(|_| "network")?;
    if !response.status().is_success() {
        return Err("network".into());
    }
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
    parse(&body)
}

/// The content advisory for an IMDb title (a show's own id for its episodes):
/// rated categories only, empty when IMDb has none.
#[tauri::command]
pub async fn content_advisory(imdb_id: String) -> Result<Vec<Advisory>, String> {
    check_imdb_id(&imdb_id)?;
    if let Some(found) = cached(&imdb_id) {
        return Ok(found);
    }
    let found = fetch(&imdb_id).await?;
    remember(&imdb_id, &found);
    Ok(found)
}

#[cfg(any(test, fuzzing))]
pub(crate) fn fuzz_input(data: &[u8]) {
    let _ = parse(data);
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn a(category: &'static str, severity: &'static str) -> Advisory {
        Advisory { category, severity }
    }

    #[test]
    fn reads_a_saved_imdb_answer() {
        // IMDb's answer for Pulp Fiction (tt0110912), as saved on 2026-11-04.
        let found = parse(include_bytes!("advisory/pulp-fiction.json")).unwrap();
        assert_eq!(found, [a("nudity", "moderate"), a("violence", "severe"), a("profanity", "severe"), a("alcohol", "severe"), a("frightening", "moderate")]);
    }

    #[test]
    fn leaves_out_none_unknown_and_repeats() {
        let body = br#"{"data":{"title":{"parentsGuide":{"categories":[
            {"category":{"id":"NUDITY"},"severity":{"id":"noneVotes"}},
            {"category":{"id":"VIOLENCE"},"severity":{"id":"mildVotes"}},
            {"category":{"id":"VIOLENCE"},"severity":{"id":"severeVotes"}},
            {"category":{"id":"SPOILERS"},"severity":{"id":"severeVotes"}},
            {"category":{"id":"PROFANITY"},"severity":{"id":"extremeVotes"}},
            {"category":{"id":"ALCOHOL"},"severity":null},
            {"category":null,"severity":{"id":"severeVotes"}},
            {"category":{"id":"FRIGHTENING"},"severity":{"id":"moderateVotes"}}
        ]}}}}"#;
        assert_eq!(parse(body).unwrap(), [a("violence", "mild"), a("frightening", "moderate")]);
    }

    #[test]
    fn no_guide_is_nothing_to_show() {
        assert_eq!(parse(br#"{"data":{"title":{"parentsGuide":{"categories":null}}}}"#).unwrap(), []);
        assert_eq!(parse(br#"{"data":{"title":null}}"#).unwrap(), []);
        assert_eq!(parse(br#"{"data":{"title":{"parentsGuide":null}}}"#).unwrap(), []);
    }

    #[test]
    fn errors_and_junk_fail() {
        assert!(parse(br#"{"errors":[{"message":"bad id"}],"data":null}"#).is_err());
        assert!(parse(b"<html>403 Forbidden</html>").is_err());
        assert!(parse(b"").is_err());
    }

    #[test]
    fn only_imdb_title_ids_are_asked_for() {
        // Refused before any request is made.
        let runtime = tokio::runtime::Builder::new_current_thread().build().unwrap();
        for id in ["nm0000158", "tmdb:603", "tt", "tt12a", "tt0133093&x=1", "tt12345678901"] {
            assert!(runtime.block_on(content_advisory(id.into())).is_err(), "{id}");
        }
    }

    #[test]
    fn cache_keeps_an_answer() {
        remember("tt0000042", &[a("violence", "mild")]);
        assert_eq!(cached("tt0000042"), Some(vec![a("violence", "mild")]));
        remember("tt0000043", &[]);
        assert_eq!(cached("tt0000043"), Some(vec![]));
        assert_eq!(cached("tt0000044"), None);
    }
}
