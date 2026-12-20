//! Personal screens: saved items, reminders, scheduled messages, followed threads, mentions,
//! profile, preferences, user groups, sidebar sections, and the "when?" picker.
use super::*;
use api::{FollowedThread, Group, Reminder, Scheduled, Section};
use panels::snippet;

/// What the lists dialog shows; loaded together when it opens.
#[derive(Default)]
pub struct Lists {
    pub loaded: bool,
    pub saved: Vec<Message>,
    pub reminders: Vec<Reminder>,
    pub scheduled: Vec<Scheduled>,
    pub threads: Vec<FollowedThread>,
    pub mentions: Vec<Message>,
    pub files: Vec<api::FileRow>,
    pub more_files: bool, // a full page came back, so there may be older files
}

/// What a "when?" dialog is for.
pub enum Later {
    Remind(i64),
    Schedule { conversation: i64, body: String, parent: Option<i64> },
    Reschedule(i64),
    Pause,
}

fn who<'a>(s: &'a Session, m: &Message) -> &'a str { s.people.get(&m.user_id).map_or("Someone", |n| n.as_str()) }

fn place(s: &Session, id: i64) -> Option<String> {
    s.conversations.iter().find(|c| c.id == id).map(|c| panels::conv_name(c, s.me.id, &s.people))
}

fn when(t: &str) -> String { text::local(t).map(|t| t.format(&format!("%-d %b, {}", text::hm())).to_string()).unwrap_or_default() }

/// One message as a card: who, where and when on top, the text, then `actions` underneath. Returns true when the first button was pressed.
fn message_card(ui: &mut egui::Ui, s: &Session, m: &Message, note: &str, actions: impl FnOnce(&mut egui::Ui)) {
    let pal = theme::pal(ui.visuals().dark_mode);
    let at = place(s, m.conversation_id);
    panels::card(ui, |ui| {
        ui.horizontal(|ui| {
            slack::avatar_of(ui, Some(m.user_id), who(s, m), 32.0, None, pal.bg);
            ui.vertical(|ui| {
                ui.horizontal(|ui| { ui.label(crate::slack::bold(who(s, m), 15.0)); ui.colored_label(pal.muted, when(&m.created_at)); });
                ui.colored_label(pal.muted, format!("{}{}", at.as_deref().unwrap_or("a conversation you are not in"), note));
            });
        });
        ui.add_space(2.0);
        ui.label(snippet(&m.body, 240));
        ui.add_space(2.0);
        ui.horizontal(|ui| actions(ui));
    });
}

/// A list shown in the middle in place of a conversation, as the web's Activity, Later, Threads, Drafts & sent and Files views:
/// a title (with a chip for each list it holds) over a raised page of cards.
/// A round chip like the web's filter chips: red with white text when it is the one shown.
pub fn pill(ui: &mut egui::Ui, label: &str, on: bool) -> bool {
    let pal = theme::pal(ui.visuals().dark_mode);
    let text = ui.painter().layout_no_wrap(label.to_string(), egui::FontId::new(13.0, slack::bold_family()), if on { egui::Color32::WHITE } else { pal.text });
    let (r, resp) = ui.allocate_exact_size(egui::vec2(text.size().x + 24.0, 28.0), egui::Sense::click());
    ui.painter().rect(r, 14.0, if on { pal.link } else if resp.hovered() { pal.raised } else { pal.bg }, egui::Stroke::new(1.0, if on { pal.link } else { pal.border }), egui::StrokeKind::Inside);
    ui.painter().galley(egui::pos2(r.left() + 12.0, r.center().y - text.size().y / 2.0), text, pal.text);
    resp.on_hover_cursor(egui::CursorIcon::PointingHand).clicked()
}

pub fn lists_view(ui: &mut egui::Ui, s: &Session, tab: &mut usize, go: &mut Vec<Go>, done: &mut bool) {
    let pal = theme::pal(ui.visuals().dark_mode);
    // (title, chips beside the title, chips on a row of their own)
    let (title, beside, below): (&str, &[(usize, &str)], &[(usize, &str)]) = match *tab {
        4 => ("Activity", &[(4, "Mentions")], &[]),
        0 | 1 => ("Later", &[(0, "Saved"), (1, "Reminders")], &[]),
        2 | 6 => ("Drafts & sent", &[], &[(6, "Drafts"), (2, "Scheduled")]),
        3 => ("Threads", &[], &[]),
        7 => ("Direct messages", &[], &[]),
        _ => ("Files", &[], &[]),
    };
    egui::Frame::new().inner_margin(egui::Margin { left: 16, right: 16, top: 10, bottom: 10 }).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.label(slack::black(title, 20.0));
            ui.add_space(4.0);
            for (n, label) in beside { if pill(ui, label, *tab == *n) { *tab = *n } }
            if *tab == 7 {
                let r = ui.add(egui::Button::new(slack::bold("New message", 13.0)).min_size(egui::vec2(0.0, 28.0)));
                if r.clicked() { go.push(Go::NewDm) }
            }
        });
    });
    if !below.is_empty() {
        let y = ui.cursor().top();
        ui.painter().hline(ui.max_rect().x_range(), y, egui::Stroke::new(1.0, pal.border));
        egui::Frame::new().inner_margin(egui::Margin { left: 16, right: 16, top: 10, bottom: 10 }).show(ui, |ui| {
            ui.horizontal(|ui| for (n, label) in below { if pill(ui, label, *tab == *n) { *tab = *n } });
        });
    }
    let w = ui.available_width();
    let y = ui.cursor().top();
    ui.painter().hline(ui.max_rect().left()..=ui.max_rect().left() + w, y, egui::Stroke::new(1.0, pal.border));
    egui::Frame::new().fill(pal.raised).inner_margin(egui::Margin { left: 20, right: 20, top: 16, bottom: 16 }).show(ui, |ui| {
        ui.set_min_size(egui::vec2(ui.available_width(), ui.available_height()));
        egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| lists(ui, s, tab, go, done));
    });
}

/// Search, as the web's view in the middle: a field and button, pills for Messages, Files, Channels and People, then the matches.
pub fn search_view(ui: &mut egui::Ui, s: &Session, query: &mut String, results: &Option<Vec<Message>>, waiting: &mut bool, go: &mut Vec<Go>, done: &mut bool) {
    let pal = theme::pal(ui.visuals().dark_mode);
    let tab_id = egui::Id::new("search_tab");
    let mut tab: usize = ui.ctx().data(|d| d.get_temp(tab_id)).unwrap_or(0);
    if ui.input(|i| i.key_pressed(egui::Key::Escape)) { *done = true; return }
    egui::Frame::new().inner_margin(egui::Margin { left: 16, right: 16, top: 10, bottom: 10 }).show(ui, |ui| { ui.label(slack::black("Search", 20.0)); });
    let y = ui.cursor().top();
    ui.painter().hline(ui.max_rect().x_range(), y, egui::Stroke::new(1.0, pal.border));
    egui::Frame::new().inner_margin(egui::Margin { left: 16, right: 16, top: 10, bottom: 10 }).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.visuals_mut().selection.stroke = egui::Stroke::new(1.5, pal.link);
            let r = ui.add(egui::TextEdit::singleline(query).hint_text("Words, in:channel, from:name, has:file").margin(egui::Margin::symmetric(8, 9)).desired_width(ui.available_width() - 100.0));
            if ui.data(|d| d.get_temp::<bool>(egui::Id::new("search_focused"))).is_none() { r.request_focus(); ui.data_mut(|d| d.insert_temp(egui::Id::new("search_focused"), true)); }
            let enter = r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
            if (ui.add(theme::primary(ui.ctx(), "Search")).clicked() || enter) && !query.trim().is_empty() {
                go.push(Go::Search(query.trim().into()));
                *waiting = true;
                tab = 0;
            }
        });
    });
    egui::Frame::new().inner_margin(egui::Margin { left: 16, right: 16, top: 0, bottom: 8 }).show(ui, |ui| {
        ui.horizontal(|ui| {
            for (i, label) in ["Messages", "Files", "Channels", "People"].iter().enumerate() {
                if pill(ui, label, tab == i) {
                    tab = i;
                    if i == 1 && !s.lists.loaded { go.push(Go::LoadLists) }
                }
            }
        });
    });
    let y = ui.cursor().top();
    ui.painter().hline(ui.max_rect().x_range(), y, egui::Stroke::new(1.0, pal.border));
    ui.ctx().data_mut(|d| d.insert_temp(tab_id, tab));
    let q = query.trim().to_lowercase();
    let empty = |ui: &mut egui::Ui, text: &str| { ui.add_space(24.0); ui.vertical_centered(|ui| ui.colored_label(pal.muted, text)); };
    egui::Frame::new().fill(pal.raised).inner_margin(egui::Margin { left: 20, right: 20, top: 16, bottom: 16 }).show(ui, |ui| {
        ui.set_min_size(egui::vec2(ui.available_width(), ui.available_height()));
        egui::ScrollArea::vertical().auto_shrink([false, false]).show(ui, |ui| match tab {
            0 => {
                if *waiting { empty(ui, "Searching…"); return }
                let Some(found) = results else { return };
                if found.is_empty() { empty(ui, "No messages match. Try fewer or different words, or narrow it with in:#channel or from:@name.") }
                for m in found {
                    message_card(ui, s, m, "", |ui| {
                        if place(s, m.conversation_id).is_some() && ui.small_button("Open").clicked() { go.push(Go::Open(m.conversation_id)); *done = true }
                    });
                }
            }
            1 => {
                let files: Vec<&api::FileRow> = s.lists.files.iter().filter(|f| f.name.to_lowercase().contains(&q)).collect();
                if files.is_empty() { empty(ui, "No files match.") }
                for f in files {
                    panels::card(ui, |ui| {
                        ui.label(slack::bold(&f.name, 15.0));
                        ui.colored_label(pal.muted, format!("{} · {}", text::size_label(f.size), place(s, f.conversation_id).unwrap_or_default()));
                    });
                }
            }
            2 => {
                let mut found: Vec<&Conversation> = s.conversations.iter().filter(|c| c.kind == "channel" && c.name.as_deref().unwrap_or("").to_lowercase().contains(&q)).collect();
                found.sort_by_key(|c| c.name.clone());
                if found.is_empty() { empty(ui, "No channels match.") }
                for c in found {
                    panels::card(ui, |ui| ui.horizontal(|ui| {
                        ui.label(slack::bold(format!("# {}", c.name.as_deref().unwrap_or("")), 15.0));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| if ui.small_button("Open").clicked() { go.push(Go::Open(c.id)); *done = true });
                    }));
                }
            }
            _ => {
                let mut found: Vec<(&i64, &String)> = s.people.iter().filter(|(_, n)| n.to_lowercase().contains(&q)).collect();
                found.sort_by_key(|(_, n)| n.to_lowercase());
                if found.is_empty() { empty(ui, "No people match.") }
                for (id, n) in found {
                    panels::card(ui, |ui| ui.horizontal(|ui| {
                        slack::avatar_of(ui, Some(*id), n, 36.0, None, pal.bg);
                        ui.label(slack::bold(n.as_str(), 15.0));
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| if ui.small_button("Profile").clicked() { go.push(Go::Profile(*id)); *done = true });
                    }));
                }
            }
        });
    });
}

pub fn lists(ui: &mut egui::Ui, s: &Session, tab: &mut usize, go: &mut Vec<Go>, done: &mut bool) {
    let pal = theme::pal(ui.visuals().dark_mode);
    let l = &s.lists;
    if !l.loaded && !matches!(*tab, 6 | 7) { ui.colored_label(pal.muted, "Loading…"); return }
    let empty = |ui: &mut egui::Ui, text: &str| { ui.add_space(24.0); ui.vertical_centered(|ui| ui.colored_label(pal.muted, text)); };
    (|ui: &mut egui::Ui| match *tab {
        0 => {
            if l.saved.is_empty() { empty(ui, "Nothing saved. Use a message's menu to save it for later.") }
            for m in &l.saved {
                message_card(ui, s, m, "", |ui| {
                    if place(s, m.conversation_id).is_some() && ui.small_button("Open").clicked() { go.push(Go::Open(m.conversation_id)); *done = true }
                    if ui.small_button("Remove").clicked() { go.push(Go::Unsave(m.id)) }
                });
            }
        }
        1 => {
            if l.reminders.is_empty() { empty(ui, "No reminders.") }
            for r in &l.reminders {
                let note = if r.done_at.is_some() { format!(" · reminder went off {}", when(&r.remind_at)) } else { format!(" · reminds you {}", when(&r.remind_at)) };
                message_card(ui, s, &r.message, &note, |ui| {
                    if place(s, r.message.conversation_id).is_some() && ui.small_button("Open").clicked() { go.push(Go::Open(r.message.conversation_id)); *done = true }
                    if ui.small_button("Delete").clicked() { go.push(Go::DelReminder(r.id)) }
                });
            }
        }
        2 => {
            if l.scheduled.is_empty() { empty(ui, "No scheduled messages.") }
            for m in &l.scheduled {
                panels::card(ui, |ui| {
                    ui.colored_label(pal.muted, format!("{} · sends {}", place(s, m.conversation_id).unwrap_or_default(), when(&m.send_at)));
                    ui.label(snippet(&m.body, 240));
                    if let Some(e) = &m.error { ui.colored_label(pal.error_text, format!("Could not send: {e}")); }
                    ui.horizontal(|ui| {
                        if ui.small_button("Send now").clicked() { go.push(Go::SendScheduled(m.id)) }
                        if ui.small_button("Reschedule").clicked() { go.push(Go::Ask(Later::Reschedule(m.id))); *done = true }
                        if ui.small_button("Cancel").clicked() { go.push(Go::DelScheduled(m.id)) }
                    });
                });
            }
        }
        3 => {
            if l.threads.is_empty() { empty(ui, "No threads with new replies.") }
            for t in &l.threads {
                message_card(ui, s, &t.message, &format!(" · {} new", t.unread), |ui| {
                    if place(s, t.message.conversation_id).is_some() && ui.small_button("Open thread").clicked() { go.push(Go::OpenThread(t.message.clone())); *done = true }
                });
            }
        }
        6 => {
            let mut drafts: Vec<(&i64, &String)> = s.drafts.iter().filter(|(_, d)| !d.trim().is_empty()).collect();
            drafts.sort_by_key(|(id, _)| **id);
            if drafts.is_empty() { empty(ui, "Messages you start but don't send stay here.") }
            for (id, d) in drafts {
                let Some(name) = place(s, *id) else { continue };
                panels::card(ui, |ui| {
                    ui.colored_label(pal.muted, name);
                    ui.label(snippet(d, 240));
                    if ui.small_button("Open").clicked() { go.push(Go::Open(*id)); *done = true }
                });
            }
        }
        7 => {
            let mut dms: Vec<&Conversation> = s.conversations.iter().filter(|c| c.kind != "channel").collect();
            dms.sort_by_key(|c| panels::conv_name(c, s.me.id, &s.people).to_lowercase());
            if dms.is_empty() { empty(ui, "Start a conversation with anyone at Techomato.") }
            for c in dms {
                panels::card(ui, |ui| ui.horizontal(|ui| {
                    ui.label(slack::bold(panels::conv_name(c, s.me.id, &s.people), 15.0));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| if ui.small_button("Open").clicked() { go.push(Go::Open(c.id)); *done = true });
                }));
            }
        }
        5 => {
            if l.files.is_empty() { empty(ui, "Files shared in your conversations show up here.") }
            for f in &l.files {
                panels::card(ui, |ui| {
                    ui.label(crate::slack::bold(&f.name, 15.0));
                    ui.colored_label(pal.muted, format!("{} · {} in {} · {}", text::size_label(f.size), s.people.get(&f.uploader_id).map_or("Someone", |n| n.as_str()), place(s, f.conversation_id).unwrap_or_default(), when(&f.created_at)));
                    ui.horizontal(|ui| {
                        if ui.small_button("Save to Downloads").clicked() { go.push(Go::SaveFile(FileRef { id: f.id, mime: f.mime.clone(), name: f.name.clone(), size: f.size })) }
                        if s.conversations.iter().any(|c| c.id == f.conversation_id) && ui.small_button("Open").clicked() { go.push(Go::Open(f.conversation_id)); *done = true }
                    });
                });
            }
            if l.more_files && !l.files.is_empty() && ui.button("More files").clicked() { go.push(Go::MoreFiles(l.files.last().map(|f| f.id).unwrap_or(0))) }
        }
        _ => {
            if l.mentions.is_empty() { empty(ui, "Nobody has mentioned you.") }
            for m in &l.mentions {
                message_card(ui, s, m, "", |ui| {
                    if place(s, m.conversation_id).is_some() && ui.small_button("Open").clicked() { go.push(Go::Open(m.conversation_id)); *done = true }
                });
            }
        }
    })(ui);
}

const CLEAR_AFTER: [&str; 6] = ["Don't clear", "30 minutes", "1 hour", "4 hours", "Today", "This week"];

/// Edit my profile: photo, name, title, and a status with an emoji and a "clear after".
pub fn profile(ui: &mut egui::Ui, ctx: &egui::Context, s: &Session, name: &mut String, title: &mut String, status: &mut String, emoji: &mut String, clear: &mut String, go: &mut Vec<Go>, done: &mut bool) {
    let pal = theme::pal(ui.visuals().dark_mode);
    ui.horizontal_top(|ui| {
        ui.spacing_mut().item_spacing.x = 28.0;
        ui.vertical(|ui| {
            ui.set_width(ui.available_width() - 188.0);
            ui.label(crate::slack::bold("Full name", 15.0));
            ui.add(egui::TextEdit::singleline(name).desired_width(f32::INFINITY));
            ui.label(crate::slack::bold("Title", 15.0));
            ui.add(egui::TextEdit::singleline(title).hint_text("What you do").desired_width(f32::INFINITY));
            ui.label(crate::slack::bold("Status", 15.0));
            ui.horizontal(|ui| {
                let _ = ui.menu_button(if emoji.is_empty() { "☺".to_string() } else { emoji.clone() }, |ui| if let Some(e) = emoji_picker(ui) { *emoji = e; ui.close() });
                ui.add(egui::TextEdit::singleline(status).hint_text("What's your status?").desired_width(ui.available_width() - 28.0));
                if (!emoji.is_empty() || !status.is_empty()) && ui.small_button("✕").on_hover_text("Clear status").clicked() { emoji.clear(); status.clear() }
            });
            ui.label(crate::slack::bold("Clear after", 15.0));
            egui::ComboBox::from_id_salt("clear-after").width(ui.available_width() - 8.0).selected_text(if clear == "keep" { format!("Until {}", s.me.status_expires_at.as_deref().map(when).unwrap_or_default()) } else { clear.clone() }).show_ui(ui, |ui| {
                if s.me.status_expires_at.is_some() { ui.selectable_value(clear, "keep".to_string(), format!("Until {}", s.me.status_expires_at.as_deref().map(when).unwrap_or_default())); }
                for c in CLEAR_AFTER { ui.selectable_value(clear, c.to_string(), c); }
            });
        });
        ui.vertical(|ui| {
            ui.label(crate::slack::bold("Profile photo", 15.0));
            slack::avatar_of(ui, Some(s.me.id), &s.me.display_name, 160.0, None, pal.surface);
            if ui.button("Upload photo").clicked() { go.push(Go::PickAvatar) }
            if s.me.avatar.is_some() && ui.small_button("Remove photo").clicked() { go.push(Go::RemoveAvatar) }
        });
    });
    ui.add_space(4.0);
    ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
        if ui.add_enabled(!name.trim().is_empty(), theme::primary(ctx, "Save changes")).clicked() {
            let has = !emoji.trim().is_empty() || !status.trim().is_empty();
            let keep = *clear == "keep" && has;
            go.push(Go::SaveProfile { name: name.trim().into(), title: title.trim().into(), status: status.trim().into(), emoji: emoji.trim().into(),
                expires: if has && !keep { text::clear_at(clear, chrono::Local::now()) } else { None }, keep_expiry: keep });
            *done = true;
        }
        if ui.button("Cancel").clicked() { *done = true }
    }));
}

/// Active, away or offline, as the live connection last said (my own away switch wins).
pub fn presence_of(s: &Session, id: i64) -> &'static str {
    if id == s.me.id && s.me.away_manual { return "away" }
    match s.presence.get(&id).map(String::as_str) { Some("online") => "online", Some("away") => "away", _ if id == s.me.id => "online", _ => "offline" }
}

/// The dot for someone: red while they are in a huddle, else green, yellow or hollow by presence.
pub fn dot_of(s: &Session, id: i64) -> slack::Dot {
    if s.huddles.values().any(|v| v.contains(&id)) { return slack::Dot::Huddle }
    match presence_of(s, id) { "online" => slack::Dot::Online, "away" => slack::Dot::Away, _ => slack::Dot::Offline }
}

fn presence_word(p: &str) -> &'static str { match p { "online" => "Active", "away" => "Away", _ => "Offline" } }

/// Someone's profile: big picture, name, title, presence, status, email, and Message (or Edit profile for me).
pub fn card(ui: &mut egui::Ui, ctx: &egui::Context, s: &Session, id: i64, go: &mut Vec<Go>, done: &mut bool) {
    let pal = theme::pal(ui.visuals().dark_mode);
    let Some(u) = s.users.get(&id) else { ui.weak("This person is not in the list."); return };
    let dot = dot_of(s, id);
    ui.horizontal_top(|ui| {
        ui.spacing_mut().item_spacing.x = 20.0;
        slack::avatar_of(ui, Some(id), &u.display_name, 128.0, None, pal.surface);
        ui.vertical(|ui| {
            ui.spacing_mut().item_spacing.y = 8.0;
            ui.label(slack::black(&u.display_name, 24.0).color(pal.text));
            if let Some(t) = u.title.as_deref().filter(|t| !t.is_empty()) { ui.label(egui::RichText::new(t).color(pal.muted)); }
            ui.horizontal(|ui| {
                ui.spacing_mut().item_spacing.x = 6.0;
                let (r, _) = ui.allocate_exact_size(egui::vec2(10.0, 10.0), egui::Sense::hover());
                match dot {
                    slack::Dot::Online => { ui.painter().circle_filled(r.center(), 4.0, egui::Color32::from_rgb(0x2B, 0xAC, 0x76)); }
                    slack::Dot::Away => { ui.painter().circle_filled(r.center(), 4.0, egui::Color32::from_rgb(0xE8, 0xA8, 0x00)); }
                    slack::Dot::Huddle => { ui.painter().circle_filled(r.center(), 4.0, egui::Color32::from_rgb(0xE0, 0x1E, 0x5A)); }
                    slack::Dot::Offline => { ui.painter().circle_stroke(r.center(), 3.5, egui::Stroke::new(1.5, pal.muted)); }
                }
                ui.label(if dot == slack::Dot::Huddle { "In a huddle" } else { presence_word(presence_of(s, id)) });
                if let (slack::Dot::Offline, Some(at)) = (dot, u.last_seen_at.as_deref().and_then(text::local)) { ui.weak(format!("\u{b7} {}", text::last_seen(at, chrono::Local::now()))); ctx.request_repaint_after(std::time::Duration::from_secs(60)); }
            });
            let text = u.status_text.as_deref().filter(|t| !t.is_empty());
            if text.is_some() || u.status_emoji.is_some() { ui.label(format!("{} {}", u.status_emoji.as_deref().unwrap_or(""), text.unwrap_or(""))); }
            if let Some(t) = u.paused_until.as_deref().and_then(text::local).filter(|t| *t > chrono::Local::now()) { ui.weak(format!("Notifications paused until {}", t.format(&format!("%a %-d %b, {}", text::hm())))); }
            if let Some(e) = u.email.as_deref() { if ui.link(e).clicked() { ctx.open_url(egui::OpenUrl::new_tab(format!("mailto:{e}"))) } }
            if id == s.me.id {
                if ui.add(theme::primary(ctx, "Edit profile")).clicked() { go.push(Go::EditProfile); *done = true }
            } else if ui.add(theme::primary(ctx, "Message")).clicked() { go.push(Go::Dm(vec![id])); *done = true }
        });
    });
}

/// Everyone in the workspace, A to Z, searchable by name, email or title.
pub fn people(ui: &mut egui::Ui, s: &Session, filter: &mut String, go: &mut Vec<Go>, done: &mut bool) {
    let pal = theme::pal(ui.visuals().dark_mode);
    ui.add(egui::TextEdit::singleline(filter).hint_text("Search by name, email or title").desired_width(f32::INFINITY));
    let needle = filter.trim().to_lowercase();
    let mut list: Vec<&User> = s.users.values().filter(|u| u.deactivated_at.is_none()
        && (needle.is_empty() || [u.display_name.as_str(), u.email.as_deref().unwrap_or(""), u.title.as_deref().unwrap_or("")].iter().any(|t| t.to_lowercase().contains(&needle)))).collect();
    list.sort_by_key(|u| u.display_name.to_lowercase());
    ui.add_space(6.0);
    egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
        if list.is_empty() { ui.weak("No one matches."); }
        for u in list {
            let p = presence_of(s, u.id);
            let r = ui.horizontal(|ui| {
                slack::avatar_of(ui, Some(u.id), &u.display_name, 40.0, Some(dot_of(s, u.id)), pal.surface);
                ui.vertical(|ui| {
                    let has_title = u.title.as_deref().is_some_and(|t| !t.is_empty());
                    ui.add_space(if has_title { 1.0 } else { 11.0 }); // centre the name beside the 40 px picture
                    ui.label(crate::slack::bold(format!("{} {}", u.display_name, u.status_emoji.as_deref().unwrap_or("")), 15.0));
                    if let Some(t) = u.title.as_deref().filter(|t| !t.is_empty()) { ui.label(egui::RichText::new(t).color(pal.muted)); }
                });
            }).response.interact(egui::Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand);
            if r.clicked() { go.push(Go::Profile(u.id)); *done = true }
            ui.separator();
        }
    });
}

/// Preferences, as the web's: sections on the left (Themes, Notifications, Messages & media), their settings on the right.
pub fn preferences(ui: &mut egui::Ui, p: &theme::Prefs, go: &mut Vec<Go>) {
    use egui::{pos2, vec2, FontId, Sense, Stroke, StrokeKind};
    let pal = theme::pal(ui.visuals().dark_mode);
    let sec_id = egui::Id::new("pref_section");
    let mut sec: usize = ui.ctx().data(|d| d.get_temp(sec_id)).unwrap_or(0);
    ui.spacing_mut().item_spacing.y = 8.0;
    ui.spacing_mut().interact_size.y = 24.0;
    ui.horizontal_top(|ui| {
        ui.spacing_mut().item_spacing.x = 24.0;
        ui.vertical(|ui| {
            ui.set_width(180.0);
            ui.spacing_mut().item_spacing.y = 4.0;
            for (i, name) in ["Themes", "Notifications", "Messages & media"].iter().enumerate() {
                let (r, resp) = ui.allocate_exact_size(vec2(180.0, 34.0), Sense::click());
                let on = sec == i;
                if on { ui.painter().rect_filled(r, 6.0, pal.link); } else if resp.hovered() { ui.painter().rect_filled(r, 6.0, pal.raised); }
                let font = if on { slack::bold_family() } else { egui::FontFamily::Proportional };
                ui.painter().text(pos2(r.left() + 10.0, r.center().y), egui::Align2::LEFT_CENTER, name, FontId::new(15.0, font), if on { egui::Color32::WHITE } else { pal.text });
                if resp.on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { sec = i }
            }
        });
        ui.vertical(|ui| {
            ui.set_width(ui.available_width());
            match sec {
                0 => {
                    ui.label(slack::bold("Themes", 16.0));
                    ui.colored_label(pal.muted, "Change how Connect looks on this device.");
                    ui.add_space(4.0);
                    for (id, name, note) in [("slack", "Aubergine", "Purple sidebar"), ("techomato", "Techomato", "Dark, with Techomato orange"), ("light", "Light", "Pale sidebar, Techomato orange, the default"), ("dark", "Dark", "Dark everywhere")] {
                        let on = p.theme == id;
                        let wrap = ui.available_width() - 46.0 - 86.0 - 16.0 - 14.0;
                        let note_g = ui.painter().layout(note.to_string(), FontId::new(13.0, egui::FontFamily::Proportional), pal.muted, wrap);
                        let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), (34.0 + note_g.size().y + 22.0).max(72.0)), Sense::click());
                        ui.painter().rect(r, 8.0, pal.bg, Stroke::new(if on { 2.0 } else { 1.0 }, if on { pal.link } else { pal.border }), StrokeKind::Inside);
                        let radio = pos2(r.left() + 24.0, r.center().y);
                        ui.painter().circle_stroke(radio, 7.0, Stroke::new(1.5, if on { pal.link } else { pal.muted }));
                        if on { ui.painter().circle_filled(radio, 3.5, pal.link); }
                        let t = theme::pal_of(id);
                        let sw = egui::Rect::from_min_size(pos2(r.left() + 46.0, r.center().y - 27.0), vec2(86.0, 54.0));
                        ui.painter().rect_filled(sw, 6.0, t.bg);
                        ui.painter().rect_filled(egui::Rect::from_min_size(sw.min, vec2(20.0, 54.0)), egui::CornerRadius { nw: 6, sw: 6, ne: 0, se: 0 }, t.chrome);
                        ui.painter().rect_filled(egui::Rect::from_min_size(sw.min + vec2(20.0, 0.0), vec2(20.0, 54.0)), 0.0, t.side);
                        ui.painter().rect_filled(egui::Rect::from_min_size(sw.max - vec2(30.0, 14.0), vec2(22.0, 5.0)), 2.0, t.primary);
                        ui.painter().rect_stroke(sw, 6.0, Stroke::new(1.0, pal.border), StrokeKind::Inside);
                        let top = r.center().y - (20.0 + note_g.size().y) / 2.0;
                        ui.painter().text(pos2(sw.right() + 16.0, top), egui::Align2::LEFT_TOP, name, FontId::new(15.0, slack::bold_family()), pal.text);
                        ui.painter().galley(pos2(sw.right() + 16.0, top + 22.0), note_g, pal.muted);
                        if resp.on_hover_cursor(egui::CursorIcon::PointingHand).clicked() && !on { go.push(Go::SetTheme(id.into())) }
                        ui.add_space(4.0);
                    }
                }
                1 => {
                    ui.label(slack::bold("Notifications", 16.0));
                    ui.colored_label(pal.muted, "Choose what each conversation notifies you about in its details, under Settings.");
                    ui.add_space(4.0);
                    let mut on = p.notify;
                    if ui.checkbox(&mut on, slack::bold("Desktop notifications", 15.0)).changed() { go.push(Go::SetNotify(on)) }
                    ui.colored_label(pal.muted, "Huddles and reminders.");
                }
                _ => {
                    ui.label(slack::bold("Messages & media", 16.0));
                    ui.add_space(4.0);
                    let mut previews = p.previews;
                    if ui.checkbox(&mut previews, slack::bold("Show link previews", 15.0)).changed() { go.push(Go::SetPreviews(previews)) }
                    ui.colored_label(pal.muted, "A card with the page's title, text and picture under a message with a link.");
                }
            }
        });
    });
    ui.ctx().data_mut(|d| d.insert_temp(sec_id, sec));
}

pub fn shortcuts(ui: &mut egui::Ui) {
    let pal = theme::pal(ui.visuals().dark_mode);
    ui.spacing_mut().item_spacing.y = 12.0;
    for (keys, what) in [
        ("Ctrl + K", "Jump to a conversation"),
        ("Alt + ↑ / ↓", "Previous / next conversation"),
        ("Alt + Shift + ↑ / ↓", "Previous / next unread conversation"),
        ("Ctrl + Shift + A", "All unreads"),
        ("/", "Search"),
        ("Ctrl + /", "This list"),
    ] {
        ui.horizontal(|ui| {
            let g = ui.painter().layout_no_wrap(keys.to_string(), egui::FontId::new(13.0, slack::bold_family()), pal.text);
            let (r, _) = ui.allocate_exact_size(egui::vec2(196.0, 24.0), egui::Sense::hover());
            let chip = egui::Rect::from_min_size(r.min, egui::vec2(g.size().x + 12.0, 22.0));
            ui.painter().rect(chip, 4.0, pal.raised, egui::Stroke::new(1.0, pal.border), egui::StrokeKind::Inside);
            ui.painter().galley(chip.center() - g.size() / 2.0, g, pal.text);
            ui.colored_label(pal.muted, what);
        });
    }
}

pub fn groups(ui: &mut egui::Ui, ctx: &egui::Context, s: &Session, handle: &mut String, name: &mut String, go: &mut Vec<Go>) {
    let pal = theme::pal(ui.visuals().dark_mode);
    if s.groups.is_none() { ui.weak("Loading…"); return }
    ui.label(slack::bold("Handle", 15.0));
    *handle = handle.to_lowercase();
    ui.add(egui::TextEdit::singleline(handle).hint_text("design-team").desired_width(f32::INFINITY));
    let h = handle.trim().trim_start_matches('@').to_string();
    let bad = !h.is_empty() && !(h.len() <= 40 && h.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_' || c == '-'));
    ui.colored_label(if bad { pal.error_text } else { pal.muted }, "People mention the group with it, like @design-team. Use 1–40 lowercase letters, numbers, - or _.");
    ui.label(slack::bold("Name", 15.0));
    ui.add(egui::TextEdit::singleline(name).hint_text("Design team").desired_width(f32::INFINITY));
    ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
        if ui.add_enabled(!h.is_empty() && !bad && !name.trim().is_empty(), theme::primary(ctx, "Create group")).clicked() {
            go.push(Go::NewGroup(h.clone(), name.trim().into()));
            handle.clear();
            name.clear();
        }
    }));
    let all: Vec<&Group> = s.groups.iter().flatten().collect();
    if all.is_empty() { return }
    egui::ScrollArea::vertical().max_height(300.0).show(ui, |ui| {
        let mut people: Vec<(&i64, &String)> = s.people.iter().collect();
        people.sort_by_key(|(_, n)| n.to_lowercase());
        for g in all {
            egui::CollapsingHeader::new(format!("@{} · {} ({} people)", g.handle, g.name, g.member_ids.len())).id_salt(g.id).show(ui, |ui| {
                for (id, n) in &people {
                    let mut on = g.member_ids.contains(id);
                    if ui.checkbox(&mut on, n.as_str()).changed() { go.push(Go::GroupMember(g.id, **id, on)) }
                }
                if ui.small_button("Delete group").clicked() { go.push(Go::DelGroup(g.id)) }
            });
        }
    });
}

pub fn sections(ui: &mut egui::Ui, ctx: &egui::Context, sections: &[Section], new: &mut String, edits: &mut HashMap<i64, String>, go: &mut Vec<Go>) {
    if sections.is_empty() { ui.weak("No sections. Add one to group conversations in your sidebar."); }
    for sec in sections {
        let text = edits.entry(sec.id).or_insert_with(|| sec.name.clone());
        ui.horizontal(|ui| {
            ui.add(egui::TextEdit::singleline(text).desired_width(180.0));
            if text.trim() != sec.name && !text.trim().is_empty() && ui.button("Rename").clicked() { go.push(Go::RenameSection(sec.id, text.trim().into())) }
            if ui.button("Delete").clicked() { go.push(Go::DelSection(sec.id)) }
        });
    }
    ui.separator();
    ui.add(egui::TextEdit::singleline(new).hint_text("New section").desired_width(f32::INFINITY));
    if ui.add_enabled(!new.trim().is_empty(), theme::primary(ctx, "Add section")).clicked() { go.push(Go::NewSection(new.trim().into())); new.clear() }
    ui.weak("Choose a conversation's section in its Details.");
}

/// The "when?" picker for reminders and scheduled messages: the web's full-width presets, then a custom time typed as `2026-12-31 17:30`.
/// Returns the chosen time as the API's UTC text.
pub fn pick_time(ui: &mut egui::Ui, presets: Vec<(String, chrono::DateTime<chrono::Local>)>) -> Option<String> {
    use chrono::TimeZone;
    let utc = |t: chrono::DateTime<chrono::Local>| t.with_timezone(&chrono::Utc).to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
    let mut chosen = None;
    for (label, t) in presets {
        let r = ui.add_sized([ui.available_width(), 34.0], egui::Button::new(slack::bold(&label, 15.0)).fill(egui::Color32::TRANSPARENT).stroke(egui::Stroke::new(1.0, theme::pal(ui.visuals().dark_mode).border)));
        if r.on_hover_text(t.format(&format!("%a %-d %b, {}", text::hm())).to_string()).clicked() { chosen = Some(utc(t)) }
    }
    ui.add_space(6.0);
    ui.separator();
    ui.add_space(6.0);
    ui.label(slack::bold("Custom time", 15.0));
    let id = egui::Id::new("custom_time");
    let mut typed: String = ui.data(|d| d.get_temp(id)).unwrap_or_default();
    ui.add(egui::TextEdit::singleline(&mut typed).hint_text("YYYY-MM-DD HH:MM").desired_width(200.0));
    let parsed = chrono::NaiveDateTime::parse_from_str(typed.trim(), "%Y-%m-%d %H:%M").ok()
        .and_then(|n| chrono::Local.from_local_datetime(&n).single()).filter(|t| *t > chrono::Local::now());
    if !typed.trim().is_empty() && parsed.is_none() { ui.colored_label(theme::pal(ui.visuals().dark_mode).error_text, "Use a future time like 2026-12-31 17:30."); }
    ui.data_mut(|d| d.insert_temp(id, typed));
    ui.add_space(4.0);
    if ui.add_enabled(parsed.is_some(), theme::primary(ui.ctx(), "Set time")).clicked() { chosen = parsed.map(utc) }
    chosen
}

/// The "Software update" dialog: checking, up to date, a newer version to install, installing, or why it failed.
pub fn update(ui: &mut egui::Ui, ctx: &egui::Context, status: &crate::update::Status, go: &mut Vec<Go>, done: &mut bool) {
    use crate::update::{Status, VERSION};
    let pal = theme::pal(ui.visuals().dark_mode);
    ui.spacing_mut().item_spacing.y = 10.0;
    match status {
        Status::Idle | Status::Checking => { ui.horizontal(|ui| { ui.spinner(); ui.label("Checking for updates…"); }); }
        Status::UpToDate => {
            ui.label(format!("Techomato Connect {VERSION} is the latest version."));
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| { if ui.button("Close").clicked() { *done = true } }));
        }
        Status::Available(f) => {
            ui.label(slack::bold(format!("Version {} is available", f.version), 16.0));
            ui.colored_label(pal.muted, format!("You have {VERSION}. The app restarts to finish the update."));
            if !f.notes.trim().is_empty() { egui::ScrollArea::vertical().max_height(160.0).show(ui, |ui| { ui.label(f.notes.trim()); }); }
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.add(theme::primary(ctx, "Update and restart")).clicked() { go.push(Go::InstallUpdate(f.url.clone())) }
                if ui.button("Later").clicked() { *done = true }
            }));
        }
        Status::Installing => { ui.horizontal(|ui| { ui.spinner(); ui.label("Downloading the update. The app restarts when it is ready."); }); }
        Status::Failed(e) => {
            ui.colored_label(pal.error_text, e);
            ui.horizontal(|ui| ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                if ui.button("Try again").clicked() { go.push(Go::CheckUpdate(true)) }
                if ui.button("Close").clicked() { *done = true }
            }));
        }
    }
}
