//! Plain-text helpers for the message list: message formatting, local time, day labels, message blocks.
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate};

/// The API's ISO time in this computer's time zone.
pub fn local(created_at: &str) -> Option<DateTime<Local>> {
    DateTime::parse_from_rfc3339(created_at).ok().map(|t| t.with_timezone(&Local))
}

/// The time of day in the format this computer's region uses: "3:05 PM" or "15:05".
pub fn hm() -> &'static str {
    static F: std::sync::OnceLock<&str> = std::sync::OnceLock::new();
    F.get_or_init(|| if uses_24_hour() { "%H:%M" } else { "%-I:%M %p" })
}

/// Windows: the short time format has an `H` when the clock is 24-hour. Elsewhere we keep the 12-hour clock.
#[cfg(windows)]
fn uses_24_hour() -> bool {
    extern "system" { fn GetLocaleInfoEx(name: *const u16, kind: u32, out: *mut u16, len: i32) -> i32; }
    const LOCALE_SSHORTTIME: u32 = 0x79;
    let mut out = [0u16; 80];
    // a null name is the signed-in person's own region settings
    let n = unsafe { GetLocaleInfoEx(std::ptr::null(), LOCALE_SSHORTTIME, out.as_mut_ptr(), out.len() as i32) };
    out[..n.max(0) as usize].contains(&(b'H' as u16))
}
#[cfg(not(windows))]
fn uses_24_hour() -> bool { false }

/// "Monday, December 14": the web app's date divider, always the full date.
pub fn day_label(day: NaiveDate, _today: NaiveDate) -> String { day.format("%A, %B %-d").to_string() }

/// "just now", "5 min ago", "3 h ago", or the date: the web app's "Last reply …".
pub fn ago(minutes: i64, date: &str) -> String {
    match minutes { m if m < 1 => "just now".into(), m if m < 60 => format!("{m} min ago"), m if m < 1440 => format!("{} h ago", (m as f64 / 60.0).round() as i64), _ => date.into() }
}

/// "Last seen 5 min ago", for someone who is offline; the web app's words.
pub fn last_seen(at: DateTime<Local>, now: DateTime<Local>) -> String {
    let min = (now - at).num_minutes();
    if min < 1 { return "Last seen just now".into() }
    if min < 60 { return format!("Last seen {min} min ago") }
    let day = if at.date_naive() == now.date_naive() { "today".into() } else { at.format("%b %-d").to_string() };
    format!("Last seen {day} at {}", at.format(hm()))
}

/// Does this message continue the previous person's block (same person, same day, within 5 minutes)?
pub fn continues(prev: &(i64, DateTime<Local>), user: i64, at: DateTime<Local>) -> bool {
    prev.0 == user && prev.1.date_naive() == at.date_naive() && (at - prev.1).num_minutes().abs() < 5
}

/// One emoji of the picker, from the same emojibase data the web app uses.
pub struct Emoji { pub group: u8, pub ch: &'static str, pub name: &'static str, pub tags: &'static str }

pub const EMOJI_GROUPS: [(u8, &str); 9] = [(0, "😀"), (1, "👋"), (3, "🐻"), (4, "🍔"), (5, "🚗"), (6, "⚽"), (7, "💡"), (8, "❤"), (9, "🏁")];

pub fn emoji() -> &'static [Emoji] {
    static ALL: std::sync::OnceLock<Vec<Emoji>> = std::sync::OnceLock::new();
    ALL.get_or_init(|| include_str!("emoji.tsv").lines().filter_map(|l| {
        let mut f = l.splitn(4, '\t');
        Some(Emoji { group: f.next()?.parse().ok()?, ch: f.next()?, name: f.next()?, tags: f.next().unwrap_or("") })
    }).collect())
}

/// "Ana is typing…", "Ana and Ben are typing…", or "Several people are typing…".
pub fn typing_line(names: &[String]) -> String {
    match names {
        [] => String::new(),
        [a] => format!("{a} is typing…"),
        [a, b] => format!("{a} and {b} are typing…"),
        _ => "Several people are typing…".into(),
    }
}

/// Percent-encodes text for a URL path (an emoji becomes its UTF-8 bytes as %XX).
pub fn pct(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// When "remind me" and "schedule" can fire: a few minutes or hours from now, tomorrow at 9, and next Monday at 9.
pub fn presets(now: DateTime<Local>) -> Vec<(String, DateTime<Local>)> {
    let nine = |d: NaiveDate| d.and_hms_opt(9, 0, 0).and_then(|t| t.and_local_timezone(Local).earliest());
    let mut out = vec![
        ("In 20 minutes".to_string(), now + Duration::minutes(20)),
        ("In 1 hour".to_string(), now + Duration::hours(1)),
        ("In 3 hours".to_string(), now + Duration::hours(3)),
    ];
    let today = now.date_naive();
    if let Some(t) = nine(today + Duration::days(1)) { out.push(("Tomorrow at 9:00".into(), t)) }
    let to_monday = 8 - today.weekday().number_from_monday() as i64; // Monday gives 7, Sunday gives 1
    if to_monday > 1 { if let Some(t) = nine(today + Duration::days(to_monday)) { out.push(("Next Monday at 9:00".into(), t)) } }
    out
}

/// "Clear after" for a status: when a status chosen by that name ends, as the API's UTC text; None for "Don't clear".
pub fn clear_at(choice: &str, now: DateTime<Local>) -> Option<String> {
    let night = |d: NaiveDate| d.and_hms_opt(23, 59, 59).and_then(|t| t.and_local_timezone(Local).earliest());
    let t = match choice {
        "30 minutes" => now + Duration::minutes(30),
        "1 hour" => now + Duration::hours(1),
        "4 hours" => now + Duration::hours(4),
        "Today" => night(now.date_naive())?,
        "This week" => night(now.date_naive() + Duration::days((7 - now.weekday().num_days_from_sunday() as i64) % 7))?, // to Sunday night
        _ => return None,
    };
    Some(t.with_timezone(&chrono::Utc).to_rfc3339_opts(chrono::SecondsFormat::Secs, true))
}

/// How long notifications can be paused for.
pub fn pause_presets(now: DateTime<Local>) -> Vec<(String, DateTime<Local>)> {
    let mut out = vec![
        ("For 30 minutes".to_string(), now + Duration::minutes(30)),
        ("For 1 hour".to_string(), now + Duration::hours(1)),
        ("For 2 hours".to_string(), now + Duration::hours(2)),
    ];
    if let Some(t) = (now.date_naive() + Duration::days(1)).and_hms_opt(9, 0, 0).and_then(|t| t.and_local_timezone(Local).earliest()) { out.push(("Until tomorrow at 9:00".into(), t)) }
    out
}

/// "840 B", "12 KB", "3.4 MB".
pub fn size_label(bytes: i64) -> String {
    match bytes {
        b if b < 1024 => format!("{b} B"),
        b if b < 1024 * 1024 => format!("{} KB", (b + 512) / 1024),
        b => format!("{:.1} MB", b as f64 / (1024.0 * 1024.0)),
    }
}

/// The capital letter and one of six colour slots for a name's avatar tile; the same name always gives the same pair.
pub fn avatar(name: &str) -> (char, usize) {
    let initial = name.chars().find(|c| c.is_alphanumeric()).map_or('?', |c| c.to_uppercase().next().unwrap_or(c));
    (initial, name.chars().map(|c| c as usize).sum::<usize>() % 6)
}

/// The conversation `delta` places after `current` in `ids` (stopping at the ends); the first one when none is open.
pub fn step(ids: &[i64], current: Option<i64>, delta: isize) -> Option<i64> {
    let at = current.and_then(|c| ids.iter().position(|&i| i == c));
    let next = at.map_or(0, |a| (a as isize + delta).clamp(0, ids.len() as isize - 1) as usize);
    ids.get(next).copied()
}

#[cfg(test)]
mod tests {
    #[test]
    fn the_clock_is_one_of_two_formats() {
        assert!(["%H:%M", "%-I:%M %p"].contains(&hm()));
    }

    #[test]
    fn a_status_clears_after_the_chosen_time_and_never_for_dont_clear() {
        use chrono::TimeZone;
        let wed = chrono::Local.with_ymd_and_hms(2026, 12, 16, 10, 0, 0).unwrap();
        assert_eq!(clear_at("Don't clear", wed), None);
        let at = |c: &str| chrono::DateTime::parse_from_rfc3339(&clear_at(c, wed).unwrap()).unwrap().with_timezone(&chrono::Local);
        assert_eq!(at("1 hour"), wed + chrono::Duration::hours(1));
        assert_eq!(at("Today").format("%d %H:%M:%S").to_string(), "16 23:59:59");
        assert_eq!(at("This week").format("%d %H:%M:%S").to_string(), "20 23:59:59"); // Sunday night
        let sun = chrono::Local.with_ymd_and_hms(2026, 12, 20, 10, 0, 0).unwrap();
        assert_eq!(chrono::DateTime::parse_from_rfc3339(&clear_at("This week", sun).unwrap()).unwrap().with_timezone(&chrono::Local).format("%d").to_string(), "20");
    }

    #[test]
    fn pause_choices_are_in_the_future_and_end_with_tomorrow_morning() {
        use chrono::TimeZone;
        let now = chrono::Local.with_ymd_and_hms(2026, 12, 16, 22, 30, 0).unwrap();
        let p = super::pause_presets(now);
        assert!(p.iter().all(|(_, t)| *t > now));
        assert_eq!(p.last().map(|(l, _)| l.as_str()), Some("Until tomorrow at 9:00"));
    }

    #[test]
    fn presets_land_in_the_future_and_skip_a_duplicate_monday() {
        use chrono::{Datelike, TimeZone};
        let wed = chrono::Local.with_ymd_and_hms(2026, 12, 16, 10, 0, 0).unwrap();
        let p = super::presets(wed);
        assert!(p.iter().all(|(_, t)| *t > wed));
        assert_eq!(p.last().unwrap().1.date_naive().weekday(), chrono::Weekday::Mon);
        let sun = chrono::Local.with_ymd_and_hms(2026, 12, 20, 10, 0, 0).unwrap();
        assert_eq!(super::presets(sun).len(), 4); // tomorrow is already Monday
    }

    use super::*;
    use chrono::TimeZone;

    #[test]
    fn leaves_sentence_punctuation_out_of_links() {
        let links: Vec<_> = inline("see https://a.com/x?y=1, then (http://b.org).", &|_, _| String::new()).into_iter().filter_map(|s| s.link).collect();
        assert_eq!(links, ["https://a.com/x?y=1", "http://b.org"]);
    }

    #[test]
    fn labels_days_and_groups_blocks() {
        let d = |y, m, d| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        assert_eq!(day_label(d(2026, 12, 14), d(2026, 12, 14)), "Monday, December 14");
        assert_eq!(day_label(d(2025, 12, 7), d(2026, 12, 14)), "Sunday, December 7");
        assert_eq!((ago(0, "x"), ago(5, "x"), ago(180, "x"), ago(3000, "d")), ("just now".to_string(), "5 min ago".to_string(), "3 h ago".to_string(), "d".to_string()));
        let t = |h, m| Local.with_ymd_and_hms(2026, 12, 14, h, m, 0).unwrap();
        let prev = (1, t(10, 0));
        assert!(continues(&prev, 1, t(10, 4)));
        assert!(!continues(&prev, 1, t(10, 5))); // too long a gap
        assert!(!continues(&prev, 2, t(10, 1))); // someone else
        assert!(!continues(&prev, 1, Local.with_ymd_and_hms(2026, 12, 15, 10, 1, 0).unwrap())); // next day
    }

    #[test]
    fn labels_sizes_avatars_and_steps_through_the_list() {
        assert_eq!(typing_line(&["Ana".into()]), "Ana is typing…");
        assert_eq!(typing_line(&["Ana".into(), "Ben".into(), "Cara".into()]), "Several people are typing…");
        assert!(emoji().len() > 1500 && emoji().iter().any(|e| e.name == "grinning face" && e.ch == "😀"));
        assert_eq!(pct("a b👍"), "a%20b%F0%9F%91%8D");
        assert_eq!(size_label(840), "840 B");
        assert_eq!(size_label(12 * 1024), "12 KB");
        assert_eq!(size_label(3_500_000), "3.3 MB");
        assert_eq!(avatar("ana lopez").0, 'A');
        assert_eq!(avatar("ana lopez"), avatar("ana lopez"));
        assert_eq!(avatar("").0, '?');
        assert_eq!(step(&[5, 6, 7], Some(5), 1), Some(6));
        assert_eq!(step(&[5, 6, 7], Some(7), 1), Some(7)); // stops at the end
        assert_eq!(step(&[5, 6, 7], Some(5), -1), Some(5));
        assert_eq!(step(&[5, 6, 7], None, 1), Some(5));
        assert_eq!(step(&[], None, 1), None);
    }
}

/// A run of message text with the same look.
#[derive(Debug, Default, PartialEq, Clone)]
pub struct Span { pub text: String, pub bold: bool, pub italic: bool, pub strike: bool, pub code: bool, pub mention: bool, pub link: Option<String> }

/// One line of a formatted message.
#[derive(Debug, PartialEq)]
pub enum Line { Text(Vec<Span>), Quote(Vec<Span>), Item(String, Vec<Span>), Code(String) }

/// What the next marker at the start of a text is: how many bytes it uses and what it makes.
enum Mark { Style(Span, String), Code(String), Link(String, String), Url(String), Mention(String) }

fn mark(r: &str, name: &dyn Fn(char, i64) -> String) -> Option<(usize, Mark)> {
    let b = Span::default();
    if let Some(t) = r.strip_prefix('`') {
        let e = t.find('`').filter(|&e| e > 0 && !t[..e].contains('\n'))?;
        return Some((e + 2, Mark::Code(t[..e].into())));
    }
    for (m, style) in [("**", Span { bold: true, ..b.clone() }), ("~~", Span { strike: true, ..b.clone() })] {
        if let Some(t) = r.strip_prefix(m) {
            let mut from = 0;
            while let Some(e) = t[from..].find(m).map(|e| e + from) {
                if e > 0 && !t[e + 2..].starts_with(&m[..1]) { return Some((e + 4, Mark::Style(style, t[..e].into()))) }
                from = e + 1;
            }
            return None;
        }
    }
    if let Some(t) = r.strip_prefix('*') {
        // The closing star is one that is not part of a "**" pair.
        let e = t.char_indices().filter(|&(i, c)| c == '*' && !t[..i].ends_with('*') && !t[i + 1..].starts_with('*')).map(|(i, _)| i).next()?;
        let inner = &t[..e];
        if e == 0 || inner.starts_with(' ') || inner.contains('\n') { return None }
        return Some((e + 2, Mark::Style(Span { italic: true, ..b }, inner.into())));
    }
    if let Some(t) = r.strip_prefix('[') {
        let close = t.find("](")?;
        let end = t[close + 2..].find(')')? + close + 2;
        let (label, url) = (&t[..close], &t[close + 2..end]);
        if label.is_empty() || label.contains(['\n', ']']) || url.contains(char::is_whitespace) || !["http://", "https://", "mailto:"].iter().any(|p| url.starts_with(p)) { return None }
        return Some((end + 2, Mark::Link(label.into(), url.into())));
    }
    if r.starts_with("http://") || r.starts_with("https://") {
        let end = r.find(|c: char| c.is_whitespace() || "<>\"'`".contains(c)).unwrap_or(r.len());
        let mut url = &r[..end];
        // A sentence's punctuation is not part of the address; a ")" stays when it closes a "(" in it.
        while url.ends_with(['.', ',', ';', ':', '!', '?', ']', '}', '\'', '"', '*', '_', '~', ')']) && !(url.ends_with(')') && url.matches('(').count() >= url.matches(')').count()) { url = &url[..url.len() - 1] }
        return Some((url.len(), Mark::Url(url.into())));
    }
    if let Some(t) = r.strip_prefix("<@") {
        let e = t.find('>')?;
        return Some((e + 3, Mark::Mention(name('u', t[..e].parse().ok()?))));
    }
    if let Some(t) = r.strip_prefix("<!group:") {
        let e = t.find('>')?;
        return Some((e + 9, Mark::Mention(name('g', t[..e].parse().ok()?))));
    }
    for word in ["here", "channel"] {
        if r.starts_with(&format!("<!{word}>")) { return Some((word.len() + 3, Mark::Mention(word.into()))) }
    }
    None
}

/// Bold `**x**`, italic `*x*`, strike `~~x~~`, code `` `x` ``, `[text](url)`, bare web addresses and mention tokens (`name` turns `'u'`/`'g'` and an id into a name).
pub fn inline(s: &str, name: &dyn Fn(char, i64) -> String) -> Vec<Span> {
    let mut out = vec![];
    run(s, &Span::default(), name, &mut out);
    out
}

fn run(s: &str, base: &Span, name: &dyn Fn(char, i64) -> String, out: &mut Vec<Span>) {
    let add = |out: &mut Vec<Span>, text: &str, extra: Span| {
        if text.is_empty() { return }
        let span = Span { text: text.into(), bold: base.bold || extra.bold, italic: base.italic || extra.italic, strike: base.strike || extra.strike, code: extra.code, mention: extra.mention, link: extra.link.or_else(|| base.link.clone()) };
        match out.last_mut() {
            Some(l) if Span { text: String::new(), ..l.clone() } == Span { text: String::new(), ..span.clone() } => l.text.push_str(text),
            _ => out.push(span),
        }
    };
    let (mut at, mut from) = (0, 0);
    while at < s.len() {
        let Some((used, m)) = (if s.is_char_boundary(at) { mark(&s[at..], name) } else { None }) else { at += 1; continue };
        add(out, &s[from..at], Span::default());
        match m {
            Mark::Code(t) => add(out, &t, Span { code: true, ..Span::default() }),
            Mark::Style(style, inner) => run(&inner, &Span { bold: base.bold || style.bold, italic: base.italic || style.italic, strike: base.strike || style.strike, link: base.link.clone(), ..Span::default() }, name, out),
            Mark::Link(label, url) => run(&label, &Span { link: Some(url), ..base.clone() }, name, out),
            Mark::Url(u) => add(out, &u, Span { link: Some(u.clone()), ..Span::default() }),
            Mark::Mention(n) => add(out, &format!("@{n}"), Span { mention: true, ..Span::default() }),
        }
        at += used;
        from = at;
    }
    add(out, &s[from..], Span::default());
}

/// A message as lines: ``` fences become code, "> " quotes, "- " / "1. " items; everything else is text.
pub fn lines(body: &str, name: &dyn Fn(char, i64) -> String) -> Vec<Line> {
    let mut out = vec![];
    let mut it = body.split('\n');
    while let Some(l) = it.next() {
        if l.starts_with("```") {
            let mut code = vec![];
            for c in it.by_ref() { if c.starts_with("```") { break } code.push(c) }
            out.push(Line::Code(code.join("\n")));
        } else if let Some(q) = l.strip_prefix('>') {
            out.push(Line::Quote(inline(q.strip_prefix(' ').unwrap_or(q), name)));
        } else if let Some(i) = ["- ", "* ", "• "].iter().find_map(|m| l.trim_start().strip_prefix(m)) {
            out.push(Line::Item("•".into(), inline(i.trim_start(), name)));
        } else if let Some((n, rest)) = l.trim_start().split_once(['.', ')']).filter(|(n, r)| !n.is_empty() && n.len() <= 3 && n.bytes().all(|b| b.is_ascii_digit()) && r.starts_with(' ')) {
            out.push(Line::Item(format!("{n}."), inline(rest.trim_start(), name)));
        } else {
            out.push(Line::Text(inline(l, name)));
        }
    }
    out
}

#[cfg(test)]
mod format_tests {
    use super::*;
    fn who(k: char, id: i64) -> String { format!("{k}{id}") }
    fn texts(s: &str) -> Vec<(String, bool, bool, bool, bool)> { inline(s, &who).into_iter().map(|p| (p.text, p.bold, p.italic, p.strike, p.code)).collect() }

    #[test] fn styles_and_nesting() {
        assert_eq!(texts("a **b** c"), [("a ".into(), false, false, false, false), ("b".into(), true, false, false, false), (" c".into(), false, false, false, false)]);
        assert_eq!(texts("**b *i***").iter().map(|t| (t.1, t.2)).collect::<Vec<_>>(), [(true, false), (true, true)]);
        assert_eq!(texts("~~x~~")[0].3, true);
        assert_eq!(texts("`**no**`"), [("**no**".into(), false, false, false, true)]);
    }
    #[test] fn lone_stars_and_marks_stay_text() {
        assert_eq!(texts("2 * 3 * 4").len(), 1);
        assert_eq!(texts("**open").len(), 1);
        assert_eq!(texts("snake_case and a*b")[0].0, "snake_case and a*b");
    }
    #[test] fn links_and_mentions() {
        let p = inline("see [docs](https://x.io/a) and https://y.io/b). hi <@7> <!here>", &who);
        assert_eq!(p[1].link.as_deref(), Some("https://x.io/a"));
        assert_eq!(p[1].text, "docs");
        assert!(p.iter().any(|s| s.link.as_deref() == Some("https://y.io/b") && s.text == "https://y.io/b"));
        assert!(p.iter().any(|s| s.mention && s.text == "@u7") && p.iter().any(|s| s.mention && s.text == "@here"));
        assert_eq!(inline("[x](javascript:alert(1))", &who).iter().all(|s| s.link.is_none()), true);
    }
    #[test] fn blocks() {
        let l = lines("hi\n> quoted\n- one\n2. two\n```\nlet a = **1**;\n```\nend", &who);
        assert!(matches!(&l[1], Line::Quote(_)) && matches!(&l[2], Line::Item(m, _) if m == "•") && matches!(&l[3], Line::Item(m, _) if m == "2."));
        assert_eq!(l[4], Line::Code("let a = **1**;".into()));
        assert!(matches!(&l[5], Line::Text(_)) && l.len() == 6);
    }
}
