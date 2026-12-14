//! Slack's look for the native app, as on the web: Lato, the line icons, square avatars, and the rail and sidebar rows.
use crate::theme::Pal;
use eframe::egui::{self, pos2, vec2, Color32, FontFamily, FontId, Rect, RichText, Sense, TextureHandle, Ui};
use std::sync::Arc;

pub fn bold_family() -> FontFamily { FontFamily::Name("lato-bold".into()) }
pub fn black_family() -> FontFamily { FontFamily::Name("lato-black".into()) }
pub fn bold(text: impl Into<String>, size: f32) -> RichText { RichText::new(text).font(FontId::new(size, bold_family())) }
pub fn black(text: impl Into<String>, size: f32) -> RichText { RichText::new(text).font(FontId::new(size, black_family())) }

/// Lato first, then egui's own fonts (emoji), then Windows' fonts for Bengali, Devanagari and more symbols.
/// shortcut: egui does not join letters of those scripts (no text shaping), so they read but look unjoined; a shaping text engine would fix that.
pub fn install_fonts(ctx: &egui::Context) {
    let mut fonts = egui::FontDefinitions::default();
    let mut add = |name: &str, bytes: Vec<u8>| { fonts.font_data.insert(name.into(), Arc::new(egui::FontData::from_owned(bytes))); };
    add("lato", include_bytes!("../assets/lato-regular.ttf").to_vec());
    add("lato-bold", include_bytes!("../assets/lato-bold.ttf").to_vec());
    add("lato-black", include_bytes!("../assets/lato-black.ttf").to_vec());
    let mut windows = vec![];
    for (name, file) in [("nirmala", "C:\\Windows\\Fonts\\Nirmala.ttc"), ("segoe-symbols", "C:\\Windows\\Fonts\\seguisym.ttf")] {
        if let Ok(bytes) = std::fs::read(file) { add(name, bytes); windows.push(name.to_string()) }
    }
    let fallback: Vec<String> = fonts.families[&FontFamily::Proportional].iter().cloned().chain(windows.iter().cloned()).collect();
    fonts.families.insert(FontFamily::Proportional, std::iter::once("lato".to_string()).chain(fallback.clone()).collect());
    for (family, name) in [(bold_family(), "lato-bold"), (black_family(), "lato-black")] {
        fonts.families.insert(family, std::iter::once(name.to_string()).chain(fallback.clone()).collect());
    }
    for w in windows { fonts.families.get_mut(&FontFamily::Monospace).unwrap().push(w) }
    ctx.set_fonts(fonts);
}

macro_rules! icons {
    ($($n:literal),* $(,)?) => {
        const ICONS: &[&str] = &[$($n),*];
        fn bytes(name: &str) -> &'static [u8] {
            match name { $($n => include_bytes!(concat!("../assets/icons/", $n, ".png")),)* _ => &[] }
        }
    };
}
icons!("hash", "lock", "search", "threads", "send", "people", "plus", "home", "message", "bell", "bookmark", "dots", "compose", "inbox",
       "chevron", "forward", "star", "smile", "at", "paperclip", "bold", "italic", "strike", "link", "list", "olist", "quote", "code",
       "codeblock", "pin", "headphones", "video", "info", "close", "edit", "clock", "user");

fn texture(ctx: &egui::Context, key: &str, png: &[u8]) -> TextureHandle {
    let id = egui::Id::new(("texture", key));
    if let Some(t) = ctx.data(|d| d.get_temp::<TextureHandle>(id)) { return t }
    let img = image::load_from_memory(png).expect("a built-in picture").to_rgba8();
    let t = ctx.load_texture(key, egui::ColorImage::from_rgba_unmultiplied([img.width() as usize, img.height() as usize], img.as_raw()), egui::TextureOptions::LINEAR);
    ctx.data_mut(|d| d.insert_temp(id, t.clone()));
    t
}

/// A line icon (white, so a tint colours it) painted centred on `at`.
pub fn paint_icon(ui: &Ui, name: &str, at: egui::Pos2, size: f32, tint: Color32) {
    let t = texture(ui.ctx(), name, bytes(name));
    ui.painter().image(t.id(), Rect::from_center_size(at, vec2(size, size)), Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)), tint);
}

/// A clickable line icon on its own, with a hover square.
pub fn icon_button(ui: &mut Ui, name: &str, size: f32, tint: Color32, tip: &str) -> egui::Response {
    let (rect, r) = ui.allocate_exact_size(vec2(size + 12.0, size + 12.0), Sense::click());
    if r.hovered() { ui.painter().rect_filled(rect, 6.0, tint.gamma_multiply(0.14)); }
    if r.has_focus() { ui.painter().rect_stroke(rect, 6.0, egui::Stroke::new(2.0, tint), egui::StrokeKind::Inside); } // keyboard focus
    paint_icon(ui, name, rect.center(), size, tint);
    r.on_hover_cursor(egui::CursorIcon::PointingHand).on_hover_text(tip)
}

/// The logo as a rounded tile.
pub fn logo(ui: &mut Ui, size: f32) {
    let t = texture(ui.ctx(), "logo", include_bytes!("../assets/logo.png"));
    ui.add(egui::Image::new(egui::load::SizedTexture::new(t.id(), vec2(size, size))));
}

/// "Ben Okafor" -> "BO", "Ana" -> "A".
pub fn initials(name: &str) -> String {
    let s: String = name.split_whitespace().filter_map(|w| w.chars().find(|c| c.is_alphanumeric())).take(2).flat_map(char::to_uppercase).collect();
    if s.is_empty() { "?".into() } else { s }
}

/// A rounded square of the person's colour with their initials; `online` adds the green or hollow presence dot.
pub fn avatar(ui: &mut Ui, name: &str, size: f32, online: Option<bool>, ring: Color32) -> egui::Response {
    const TILES: [u32; 6] = [0x367C9A, 0x2E8B57, 0xB05D1C, 0x8A4FA8, 0xC0394F, 0x4B5BA8];
    let (_, slot) = crate::text::avatar(name);
    let (rect, response) = ui.allocate_exact_size(vec2(size, size), Sense::click());
    let c = TILES[slot];
    ui.painter().rect_filled(rect, size * 0.17, Color32::from_rgb((c >> 16) as u8, (c >> 8) as u8, c as u8));
    ui.painter().text(rect.center(), egui::Align2::CENTER_CENTER, initials(name), FontId::new(size * 0.4, black_family()), Color32::WHITE);
    if let Some(on) = online {
        let dot = pos2(rect.right() - 1.0, rect.bottom() - 1.0);
        ui.painter().circle(dot, size * 0.2, if on { Color32::from_rgb(0x2B, 0xAC, 0x76) } else { ring }, egui::Stroke::new(2.0, ring));
        if !on { ui.painter().circle_stroke(dot, size * 0.12, egui::Stroke::new(1.5, Color32::from_white_alpha(170))); }
    }
    response
}

/// The "New message" tile at the top of the sidebar.
pub fn new_message(ui: &mut Ui) -> bool {
    let (rect, r) = ui.allocate_exact_size(vec2(ui.available_width(), 36.0), Sense::click());
    ui.painter().rect_filled(rect, 6.0, Color32::from_white_alpha(if r.hovered() { 46 } else { 30 }));
    paint_icon(ui, "compose", pos2(rect.center().x - 46.0, rect.center().y), 17.0, Color32::WHITE);
    ui.painter().text(pos2(rect.center().x - 30.0, rect.center().y), egui::Align2::LEFT_CENTER, "New message", FontId::new(15.0, bold_family()), Color32::WHITE);
    r.on_hover_cursor(egui::CursorIcon::PointingHand).clicked()
}

/// A rail button: an icon over a small label, with an optional red count.
pub fn rail_item(ui: &mut Ui, icon: &str, label: &str, active: bool, count: i64, pal: &Pal) -> egui::Response {
    let (rect, r) = ui.allocate_exact_size(vec2(ui.available_width(), 58.0), Sense::click());
    let tile = Rect::from_center_size(pos2(rect.center().x, rect.top() + 22.0), vec2(36.0, 36.0));
    let fill = if active { 64 } else if r.hovered() { 51 } else { 0 };
    ui.painter().rect_filled(tile, 8.0, Color32::from_white_alpha(fill));
    paint_icon(ui, icon, tile.center(), 22.0, Color32::WHITE);
    if count > 0 {
        let at = tile.right_top() + vec2(-2.0, 4.0);
        ui.painter().circle(at, 8.0, pal.badge, egui::Stroke::new(2.0, pal.chrome));
        ui.painter().text(at, egui::Align2::CENTER_CENTER, count.min(9).to_string(), FontId::new(10.0, bold_family()), Color32::WHITE);
    }
    ui.painter().text(pos2(rect.center().x, rect.top() + 48.0), egui::Align2::CENTER_CENTER, label, FontId::new(11.5, bold_family()), Color32::WHITE);
    r.on_hover_cursor(egui::CursorIcon::PointingHand)
}

/// What a sidebar row starts with.
pub enum Lead<'a> { Icon(&'static str), Person(&'a str, Option<bool>), Nothing }

/// One sidebar row: icon or avatar, a name that is cut with "…" when long, and a red count.
pub fn side_row(ui: &mut Ui, lead: Lead, text: &str, strong: bool, active: bool, count: i64, pal: &Pal) -> egui::Response {
    let (rect, r) = ui.allocate_exact_size(vec2(ui.available_width(), 30.0), Sense::click());
    if active { ui.painter().rect_filled(rect, 6.0, pal.side_active); } else if r.hovered() { ui.painter().rect_filled(rect, 6.0, Color32::from_white_alpha(20)); }
    let color = if active { pal.side_active_text } else if strong { Color32::WHITE } else { Color32::from_white_alpha(178) };
    let mut x = rect.left() + 10.0;
    match lead {
        Lead::Icon(name) => { paint_icon(ui, name, pos2(x + 8.0, rect.center().y), 17.0, color); x += 26.0 }
        Lead::Person(name, online) => {
            let mut child = ui.new_child(egui::UiBuilder::new().max_rect(Rect::from_min_size(pos2(x - 2.0, rect.center().y - 10.0), vec2(20.0, 20.0))));
            avatar(&mut child, name, 20.0, online, if active { pal.side_active } else { pal.side });
            x += 26.0;
        }
        Lead::Nothing => {}
    }
    let room = (rect.right() - x - 8.0 - if count > 0 { 28.0 } else { 0.0 }).max(20.0);
    let mut job = egui::text::LayoutJob::simple_singleline(text.into(), FontId::new(15.0, if strong { bold_family() } else { FontFamily::Proportional }), color);
    job.wrap = egui::text::TextWrapping::truncate_at_width(room);
    let galley = ui.painter().layout_job(job);
    ui.painter().galley(pos2(x, rect.center().y - galley.size().y / 2.0), galley, color);
    if count > 0 {
        let pill = Rect::from_center_size(pos2(rect.right() - 20.0, rect.center().y), vec2(22.0, 18.0));
        ui.painter().rect_filled(pill, 9.0, pal.badge);
        ui.painter().text(pill.center(), egui::Align2::CENTER_CENTER, count.to_string(), FontId::new(12.0, bold_family()), Color32::WHITE);
    }
    r.on_hover_cursor(egui::CursorIcon::PointingHand)
}

/// A collapsible sidebar heading ("Channels"); true when clicked.
pub fn side_heading(ui: &mut Ui, text: &str, open: bool) -> bool {
    let (rect, r) = ui.allocate_exact_size(vec2(ui.available_width(), 30.0), Sense::click());
    if r.hovered() { ui.painter().rect_filled(rect, 6.0, Color32::from_white_alpha(20)); }
    paint_icon(ui, if open { "chevron" } else { "forward" }, pos2(rect.left() + 18.0, rect.center().y), 14.0, Color32::from_white_alpha(178));
    ui.painter().text(pos2(rect.left() + 36.0, rect.center().y), egui::Align2::LEFT_CENTER, text, FontId::new(15.0, bold_family()), Color32::from_white_alpha(178));
    r.on_hover_cursor(egui::CursorIcon::PointingHand).clicked()
}

/// Wraps the selected part of `text` (chars `from..to`) in `before` and `after`; returns the new text and where the selection is then.
pub fn wrap_selection(text: &str, from: usize, to: usize, before: &str, after: &str) -> (String, usize, usize) {
    let (a, b) = (from.min(to), from.max(to));
    let at = |n: usize| text.char_indices().nth(n).map_or(text.len(), |(i, _)| i);
    let (ia, ib) = (at(a), at(b));
    let out = format!("{}{}{}{}{}", &text[..ia], before, &text[ia..ib], after, &text[ib..]);
    (out, a + before.chars().count(), b + before.chars().count())
}

/// Puts `prefix` at the start of the line the cursor (char `at`) is on; returns the new text and the cursor, moved along.
pub fn line_prefix(text: &str, at: usize, prefix: &str) -> (String, usize) {
    let chars: Vec<char> = text.chars().collect();
    let start = chars[..at.min(chars.len())].iter().rposition(|&c| c == '\n').map_or(0, |i| i + 1);
    let mut out: String = chars[..start].iter().collect();
    out.push_str(prefix);
    out.extend(&chars[start..]);
    (out, at + prefix.chars().count())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_icon_is_a_real_picture() {
        for n in ICONS { assert!(image::load_from_memory(bytes(n)).is_ok(), "{n}") }
    }
    #[test]
    fn initials_are_two_letters_at_most() {
        assert_eq!((initials("Ben Okafor"), initials("Ana"), initials("a b c"), initials("")), ("BO".into(), "A".into(), "AB".into(), "?".into()));
    }
    #[test]
    fn a_line_prefix_goes_at_the_start_of_the_cursors_line() {
        assert_eq!(line_prefix("one\ntwo", 6, "- "), ("one\n- two".into(), 8));
        assert_eq!(line_prefix("", 0, "> "), ("> ".into(), 2));
    }
    #[test]
    fn formatting_wraps_the_selection_or_leaves_the_cursor_between_the_marks() {
        assert_eq!(wrap_selection("say hi now", 4, 6, "**", "**"), ("say **hi** now".into(), 6, 8));
        assert_eq!(wrap_selection("ab", 2, 2, "`", "`"), ("ab``".into(), 3, 3));
        assert_eq!(wrap_selection("héllo", 1, 3, "*", "*"), ("h*él*lo".into(), 2, 4));
    }
}

/// What a toolbar click asks for: marks round the selection, or a prefix at the line start.
#[derive(Default)]
pub struct Format { pub wrap: Option<(&'static str, &'static str)>, pub prefix: Option<&'static str> }

/// The markdown toolbar (bold, italic, link, lists, code). Returns what was clicked, if anything.
pub fn format_bar(ui: &mut Ui, pal: &Pal) -> Format {
    let mut f = Format::default();
    let tool = |ui: &mut Ui, icon: &str, tip: &str| icon_button(ui, icon, 16.0, pal.muted, tip).clicked();
    let bar = |ui: &mut Ui| { ui.add_space(4.0); let (r, _) = ui.allocate_exact_size(vec2(1.0, 18.0), Sense::hover()); ui.painter().rect_filled(r, 0.0, pal.border); ui.add_space(4.0); };
    if tool(ui, "bold", "Bold") { f.wrap = Some(("**", "**")) }
    if tool(ui, "italic", "Italic") { f.wrap = Some(("*", "*")) }
    if tool(ui, "strike", "Strikethrough") { f.wrap = Some(("~~", "~~")) }
    bar(ui);
    if tool(ui, "link", "Link") { f.wrap = Some(("[", "](https://)")) }
    bar(ui);
    if tool(ui, "list", "Bulleted list") { f.prefix = Some("- ") }
    if tool(ui, "olist", "Numbered list") { f.prefix = Some("1. ") }
    bar(ui);
    if tool(ui, "quote", "Quote") { f.prefix = Some("> ") }
    bar(ui);
    if tool(ui, "code", "Code") { f.wrap = Some(("`", "`")) }
    if tool(ui, "codeblock", "Code block") { f.wrap = Some(("```\n", "\n```")) }
    f
}

/// Applies a toolbar click to the text box `id` and puts the cursor back in it.
pub fn apply_format(ctx: &egui::Context, id: egui::Id, text: &mut String, f: &Format) {
    if f.wrap.is_none() && f.prefix.is_none() { return }
    let mut state = egui::TextEdit::load_state(ctx, id).unwrap_or_default();
    let end = text.chars().count();
    let (a, b) = state.cursor.char_range().map_or((end, end), |r| (r.primary.index.into(), r.secondary.index.into()));
    let (new, from, to) = match (f.wrap, f.prefix) {
        (Some((before, after)), _) => wrap_selection(text, a, b, before, after),
        (_, Some(p)) => { let (t, c) = line_prefix(text, a.min(b), p); (t, c, c) }
        _ => unreachable!(),
    };
    *text = new;
    state.cursor.set_char_range(Some(egui::text::CCursorRange::two(egui::text::CCursor::new(from), egui::text::CCursor::new(to))));
    state.store(ctx, id);
    ctx.memory_mut(|m| m.request_focus(id));
}
