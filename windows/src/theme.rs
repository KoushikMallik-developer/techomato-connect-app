//! The web app's colours (src/theme.css: the "slack" theme for light, "dark" for dark), so the app looks like the web app.
use eframe::egui::{self, Color32};
use std::sync::atomic::{AtomicU8, Ordering};

pub struct Pal {
    pub chrome: Color32, // the top bar and the rail
    pub on: Color32,     // text and icons on the chrome and the sidebar: white on the dark ones, dark on the pale Light theme
    pub side: Color32, pub side_active: Color32, pub side_active_text: Color32, // the channel list
    pub bg: Color32, pub surface: Color32, pub raised: Color32, pub text: Color32, pub muted: Color32,
    pub border: Color32, pub field: Color32,
    pub primary: Color32, // send, create, save
    pub brand: Color32, // titles
    pub link: Color32, pub highlight: Color32, pub error_text: Color32, pub badge: Color32,
}

impl Pal {
    /// `on` at a given opacity (0..=255), for the dimmer text and the hover tints on the chrome and sidebar.
    pub fn ink(&self, alpha: u8) -> Color32 { self.on.gamma_multiply(alpha as f32 / 255.0) }
}

const fn c(rgb: u32) -> Color32 { Color32::from_rgb((rgb >> 16) as u8, (rgb >> 8) as u8, rgb as u8) }

/// The web app's themes, in the order Preferences lists them (src/theme.ts): id, name.
pub const THEMES: [(&str, &str); 4] = [("light", "Light"), ("slack", "Aubergine"), ("techomato", "Techomato"), ("dark", "Dark")];
static THEME: AtomicU8 = AtomicU8::new(0); // an index into THEMES

/// The colours for egui's light or dark look: Light and Aubergine are the light looks, Techomato and Dark the dark ones.
pub fn pal(dark: bool) -> Pal { pick(dark, THEME.load(Ordering::Relaxed)) }

/// The colours of one named theme, for the swatches in Preferences.
pub fn pal_of(id: &str) -> Pal {
    let i = THEMES.iter().position(|t| t.0 == id).unwrap_or(0) as u8;
    pick(matches!(id, "techomato" | "dark"), i)
}

fn pick(dark: bool, theme: u8) -> Pal {
    match (dark, theme) {
        (true, 2) => Pal { chrome: c(0x121316), on: c(0xFFFFFF), side: c(0x1A1B1F), side_active: c(0xC8452D), side_active_text: c(0xFFFFFF), bg: c(0x1A1D21), surface: c(0x222529), raised: c(0x27292D),
              text: c(0xD1D2D3), muted: c(0xABABAD), border: c(0x35373B), field: c(0x737578), primary: c(0xC8452D), brand: c(0xC8452D),
              link: c(0xF0806A), highlight: c(0xC8452D), error_text: c(0xF4729A), badge: c(0xC8452D) },
        (true, _) => Pal { chrome: c(0x1A1D21), on: c(0xFFFFFF), side: c(0x19171D), side_active: c(0x1164A3), side_active_text: c(0xFFFFFF), bg: c(0x1A1D21), surface: c(0x222529), raised: c(0x27292D),
              text: c(0xD1D2D3), muted: c(0xABABAD), border: c(0x35373B), field: c(0x737578), primary: c(0x007A5A), brand: c(0x1164A3),
              link: c(0x1D9BD1), highlight: c(0x1164A3), error_text: c(0xF4729A), badge: c(0xCD2553) },
        (false, 1) => Pal { chrome: c(0x3F0E40), on: c(0xFFFFFF), side: c(0x4A154B), side_active: c(0xEDE8ED), side_active_text: c(0x39063A), bg: c(0xFFFFFF), surface: c(0xFFFFFF), raised: c(0xF8F8F8),
              text: c(0x1D1C1D), muted: c(0x616061), border: c(0xDDDDDD), field: c(0x8D8D8D), primary: c(0x007A5A), brand: c(0x611F69),
              link: c(0x1264A3), highlight: c(0x1164A3), error_text: c(0xE01E5A), badge: c(0xCD2553) },
        (false, _) => Pal { chrome: c(0xEBEAEB), on: c(0x1D1C1D), side: c(0xF8F8F8), side_active: c(0xC8452D), side_active_text: c(0xFFFFFF), bg: c(0xFFFFFF), surface: c(0xFFFFFF), raised: c(0xF8F8F8),
              text: c(0x1D1C1D), muted: c(0x616061), border: c(0xDDDDDD), field: c(0x8D8D8D), primary: c(0x007A5A), brand: c(0xC8452D),
              link: c(0xB03A26), highlight: c(0xB03A26), error_text: c(0xE01E5A), badge: c(0xCD2553) },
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

/// Windows 11: colours the title bar like the app's top bar. Older Windows ignores this and keeps its own bar.
#[cfg(windows)]
pub fn title_bar(frame: &eframe::Frame, p: &Pal) -> bool {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    #[link(name = "dwmapi")]
    extern "system" { fn DwmSetWindowAttribute(hwnd: isize, attr: u32, value: *const u32, size: u32) -> i32; }
    let Ok(handle) = frame.window_handle() else { return false };
    let RawWindowHandle::Win32(w) = handle.as_raw() else { return false };
    let colorref = |c: Color32| c.r() as u32 | (c.g() as u32) << 8 | (c.b() as u32) << 16;
    let (dark, caption, text) = (p.on.r() > 128, colorref(p.chrome), colorref(p.on));
    let dark = dark as u32;
    // 20: dark caption buttons, 35: bar colour, 36: title text colour
    for (attr, value) in [(20u32, &dark), (35, &caption), (36, &text)] { unsafe { DwmSetWindowAttribute(w.hwnd.get(), attr, value, 4) }; }
    true
}
#[cfg(not(windows))]
pub fn title_bar(_: &eframe::Frame, _: &Pal) -> bool { true }

/// A green call-to-action button, as the web app's Send, Create and Save.
pub fn primary(ctx: &egui::Context, text: impl Into<String>) -> egui::Button<'static> {
    let p = pal(ctx.global_style().visuals.dark_mode);
    egui::Button::new(egui::RichText::new(text.into()).color(Color32::WHITE).strong()).fill(p.primary)
}

/// Settings kept on this computer: the colour theme (an id from THEMES) and whether to show desktop notifications.
#[derive(Clone, Debug, PartialEq)]
pub struct Prefs { pub theme: String, pub notify: bool, pub previews: bool }

impl Default for Prefs { fn default() -> Self { Prefs { theme: "light".into(), notify: true, previews: true } } }

impl Prefs {
    pub fn parse(text: &str) -> Prefs {
        let mut p = Prefs::default();
        for line in text.lines() {
            match line.split_once('=') {
                Some(("theme", v)) if THEMES.iter().any(|t| t.0 == v) => p.theme = v.into(), // an old "system" falls back to the default
                Some(("notify", v)) => p.notify = v != "0",
                Some(("previews", v)) => p.previews = v != "0",
                _ => {}
            }
        }
        p
    }
    pub fn text(&self) -> String { format!("theme={}\nnotify={}\npreviews={}\n", self.theme, if self.notify { 1 } else { 0 }, if self.previews { 1 } else { 0 }) }
    fn path() -> Option<std::path::PathBuf> { std::env::var_os("APPDATA").map(|d| std::path::Path::new(&d).join("techomato-connect").join("prefs.txt")) }
    pub fn load() -> Prefs { Self::path().and_then(|p| std::fs::read_to_string(p).ok()).map(|t| Self::parse(&t)).unwrap_or_default() }
    pub fn save(&self) {
        if let Some(p) = Self::path() { if let Some(d) = p.parent() { let _ = std::fs::create_dir_all(d); } let _ = std::fs::write(p, self.text()); }
    }
    /// The sign-in page is always Light, whatever theme the person picked; signing in applies their theme again.
    pub fn sign_in_look(ctx: &egui::Context) {
        if THEME.load(Ordering::Relaxed) != 0 { Prefs::default().apply(ctx) }
    }
    pub fn apply(&self, ctx: &egui::Context) {
        THEME.store(THEMES.iter().position(|t| t.0 == self.theme).unwrap_or(0) as u8, Ordering::Relaxed);
        ctx.set_theme(if matches!(self.theme.as_str(), "dark" | "techomato") { egui::ThemePreference::Dark } else { egui::ThemePreference::Light });
        apply(ctx); // egui's styles take their colours from pal()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefs_round_trip_and_ignore_junk() {
        let p = Prefs { theme: "dark".into(), notify: false, previews: false };
        assert_eq!(Prefs::parse(&p.text()), p);
        assert_eq!(Prefs::parse("theme=neon\nbogus"), Prefs::default());
    }

    #[test]
    fn dark_and_light_differ_and_share_the_green() {
        assert_ne!(pal(true).bg, pal(false).bg);
        assert_eq!(pal(true).primary, pal(false).primary);
        assert_eq!(pal(false).side, c(0xF8F8F8)); // the default theme is the pale Light one
    }

    #[test]
    fn every_theme_has_its_own_look() {
        for (i, (id, _)) in THEMES.iter().enumerate() {
            let dark = matches!(*id, "dark" | "techomato");
            let p = pick(dark, i as u8);
            assert_ne!(p.text, p.bg, "{id}");
            assert_ne!(p.on, p.chrome, "{id}: the chrome's ink must show on it");
        }
    }
}
