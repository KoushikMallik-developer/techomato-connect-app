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
}

/// What a "when?" dialog is for.
pub enum Later {
    Remind(i64),
    Schedule { conversation: i64, body: String, parent: Option<i64> },
}

fn who<'a>(s: &'a Session, m: &Message) -> &'a str { s.people.get(&m.user_id).map_or("Someone", |n| n.as_str()) }

fn place(s: &Session, id: i64) -> Option<String> {
    s.conversations.iter().find(|c| c.id == id).map(|c| panels::conv_name(c, s.me.id, &s.people))
}

fn when(t: &str) -> String { text::local(t).map(|t| t.format(&format!("%-d %b, {}", text::hm())).to_string()).unwrap_or_default() }

/// One message line with who, where and when, and a button to go there. Returns true when pressed.
fn message_line(ui: &mut egui::Ui, s: &Session, m: &Message, note: &str, button: &str) -> bool {
    let at = place(s, m.conversation_id);
    ui.weak(format!("{} · {} · {}{}", who(s, m), at.as_deref().unwrap_or("a conversation you are not in"), when(&m.created_at), note));
    ui.label(snippet(&m.body, 240));
    at.is_some() && ui.small_button(button).clicked()
}

pub fn lists(ui: &mut egui::Ui, s: &Session, tab: &mut usize, go: &mut Vec<Go>, done: &mut bool) {
    ui.horizontal(|ui| {
        for (i, n) in ["Saved", "Reminders", "Scheduled", "Threads", "Mentions"].iter().enumerate() {
            if ui.selectable_label(*tab == i, *n).clicked() { *tab = i }
        }
    });
    ui.separator();
    let l = &s.lists;
    if !l.loaded { ui.weak("Loading…"); return }
    let empty = |ui: &mut egui::Ui, text: &str| { ui.weak(text); };
    egui::ScrollArea::vertical().max_height(380.0).show(ui, |ui| match *tab {
        0 => {
            if l.saved.is_empty() { empty(ui, "Nothing saved. Use a message's menu to save it for later.") }
            for m in &l.saved {
                if message_line(ui, s, m, "", "Open") { go.push(Go::Open(m.conversation_id)); *done = true }
                if ui.small_button("Remove").clicked() { go.push(Go::Unsave(m.id)) }
                ui.separator();
            }
        }
        1 => {
            if l.reminders.is_empty() { empty(ui, "No reminders.") }
            for r in &l.reminders {
                let note = if r.done_at.is_some() { format!(" · reminder went off {}", when(&r.remind_at)) } else { format!(" · reminds you {}", when(&r.remind_at)) };
                if message_line(ui, s, &r.message, &note, "Open") { go.push(Go::Open(r.message.conversation_id)); *done = true }
                if ui.small_button("Delete").clicked() { go.push(Go::DelReminder(r.id)) }
                ui.separator();
            }
        }
        2 => {
            if l.scheduled.is_empty() { empty(ui, "No scheduled messages.") }
            for m in &l.scheduled {
                ui.weak(format!("{} · sends {}", place(s, m.conversation_id).unwrap_or_default(), when(&m.send_at)));
                ui.label(snippet(&m.body, 240));
                if let Some(e) = &m.error { ui.colored_label(ui.visuals().error_fg_color, format!("Could not send: {e}")); }
                ui.horizontal(|ui| {
                    if ui.small_button("Send now").clicked() { go.push(Go::SendScheduled(m.id)) }
                    if ui.small_button("Cancel").clicked() { go.push(Go::DelScheduled(m.id)) }
                });
                ui.separator();
            }
        }
        3 => {
            if l.threads.is_empty() { empty(ui, "No threads with new replies.") }
            for t in &l.threads {
                if message_line(ui, s, &t.message, &format!(" · {} new", t.unread), "Open thread") { go.push(Go::OpenThread(t.message.clone())); *done = true }
                ui.separator();
            }
        }
        _ => {
            if l.mentions.is_empty() { empty(ui, "Nobody has mentioned you.") }
            for m in &l.mentions {
                if message_line(ui, s, m, "", "Open") { go.push(Go::Open(m.conversation_id)); *done = true }
                ui.separator();
            }
        }
    });
}

pub fn profile(ui: &mut egui::Ui, ctx: &egui::Context, name: &mut String, title: &mut String, status: &mut String, emoji: &mut String, go: &mut Vec<Go>, done: &mut bool) {
    for (label, value, hint) in [("Name", &mut *name, ""), ("Title", &mut *title, "e.g. Designer"), ("Status", &mut *status, "What are you doing?"), ("Status emoji", &mut *emoji, "one emoji, e.g. 🌴")] {
        ui.label(label);
        ui.add(egui::TextEdit::singleline(value).hint_text(hint).desired_width(f32::INFINITY));
    }
    ui.horizontal(|ui| {
        if ui.button("Choose picture…").clicked() { go.push(Go::PickAvatar) }
        if ui.button("Remove picture").clicked() { go.push(Go::RemoveAvatar) }
    });
    if ui.add_enabled(!name.trim().is_empty(), theme::primary(ctx, "Save")).clicked() {
        go.push(Go::SaveProfile { name: name.trim().into(), title: title.trim().into(), status: status.trim().into(), emoji: emoji.trim().into() });
        *done = true;
    }
}

pub fn preferences(ui: &mut egui::Ui, p: &theme::Prefs, go: &mut Vec<Go>) {
    ui.label(egui::RichText::new("Theme").strong());
    for (v, label) in [("system", "Same as Windows"), ("light", "Light"), ("dark", "Dark")] {
        if ui.radio(p.theme == v, label).clicked() && p.theme != v { go.push(Go::SetTheme(v.into())) }
    }
    ui.add_space(8.0);
    let mut on = p.notify;
    if ui.checkbox(&mut on, "Desktop notifications (huddles and reminders)").changed() { go.push(Go::SetNotify(on)) }
    ui.weak("Per-conversation settings are in each conversation's Details.");
}

pub fn groups(ui: &mut egui::Ui, ctx: &egui::Context, s: &Session, handle: &mut String, name: &mut String, go: &mut Vec<Go>) {
    if s.groups.is_none() { ui.weak("Loading…"); return }
    let all: Vec<&Group> = s.groups.iter().flatten().collect();
    if all.is_empty() { ui.weak("No groups yet. Mention a group as @handle to notify everyone in it."); }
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
    ui.separator();
    ui.label("New group");
    ui.add(egui::TextEdit::singleline(handle).hint_text("handle, e.g. design").desired_width(f32::INFINITY));
    ui.add(egui::TextEdit::singleline(name).hint_text("Name").desired_width(f32::INFINITY));
    let h = handle.trim().trim_start_matches('@').to_lowercase();
    if ui.add_enabled(!h.is_empty() && !name.trim().is_empty(), theme::primary(ctx, "Create group")).clicked() {
        go.push(Go::NewGroup(h, name.trim().into()));
        handle.clear();
        name.clear();
    }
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

/// The "when?" picker for reminders and scheduled messages. Returns the chosen time as the API's UTC text.
pub fn pick_time(ui: &mut egui::Ui) -> Option<String> {
    let mut chosen = None;
    for (label, t) in text::presets(chrono::Local::now()) {
        if ui.button(format!("{label}  ({})", t.format(&format!("%a %-d %b, {}", text::hm())))).clicked() {
            chosen = Some(t.with_timezone(&chrono::Utc).to_rfc3339_opts(chrono::SecondsFormat::Secs, true));
        }
    }
    chosen
}
