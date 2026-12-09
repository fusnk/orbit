//! Award winners for Discover's "Browse by award" (Best Picture at the
//! Oscars, the Palme d'Or…), from Wikidata's public SPARQL endpoint.
//!
//! Wikidata only gives IMDb ids and years; TMDB fills in names and artwork
//! (see `tmdb::titles_by_imdb_id`), a page at a time. The query is fixed and
//! picks only from the award items below, so nothing the page sends reaches
//! Wikidata. Winners change once a year, and Wikidata can take many seconds
//! to answer, so pages never wait on it: they read the list kept from its last
//! answer (before the first, the one shipped with the app), and a list over a
//! week old is asked for again behind them.

use std::collections::{HashMap, HashSet};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use reqwest::Url;
use serde::{Deserialize, Serialize};

use crate::addons::{AddonError, net};
use crate::library::{fresh, now_ms};
use crate::skip::check_imdb_id;
use crate::tmdb::{self, ServicePage};

const SPARQL: &str = "https://query.wikidata.org/sparql";
/// Wikidata asks every client to say what it is in its User-Agent.
const AGENT: &str = concat!("Orbit/", env!("CARGO_PKG_VERSION"), " (desktop media client; award winners for its Discover page)");
const LIMIT: usize = 2 * 1024 * 1024;
const TIMEOUT: Duration = Duration::from_secs(30);
const CACHE_FOR: Duration = Duration::from_secs(24 * 60 * 60);
/// A kept (or shipped) list older than this is asked for again, behind the page that shows it.
const FRESH_MS: i64 = 7 * 24 * 60 * 60 * 1000;
/// Wikidata's answers as `scripts/award-seed.mjs` read them when this version was made: what
/// pages show until Wikidata first answers (which took 0.1 s to 15 s when measured, once 108 s).
const SEED: &str = include_str!("awards-seed.json");
const PAGE_SIZE: usize = 20;
/// Far more than any award has given (Best Picture: under a hundred).
const MAX_WINNERS: usize = 400;
const MAX_PAGE: u32 = MAX_WINNERS.div_ceil(PAGE_SIZE) as u32;

/// Awards by the key the page uses, with their Wikidata items (checked
/// against Wikidata's labels). The Golden Globes have two best-film awards.
/// SAG and Critics' Choice are left out: Wikidata records almost none of
/// their winners.
const AWARDS: &[(&str, &[&str])] = &[
    // Academy Award for Best Picture.
    ("oscars", &["Q102427"]),
    // Golden Globe for Best Motion Picture – Drama, and – Musical or Comedy.
    ("golden-globes", &["Q1011509", "Q670282"]),
    // BAFTA Award for Best Film.
    ("bafta", &["Q139184"]),
    // Primetime Emmy for Outstanding Drama Series.
    ("emmys", &["Q989438"]),
    // Palme d'Or, Golden Lion, Golden Bear.
    ("cannes", &["Q179808"]),
    ("venice", &["Q209459"]),
    ("berlinale", &["Q154590"]),
];

/// One title that won an award: the year it (first) won and how many times.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Winner {
    imdb_id: String,
    /// The year it first won (else its release year); 0 when Wikidata has neither.
    year: u16,
    /// Distinct years it won in (a show can win Outstanding Drama Series four times); at least 1.
    wins: u16,
}

/// Winners by award key, newest first, with when they were read.
type Winners = HashMap<&'static str, (Instant, Vec<Winner>)>;
static CACHE: LazyLock<Mutex<Winners>> = LazyLock::new(Default::default);

/// Films (and shows) that received one of `items`, with the year they won
/// (the award statement's "point in time", else the earliest release date)
/// and in how many distinct years it won (distinct years rather than
/// statements, so a statement Wikidata holds twice isn't a second win).
/// People who received the award are left out: only IMDb title ids pass.
fn query(items: &[&str]) -> String {
    let values = items.iter().map(|q| format!("wd:{q}")).collect::<Vec<_>>().join(" ");
    format!(
        "SELECT ?imdb (MIN(?when) AS ?won) (MIN(?pub) AS ?released) (COUNT(DISTINCT ?when) AS ?wins) WHERE {{ \
         VALUES ?award {{ {values} }} \
         ?work p:P166 ?statement . ?statement ps:P166 ?award . \
         OPTIONAL {{ ?statement pq:P585 ?when }} \
         ?work wdt:P345 ?imdb . FILTER(STRSTARTS(?imdb, \"tt\")) \
         OPTIONAL {{ ?work wdt:P577 ?pub }} \
         }} GROUP BY ?imdb"
    )
}

#[derive(Deserialize)]
struct Answer {
    results: Bindings,
}

#[derive(Deserialize)]
struct Bindings {
    #[serde(default)]
    bindings: Vec<Row>,
}

#[derive(Deserialize)]
struct Row {
    imdb: Value,
    won: Option<Value>,
    released: Option<Value>,
    wins: Option<Value>,
}

#[derive(Deserialize)]
struct Value {
    value: String,
}

/// "1995-03-27T00:00:00Z" as 1995.
fn year(value: Option<&Value>) -> Option<u16> {
    let text = value?.value.get(..4)?;
    text.bytes().all(|b| b.is_ascii_digit()).then(|| text.parse().ok()).flatten()
}

/// "4" as 4; undated wins (0) and anything unreadable count as one, and no title has won a hundred times.
fn wins(value: Option<&Value>) -> u16 {
    value.and_then(|v| v.value.parse::<u16>().ok()).unwrap_or(0).clamp(1, 99)
}

/// Winners, newest first (undated ones last), each once (its most wins kept).
fn parse_winners(json: &str) -> Result<Vec<Winner>, String> {
    let answer: Answer = serde_json::from_str(json).map_err(|_| "err.wikidata.invalid")?;
    let mut rows: Vec<Winner> = answer
        .results
        .bindings
        .into_iter()
        .filter(|row| check_imdb_id(&row.imdb.value).is_ok())
        .map(|row| Winner { year: year(row.won.as_ref()).or_else(|| year(row.released.as_ref())).unwrap_or(0), wins: wins(row.wins.as_ref()), imdb_id: row.imdb.value })
        .collect();
    rows.sort_by(|a, b| b.year.cmp(&a.year).then_with(|| b.wins.cmp(&a.wins)).then_with(|| a.imdb_id.cmp(&b.imdb_id)));
    let mut seen = HashSet::new();
    Ok(rows.into_iter().filter(|row| seen.insert(row.imdb_id.clone())).take(MAX_WINNERS).collect())
}

/// The shipped answers (`SEED`): each award's query (to check it's still the one `query` makes) and answer.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Seed {
    fetched_at: i64,
    awards: HashMap<String, SeedAward>,
}

#[derive(Deserialize)]
struct SeedAward {
    #[cfg_attr(not(test), allow(dead_code))]
    query: String,
    answer: serde_json::Value,
}

static SEEDED: LazyLock<Option<Seed>> = LazyLock::new(|| serde_json::from_str(SEED).ok());

/// The shipped list of an award's winners, and when it was read from Wikidata.
fn seeded(key: &str) -> Option<(Vec<Winner>, i64)> {
    let seed = SEEDED.as_ref()?;
    let winners = parse_winners(&seed.awards.get(key)?.answer.to_string()).ok()?;
    (!winners.is_empty()).then_some((winners, seed.fetched_at))
}

/// Where the last list Wikidata gave is kept between runs (with TMDB's kept answers).
fn kept_key(key: &str) -> String {
    format!("wikidata|award|{key}")
}

fn remember(key: &'static str, winners: &[Winner]) {
    if let Ok(mut cache) = CACHE.lock() {
        cache.insert(key, (Instant::now(), winners.to_vec()));
    }
}

/// Asks Wikidata, and keeps the answer (in memory and on disk) when it lists anyone.
async fn fetch_winners(key: &'static str, items: &'static [&'static str]) -> Result<Vec<Winner>, String> {
    let mut url = Url::parse(SPARQL).map_err(|e| e.to_string())?;
    url.query_pairs_mut().append_pair("query", &query(items)).append_pair("format", "json");
    let body = match net::fetch_text_as(url, AGENT, LIMIT, TIMEOUT).await {
        Ok(body) => body,
        Err(AddonError::Timeout) => return Err("err.wikidata.timeout".into()),
        Err(_) => return Err("err.wikidata.unreachable".into()),
    };
    let winners = parse_winners(&body)?;
    // An empty answer is more likely Wikidata having a bad day than an award with no winners: the old list stays.
    if winners.is_empty() {
        return Err("err.wikidata.invalid".into());
    }
    remember(key, &winners);
    let body = serde_json::to_value(&winners).map_err(|e| e.to_string())?;
    tmdb::with_db(move |conn| tmdb::keep_answer(conn, &kept_key(key), &body, now_ms())).await;
    Ok(winners)
}

/// An award's winners: this session's list, else the one kept on disk, else the shipped one;
/// one over a week old is asked for again in the background (once a session, while it's shown).
/// Only an award with none of these waits for Wikidata.
async fn winners(key: &'static str, items: &'static [&'static str]) -> Result<Vec<Winner>, String> {
    if let Some((_, ids)) = CACHE.lock().ok().and_then(|cache| cache.get(key).filter(|(at, _)| at.elapsed() < CACHE_FOR).cloned()) {
        return Ok(ids);
    }
    let kept = tmdb::with_db(move |conn| tmdb::kept_answer(conn, &kept_key(key)))
        .await
        .flatten()
        .and_then(|(body, at)| Some((serde_json::from_value::<Vec<Winner>>(body).ok().filter(|w| !w.is_empty())?, at)));
    let Some((winners, at)) = kept.or_else(|| seeded(key)) else {
        return fetch_winners(key, items).await;
    };
    remember(key, &winners);
    if !fresh(at, now_ms(), FRESH_MS) {
        tauri::async_runtime::spawn(async move {
            if let Err(e) = fetch_winners(key, items).await {
                crate::diagnostics::warn(&format!("awards: could not refresh {key}: {e}"));
            }
        });
    }
    Ok(winners)
}

/// One page (20) of an award's winners, newest first, with TMDB's artwork.
/// `None` without a TMDB token.
#[tauri::command]
pub async fn explore_award(award: String, page: u32) -> Result<Option<ServicePage>, String> {
    let (key, items) = AWARDS.iter().find(|(k, _)| *k == award).ok_or("unknown award")?;
    if !(1..=MAX_PAGE).contains(&page) {
        return Err("page out of range".into());
    }
    // Without TMDB there'd be nothing to show, so Wikidata isn't asked either.
    if tmdb::token()?.is_none() {
        return Ok(None);
    }
    let ids: Vec<String> = winners(key, items).await?.into_iter().map(|w| w.imdb_id).collect();
    let start = (page as usize - 1) * PAGE_SIZE;
    let slice: Vec<String> = ids.iter().skip(start).take(PAGE_SIZE).cloned().collect();
    let done = start + PAGE_SIZE >= ids.len();
    let Some(titles) = tmdb::titles_by_imdb_id(slice).await? else { return Ok(None) };
    Ok(Some(ServicePage { titles, done }))
}

/// Every winner of an award with its year and number of wins (Home's award
/// rows label their cards with them: "Emmy ×4"). `None` without a
/// TMDB token, as for `explore_award` (whose cached list this reads).
#[tauri::command]
pub async fn award_wins(award: String) -> Result<Option<Vec<Winner>>, String> {
    let (key, items) = AWARDS.iter().find(|(k, _)| *k == award).ok_or("unknown award")?;
    if tmdb::token()?.is_none() {
        return Ok(None);
    }
    Ok(Some(winners(key, items).await?))
}

#[cfg(any(test, fuzzing))]
pub(crate) fn fuzz_input(data: &[u8]) {
    let _ = parse_winners(&String::from_utf8_lossy(data));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_only_for_known_award_items() {
        let q = query(&["Q1011509", "Q670282"]);
        assert!(q.contains("VALUES ?award { wd:Q1011509 wd:Q670282 }"));
        assert!(q.contains("pq:P585") && q.contains("wdt:P345") && q.contains("wdt:P577"));
        for (key, items) in AWARDS {
            assert!(key.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'));
            assert!(items.iter().all(|q| q.starts_with('Q') && q[1..].bytes().all(|b| b.is_ascii_digit())));
        }
    }

    #[test]
    fn reads_winners_newest_first() {
        let json = r#"{"head":{"vars":["imdb","won","released"]},"results":{"bindings":[
            {"imdb":{"type":"literal","value":"tt0111161"},"released":{"datatype":"http://www.w3.org/2001/XMLSchema#dateTime","type":"literal","value":"1994-09-10T00:00:00Z"}},
            {"imdb":{"type":"literal","value":"tt0109830"},"won":{"datatype":"http://www.w3.org/2001/XMLSchema#dateTime","type":"literal","value":"1995-01-01T00:00:00Z"},"released":{"type":"literal","value":"1994-06-23T00:00:00Z"}},
            {"imdb":{"type":"literal","value":"tt30144839"},"won":{"type":"literal","value":"2026-01-01T00:00:00Z"}},
            {"imdb":{"type":"literal","value":"nm0000158"},"won":{"type":"literal","value":"2000-01-01T00:00:00Z"}},
            {"imdb":{"type":"literal","value":"tt0109830"},"won":{"type":"literal","value":"1995-01-01T00:00:00Z"}},
            {"imdb":{"type":"literal","value":"tt0000001"}},
            {"imdb":{"type":"literal","value":"tt12&x=1"}}
        ]}}"#;
        // People and junk are dropped; the award's year wins over the release date; undated last.
        let ids: Vec<String> = parse_winners(json).unwrap().into_iter().map(|w| w.imdb_id).collect();
        assert_eq!(ids, ["tt30144839", "tt0109830", "tt0111161", "tt0000001"]);
        assert!(parse_winners("<html>").is_err());
    }

    #[test]
    fn counts_wins_by_year() {
        let json = r#"{"results":{"bindings":[
            {"imdb":{"value":"tt0944947"},"won":{"value":"2015-09-20T00:00:00Z"},"wins":{"value":"4"}},
            {"imdb":{"value":"tt0903747"},"won":{"value":"2013-09-22T00:00:00Z"},"wins":{"value":"2"}},
            {"imdb":{"value":"tt0098904"},"released":{"value":"1989-07-05T00:00:00Z"},"wins":{"value":"0"}},
            {"imdb":{"value":"tt0108778"},"wins":{"value":"lots"}}
        ]}}"#;
        let winners = parse_winners(json).unwrap();
        assert_eq!(winners[0], Winner { imdb_id: "tt0944947".into(), year: 2015, wins: 4 });
        assert_eq!(winners[1].wins, 2);
        // Undated (only a release year) and unreadable counts are still one win.
        assert_eq!((winners[2].year, winners[2].wins), (1989, 1));
        assert_eq!((winners[3].year, winners[3].wins), (0, 1));
        assert!(query(&["Q989438"]).contains("COUNT(DISTINCT ?when) AS ?wins"));
    }

    #[test]
    fn ships_every_awards_winners() {
        let seed = SEEDED.as_ref().expect("awards-seed.json reads");
        assert_eq!(seed.awards.len(), AWARDS.len());
        for (key, items) in AWARDS {
            // Run scripts/award-seed.mjs again when `query` changes.
            assert_eq!(seed.awards[*key].query, query(items), "{key}'s shipped answer is for another query");
            let (winners, at) = seeded(key).unwrap();
            assert!(winners.len() >= 10, "{key}: {} winners", winners.len());
            assert!(winners.windows(2).all(|w| w[0].year >= w[1].year));
            assert_eq!(at, seed.fetched_at);
        }
        assert!(seeded("grammys").is_none());
    }

    #[test]
    fn pages_cover_every_winner() {
        assert_eq!(MAX_PAGE, 20);
        assert_eq!(year(Some(&Value { value: "19x5-01-01".into() })), None);
    }
}
