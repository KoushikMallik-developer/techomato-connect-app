//! The huddle window: a shared screen (or whoever you pick) big, everyone else in a strip under it, and a full-screen button.
use crate::huddle::{Member, Msg};
use crate::{panels::Go, slack};
use eframe::egui::{self, pos2, vec2, Color32, Rect, Sense, TextureHandle, TextureOptions};
use std::collections::HashMap;

const MAX_TILES: usize = 16;
const STRIP_H: f32 = 108.0;
const CONTROLS_H: f32 = 56.0;

/// The latest picture of someone's camera or shared screen.
struct Feed {
    who: String,
    tex: TextureHandle,
    size: [usize; 2],
    off: bool,
}

#[derive(Default)]
pub struct Stage {
    pub open: bool,
    pub full: bool,
    pinned: Option<String>, // a tile's key, "grid", or nothing picked
    feeds: HashMap<String, Feed>,
}

struct Tile {
    key: String,
    name: String,
    screen: bool,
    speaking: bool,
    muted: bool,
}

fn key(identity: &str, screen: bool) -> String { format!("{identity}:{}", if screen { "screen" } else { "camera" }) }

/// Which tile gets the big stage: the one the person picked, else a shared screen, else none (everyone in a grid).
/// "grid" means they asked for the grid.
pub fn focus_key(keys: &[String], screens: &[String], pinned: Option<&str>) -> Option<String> {
    match pinned {
        Some("grid") => None,
        Some(p) if keys.iter().any(|k| k == p) => Some(p.to_string()),
        _ => screens.first().cloned(),
    }
}

impl Stage {
    /// A picture, or news of one, from the call.
    pub fn apply(&mut self, ctx: &egui::Context, m: Msg) {
        match m {
            Msg::Video { identity, who, screen, size, rgba } => {
                let k = key(&identity, screen);
                let image = egui::ColorImage::from_rgba_unmultiplied(size, &rgba);
                match self.feeds.get_mut(&k) {
                    Some(f) => { f.tex.set(image, TextureOptions::LINEAR); f.size = size; f.who = who; f.off = false }
                    None => {
                        let tex = ctx.load_texture(&k, image, TextureOptions::LINEAR);
                        self.feeds.insert(k, Feed { who, tex, size, off: false });
                    }
                }
            }
            Msg::VideoOff { identity, screen, off } => if let Some(f) = self.feeds.get_mut(&key(&identity, screen)) { f.off = off },
            Msg::VideoGone { identity, screen } => {
                self.feeds.remove(&key(&identity, screen));
            }
            _ => {}
        }
    }

    /// The top bar's "Open huddle" / "Back to chat".
    pub fn toggle(&mut self) {
        self.open = !self.open;
    }

    /// Who is sharing a screen right now: the huddle bar offers it, nothing is switched for me.
    pub fn sharing(&self) -> Option<&str> {
        self.feeds.iter().filter(|(k, f)| k.ends_with(":screen") && !f.off).map(|(_, f)| f.who.as_str()).min()
    }

    /// Leaves full screen (and tells the window), e.g. when the call ends.
    pub fn leave_full(&mut self, ctx: &egui::Context) {
        if self.full { self.full = false; ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(false)) }
    }

    fn tiles(&self, members: &[Member]) -> Vec<Tile> {
        let mut screens: Vec<&String> = self.feeds.keys().filter(|k| k.ends_with(":screen")).collect();
        screens.sort();
        let mut out: Vec<Tile> = screens.into_iter().map(|k| Tile { key: k.clone(), name: format!("{} (screen)", self.feeds[k].who), screen: true, speaking: false, muted: false }).collect();
        out.extend(members.iter().take(MAX_TILES).map(|m| Tile {
            key: key(&m.identity, false),
            name: if m.me { "You".into() } else { m.name.clone() },
            screen: false,
            speaking: m.speaking,
            muted: m.muted,
        }));
        out
    }

    /// Draws the stage into `ui` (a panel, or the full-screen overlay) and returns what the person asked for.
    pub fn show(&mut self, ui: &mut egui::Ui, members: &[Member], (muted, camera, sharing): (bool, bool, bool), place: &str, connecting: bool, note: &str) -> Vec<Go> {
        let mut gos = vec![];
        let ctx = ui.ctx().clone();
        if self.full && ctx.input(|i| i.key_pressed(egui::Key::Escape)) { self.leave_full(&ctx) }
        let pal = crate::theme::pal(ui.visuals().dark_mode);
        let all = ui.max_rect();
        ui.painter().rect_filled(all, 0.0, pal.bg);
        let tiles = self.tiles(members);
        let keys: Vec<String> = tiles.iter().map(|t| t.key.clone()).collect();
        let screens: Vec<String> = tiles.iter().filter(|t| t.screen).map(|t| t.key.clone()).collect();
        let focus = focus_key(&keys, &screens, self.pinned.as_deref());

        ui.add_space(10.0);
        ui.horizontal(|ui| {
            ui.add_space(16.0);
            ui.label(slack::black("Huddle", 18.0).color(pal.text));
            ui.label(egui::RichText::new(place).color(pal.muted));
            if connecting { ui.label(egui::RichText::new("Connecting…").color(pal.muted)); }
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                ui.add_space(16.0);
                if !self.full && ui.button("Back to chat").clicked() { self.toggle() }
            });
        });
        if !note.is_empty() { ui.horizontal(|ui| { ui.add_space(16.0); ui.colored_label(pal.error_text, note); }); }
        ui.add_space(8.0);

        let area = ui.available_rect_before_wrap().shrink2(vec2(16.0, 0.0));
        let strip_h = if focus.is_some() && tiles.len() > 1 { STRIP_H + 8.0 } else { 0.0 };
        let stage_rect = Rect::from_min_size(area.min, vec2(area.width(), (area.height() - CONTROLS_H - strip_h).max(80.0)));
        let mut pick: Option<String> = None;
        let mut full_toggle = false;
        match &focus {
            Some(f) => {
                if let Some(t) = tiles.iter().find(|t| &t.key == f) {
                    let r = self.draw(ui, stage_rect, t, true);
                    if r.double_clicked() { full_toggle = true }
                    let tools = Rect::from_min_size(pos2(stage_rect.right() - 230.0, stage_rect.top() + 8.0), vec2(222.0, 30.0));
                    ui.scope_builder(egui::UiBuilder::new().max_rect(tools).layout(egui::Layout::right_to_left(egui::Align::Center)), |ui| {
                        if ui.button(if self.full { "Exit full screen" } else { "Full screen" }).clicked() { full_toggle = true }
                        if tiles.len() > 1 && ui.button("Show everyone").clicked() { pick = Some("grid".into()) }
                    });
                }
                if strip_h > 0.0 {
                    let strip = Rect::from_min_size(pos2(area.left(), stage_rect.bottom() + 8.0), vec2(area.width(), STRIP_H));
                    ui.scope_builder(egui::UiBuilder::new().max_rect(strip), |ui| {
                        egui::ScrollArea::horizontal().auto_shrink([false, true]).show(ui, |ui| {
                            ui.horizontal(|ui| {
                                for t in tiles.iter().filter(|t| &t.key != f) {
                                    let (r, _) = ui.allocate_exact_size(vec2(172.0, STRIP_H - 12.0), Sense::hover());
                                    if self.draw(ui, r, t, false).clicked() { pick = Some(t.key.clone()) }
                                }
                            });
                        });
                    });
                }
            }
            None => {
                let n = tiles.len().max(1);
                let cols = (n as f32).sqrt().ceil() as usize;
                let rows = n.div_ceil(cols);
                let gap = 8.0;
                let (w, h) = ((stage_rect.width() - gap * (cols as f32 - 1.0)) / cols as f32, (stage_rect.height() - gap * (rows as f32 - 1.0)) / rows as f32);
                for (i, t) in tiles.iter().enumerate() {
                    let (c, r) = (i % cols, i / cols);
                    let rect = Rect::from_min_size(stage_rect.min + vec2(c as f32 * (w + gap), r as f32 * (h + gap)), vec2(w, h));
                    if self.draw(ui, rect, t, false).clicked() && tiles.len() > 1 { pick = Some(t.key.clone()) }
                }
            }
        }

        if tiles.len() <= 1 && !connecting {
            ui.painter().text(pos2(stage_rect.center().x, stage_rect.bottom() - 14.0), egui::Align2::CENTER_CENTER, "Waiting for others to join…", egui::FontId::proportional(14.0), pal.muted);
        }
        let bar = Rect::from_min_size(pos2(area.left(), area.bottom() - CONTROLS_H + 8.0), vec2(area.width(), CONTROLS_H - 8.0));
        ui.scope_builder(egui::UiBuilder::new().max_rect(bar).layout(egui::Layout::left_to_right(egui::Align::Center)), |ui| {
            ui.add_space(((bar.width() - 480.0) / 2.0).max(0.0));
            if ui.button(if muted { "Unmute" } else { "Mute" }).clicked() { gos.push(Go::MuteHuddle(!muted)) }
            if !connecting { // a click before the call connects would be lost
                if ui.button(if camera { "Stop video" } else { "Video" }).clicked() { gos.push(Go::CameraHuddle(!camera)) }
                if ui.button(if sharing { "Stop sharing" } else { "Share screen" }).clicked() { gos.push(Go::ShareHuddle(!sharing)) }
            }
            if focus.is_none() && ui.button(if self.full { "Exit full screen" } else { "Full screen" }).clicked() { full_toggle = true }
            if ui.add(egui::Button::new(egui::RichText::new("Leave").color(Color32::WHITE).strong()).fill(pal.badge)).clicked() { gos.push(Go::LeaveHuddle) }
        });

        if let Some(p) = pick { self.pinned = Some(p) }
        if full_toggle {
            self.full = !self.full;
            ctx.send_viewport_cmd(egui::ViewportCommand::Fullscreen(self.full));
        }
        gos
    }

    /// One tile: the picture (a shared screen is never cropped), or the person's initials; a ring while they talk.
    fn draw(&self, ui: &mut egui::Ui, rect: Rect, t: &Tile, big: bool) -> egui::Response {
        let r = ui.interact(rect, ui.id().with(&t.key), Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand);
        let pal = crate::theme::pal(ui.visuals().dark_mode);
        let p = ui.painter_at(rect);
        p.rect_filled(rect, 12.0, if t.screen { pal.raised } else { pal.surface });
        p.rect_stroke(rect, 12.0, egui::Stroke::new(1.0, pal.border), egui::StrokeKind::Inside);
        match self.feeds.get(&t.key).filter(|f| !f.off) {
            Some(f) => {
                let (fw, fh) = (f.size[0] as f32, f.size[1] as f32);
                let (img, uv) = if t.screen || big {
                    let s = (rect.width() / fw).min(rect.height() / fh);
                    (Rect::from_center_size(rect.center(), vec2(fw * s, fh * s)), Rect::from_min_max(pos2(0.0, 0.0), pos2(1.0, 1.0)))
                } else { // a camera fills its tile: crop the long side
                    let s = (rect.width() / fw).max(rect.height() / fh);
                    let (cw, ch) = (rect.width() / (fw * s), rect.height() / (fh * s));
                    (rect, Rect::from_min_max(pos2((1.0 - cw) / 2.0, (1.0 - ch) / 2.0), pos2((1.0 + cw) / 2.0, (1.0 + ch) / 2.0)))
                };
                p.image(f.tex.id(), img, uv, Color32::WHITE);
            }
            None => {
                let size = (rect.height() * 0.4).clamp(36.0, 96.0);
                let at = Rect::from_center_size(rect.center(), vec2(size, size));
                ui.scope_builder(egui::UiBuilder::new().max_rect(at), |ui| slack::avatar(ui, &t.name, size, None, if t.screen { pal.raised } else { pal.surface }));
            }
        }
        if t.speaking { p.rect_stroke(rect, 12.0, egui::Stroke::new(3.0, pal.primary), egui::StrokeKind::Inside); }
        let label = if t.muted { format!("{} · muted", t.name) } else { t.name.clone() };
        let galley = p.layout_no_wrap(label, egui::FontId::proportional(13.0), pal.on);
        let tag = Rect::from_min_size(pos2(rect.left() + 8.0, rect.bottom() - 8.0 - galley.size().y - 4.0), galley.size() + vec2(16.0, 4.0));
        p.rect_filled(tag, 4.0, pal.chrome.gamma_multiply(0.8));
        p.galley(tag.min + vec2(8.0, 2.0), galley, pal.on);
        r
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shared_screen_takes_the_stage_unless_someone_picks_otherwise() {
        let keys: Vec<String> = ["1:camera", "2:camera", "2:screen"].map(String::from).to_vec();
        let screens = vec!["2:screen".to_string()];
        assert_eq!(focus_key(&keys, &screens, None).as_deref(), Some("2:screen")); // a share takes the stage
        assert_eq!(focus_key(&keys, &screens, Some("1:camera")).as_deref(), Some("1:camera")); // a pick wins over it
        assert_eq!(focus_key(&keys, &screens, Some("grid")), None); // "show everyone"
        assert_eq!(focus_key(&keys[..2], &[], None), None); // no share: the grid
        assert_eq!(focus_key(&keys[..1], &[], Some("2:camera")), None); // the picked person left
    }
}
