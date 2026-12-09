//! More checks of what Rust holds an addon's manifest and sealed URL to (see the parent module).

use super::*;
use aes_gcm::aead::KeyInit;
use serde_json::json;

fn cipher_of(byte: u8) -> aes_gcm::Aes256Gcm {
    aes_gcm::Aes256Gcm::new_from_slice(&[byte; 32]).unwrap()
}

/// Built-in Cinemeta, `main`'s own `mine`, `kid`'s shared and private addons (as the parent's fixture).
fn conn() -> Connection {
    let mut conn = Connection::open_in_memory().unwrap();
    crate::db::migrate(&mut conn).unwrap();
    conn.execute("INSERT INTO profiles (id, name, color, position, created_at) VALUES ('kid', 'Kid', '#46c28e', 1, 1)", []).unwrap();
    for (key, builtin, owner, shared, at) in [("cinemeta", true, None, false, 1), ("mine", false, Some("main"), false, 2), ("kids-shared", false, Some("kid"), true, 3), ("kids-private", false, Some("kid"), false, 4)] {
        conn.execute(
            "INSERT INTO addons (key, installed_at, display_host, manifest, transport_url, builtin, owner, shared) VALUES (?1, ?2, 'h', '{}', x'00', ?3, ?4, ?5)",
            params![key, at, builtin, owner, shared],
        )
        .unwrap();
    }
    conn
}

fn manifest_of(conn: &Connection, key: &str) -> Value {
    serde_json::from_str(&conn.query_row("SELECT manifest FROM addons WHERE key = ?1", [key], |r| r.get::<_, String>(0)).unwrap()).unwrap()
}

fn set_manifest(conn: &Connection, key: &str, manifest: &Value) {
    conn.execute("UPDATE addons SET manifest = ?1 WHERE key = ?2", params![manifest.to_string(), key]).unwrap();
}

fn rows(conn: &Connection) -> i64 {
    conn.query_row("SELECT COUNT(*) FROM addons", [], |r| r.get(0)).unwrap()
}

#[test]
fn errors_reach_the_page_as_kind_codes_with_camel_case_fields() {
    // The page reads `kind` and these field names (see src/addons/errors.ts); renaming one silently breaks its wording.
    let json = |e: AddonError| serde_json::to_value(e).unwrap();
    assert_eq!(json(AddonError::InvalidUrl { reason: "query" }), json!({ "kind": "invalid-url", "reason": "query" }));
    assert_eq!(json(AddonError::Blocked { reason: "local" }), json!({ "kind": "blocked", "reason": "local" }));
    assert_eq!(json(AddonError::TooLarge { limit_bytes: MANIFEST_LIMIT }), json!({ "kind": "too-large", "limitBytes": 262_144 }));
    assert_eq!(json(AddonError::RateLimited { retry_after_secs: Some(30) }), json!({ "kind": "rate-limited", "retryAfterSecs": 30 }));
    assert_eq!(json(AddonError::Http { status: 404 }), json!({ "kind": "http", "status": 404 }));
    assert_eq!(json(AddonError::InvalidResponse { issues: vec!["x".into()] }), json!({ "kind": "invalid-response", "issues": ["x"] }));
    assert_eq!(json(AddonError::Linked { owner: "Kid".into() }), json!({ "kind": "linked", "owner": "Kid" }));
    for (error, kind) in [(AddonError::Timeout, "timeout"), (AddonError::NotFound, "not-found"), (AddonError::ReinstallNeeded, "reinstall-needed"), (AddonError::BuiltIn, "built-in"), (AddonError::NotOwner, "not-owner")] {
        assert_eq!(json(error), json!({ "kind": kind }));
    }
}

#[test]
fn vault_failures_become_reinstall_or_storage() {
    // A row that won't open asks for a reinstall; a keychain that can't be reached isn't the addon's fault.
    assert!(matches!(AddonError::from(VaultError::Undecryptable), AddonError::ReinstallNeeded));
    assert!(matches!(AddonError::from(VaultError::Unavailable), AddonError::Storage { .. }));
}

#[test]
fn every_tracked_field_counts_as_a_change_and_nothing_else_does() {
    let base = json!({
        "id": "org.a", "version": "1.0.0", "name": "A", "logo": "https://a.example/l.png", "types": ["movie"],
        "resources": ["stream"], "catalogs": [{ "type": "movie", "id": "top" }], "idPrefixes": ["tt"], "behaviorHints": { "configurable": true },
        "description": "old words", "background": "https://a.example/b.png", "contactEmail": "a@a.example"
    });
    for field in TRACKED_FIELDS {
        let mut changed = base.clone();
        changed[field] = json!("something else");
        assert!(manifest_changed(&base, &changed), "{field} changed");
        let mut removed = base.clone();
        removed.as_object_mut().unwrap().remove(field);
        assert!(manifest_changed(&base, &removed), "{field} removed");
        assert!(manifest_changed(&removed, &base), "{field} added");
    }
    for field in ["description", "background", "contactEmail", "somethingNew"] {
        let mut changed = base.clone();
        changed[field] = json!("reworded");
        assert!(!manifest_changed(&base, &changed), "{field} alone isn't an update");
    }
    // A change deep inside a catalog counts; the same fields written in another order don't.
    let mut deeper = base.clone();
    deeper["catalogs"][0]["extra"] = json!([{ "name": "genre" }]);
    assert!(manifest_changed(&base, &deeper));
    let reordered: Value = serde_json::from_str(r#"{"name":"A","id":"org.a","version":"1.0.0","logo":"https://a.example/l.png","types":["movie"],"resources":["stream"],"catalogs":[{"id":"top","type":"movie"}],"idPrefixes":["tt"],"behaviorHints":{"configurable":true}}"#).unwrap();
    assert!(!manifest_changed(&base, &reordered));
    // Array order is meaningful (catalog order is the order rows show in).
    let mut swapped = base.clone();
    swapped["types"] = json!(["series", "movie"]);
    let mut types = base.clone();
    types["types"] = json!(["movie", "series"]);
    assert!(manifest_changed(&types, &swapped));
}

#[test]
fn a_refresh_is_held_to_the_install_size_limit() {
    let conn = conn();
    let stored = json!({ "id": "org.mine", "version": "1.0.0" });
    set_manifest(&conn, "mine", &stored);
    // Padding the name to land exactly on the limit, then one byte past it.
    let sized = |len: usize| {
        let mut m = json!({ "id": "org.mine", "version": "2.0.0", "name": "" });
        let fixed = m.to_string().len();
        m["name"] = json!("n".repeat(len - fixed));
        assert_eq!(m.to_string().len(), len);
        m
    };
    assert!(matches!(apply_update(&conn, "main", "mine", &[0], &sized(MANIFEST_LIMIT + 1)), Err(AddonError::TooLarge { limit_bytes: MANIFEST_LIMIT })));
    assert_eq!(manifest_of(&conn, "mine"), stored, "a refused refresh stores nothing");
    assert!(matches!(apply_update(&conn, "main", "mine", &[0], &sized(MANIFEST_LIMIT)), Ok(true)));
    assert_eq!(manifest_of(&conn, "mine")["version"], "2.0.0");
}

#[test]
fn a_refresh_must_be_an_object_with_the_same_id() {
    let conn = conn();
    let stored = json!({ "id": "org.mine", "version": "1.0.0" });
    set_manifest(&conn, "mine", &stored);
    let refused = |m: Value| matches!(apply_update(&conn, "main", "mine", &[0], &m), Err(AddonError::InvalidResponse { .. }));
    for not_an_object in [json!(null), json!([]), json!("org.mine"), json!(42), json!([{ "id": "org.mine" }])] {
        assert!(refused(not_an_object.clone()), "{not_an_object}");
    }
    assert!(refused(json!({ "id": "org.other", "version": "2.0.0" })), "another addon");
    assert!(refused(json!({ "version": "2.0.0" })), "an id that went missing");
    assert!(refused(json!({ "id": "ORG.MINE", "version": "2.0.0" })), "ids are compared exactly");
    assert!(refused(json!({ "id": ["org.mine"], "version": "2.0.0" })), "an id of another type");
    assert_eq!(manifest_of(&conn, "mine"), stored);
    // The same id with nothing tracked changed is "unchanged", and stores nothing.
    assert!(matches!(apply_update(&conn, "main", "mine", &[0], &json!({ "id": "org.mine", "version": "1.0.0", "description": "new" })), Ok(false)));
    assert_eq!(manifest_of(&conn, "mine"), stored);
}

#[test]
fn a_refresh_only_reaches_an_addon_the_profile_can_see() {
    let conn = conn();
    let newer = json!({ "version": "9.9.9" });
    let not_found = |profile: &str, key: &str| matches!(apply_update(&conn, profile, key, &[0], &newer), Err(AddonError::NotFound));
    assert!(not_found("main", "kids-private"), "another profile's private addon");
    assert!(not_found("main", "no-such-addon"));
    assert!(not_found("nobody", "mine"), "a profile that doesn't exist sees only built-ins");
    // An addon the profile removed from its list isn't refreshed for it either.
    ensure_pref(&conn, "main", "kids-shared").unwrap();
    conn.execute("UPDATE addon_prefs SET hidden = 1 WHERE profile_id = 'main' AND addon_key = 'kids-shared'", []).unwrap();
    assert!(not_found("main", "kids-shared"));
    assert_eq!(manifest_of(&conn, "kids-shared"), json!({}));
    // Built-ins and shared addons are everyone's.
    assert!(matches!(apply_update(&conn, "kid", "cinemeta", &[0], &newer), Ok(true)));
}

#[test]
fn installing_the_same_url_again_finds_the_row_it_already_has() {
    let conn = conn();
    let cipher = cipher_of(1);
    let manifest = r#"{"id":"org.a","version":"1.0.0"}"#;
    let first = store(&conn, &cipher, "main", &Url::parse("https://a.example/cfg/manifest.json").unwrap(), manifest, "a.example", None, Existing::Refresh).unwrap();
    let before = rows(&conn);
    // The URL parser's canonical form decides "the same": host case and a dropped fragment don't make a second copy.
    let again = net::parse_transport_url("HTTPS://A.EXAMPLE/cfg/manifest.json#top").unwrap();
    assert_eq!(store(&conn, &cipher, "main", &again, manifest, "a.example", None, Existing::Refresh).unwrap(), first);
    assert_eq!(rows(&conn), before);
    // A different path is a different addon (its settings live in the path).
    let other = store(&conn, &cipher, "main", &Url::parse("https://a.example/other/manifest.json").unwrap(), manifest, "a.example", None, Existing::Refresh).unwrap();
    assert_ne!(other, first);
    // Keys are 16 random bytes in hex, so `aad`'s parts can't run together.
    assert!(first.len() == 32 && first.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()), "{first}");
}

#[test]
fn another_profiles_private_copy_is_not_reused() {
    let conn = conn();
    let cipher = cipher_of(2);
    let url = Url::parse("https://private.example/token-1/manifest.json").unwrap();
    let kids = store(&conn, &cipher, "kid", &url, "{}", "private.example", None, Existing::Refresh).unwrap();
    let mains = store(&conn, &cipher, "main", &url, "{}", "private.example", None, Existing::Refresh).unwrap();
    assert_ne!(kids, mains, "main gets its own row, not kid's private one");
    let owner = |key: &str| conn.query_row("SELECT owner FROM addons WHERE key = ?1", [key], |r| r.get::<_, Option<String>>(0)).unwrap();
    assert_eq!((owner(&kids).as_deref(), owner(&mains).as_deref()), (Some("kid"), Some("main")));
    // Once kid shares it, installing the same URL finds the shared row instead.
    let shared = store(&conn, &cipher, "kid", &Url::parse("https://shared.example/manifest.json").unwrap(), "{}", "shared.example", None, Existing::Refresh).unwrap();
    conn.execute("UPDATE addons SET shared = 1 WHERE key = ?1", [&shared]).unwrap();
    assert_eq!(store(&conn, &cipher, "main", &Url::parse("https://shared.example/manifest.json").unwrap(), "{}", "shared.example", None, Existing::Refresh).unwrap(), shared);
}

#[test]
fn a_built_in_url_is_everyones_and_never_replaces_a_row() {
    let conn = conn();
    let cipher = cipher_of(3);
    set_manifest(&conn, "mine", &json!({ "id": "org.opensubtitles" }));
    let url = Url::parse(BUILTIN_URLS[1]).unwrap();
    // Even asked to replace `mine`, a built-in URL gets a row of its own, owned by nobody.
    let key = store(&conn, &cipher, "main", &url, r#"{"id":"org.opensubtitles"}"#, "opensubtitles-v3.strem.io", Some("mine".into()), Existing::Refresh).unwrap();
    assert_ne!(key, "mine");
    let (owner, builtin): (Option<String>, bool) = conn.query_row("SELECT owner, builtin FROM addons WHERE key = ?1", [&key], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
    assert_eq!((owner, builtin), (None, true));
    let sealed: Vec<u8> = conn.query_row("SELECT transport_url FROM addons WHERE key = ?1", [&key], |r| r.get(0)).unwrap();
    assert_eq!(open_url(&cipher, &key, None, &sealed).unwrap(), url);
    // `mine` still holds its own (unreadable fixture) URL.
    let mine: Vec<u8> = conn.query_row("SELECT transport_url FROM addons WHERE key = 'mine'", [], |r| r.get(0)).unwrap();
    assert_eq!(mine, vec![0]);
}

#[test]
fn installing_again_puts_a_removed_addon_back_and_keep_leaves_its_manifest() {
    let conn = conn();
    let cipher = cipher_of(4);
    let url = Url::parse("https://a.example/manifest.json").unwrap();
    let key = store(&conn, &cipher, "main", &url, r#"{"id":"org.a","version":"2.0.0"}"#, "a.example", None, Existing::Refresh).unwrap();
    conn.execute("UPDATE addon_prefs SET hidden = 1 WHERE profile_id = 'main' AND addon_key = ?1", [&key]).unwrap();
    assert!(matches!(find_visible(&conn, "main", &key), Err(AddonError::NotFound)));
    assert_eq!(store(&conn, &cipher, "main", &url, r#"{"id":"org.a","version":"1.0.0"}"#, "a.example", None, Existing::Keep).unwrap(), key);
    assert!(find_visible(&conn, "main", &key).is_ok(), "shown again");
    assert_eq!(manifest_of(&conn, &key)["version"], "2.0.0", "an import's older copy doesn't overwrite it");
}

#[test]
fn a_reconfigure_from_another_port_is_another_addon() {
    let conn = conn();
    let cipher = cipher_of(5);
    set_manifest(&conn, "mine", &json!({ "id": "org.mine" }));
    conn.execute("UPDATE addons SET display_host = '127.0.0.1:7000' WHERE key = 'mine'", []).unwrap();
    let url = Url::parse("http://127.0.0.1:7001/new/manifest.json").unwrap();
    assert!(matches!(replace_url(&conn, &cipher, "main", "mine", &url, r#"{"id":"org.mine"}"#, &display_host(&url)), Err(AddonError::NotFound)));
    // An installed manifest with no id can't be matched to anything.
    set_manifest(&conn, "mine", &json!({}));
    let url = Url::parse("http://127.0.0.1:7000/new/manifest.json").unwrap();
    assert!(matches!(replace_url(&conn, &cipher, "main", "mine", &url, "{}", &display_host(&url)), Err(AddonError::NotFound)));
    set_manifest(&conn, "mine", &json!({ "id": "org.mine" }));
    replace_url(&conn, &cipher, "main", "mine", &url, r#"{"id":"org.mine","version":"2"}"#, &display_host(&url)).unwrap();
}

#[test]
fn a_sealed_url_that_opens_to_junk_asks_for_a_reinstall() {
    let cipher = cipher_of(6);
    let aad = aad("ab", Some("main"));
    let not_text = vault::seal(&cipher, &aad, &[0xff, 0xfe, 0x00]).unwrap();
    let not_a_url = vault::seal(&cipher, &aad, b"just words").unwrap();
    for sealed in [not_text, not_a_url, vec![], vec![0; 11], vec![0; 64]] {
        assert!(matches!(open_url(&cipher, "ab", Some("main"), &sealed), Err(AddonError::ReinstallNeeded)));
    }
}

#[test]
fn bound_and_legacy_associated_data_never_overlap() {
    // Built-ins (no owner) and owned rows, and the legacy form, are all distinct byte strings.
    assert_eq!(aad("0a", None), b"addon-url:v2:0a:");
    assert_eq!(aad("0a", Some("main")), b"addon-url:v2:0a:main");
    assert_ne!(aad("0a", None), legacy_aad("0a"));
    assert_ne!(aad("0a", Some("main")), aad("0a", Some("kid")));
    assert_ne!(aad("0a", Some("b")), aad("0ab", None));
    // A value sealed for a built-in doesn't open as anyone's own, nor the other way round.
    let cipher = cipher_of(7);
    let sealed = vault::seal(&cipher, &aad("0a", None), b"https://a.example/manifest.json").unwrap();
    assert!(open_url(&cipher, "0a", Some("main"), &sealed).is_err());
    assert!(open_url(&cipher, "0a", None, &sealed).is_ok());
}

#[test]
fn the_shown_host_keeps_ports_and_brackets_and_nothing_else() {
    let host = |s: &str| display_host(&Url::parse(s).unwrap());
    assert_eq!(host("https://a.example/secret-token/manifest.json"), "a.example");
    assert_eq!(host("https://a.example:443/manifest.json"), "a.example", "the scheme's default port isn't shown");
    assert_eq!(host("https://a.example:8443/manifest.json"), "a.example:8443");
    assert_eq!(host("http://127.0.0.1:11470/manifest.json"), "127.0.0.1:11470");
    assert_eq!(host("https://[2001:db8::1]:9000/manifest.json"), "[2001:db8::1]:9000");
}

#[test]
fn transport_urls_are_canonical_and_refused_for_a_reason() {
    let ok = |s: &str| net::parse_transport_url(s).map(|u| u.to_string()).unwrap();
    assert_eq!(ok("https://A.Example/Cfg/manifest.json"), "https://a.example/Cfg/manifest.json", "host lower-cased, path kept");
    assert_eq!(ok("STREMIO://a.example/manifest.json"), "https://a.example/manifest.json");
    assert_eq!(ok("https://a.example:443/manifest.json"), "https://a.example/manifest.json");
    assert_eq!(ok("https://a.example/a%20b/manifest.json"), "https://a.example/a%20b/manifest.json");
    let reason = |s: &str| match net::parse_transport_url(s) {
        Err(AddonError::InvalidUrl { reason }) => reason,
        Err(AddonError::Blocked { reason }) => reason,
        other => panic!("{s}: {other:?}"),
    };
    assert_eq!(reason(""), "not-url");
    assert_eq!(reason("a.example/manifest.json"), "not-url");
    assert_eq!(reason("https://user@a.example/manifest.json"), "credentials");
    assert_eq!(reason("https://:pass@a.example/manifest.json"), "credentials");
    assert_eq!(reason("https://a.example/manifest.json?"), "query", "even an empty query");
    assert_eq!(reason("https://a.example/manifest.json/"), "manifest-path");
    assert_eq!(reason("https://a.example/manifest.JSON"), "manifest-path");
    assert_eq!(reason("https://a.example/my-manifest.json"), "manifest-path");
    assert_eq!(reason("ftp://a.example/manifest.json"), "scheme");
    assert_eq!(reason("http://192.168.1.2/manifest.json"), "scheme", "plain http only for 127.0.0.1");
    assert_eq!(reason("http://[::1]:7000/manifest.json"), "scheme");
    assert_eq!(reason("javascript:alert(1)//manifest.json"), "scheme");
    assert_eq!(reason("stremio:/a.example/manifest.json"), "scheme", "not the install-link form");
}
