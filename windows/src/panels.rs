//! Screens for finding and managing conversations: new message, new channel, channel browser,
//! quick switcher, search, and the details panel (topic, settings, members, pins, bookmarks).
use super::*;
use api::Bookmark;
use crate::{library, theme};

pub enum Dialog {
    NewDm { picked: HashSet<i64>, filter: String },
    AddPeople { conversation: i64, picked: HashSet<i64>, filter: String },
    NewChannel { name: String, topic: String, private: bool },
    Browse { list: Option<Vec<Conversation>>, filter: String },
    Switcher { query: String },
    Search { query: String, results: Option<Vec<Message>>, waiting: bool },
    Bookmark { title: String, url: String },
    Archive(i64),
    Confirm { text: String, then: Option<Go> }, // asks before a Go that cannot be undone
    Profile { name: String, title: String, status: String, emoji: String, clear: String },
    Card(i64),
    People { filter: String },
    Preferences,
    Shortcuts,
    Update,
    Forward { message: Message, filter: String, to: Option<i64>, note: String },
    Groups { handle: String, name: String },
    Sections { new: String, edits: HashMap<i64, String> },
    NewSection { name: String },
    When(library::Later),
}

/// Something a screen here wants done; `App::go` does it off the UI thread.
pub enum Go {
    Dm(Vec<i64>),
    Channel { name: String, topic: String, private: bool },
    Join(i64),
    Leave(i64),
    Archive(i64),
    AddPeople(i64, Vec<i64>),
    NewDm,
    Prefs(i64, serde_json::Value),
    Topic(i64, String),
    AddBookmark(i64, String, String),
    DelBookmark(i64, i64),
    Unpin(i64, i64),
    Open(i64),
    Search(String),
    LoadBrowse,
    LoadLists,
    Unsave(i64),
    DelReminder(i64),
    DelScheduled(i64),
    SendScheduled(i64),
    OpenThread(Message),
    Remind(i64, String),
    Ask(library::Later), // opens the "when?" picker
    Reschedule(i64, String),
    CheckUpdate(bool), // true when the person asked, so the answer is shown even if there is nothing new
    InstallUpdate(String),
    Pause(Option<String>), // pause notifications until then, or resume
    SetPreviews(bool),
    MoreFiles(i64), // older files than this id
    ConvFiles(i64), // the files of one conversation
    SaveFile(FileRef),
    Forward { message: Message, to: i64, note: String },
    Away(bool),
    Schedule { conversation: i64, body: String, parent: Option<i64>, at: String },
    SaveProfile { name: String, title: String, status: String, emoji: String, expires: Option<String>, keep_expiry: bool },
    Profile(i64), // open someone's profile card
    EditProfile,
    PickAvatar,
    RemoveAvatar,
    SetTheme(String),
    SetNotify(bool),
    LoadGroups,
    NewGroup(String, String),
    DelGroup(i64),
    GroupMember(i64, i64, bool),
    NewSection(String),
    RenameSection(i64, String),
    DelSection(i64),
    SetSection(i64, Option<i64>),
    StartHuddle(i64),
    LeaveHuddle,
    SignOut,
    Sure(Box<Go>), // a Go the person has confirmed
    MuteHuddle(bool),
    CameraHuddle(bool),
    ShareHuddle(bool),
    StartVideoHuddle(i64),
    AcceptRing(i64),
    DeclineRing(i64),
}

/// The sidebar's blocks in order: my sections, then the rest of the channels, then the rest of the direct messages.
/// Each holds indexes into `conversations`.
pub fn blocks(conversations: &[Conversation], sections: &[api::Section]) -> Vec<(String, Vec<usize>)> {
    let known = |c: &Conversation| c.section_id.is_some_and(|id| sections.iter().any(|s| s.id == id));
    let mut out: Vec<(String, Vec<usize>)> = sections.iter()
        .map(|sec| (sec.name.clone(), conversations.iter().enumerate().filter(|(_, c)| c.section_id == Some(sec.id)).map(|(i, _)| i).collect()))
        .collect();
    for (heading, channels) in [("Channels", true), ("Direct messages", false)] {
        out.push((heading.into(), conversations.iter().enumerate().filter(|(_, c)| !known(c) && (c.kind == "channel") == channels).map(|(i, _)| i).collect()));
    }
    out
}

/// "# general" for a channel; the other people's names for a direct message.
pub fn conv_name(c: &Conversation, me: i64, people: &HashMap<i64, String>) -> String {
    match (&c.kind[..], &c.name) {
        ("channel", Some(n)) => format!("# {n}"),
        _ => {
            let others = c.member_ids.iter().filter(|&&id| id != me).filter_map(|id| people.get(id)).cloned().collect::<Vec<_>>().join(", ");
            if others.is_empty() { "Just me".into() } else { others }
        }
    }
}

/// What the server accepts as a channel name: lower case letters, digits, "-" and "_".
pub fn channel_name(raw: &str) -> String {
    raw.trim().to_lowercase().chars().map(|c| if c == ' ' { '-' } else { c })
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').take(80).collect()
}

/// The first `n` characters of a message, on one line.
pub fn snippet(s: &str, n: usize) -> String {
    let one: String = s.chars().map(|c| if c == '\n' { ' ' } else { c }).collect();
    if one.chars().count() <= n { one } else { one.chars().take(n).collect::<String>() + "…" }
}

/// A modal, as the web's: a surface card with the title and a close button on top, then the content with the same side padding.
/// The app behind is dimmed and cannot be clicked. Only Esc (in `dialogs`), the close button or a button inside closes it,
/// so a stray click outside does not lose what was typed. Returns false when the close button was used.
fn window(ctx: &egui::Context, title: &str, add: impl FnOnce(&mut egui::Ui)) -> bool { window_w(ctx, title, 520.0, add) }

pub(crate) fn window_w(ctx: &egui::Context, title: &str, width: f32, add: impl FnOnce(&mut egui::Ui)) -> bool {
    let (id, open) = (egui::Id::new(("dialog", title)), egui::Id::new("open_dialog"));
    let fresh = ctx.data(|d| d.get_temp::<egui::Id>(open)) != Some(id);
    ctx.data_mut(|d| { d.insert_temp(open, id); d.insert_temp(egui::Id::new("fresh_dialog"), fresh); });
    let pal = crate::theme::pal(ctx.global_style().visuals.dark_mode);
    let frame = egui::Frame::new().fill(pal.surface).corner_radius(8.0).stroke(egui::Stroke::new(1.0, pal.border)).inner_margin(0.0)
        .shadow(egui::Shadow { offset: [0, 8], blur: 28, spread: 0, color: egui::Color32::from_black_alpha(90) });
    let mut keep = true;
    let width = width.min(ctx.content_rect().width() - 48.0);
    egui::Modal::new(id).frame(frame).show(ctx, |ui| {
        ui.set_width(width);
        egui::Frame::new().inner_margin(egui::Margin { left: 28, right: 16, top: 18, bottom: 10 }).show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label(crate::slack::black(title, 22.0));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if crate::slack::icon_button(ui, "close", 16.0, pal.muted, "Close").clicked() { keep = false }
                });
            });
        });
        egui::Frame::new().inner_margin(egui::Margin { left: 28, right: 28, top: 0, bottom: 24 }).show(ui, |ui| {
            ui.spacing_mut().item_spacing.y = 8.0;
            ui.spacing_mut().interact_size.y = 34.0; // the web's fields and buttons are 36 px tall
            ui.visuals_mut().selection.stroke = egui::Stroke::new(1.5, pal.link); // a focused field gets the web's red outline
            add(ui);
        });
    });
    keep
}

/// A tall dialog with tabs, as the web's `.dialog.wide`: title, tabs over a rule, then a raised page of fixed height.
pub(crate) fn window_tabs(ctx: &egui::Context, title: &str, labels: &[String], tab: &mut usize, add: impl FnOnce(&mut egui::Ui, usize)) -> bool {
    let (id, open) = (egui::Id::new(("dialog", title)), egui::Id::new("open_dialog"));
    let fresh = ctx.data(|d| d.get_temp::<egui::Id>(open)) != Some(id);
    ctx.data_mut(|d| { d.insert_temp(open, id); d.insert_temp(egui::Id::new("fresh_dialog"), fresh); });
    let pal = crate::theme::pal(ctx.global_style().visuals.dark_mode);
    let frame = egui::Frame::new().fill(pal.surface).corner_radius(8.0).stroke(egui::Stroke::new(1.0, pal.border)).inner_margin(0.0)
        .shadow(egui::Shadow { offset: [0, 8], blur: 28, spread: 0, color: egui::Color32::from_black_alpha(90) });
    let mut keep = true;
    let width = 580.0_f32.min(ctx.content_rect().width() - 48.0);
    let height = 640.0_f32.min(ctx.content_rect().height() * 0.85);
    egui::Modal::new(id).frame(frame).show(ctx, |ui| {
        ui.set_width(width);
        ui.spacing_mut().item_spacing.y = 0.0;
        ui.visuals_mut().selection.stroke = egui::Stroke::new(1.5, pal.link);
        let top = ui.cursor().top();
        egui::Frame::new().inner_margin(egui::Margin { left: 28, right: 16, top: 18, bottom: 14 }).show(ui, |ui| {
            ui.horizontal(|ui| {
                ui.label(crate::slack::black(title, 22.0));
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    if crate::slack::icon_button(ui, "close", 16.0, pal.muted, "Close").clicked() { keep = false }
                });
            });
        });
        egui::Frame::new().inner_margin(egui::Margin { left: 28, right: 28, top: 0, bottom: 0 }).show(ui, |ui| tabs(ui, labels, tab));
        let now = *tab;
        let rule = ui.cursor().top();
        ui.painter().hline(ui.max_rect().x_range(), rule, egui::Stroke::new(1.0, pal.border));
        let body_h = (height - (rule - top)).max(120.0);
        egui::Frame::new().fill(pal.raised).inner_margin(egui::Margin { left: 28, right: 28, top: 20, bottom: 20 })
            .corner_radius(egui::CornerRadius { nw: 0, ne: 0, sw: 8, se: 8 }).show(ui, |ui| {
                ui.set_min_size(egui::vec2(width - 56.0, body_h - 40.0));
                egui::ScrollArea::vertical().max_height(body_h - 40.0).auto_shrink([false, false]).show(ui, |ui| { ui.spacing_mut().item_spacing.y = 10.0; add(ui, now) });
            });
    });
    keep
}

/// Tabs with an underline under the open one, as the web's `.tabs`. `labels` may carry a count already.
pub fn tabs(ui: &mut egui::Ui, labels: &[String], open: &mut usize) {
    let pal = crate::theme::pal(ui.visuals().dark_mode);
    ui.horizontal(|ui| {
        ui.spacing_mut().item_spacing.x = 20.0;
        for (i, l) in labels.iter().enumerate() {
            let on = *open == i;
            let r = ui.add(egui::Label::new(egui::RichText::new(l).font(egui::FontId::new(14.0, crate::slack::bold_family())).color(if on { pal.text } else { pal.muted })).sense(egui::Sense::click()))
                .on_hover_cursor(egui::CursorIcon::PointingHand);
            if on { let y = r.rect.bottom() + 5.0; ui.painter().line_segment([egui::pos2(r.rect.left(), y), egui::pos2(r.rect.right(), y)], egui::Stroke::new(3.0, pal.link)); }
            if r.clicked() { *open = i }
        }
    });
    ui.add_space(6.0);
}

/// A bordered box on the raised background, as the web's `.box` and `.entry`: settings groups and list rows.
pub fn card<R>(ui: &mut egui::Ui, add: impl FnOnce(&mut egui::Ui) -> R) -> R {
    let pal = crate::theme::pal(ui.visuals().dark_mode);
    let r = egui::Frame::new().fill(pal.bg).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(8.0).inner_margin(egui::Margin::symmetric(14, 12))
        .show(ui, |ui| { ui.set_width(ui.available_width()); add(ui) }).inner;
    ui.add_space(8.0);
    r
}

/// Puts the cursor in a dialog's first field on the frame it opens, and not again after a click elsewhere.
fn first_focus(ui: &egui::Ui, field: &egui::Response) {
    if ui.data(|d| d.get_temp::<bool>(egui::Id::new("fresh_dialog"))).unwrap_or(false) { field.request_focus(); }
}

fn picker(ui: &mut egui::Ui, people: &HashMap<i64, String>, me: i64, skip: &[i64], picked: &mut HashSet<i64>, filter: &mut String) {
    let r = ui.add(egui::TextEdit::singleline(filter).hint_text("Search by name").desired_width(f32::INFINITY));
    first_focus(ui, &r);
    let f = filter.to_lowercase();
    let mut list: Vec<(&i64, &String)> = people.iter().filter(|(id, n)| **id != me && !skip.contains(id) && n.to_lowercase().contains(&f)).collect();
    list.sort_by_key(|(_, n)| n.to_lowercase());
    let pal = crate::theme::pal(ui.visuals().dark_mode);
    egui::Frame::new().stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(6.0).inner_margin(egui::Margin::symmetric(12, 8)).show(ui, |ui| {
        ui.set_width(ui.available_width());
        if list.is_empty() { ui.label(format!("No one matches “{filter}”.")); }
        egui::ScrollArea::vertical().max_height(240.0).show(ui, |ui| {
            for (id, name) in list {
                let mut on = picked.contains(id);
                if ui.checkbox(&mut on, name).changed() { if on { picked.insert(*id); } else { picked.remove(id); } }
            }
        });
    });
}

/// Draws the open dialog, if any, and returns what the person asked for.
pub fn dialogs(ctx: &egui::Context, s: &mut Session) -> Vec<Go> {
    let mut go = vec![];
    let Some(mut d) = s.dialog.take() else { return go };
    let esc = ctx.input(|i| i.key_pressed(egui::Key::Escape));
    let mut done = false; // an action was chosen: close
    let mut scheduled = None; // a message left the composer for later
    let (me, people, conversations) = (s.me.id, &s.people, &s.conversations);
    let keep = match &mut d {
        Dialog::NewDm { picked, filter } => window(ctx, "New message", |ui| {
            ui.horizontal(|ui| { ui.label(crate::slack::bold("People", 15.0)); ui.colored_label(crate::theme::pal(ui.visuals().dark_mode).muted, "(up to 8)"); });
            picker(ui, people, me, &[], picked, filter);
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add_enabled((1..=8).contains(&picked.len()), theme::primary(ctx, "Start conversation")).clicked() {
                    go.push(Go::Dm(picked.iter().copied().collect()));
                    done = true;
                }
            }));
        }),
        Dialog::AddPeople { conversation, picked, filter } => window(ctx, "Add people", |ui| {
            let members = conversations.iter().find(|c| c.id == *conversation).map(|c| c.member_ids.clone()).unwrap_or_default();
            ui.label(crate::slack::bold("Add people", 15.0));
            picker(ui, people, me, &members, picked, filter);
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add_enabled(!picked.is_empty(), theme::primary(ctx, "Invite")).clicked() {
                    go.push(Go::AddPeople(*conversation, picked.iter().copied().collect()));
                    done = true;
                }
            }));
        }),
        Dialog::NewChannel { name, topic, private } => window(ctx, "New channel", |ui| {
            ui.label(crate::slack::bold("Name", 15.0));
            let r = ui.add(egui::TextEdit::singleline(name).hint_text("e.g. design-team").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            let clean = channel_name(name);
            if clean != *name && !name.is_empty() { ui.weak(format!("It will be called #{clean}")); }
            ui.label(crate::slack::bold("Topic (optional)", 15.0));
            ui.add(egui::TextEdit::singleline(topic).desired_width(f32::INFINITY));
            ui.checkbox(private, "Private: only people you add can see it");
            if ui.add_enabled(!clean.is_empty(), theme::primary(ctx, "Create")).clicked() {
                go.push(Go::Channel { name: clean, topic: topic.trim().into(), private: *private });
                done = true;
            }
        }),
        Dialog::Browse { list, filter } => window(ctx, "Browse channels", |ui| {
            let r = ui.add(egui::TextEdit::singleline(filter).hint_text("Filter").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            let f = filter.to_lowercase();
            let Some(list) = list else { ui.weak("Loading…"); return };
            if list.iter().all(|c| conversations.iter().any(|m| m.id == c.id)) && f.is_empty() { ui.colored_label(crate::theme::pal(ui.visuals().dark_mode).muted, "You are in every public channel."); }
            egui::ScrollArea::vertical().max_height(320.0).show(ui, |ui| {
                for c in list.iter().filter(|c| c.name.as_deref().unwrap_or("").contains(&f)) {
                    ui.horizontal(|ui| {
                        ui.strong(format!("# {}", c.name.as_deref().unwrap_or("")));
                        ui.weak(format!("{} members", c.member_count.unwrap_or(c.member_ids.len() as i64)));
                        let joined = conversations.iter().any(|m| m.id == c.id);
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui.button(if joined { "Open" } else { "Join" }).clicked() {
                                go.push(if joined { Go::Open(c.id) } else { Go::Join(c.id) });
                                done = true;
                            }
                        });
                    });
                    if let Some(t) = c.topic.as_deref().filter(|t| !t.is_empty()) { ui.weak(t); }
                    ui.separator();
                }
            });
        }),
        Dialog::Switcher { query } => window(ctx, "Quick switcher", |ui| {
            let pal = crate::theme::pal(ui.visuals().dark_mode);
            let r = ui.add(egui::TextEdit::singleline(query).hint_text("Where would you like to go?").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            ui.add_space(6.0);
            let q = query.to_lowercase();
            let enter = ui.input(|i| i.key_pressed(egui::Key::Enter));
            // channels and conversations, then the people you have no direct message with yet
            let mut hits: Vec<(Go, String, bool)> = conversations.iter().map(|c| (Go::Open(c.id), conv_name(c, me, people), c.kind == "channel")).collect();
            let has_dm: HashSet<i64> = conversations.iter().filter(|c| c.kind == "dm").flat_map(|c| c.member_ids.iter().copied()).collect();
            let mut others: Vec<(i64, &String)> = people.iter().filter(|(id, _)| **id != me && !has_dm.contains(id)).map(|(id, n)| (*id, n)).collect();
            others.sort_by_key(|(_, n)| n.to_lowercase());
            hits.extend(others.into_iter().map(|(id, n)| (Go::Dm(vec![id]), n.clone(), false)));
            hits.retain(|(_, n, _)| n.to_lowercase().contains(&q));
            for (i, (what, name, channel)) in hits.into_iter().take(8).enumerate() {
                let sel = i == 0;
                let (rect, resp) = ui.allocate_exact_size(egui::vec2(ui.available_width(), 34.0), egui::Sense::click());
                if sel { ui.painter().rect_filled(rect, 6.0, pal.side_active); } else if resp.hovered() { ui.painter().rect_filled(rect, 6.0, pal.raised); }
                let ink = if sel { pal.side_active_text } else { pal.text };
                let font = if sel { egui::FontId::new(15.0, crate::slack::bold_family()) } else { egui::FontId::proportional(15.0) };
                ui.painter().text(rect.left_center() + egui::vec2(12.0, 0.0), egui::Align2::LEFT_CENTER, &name, font, ink);
                if !channel { ui.painter().text(rect.right_center() - egui::vec2(10.0, 0.0), egui::Align2::RIGHT_CENTER, "Direct message", egui::FontId::proportional(13.0), if sel { pal.side_active_text } else { pal.muted }); }
                if resp.clicked() || (sel && enter) { go.push(what); done = true }
            }
        }),
        Dialog::Search { .. } => true, // drawn in the middle of the window by `library::search_view`
        Dialog::Bookmark { title, url } => window(ctx, "Add bookmark", |ui| {
            ui.label(crate::slack::bold("Name", 15.0));
            let r = ui.add(egui::TextEdit::singleline(title).desired_width(f32::INFINITY));
            first_focus(ui, &r);
            ui.label(crate::slack::bold("Web address", 15.0));
            ui.add(egui::TextEdit::singleline(url).hint_text("https://…").desired_width(f32::INFINITY));
            if ui.add_enabled(!title.trim().is_empty() && !url.trim().is_empty(), theme::primary(ctx, "Add")).clicked() {
                if let Some(id) = s.open { go.push(Go::AddBookmark(id, title.trim().into(), url.trim().into())); }
                done = true;
            }
        }),
        Dialog::Profile { name, title, status, emoji, clear } => window_w(ctx, "Edit your profile", 580.0, |ui| library::profile(ui, ctx, s, name, title, status, emoji, clear, &mut go, &mut done)),
        Dialog::Card(id) => window(ctx, "Profile", |ui| library::card(ui, ctx, s, *id, &mut go, &mut done)),
        Dialog::People { filter } => window(ctx, "People", |ui| library::people(ui, s, filter, &mut go, &mut done)),
        Dialog::Forward { message, filter, to, note } => window(ctx, "Forward message", |ui| {
            let pal = crate::theme::pal(ui.visuals().dark_mode);
            ui.label(crate::slack::bold("Forward to", 15.0));
            let r = ui.add(egui::TextEdit::singleline(filter).hint_text("Search for a channel or person").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            let needle = filter.trim().to_lowercase();
            let mut rows: Vec<(String, i64)> = s.conversations.iter().filter(|c| c.archived_at.is_none())
                .map(|c| (conv_name(c, s.me.id, &s.people), c.id)).filter(|(n, _)| n.to_lowercase().contains(&needle)).collect();
            rows.sort_by_key(|(n, _)| n.to_lowercase());
            egui::Frame::new().stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(6.0).inner_margin(egui::Margin::symmetric(12, 6)).show(ui, |ui| {
                ui.set_width(ui.available_width());
                egui::ScrollArea::vertical().max_height(150.0).show(ui, |ui| {
                    for (name, id) in rows.iter().take(50) { if ui.radio(*to == Some(*id), name).clicked() { *to = Some(*id) } }
                    if rows.is_empty() { ui.colored_label(pal.muted, "No conversation matches."); }
                });
            });
            ui.add_space(8.0);
            ui.label(crate::slack::bold("Add a message", 15.0));
            ui.add(egui::TextEdit::multiline(note).hint_text("Optional").desired_rows(2).desired_width(f32::INFINITY));
            ui.add_space(8.0);
            ui.horizontal(|ui| { // the quoted message: a grey bar on the left, as the web
                let (bar, _) = ui.allocate_exact_size(egui::vec2(3.0, 22.0), egui::Sense::hover());
                ui.painter().rect_filled(bar, 1.5, pal.border);
                ui.label(if message.body.is_empty() { "(a file)".to_string() } else { snippet(&message.body, 280) });
            });
            ui.add_space(10.0);
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add_enabled(to.is_some(), theme::primary(ctx, "Forward")).clicked() {
                    if let Some(t) = *to { go.push(Go::Forward { message: message.clone(), to: t, note: note.clone() }); done = true }
                }
                if ui.button("Cancel").clicked() { done = true }
            }));
        }),
        Dialog::Update => window_w(ctx, "Software update", 520.0, |ui| library::update(ui, ctx, &s.update, &mut go, &mut done)),
        Dialog::Shortcuts => window_w(ctx, "Keyboard shortcuts", 520.0, |ui| library::shortcuts(ui)),
        Dialog::Preferences => window_w(ctx, "Preferences", 580.0, |ui| library::preferences(ui, &s.prefs, &mut go)),
        Dialog::Groups { handle, name } => window(ctx, "People groups", |ui| library::groups(ui, ctx, s, handle, name, &mut go)),
        Dialog::NewSection { name } => window(ctx, "Create a section", |ui| {
            ui.label(crate::slack::bold("Name", 15.0));
            let r = ui.add(egui::TextEdit::singleline(name).hint_text("e.g. Projects").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            let ok = !name.trim().is_empty();
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add_enabled(ok, theme::primary(ctx, "Create")).clicked() || (ok && r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter))) {
                    go.push(Go::NewSection(name.trim().into()));
                    done = true;
                }
                if ui.button("Cancel").clicked() { done = true }
            }));
        }),
        Dialog::Sections { new, edits } => window(ctx, "Sidebar sections", |ui| library::sections(ui, ctx, &s.sections, new, edits, &mut go)),
        Dialog::When(later) => window(ctx, match later { library::Later::Remind(_) => "Remind me about this", library::Later::Pause => "Pause notifications", library::Later::Reschedule(_) => "Reschedule message", _ => "Send this later" }, |ui| {
            let presets = if matches!(later, library::Later::Pause) { text::pause_presets(chrono::Local::now()) } else { text::presets(chrono::Local::now()) };
            if let Some(at) = library::pick_time(ui, presets) {
                go.push(match later {
                    library::Later::Pause => Go::Pause(Some(at)),
                    library::Later::Reschedule(id) => Go::Reschedule(*id, at),
                    library::Later::Remind(id) => Go::Remind(*id, at),
                    library::Later::Schedule { conversation, body, parent } => { scheduled = Some(*conversation); Go::Schedule { conversation: *conversation, body: body.clone(), parent: *parent, at } }
                });
                done = true;
            }
        }),
        Dialog::Confirm { text, then } => window(ctx, "Are you sure?", |ui| {
            ui.label(text.as_str());
            ui.add_space(8.0);
            ui.horizontal(|ui| {
                if ui.add(egui::Button::new(egui::RichText::new("Yes").color(egui::Color32::WHITE).strong()).fill(crate::theme::pal(ui.visuals().dark_mode).badge)).clicked() {
                    if let Some(g) = then.take() { go.push(Go::Sure(Box::new(g))) }
                    done = true
                }
                if ui.button("Cancel").clicked() { done = true }
            });
        }),
        Dialog::Archive(id) => window(ctx, "Archive this channel?", |ui| {
            ui.label("Nobody can post in it any more. It stays readable.");
            ui.horizontal(|ui| {
                if ui.button("Archive").clicked() { go.push(Go::Archive(*id)); done = true }
                if ui.button("Cancel").clicked() { done = true }
            });
        }),
    };
    if let Some(c) = scheduled { s.drafts.remove(&c); }
    if keep && !done && !esc { s.dialog = Some(d) } else { ctx.data_mut(|d| { d.insert_temp(egui::Id::new("open_dialog"), egui::Id::NULL); }) }
    go
}

/// This conversation's details as a modal with tabs, as the web's: About, Members, Pins, Files, Settings.
pub fn details(ui: &mut egui::Ui, s: &mut Session, c: &Conversation) -> Vec<Go> {
    let mut go = vec![];
    let ctx = ui.ctx().clone();
    let pal = crate::theme::pal(ctx.global_style().visuals.dark_mode);
    let channel = c.kind == "channel";
    let archived = c.archived_at.is_some();
    let general = c.name.as_deref() == Some("general");
    if s.topic_edit.0 != c.id { s.topic_edit = (c.id, c.topic.clone().unwrap_or_default()) }
    let tab_id = egui::Id::new("details_tab");
    let mut tab: usize = ctx.data(|d| d.get_temp(tab_id)).unwrap_or(0);
    let files_id = egui::Id::new(("conv_files", c.id));
    let files: Option<Vec<api::FileRow>> = ctx.data(|d| d.get_temp(files_id));
    let asked_id = egui::Id::new(("conv_files_asked", c.id)); // asked, so a failed load shows "Loading…" instead of a false "no files"
    if tab == 3 && ctx.data(|d| d.get_temp::<bool>(asked_id)).is_none() { ctx.data_mut(|d| d.insert_temp(asked_id, true)); go.push(Go::ConvFiles(c.id)) }
    let pin_count = s.pin_msgs.get(&c.id).map_or(0, |p| p.len());
    let labels: Vec<String> = vec!["About".into(), format!("Members {}", c.member_ids.len()), if pin_count > 0 { format!("Pins {pin_count}") } else { "Pins".into() }, "Files".into(), "Settings".into()];
    let open = window_tabs(&ctx, &conv_name(c, s.me.id, &s.people), &labels, &mut tab, |ui, now| {
        ui.vertical(|ui| match now {
            0 => {
                card(ui, |ui| {
                    if channel {
                        ui.label(crate::slack::bold("Topic", 15.0));
                        ui.add_enabled(!archived, egui::TextEdit::singleline(&mut s.topic_edit.1).hint_text("Add a topic").desired_width(f32::INFINITY));
                        let changed = s.topic_edit.1.trim() != c.topic.as_deref().unwrap_or("");
                        if ui.add_enabled(changed && !archived, egui::Button::new("Save topic")).clicked() { go.push(Go::Topic(c.id, s.topic_edit.1.trim().into())) }
                        if archived { ui.colored_label(pal.muted, "Archived. It stays readable but nobody can post."); }
                    } else {
                        ui.label(crate::slack::bold("Conversation between", 15.0));
                        for id in &c.member_ids { ui.label(s.people.get(id).map_or("Someone", |n| n.as_str())); }
                    }
                });
                if channel && !general {
                    card(ui, |ui| ui.horizontal(|ui| {
                        if ui.add(egui::Label::new(egui::RichText::new("Leave channel").color(pal.error_text)).sense(egui::Sense::click())).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { go.push(Go::Leave(c.id)) }
                        if !archived && ui.add(egui::Label::new(egui::RichText::new("Archive channel").color(pal.error_text)).sense(egui::Sense::click())).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { s.dialog = Some(Dialog::Archive(c.id)) }
                    }));
                }
            }
            1 => {
                if channel && !archived {
                    let (fid, pid) = (egui::Id::new(("add_filter", c.id)), egui::Id::new(("add_picked", c.id)));
                    let mut filter: String = ctx.data(|d| d.get_temp(fid)).unwrap_or_default();
                    let mut picked: HashSet<i64> = ctx.data(|d| d.get_temp(pid)).unwrap_or_default();
                    card(ui, |ui| {
                        ui.label(crate::slack::bold("Add people", 15.0));
                        ui.add(egui::TextEdit::singleline(&mut filter).hint_text("Search by name").desired_width(f32::INFINITY));
                        let f = filter.to_lowercase();
                        let mut list: Vec<(i64, String)> = s.people.iter().filter(|(id, n)| !c.member_ids.contains(id) && n.to_lowercase().contains(&f)).map(|(id, n)| (*id, n.clone())).collect();
                        list.sort_by_key(|(_, n)| n.to_lowercase());
                        egui::Frame::new().stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(6.0).inner_margin(egui::Margin::symmetric(12, 8)).show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            if list.is_empty() { ui.label(format!("No one matches “{filter}”.")); }
                            egui::ScrollArea::vertical().max_height(140.0).show(ui, |ui| for (id, n) in &list {
                                let mut on = picked.contains(id);
                                if ui.checkbox(&mut on, n.as_str()).changed() { if on { picked.insert(*id); } else { picked.remove(id); } }
                            });
                        });
                        ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            if ui.add_enabled(!picked.is_empty(), egui::Button::new("Invite")).clicked() {
                                go.push(Go::AddPeople(c.id, picked.iter().copied().collect()));
                                picked.clear();
                                filter.clear();
                            }
                        }));
                    });
                    ctx.data_mut(|d| { d.insert_temp(fid, filter); d.insert_temp(pid, picked); });
                }
                for id in &c.member_ids {
                    let name = s.people.get(id).map_or("Someone", |n| n.as_str()).to_string();
                    card(ui, |ui| ui.horizontal(|ui| {
                        crate::slack::avatar_of(ui, Some(*id), &name, 36.0, None, pal.bg);
                        ui.label(crate::slack::bold(name, 15.0));
                        if *id == s.me.id { ui.colored_label(pal.muted, "(you)"); }
                    }));
                }
            }
            2 => {
                let pins: Vec<Message> = s.pin_msgs.get(&c.id).cloned().unwrap_or_default();
                if pins.is_empty() { ui.colored_label(pal.muted, "Nothing is pinned yet. Use a message's menu to pin it."); }
                for m in &pins {
                    card(ui, |ui| {
                        ui.colored_label(pal.muted, s.people.get(&m.user_id).map_or("Someone", |n| n.as_str()));
                        ui.label(snippet(&m.body, 240));
                        if ui.small_button("Unpin").clicked() { go.push(Go::Unpin(c.id, m.id)) }
                    });
                }
            }
            3 => {
                let list = files.clone().unwrap_or_default();
                if files.is_none() { ui.colored_label(pal.muted, "Loading…"); } else if list.is_empty() { ui.colored_label(pal.muted, "No files shared yet."); }
                for f in &list {
                    card(ui, |ui| {
                        ui.label(crate::slack::bold(&f.name, 15.0));
                        ui.colored_label(pal.muted, format!("{} · {}", crate::text::size_label(f.size), s.people.get(&f.uploader_id).map_or("Someone", |n| n.as_str())));
                        if ui.small_button("Save to Downloads").clicked() { go.push(Go::SaveFile(FileRef { id: f.id, mime: f.mime.clone(), name: f.name.clone(), size: f.size })) }
                    });
                }
            }
            _ => {
                card(ui, |ui| {
                    ui.label(crate::slack::bold("Notify me about", 15.0));
                    let label = |v: &str| match v { "all" => "All new messages", "nothing" => "Nothing", _ => "Mentions only" };
                    egui::ComboBox::from_id_salt("notify").width(ui.available_width() - 8.0).selected_text(label(&c.notify)).show_ui(ui, |ui| {
                        for value in ["all", "mentions", "nothing"] {
                            if ui.selectable_label(c.notify == value, label(value)).clicked() && c.notify != value { go.push(Go::Prefs(c.id, serde_json::json!({ "notify": value }))) }
                        }
                    });
                    let mut muted = c.muted;
                    if ui.checkbox(&mut muted, "Mute this conversation").changed() { go.push(Go::Prefs(c.id, serde_json::json!({ "muted": muted }))) }
                    if !s.sections.is_empty() {
                        ui.label(crate::slack::bold("Sidebar section", 15.0));
                        let current = s.sections.iter().find(|x| Some(x.id) == c.section_id).map_or("None", |x| x.name.as_str());
                        egui::ComboBox::from_id_salt("section").width(ui.available_width() - 8.0).selected_text(current).show_ui(ui, |ui| {
                            if ui.selectable_label(c.section_id.is_none(), "None").clicked() && c.section_id.is_some() { go.push(Go::SetSection(c.id, None)) }
                            for x in &s.sections { if ui.selectable_label(c.section_id == Some(x.id), &x.name).clicked() && c.section_id != Some(x.id) { go.push(Go::SetSection(c.id, Some(x.id))) } }
                        });
                    }
                });
            }
        });
    });
    ctx.data_mut(|d| d.insert_temp(tab_id, tab));
    if !open || (s.dialog.is_none() && ctx.input(|i| i.key_pressed(egui::Key::Escape))) { s.details = false; ctx.data_mut(|d| { d.remove::<Vec<api::FileRow>>(files_id); d.remove::<bool>(asked_id); d.insert_temp(tab_id, 0usize); }) }
    go
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channel_names_match_what_the_server_accepts() {
        assert_eq!(channel_name("  Design Team! "), "design-team");
        assert_eq!(channel_name("a_b-c9"), "a_b-c9");
        assert_eq!(channel_name("!!!"), "");
        assert_eq!(channel_name(&"x".repeat(100)).len(), 80);
    }

    #[test]
    fn sidebar_blocks_put_sectioned_conversations_under_their_section() {
        let c = |id: i64, kind: &str, section: Option<i64>| serde_json::from_value::<Conversation>(serde_json::json!({ "id": id, "kind": kind, "name": "x", "memberIds": [1], "sectionId": section })).unwrap();
        let list = [c(1, "channel", None), c(2, "channel", Some(9)), c(3, "dm", Some(9)), c(4, "dm", Some(77))]; // 77 is a section I no longer have
        let sec = [api::Section { id: 9, name: "Work".into() }];
        let b = blocks(&list, &sec);
        assert_eq!(b, vec![("Work".to_string(), vec![1, 2]), ("Channels".to_string(), vec![0]), ("Direct messages".to_string(), vec![3])]);
    }

    #[test]
    fn a_conversations_file_list_has_no_conversation_or_date() {
        let f: api::FileRow = serde_json::from_str(r#"{"id":1,"name":"a.txt","size":2,"mime":"text/plain","uploaderId":3,"messageId":4}"#).unwrap();
        assert_eq!((f.id, f.conversation_id, f.created_at.as_str()), (1, 0, ""));
    }

    #[test]
    fn snippets_cut_on_characters_not_bytes() {
        assert_eq!(snippet("hello\nworld", 50), "hello world");
        assert_eq!(snippet("héllo wörld", 5), "héllo…");
    }
}
