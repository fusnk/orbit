//! More guide edge cases: times, the window, caps, entities, hostile input (see the parent module).

use super::*;

fn all(xml: &str) -> (Vec<Channel>, Vec<Programme>) {
    let (mut channels, mut programmes) = (Vec::new(), Vec::new());
    parse(xml.as_bytes(), i64::MIN, i64::MAX, |c| channels.push(c), |p| programmes.push(p)).unwrap();
    (channels, programmes)
}

fn titles(xml: &str) -> Vec<String> {
    all(xml).1.into_iter().map(|p| p.title).collect()
}

fn programme(start: &str, stop: &str, inner: &str) -> String {
    format!(r#"<programme start="{start}" stop="{stop}" channel="a">{inner}</programme>"#)
}

#[test]
fn times_cover_dates_hours_and_seconds_edges() {
    let day = 86_400;
    let base = parse_time("20240228000000").unwrap();
    assert_eq!(parse_time("20240229000000"), Some(base + day), "a leap day");
    assert_eq!(parse_time("20240301000000"), Some(base + 2 * day));
    assert_eq!(parse_time("20230301000000").unwrap() - parse_time("20230228000000").unwrap(), day, "no Feb 29 in 2023");
    assert_eq!(parse_time("20261231235959"), Some(parse_time("20270101000000").unwrap() - 1));
    assert_eq!(parse_time("19691231235959"), Some(-1), "before 1970");
    assert_eq!(parse_time("20000101000060"), Some(parse_time("20000101000100").unwrap()), "a leap second");
    assert_eq!(parse_time("  20261003180000 +0000  "), parse_time("20261003180000"));
    assert_eq!(parse_time("20261003180000 -0000"), parse_time("20261003180000"));
    assert_eq!(parse_time("20261003180000 +1400"), Some(parse_time("20261003040000").unwrap()), "the furthest offset there is");
    for bad in ["", "2026", "2026100318", "20261003180", "2026100318000", "202610031800000", "20261003240000", "20261003186000", "20261003180061", "20260003180000", "20261000180000", "20261032180000", "2026100318000a", "+0000", "20261003180000 +1500", "20261003180000 +0000 +0000", "20261003180000 0200", "20261003180000 ++0200"] {
        assert_eq!(parse_time(bad), None, "{bad:?}");
    }
}

#[test]
fn the_window_is_half_open_at_both_ends() {
    let xml = format!(
        "<tv>{}{}{}</tv>",
        programme("20261003170000", "20261003180000", "<title>Ends as it opens</title>"),
        programme("20261003175959", "20261003180001", "<title>Straddles the start</title>"),
        programme("20261003200000", "20261003210000", "<title>Starts as it closes</title>"),
    );
    let (from, until) = (parse_time("20261003180000").unwrap(), parse_time("20261003200000").unwrap());
    let mut kept = Vec::new();
    parse(xml.as_bytes(), from, until, |_| {}, |p| kept.push(p.title)).unwrap();
    assert_eq!(kept, ["Straddles the start"]);
}

#[test]
fn programmes_without_a_channel_start_or_valid_times_are_dropped() {
    let xml = r#"<tv>
<programme start="20261003180000" stop="20261003190000"><title>No channel</title></programme>
<programme stop="20261003190000" channel="a"><title>No start</title></programme>
<programme start="yesterday" stop="20261003190000" channel="a"><title>Unreadable start</title></programme>
<programme start="20261003180000" stop="20261003180000" channel="a"><title>Zero length</title></programme>
<programme start="20261003180000" stop="soon" channel="a"><title>Unreadable stop</title></programme>
<programme start="20261003190000" stop="20261003200000" channel="a"><title>Fine</title></programme>
</tv>"#;
    // An unreadable stop is read as no stop: it runs until the next start on its channel.
    let got: Vec<(String, i64)> = all(xml).1.into_iter().map(|p| (p.title, p.stop - p.start)).collect();
    assert_eq!(got, [("Unreadable stop".into(), 3600), ("Fine".into(), 3600)]);
}

#[test]
fn channels_keep_up_to_eight_clean_names() {
    let names: String = (1..=10).map(|i| format!("<display-name>  Name\n\t {i} </display-name>")).collect();
    let xml = format!(r#"<tv><channel id="  spaced   id "><display-name>   </display-name>{names}<display-name>{}</display-name></channel></tv>"#, "x".repeat(300));
    let (channels, _) = all(&xml);
    assert_eq!(channels.len(), 1);
    // Whitespace collapsed, blank names skipped, the id tidied the same way.
    assert_eq!(channels[0].id, "spaced id");
    assert_eq!(channels[0].names, (1..=8).map(|i| format!("Name {i}")).collect::<Vec<_>>());
    let long_id = format!(r#"<tv><channel id="{}"/><channel id="{}"><display-name>X</display-name></channel></tv>"#, "s".repeat(10), "i".repeat(500));
    assert_eq!(all(&long_id).0.last().unwrap().id.chars().count(), MAX_ID);
}

#[test]
fn the_first_title_and_description_win_and_text_is_capped() {
    let xml = format!(
        "<tv>{}{}</tv>",
        programme("20261003180000", "20261003190000", r#"<title lang="fr">Le Journal</title><title lang="en">The News</title><desc lang="fr">Premier</desc><desc lang="en">Second</desc>"#),
        programme("20261003190000", "20261003200000", &format!("<title>{}</title><desc>{}</desc>", "t".repeat(500), "d ".repeat(2000))),
    );
    let (_, p) = all(&xml);
    assert_eq!((p[0].title.as_str(), p[0].description.as_deref()), ("Le Journal", Some("Premier")));
    assert_eq!(p[1].title.chars().count(), MAX_TITLE);
    assert_eq!(p[1].description.as_ref().unwrap().chars().count(), MAX_DESC);
    // A blank title is no title (the next one is used), and a blank description is none.
    let xml = format!("<tv>{}</tv>", programme("20261003180000", "20261003190000", "<title> </title><title>Real</title><desc>  </desc>"));
    let (_, p) = all(&xml);
    assert_eq!((p[0].title.as_str(), p[0].description.as_deref()), ("Real", None));
}

#[test]
fn character_and_named_entities_are_resolved_and_unknown_ones_dropped() {
    let xml = format!(
        "<tv>{}</tv>",
        programme("20261003180000", "20261003190000", "<title>Caf&#233; &#x2014; &quot;Live&quot; &apos;n&apos; &lt;Loud&gt; &nbsp;Show</title>"),
    );
    assert_eq!(titles(&xml), ["Café — \"Live\" 'n' <Loud> Show"]);
}

#[test]
fn a_doctype_cant_expand_entities() {
    // A "billion laughs" guide: Orbit never expands declared entities, so it costs nothing and shows nothing.
    let xml = r#"<?xml version="1.0"?>
<!DOCTYPE tv [
  <!ENTITY a "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa">
  <!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">
  <!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">
  <!ENTITY file SYSTEM "file:///etc/passwd">
]>
<tv><programme start="20261003180000" stop="20261003190000" channel="a"><title>X&c;&file;Y</title></programme></tv>"#;
    assert_eq!(titles(xml), ["XY"]);
}

#[test]
fn an_open_programme_is_closed_by_the_next_start_on_its_own_channel_only() {
    let xml = r#"<tv>
<programme start="20261003180000" channel="a"><title>A1</title></programme>
<programme start="20261003183000" channel="b"><title>B1</title></programme>
<programme start="20261003184500" channel="b"><title>B2</title></programme>
<programme start="20261003190000" channel="a"><title>A2</title></programme>
<programme start="20261003190000" channel="a"><title>A2 again</title></programme>
</tv>"#;
    let mut got: Vec<(String, i64)> = all(xml).1.into_iter().map(|p| (p.title, p.stop - p.start)).collect();
    got.sort();
    assert_eq!(
        got,
        [
            ("A1".into(), 3600),
            // Two starts at the same moment: the first can't end before it begins, so it gets the default length.
            ("A2".into(), OPEN_ENDED),
            ("A2 again".into(), OPEN_ENDED),
            ("B1".into(), 900),
            ("B2".into(), OPEN_ENDED),
        ]
    );
}

#[test]
fn an_open_programme_starting_after_the_window_is_never_kept() {
    let xml = r#"<tv><programme start="20261004000000" channel="a"><title>Tomorrow</title></programme></tv>"#;
    let until = parse_time("20261003230000").unwrap();
    let mut kept = 0;
    parse(xml.as_bytes(), 0, until, |_| {}, |_| kept += 1).unwrap();
    assert_eq!(kept, 0);
}

#[test]
fn the_count_returned_is_what_was_handed_over() {
    let xml = format!(
        "<tv>{}{}{}</tv>",
        programme("20261003180000", "20261003190000", "<title>One</title>"),
        programme("20261003190000", "20261003200000", "<desc>untitled</desc>"),
        r#"<programme start="20261003200000" channel="a"><title>Open</title></programme>"#,
    );
    let mut handed = 0;
    let kept = parse(xml.as_bytes(), i64::MIN, i64::MAX, |_| {}, |_| handed += 1).unwrap();
    assert_eq!((kept, handed), (2, 2));
}

#[test]
fn a_guide_broken_partway_reports_an_error() {
    // Programmes before the break are already handed over (the guide streams); the caller drops the guide whole (see guide_merge).
    let xml = format!("<tv>{}<programme start=\"20261003190000\" stop=\"20261003200000\" channel=\"a\"><title>Cut</title></tv>", programme("20261003180000", "20261003190000", "<title>One</title>"));
    let mut seen = Vec::new();
    let result = parse(xml.as_bytes(), i64::MIN, i64::MAX, |_| {}, |p| seen.push(p.title));
    let error = result.unwrap_err();
    assert!(error.starts_with("The guide isn't valid XMLTV"), "{error}");
    assert_eq!(seen, ["One"]);
}

#[test]
fn never_panics_on_odd_input() {
    for xml in [
        "",
        "<tv/>",
        "<tv>",
        "<?xml version=\"1.0\"?>",
        "<tv><programme/></tv>",
        "<tv><channel/></tv>",
        "<tv><programme start=\"\" stop=\"\" channel=\"\"><title/></programme></tv>",
        "<tv><title>Outside</title><display-name>Nobody</display-name></tv>",
        "<tv><programme start=\"20261003180000\" stop=\"20261003190000\" channel=\"a\"><title><![CDATA[]]></title></programme></tv>",
        "<tv><programme start=\"99999999999999\" stop=\"99999999999999\" channel=\"a\"><title>x</title></programme></tv>",
        "\u{0}\u{1}\u{2}",
    ] {
        let _ = parse(xml.as_bytes(), i64::MIN, i64::MAX, |_| {}, |_| {});
        let _ = parse(xml.as_bytes(), 0, 0, |_| {}, |_| {});
    }
}
