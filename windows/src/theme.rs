//! The web app's colours (src/theme.css: the "slack" theme for light, "dark" for dark), so the app looks like the web app.
use eframe::egui::{self, Color32};

pub struct Pal {
    pub chrome: Color32, // the top bar and the rail
    pub side: Color32, pub side_active: Color32, pub side_active_text: Color32, // the channel list
    pub bg: Color32, pub surface: Color32, pub raised: Color32, pub text: Color32, pub muted: Color32,
    pub border: Color32, pub field: Color32,
    pub primary: Color32, // send, create, save
    pub brand: Color32, // titles
    pub link: Color32, pub highlight: Color32, pub error_text: Color32, pub badge: Color32,
}

const fn c(rgb: u32) -> Color32 { Color32::from_rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8) }

pub fn pal(dark: bool) -> Pal {
    if dark {
        Pal { chrome: c(0x1A1D21), side: c(0x19171D), side_active: c(0x1164A3), side_active_text: c(0xFFFFFF), bg: c(0x1A1D21), surface: c(0x222529), raised: c(0x27292D),
              text: c(0xD1D2D3), muted: c(0xABABAD), border: c(0x35373B), field: c(0x737578), primary: c(0x007A5A), brand: c(0x1164A3),
              link: c(0x1D9BD1), highlight: c(0x1164A3), error_text: c(0xF4729A), badge: c(0xCD2553) }
    } else {
        Pal { chrome: c(0x3F0E40), side: c(0x4A154B), side_active: c(0xEDE8ED), side_active_text: c(0x39063A), bg: c(0xFFFFFF), surface: c(0xFFFFFF), raised: c(0xF8F8F8),
              text: c(0x1D1C1D), muted: c(0x616061), border: c(0xDDDDDD), field: c(0x8D8D8D), primary: c(0x007A5A), brand: c(0x611F69),
              link: c(0x1264A3), highlight: c(0x1164A3), error_text: c(0xE01E5A), badge: c(0xCD2553) }
    }
}

/// Paints egui's light and dark looks in those colours.
pub fn apply(ctx: &egui::Context) {
    ctx.all_styles_mut(|style| {
        use egui::{FontFamily::Proportional, FontId, TextStyle::*};
        for (s, size) in [(Body, 15.0), (Button, 15.0), (Small, 12.5), (Heading, 22.0)] { style.text_styles.insert(s, FontId::new(size, Proportional)); }
        style.text_styles.insert(Monospace, FontId::new(14.0, egui::FontFamily::Monospace));
        style.spacing.item_spacing = egui::vec2(8.0, 6.0);
        style.spacing.button_padding = egui::vec2(12.0, 6.0);
        let v = &mut style.visuals;
        let p = pal(v.dark_mode);
        v.panel_fill = p.bg;
        for w in [&mut v.widgets.noninteractive, &mut v.widgets.inactive, &mut v.widgets.hovered, &mut v.widgets.active, &mut v.widgets.open] { w.corner_radius = 6.0.into() }
        v.window_corner_radius = 10.0.into();
        v.window_fill = p.surface;
        v.extreme_bg_color = p.surface; // text fields
        v.faint_bg_color = p.raised;
        v.weak_text_color = Some(p.muted);
        v.hyperlink_color = p.link;
        v.error_fg_color = p.error_text;
        v.selection.bg_fill = p.highlight;
        v.selection.stroke.color = Color32::WHITE;
        v.widgets.noninteractive.bg_stroke.color = p.border;
        for w in [&mut v.widgets.noninteractive, &mut v.widgets.inactive, &mut v.widgets.hovered, &mut v.widgets.active] { w.fg_stroke.color = p.text }
        v.widgets.inactive.bg_stroke = egui::Stroke::new(1.0, p.field);
        v.widgets.inactive.weak_bg_fill = p.raised;
        for w in [&mut v.widgets.hovered, &mut v.widgets.active] { w.weak_bg_fill = p.border; w.bg_fill = p.border }
    });
}

/// A green call-to-action button, as the web app's Send, Create and Save.
pub fn primary(ctx: &egui::Context, text: impl Into<String>) -> egui::Button<'static> {
    let p = pal(ctx.global_style().visuals.dark_mode);
    egui::Button::new(egui::RichText::new(text.into()).color(Color32::WHITE).strong()).fill(p.primary)
}

/// Settings kept on this computer: the colour theme ("system", "light" or "dark") and whether to show desktop notifications.
#[derive(Clone, Debug, PartialEq)]
pub struct Prefs { pub theme: String, pub notify: bool }

impl Default for Prefs { fn default() -> Self { Prefs { theme: "light".into(), notify: true } } }

impl Prefs {
    pub fn parse(text: &str) -> Prefs {
        let mut p = Prefs::default();
        for line in text.lines() {
            match line.split_once('=') {
                Some(("theme", v)) if ["system", "light", "dark"].contains(&v) => p.theme = v.into(),
                Some(("notify", v)) => p.notify = v != "0",
                _ => {}
            }
        }
        p
    }
    pub fn text(&self) -> String { format!("theme={}\nnotify={}\n", self.theme, if self.notify { 1 } else { 0 }) }
    fn path() -> Option<std::path::PathBuf> { std::env::var_os("APPDATA").map(|d| std::path::Path::new(&d).join("techomato-connect").join("prefs.txt")) }
    pub fn load() -> Prefs { Self::path().and_then(|p| std::fs::read_to_string(p).ok()).map(|t| Self::parse(&t)).unwrap_or_default() }
    pub fn save(&self) {
        if let Some(p) = Self::path() { if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); } let _ = std::fs::write(p, self.text()); }
    }
    pub fn apply(&self, ctx: &egui::Context) {
        ctx.set_theme(match self.theme.as_str() { "light" => egui::ThemePreference::Light, "dark" => egui::ThemePreference::Dark, _ => egui::ThemePreference::System });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefs_round_trip_and_ignore_junk() {
        let p = Prefs { theme: "dark".into(), notify: false };
        assert_eq!(Prefs::parse(&p.text()), p);
        assert_eq!(Prefs::parse("theme=neon\nbogus"), Prefs::default());
    }

    #[test]
    fn dark_and_light_differ_and_share_the_green() {
        assert_ne!(pal(true).bg, pal(false).bg);
        assert_eq!(pal(true).primary, pal(false).primary);
        assert_eq!(pal(false).side, c(0x4A154B));
    }
}
