//! More playlist edge cases: hostile fields, caps, odd but common provider habits (see the parent module).

use super::*;

fn read(text: &str) -> Playlist {
    parse(text.as_bytes())
}

fn names(p: &Playlist) -> Vec<&str> {
    p.entries.iter().map(|e| e.name.as_str()).collect()
}

#[test]
fn nothing_or_junk_reads_as_an_empty_playlist() {
    for text in ["", "\n\n\n", "#EXTM3U", "not a playlist at all", "<html><body>Login</body></html>", "{\"error\":\"expired\"}"] {
        let p = read(text);
        assert!(p.entries.is_empty() && p.epg.is_empty(), "{text:?}");
    }
    let binary: Vec<u8> = (0..=255u8).cycle().take(64 * 1024).collect();
    assert!(parse(&binary[..]).entries.is_empty());
}

#[test]
fn a_header_is_optional() {
    // Plenty of panels leave `#EXTM3U` out.
    let p = read("#EXTINF:-1,One\nhttp://s.example/1\n#EXTINF:-1,Two\nhttp://s.example/2\n");
    assert_eq!(names(&p), ["One", "Two"]);
}

#[test]
fn only_web_addresses_are_kept_as_streams() {
    let p = read(
        "#EXTM3U\n\
         #EXTINF:-1,Rtmp\nrtmp://s.example/live\n\
         #EXTINF:-1,Udp\nudp://@239.0.0.1:1234\n\
         #EXTINF:-1,File\nfile:///etc/passwd\n\
         #EXTINF:-1,Relative\n/live/1.ts\n\
         #EXTINF:-1,Js\njavascript:alert(1)\n\
         #EXTINF:-1,Space\nhttp://s.example/a b.ts\n\
         #EXTINF:-1,Upper\nHTTP://s.example/1.ts\n\
         #EXTINF:-1,Good\nhttps://s.example/live/1.m3u8\n",
    );
    // `HTTP://` in capitals is refused too: the check is exact, as the player's own is.
    assert_eq!(names(&p), ["Good"]);
}

#[test]
fn an_address_without_its_extinf_or_an_extinf_without_an_address_is_dropped() {
    let p = read("#EXTM3U\nhttp://s.example/orphan\n#EXTINF:-1,No address\n#EXTINF:-1,Has one\nhttp://s.example/1\nhttp://s.example/second-address\n");
    assert_eq!(names(&p), ["Has one"]);
    assert_eq!(p.entries[0].url, "http://s.example/1");
}

#[test]
fn text_is_capped_and_control_characters_dropped() {
    let long = "N".repeat(500);
    let p = read(&format!("#EXTM3U\n#EXTINF:-1 tvg-id=\"{long}\" group-title=\"{long}\",{long}\nhttp://s.example/1\n#EXTINF:-1 group-title=\"Ne\u{7}ws\",Bell\u{1b}[31m Red\nhttp://s.example/2\n"));
    let e = &p.entries[0];
    assert_eq!((e.name.chars().count(), e.group.as_ref().unwrap().chars().count(), e.tvg_id.as_ref().unwrap().chars().count()), (200, 200, 200));
    assert_eq!(p.entries[1].name, "Bell[31m Red");
    assert_eq!(p.entries[1].group.as_deref(), Some("News"));
    // Characters, not bytes: a long name in another script isn't cut mid-character.
    let wide = "é".repeat(300);
    let p = read(&format!("#EXTINF:-1,{wide}\nhttp://s.example/1\n"));
    assert_eq!(p.entries[0].name, "é".repeat(200));
}

#[test]
fn overlong_lines_and_addresses_are_skipped() {
    let huge_line = format!("#EXTINF:-1 tvg-logo=\"https://l.example/{}\",Huge\nhttp://s.example/huge\n", "x".repeat(MAX_LINE));
    let long_url = format!("#EXTINF:-1,Long\nhttp://s.example/{}\n", "y".repeat(MAX_URL));
    let edge_url = format!("http://s.example/{}", "z".repeat(MAX_URL - "http://s.example/".len()));
    let p = read(&format!("#EXTM3U\n{huge_line}{long_url}#EXTINF:-1,Edge\n{edge_url}\n#EXTINF:-1,Fine\nhttp://s.example/fine\n"));
    // The too-long #EXTINF is skipped, so its address has nothing to belong to; the too-long address is refused.
    assert_eq!(names(&p), ["Edge", "Fine"]);
    assert_eq!(p.entries[0].url.len(), MAX_URL);
}

#[test]
fn logos_must_be_web_addresses() {
    let p = read(
        "#EXTM3U\n\
         #EXTINF:-1 tvg-logo=\"data:image/png;base64,AAAA\",A\nhttp://s.example/1\n\
         #EXTINF:-1 tvg-logo=\"file:///C:/x.png\",B\nhttp://s.example/2\n\
         #EXTINF:-1 logo=\"https://l.example/c.png\",C\nhttp://s.example/3\n\
         #EXTINF:-1 tvg-logo=\"\" logo=\"https://l.example/d.png\",D\nhttp://s.example/4\n\
         #EXTINF:-1 tvg-logo=https://l.example/e.png group-title=E,E\nhttp://s.example/5\n",
    );
    let logos: Vec<Option<&str>> = p.entries.iter().map(|e| e.logo.as_deref()).collect();
    // An empty `tvg-logo` is still a `tvg-logo`: the `logo` fallback is only for when it's missing.
    assert_eq!(logos, [None, None, Some("https://l.example/c.png"), None, Some("https://l.example/e.png")]);
}

#[test]
fn attribute_names_are_whole_words_in_any_case() {
    let p = read("#EXTM3U\n#EXTINF:-1 TVG-ID=\"Up.Case\" Group-Title=\"Mixed\",A\nhttp://s.example/1\n#EXTINF:-1 xtvg-id=\"no\" my-group-title=\"no\",B\nhttp://s.example/2\n");
    // The value keeps its own case; only the name is matched without it.
    assert_eq!((p.entries[0].tvg_id.as_deref(), p.entries[0].group.as_deref()), (Some("Up.Case"), Some("Mixed")));
    assert_eq!((p.entries[1].tvg_id.as_deref(), p.entries[1].group.as_deref()), (None, None));
}

#[test]
fn group_title_beats_extgrp_and_extgrp_carries_on() {
    let p = read("#EXTM3U\n#EXTGRP:Sports\n#EXTINF:-1,One\nhttp://s.example/1\n#EXTINF:-1 group-title=\"News\",Two\nhttp://s.example/2\n#EXTINF:-1,Three\nhttp://s.example/3\n#EXTGRP:\n#EXTINF:-1,Four\nhttp://s.example/4\n");
    let groups: Vec<Option<&str>> = p.entries.iter().map(|e| e.group.as_deref()).collect();
    // An empty #EXTGRP clears the running group.
    assert_eq!(groups, [Some("Sports"), Some("News"), Some("Sports"), None]);
    // `group` is read where `group-title` is missing.
    assert_eq!(read("#EXTINF:-1 group=\"Kids\",K\nhttp://s.example/k\n").entries[0].group.as_deref(), Some("Kids"));
}

#[test]
fn nameless_entries_and_every_kind_of_divider_are_left_out() {
    let p = read(
        "#EXTM3U\n\
         #EXTINF:-1,\nhttp://s.example/nameless\n\
         #EXTINF:-1 tvg-name=\"\",\nhttp://s.example/blank\n\
         #EXTINF:-1,###### UK ######\nhttp://s.example/d1\n\
         #EXTINF:-1,=== Movies ===\nhttp://s.example/d2\n\
         #EXTINF:-1,--- 24/7 ---\nhttp://s.example/d3\n\
         #EXTINF:-1,★★★★★\nhttp://s.example/d4\n\
         #EXTINF:-1,#1 Hits\nhttp://s.example/hits\n\
         #EXTINF:-1,24/7 Simpsons\nhttp://s.example/247\n",
    );
    // A single leading # or digits-only symbols are channel names, not dividers.
    assert_eq!(names(&p), ["#1 Hits", "24/7 Simpsons"]);
}

#[test]
fn kodi_header_suffixes_and_vlc_options_set_user_agent_and_referrer() {
    let p = read(
        "#EXTM3U\n\
         #EXTVLCOPT:http-user-agent=Stray\n\
         #EXTINF:-1,A\n#EXTVLCOPT:http-referrer=https://ref.example/a\n#EXTVLCOPT:network-caching=1000\nhttp://s.example/a\n\
         #EXTINF:-1,B\nhttp://s.example/b|user-agent=VLC/3&REFERRER=https://ref.example/b&X-Other=1\n\
         #EXTINF:-1,C\nhttp://s.example/c|Referer=javascript:alert(1)\n\
         #EXTINF:-1,D\nhttp://s.example/d|\n",
    );
    let got: Vec<(&str, Option<&str>, Option<&str>)> = p.entries.iter().map(|e| (e.url.as_str(), e.user_agent.as_deref(), e.referrer.as_deref())).collect();
    assert_eq!(
        got,
        [
            // An option before any #EXTINF has nothing to attach to.
            ("http://s.example/a", None, Some("https://ref.example/a")),
            ("http://s.example/b", Some("VLC/3"), Some("https://ref.example/b")),
            ("http://s.example/c", None, None),
            ("http://s.example/d", None, None),
        ]
    );
}

#[test]
fn only_the_first_header_names_guides_and_only_web_ones_count() {
    let p = read(
        "#EXTM3U url-tvg=\"ftp://g.example/a.xml,https://g.example/1.xml, https://g.example/2.xml ,,file:///g.xml,https://g.example/3.xml,https://g.example/4.xml,https://g.example/5.xml,https://g.example/6.xml\"\n\
         #EXTM3U url-tvg=\"https://later.example/g.xml\"\n\
         #EXTINF:-1,A\nhttp://s.example/1\n",
    );
    assert_eq!(p.epg, ["https://g.example/1.xml", "https://g.example/2.xml", "https://g.example/3.xml", "https://g.example/4.xml", "https://g.example/5.xml"]);
    assert_eq!(p.epg.len(), crate::iptv::MAX_GUIDES);
    // A header that names none lets a later one do it.
    assert_eq!(read("#EXTM3U\n#EXTM3U x-tvg-url=\"https://g.example/x.xml\"\n").epg, ["https://g.example/x.xml"]);
}

#[test]
fn catchup_kinds_aliases_and_limits() {
    let p = read(
        "#EXTM3U catchup-source=\"?utc={utc}\"\n\
         #EXTINF:-1 catchup=\"default\",Header template\nhttp://s.example/1\n\
         #EXTINF:-1 catchup-type=\"FLUSSONIC\" catchup-days=\"7\",Fluss\nhttp://s.example/2/index.m3u8\n\
         #EXTINF:-1 catchup=\"shift\" catchup-days=\"0\",Zero\nhttp://s.example/3\n\
         #EXTINF:-1 catchup=\"shift\" catchup-days=\"-4\",Negative\nhttp://s.example/4\n\
         #EXTINF:-1 catchup=\"shift\" catchup-days=\"lots\",Words\nhttp://s.example/5\n\
         #EXTINF:-1 catchup=\"xc\" catchup-days=\"30\",Xc\nhttp://p.example/live/u/p/9.ts\n\
         #EXTINF:-1 catchup=\"append\" catchup-source=\"has space\",Bad template\nhttp://s.example/7\n",
    );
    let got: Vec<Option<Catchup>> = p.entries.iter().map(|e| e.catchup.clone()).collect();
    assert_eq!(
        got,
        [
            Some(Catchup { kind: "default", source: Some("?utc={utc}".into()), days: DEFAULT_ARCHIVE_DAYS }),
            Some(Catchup { kind: "flussonic", source: Some("?utc={utc}".into()), days: 7 }),
            None,
            None,
            // Unreadable days fall back to Kodi's default.
            Some(Catchup { kind: "shift", source: Some("?utc={utc}".into()), days: DEFAULT_ARCHIVE_DAYS }),
            Some(Catchup { kind: "xc", source: Some("?utc={utc}".into()), days: 30 }),
            // The line's own template has a space: refused, and the header's isn't used in its place.
            None,
        ]
    );
}

#[test]
fn stops_at_the_channel_cap() {
    let mut text = String::from("#EXTM3U\n");
    for i in 0..=MAX_CHANNELS {
        text.push_str(&format!("#EXTINF:-1,C{i}\nhttp://s.example/{i}\n"));
    }
    let p = read(&text);
    assert_eq!(p.entries.len(), MAX_CHANNELS);
    assert_eq!(p.entries.last().unwrap().name, format!("C{}", MAX_CHANNELS - 1));
}

#[test]
fn a_utf8_playlist_records_nothing_to_carry_over() {
    let p = read("#EXTM3U\n#EXTGRP:Télé\n#EXTINF:-1,Chaîne 1\nhttp://s.example/1\n#EXTINF:-1 group-title=\"日本\",テレビ\nhttp://s.example/2\n");
    assert!(p.entries.iter().all(|e| e.read_before.is_none()));
    assert_eq!(p.entries[1].group.as_deref(), Some("日本"));
}

#[test]
fn never_panics_on_cut_off_attributes() {
    // Unterminated quotes, a key at the very end, `=` with nothing after it.
    for info in ["tvg-id=\"open,Name", "tvg-id=", "tvg-id=\"", "group-title=\"a\" tvg-logo=,X", "catchup=\"shift", "\"\"\",,,", "tvg-name=\"é"] {
        let _ = read(&format!("#EXTM3U\n#EXTINF:-1 {info}\nhttp://s.example/1\n"));
        let _ = read(&format!("#EXTM3U {info}\n"));
    }
}
