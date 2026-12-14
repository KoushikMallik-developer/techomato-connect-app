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
    Lists { tab: usize },
    Profile { name: String, title: String, status: String, emoji: String },
    Preferences,
    Groups { handle: String, name: String },
    Sections { new: String, edits: HashMap<i64, String> },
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
    Schedule { conversation: i64, body: String, parent: Option<i64>, at: String },
    SaveProfile { name: String, title: String, status: String, emoji: String },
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

/// A modal: the app behind is dimmed and cannot be clicked. Only Esc (in `dialogs`) or a button closes it,
/// so a stray click outside does not lose what was typed.
fn window(ctx: &egui::Context, title: &str, add: impl FnOnce(&mut egui::Ui)) -> bool {
    let (id, open) = (egui::Id::new(("dialog", title)), egui::Id::new("open_dialog"));
    let fresh = ctx.data(|d| d.get_temp::<egui::Id>(open)) != Some(id);
    ctx.data_mut(|d| { d.insert_temp(open, id); d.insert_temp(egui::Id::new("fresh_dialog"), fresh); });
    egui::Modal::new(id).show(ctx, |ui| {
        ui.set_width(380.0);
        ui.label(crate::slack::black(title, 20.0));
        ui.add_space(8.0);
        add(ui);
    });
    true
}

/// Puts the cursor in a dialog's first field on the frame it opens, and not again after a click elsewhere.
fn first_focus(ui: &egui::Ui, field: &egui::Response) {
    if ui.data(|d| d.get_temp::<bool>(egui::Id::new("fresh_dialog"))).unwrap_or(false) { field.request_focus(); }
}

fn picker(ui: &mut egui::Ui, people: &HashMap<i64, String>, me: i64, skip: &[i64], picked: &mut HashSet<i64>, filter: &mut String) {
    let r = ui.add(egui::TextEdit::singleline(filter).hint_text("Search people").desired_width(f32::INFINITY));
    first_focus(ui, &r);
    let f = filter.to_lowercase();
    let mut list: Vec<(&i64, &String)> = people.iter().filter(|(id, n)| **id != me && !skip.contains(id) && n.to_lowercase().contains(&f)).collect();
    list.sort_by_key(|(_, n)| n.to_lowercase());
    egui::ScrollArea::vertical().max_height(240.0).show(ui, |ui| {
        for (id, name) in list {
            let mut on = picked.contains(id);
            if ui.checkbox(&mut on, name).changed() { if on { picked.insert(*id); } else { picked.remove(id); } }
        }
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
            picker(ui, people, me, &[], picked, filter);
            ui.weak(format!("{} chosen (up to 8)", picked.len()));
            if ui.add_enabled((1..=8).contains(&picked.len()), theme::primary(ctx, "Start")).clicked() {
                go.push(Go::Dm(picked.iter().copied().collect()));
                done = true;
            }
        }),
        Dialog::AddPeople { conversation, picked, filter } => window(ctx, "Add people", |ui| {
            let members = conversations.iter().find(|c| c.id == *conversation).map(|c| c.member_ids.clone()).unwrap_or_default();
            picker(ui, people, me, &members, picked, filter);
            if ui.add_enabled(!picked.is_empty(), theme::primary(ctx, "Add")).clicked() {
                go.push(Go::AddPeople(*conversation, picked.iter().copied().collect()));
                done = true;
            }
        }),
        Dialog::NewChannel { name, topic, private } => window(ctx, "New channel", |ui| {
            ui.label("Name");
            let r = ui.add(egui::TextEdit::singleline(name).hint_text("e.g. design-team").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            let clean = channel_name(name);
            if clean != *name && !name.is_empty() { ui.weak(format!("It will be called #{clean}")); }
            ui.label("Topic (optional)");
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
        Dialog::Switcher { query } => window(ctx, "Jump to", |ui| {
            ui.add(egui::TextEdit::singleline(query).hint_text("A channel or a person").desired_width(f32::INFINITY)).request_focus();
            let q = query.to_lowercase();
            let enter = ui.input(|i| i.key_pressed(egui::Key::Enter));
            let hits = conversations.iter().map(|c| (c.id, conv_name(c, me, people))).filter(|(_, n)| n.to_lowercase().contains(&q)).take(8);
            for (i, (id, name)) in hits.enumerate() {
                if ui.selectable_label(i == 0, name).clicked() || (i == 0 && enter) { go.push(Go::Open(id)); done = true }
            }
        }),
        Dialog::Search { query, results, waiting } => window(ctx, "Search messages", |ui| {
            let r = ui.add(egui::TextEdit::singleline(query).hint_text("Words, in:channel, from:name, has:file").desired_width(f32::INFINITY));
            first_focus(ui, &r);
            let enter = r.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
            if (ui.button("Search").clicked() || enter) && !query.trim().is_empty() {
                go.push(Go::Search(query.trim().into()));
                *waiting = true;
            }
            if *waiting { ui.weak("Searching…"); }
            let Some(found) = results else { return };
            if found.is_empty() && !*waiting { ui.weak("Nothing found."); }
            egui::ScrollArea::vertical().max_height(360.0).show(ui, |ui| {
                for m in found.iter() {
                    let place = conversations.iter().find(|c| c.id == m.conversation_id).map(|c| conv_name(c, me, people));
                    let who = people.get(&m.user_id).map_or("Someone", |n| n.as_str());
                    let when = text::local(&m.created_at).map(|t| t.format(&format!("%-d %b %Y, {}", text::hm())).to_string()).unwrap_or_default();
                    ui.weak(format!("{who} · {} · {when}", place.as_deref().unwrap_or("a channel you have not joined")));
                    ui.label(snippet(&m.body, 240));
                    if place.is_some() && ui.small_button("Open conversation").clicked() { go.push(Go::Open(m.conversation_id)); done = true }
                    ui.separator();
                }
            });
        }),
        Dialog::Bookmark { title, url } => window(ctx, "Add bookmark", |ui| {
            ui.label("Name");
            let r = ui.add(egui::TextEdit::singleline(title).desired_width(f32::INFINITY));
            first_focus(ui, &r);
            ui.label("Web address");
            ui.add(egui::TextEdit::singleline(url).hint_text("https://…").desired_width(f32::INFINITY));
            if ui.add_enabled(!title.trim().is_empty() && !url.trim().is_empty(), theme::primary(ctx, "Add")).clicked() {
                if let Some(id) = s.open { go.push(Go::AddBookmark(id, title.trim().into(), url.trim().into())); }
                done = true;
            }
        }),
        Dialog::Lists { tab } => window(ctx, "Saved items and activity", |ui| library::lists(ui, s, tab, &mut go, &mut done)),
        Dialog::Profile { name, title, status, emoji } => window(ctx, "Your profile", |ui| library::profile(ui, ctx, name, title, status, emoji, &mut go, &mut done)),
        Dialog::Preferences => window(ctx, "Preferences", |ui| library::preferences(ui, &s.prefs, &mut go)),
        Dialog::Groups { handle, name } => window(ctx, "User groups", |ui| library::groups(ui, ctx, s, handle, name, &mut go)),
        Dialog::Sections { new, edits } => window(ctx, "Sidebar sections", |ui| library::sections(ui, ctx, &s.sections, new, edits, &mut go)),
        Dialog::When(later) => window(ctx, match later { library::Later::Remind(_) => "Remind me about this", _ => "Send this later" }, |ui| {
            if let Some(at) = library::pick_time(ui) {
                go.push(match later {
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

/// The panel on the right with this conversation's settings, people, pins and bookmarks.
pub fn details(ui: &mut egui::Ui, s: &mut Session, c: &Conversation) -> Vec<Go> {
    let mut go = vec![];
    let channel = c.kind == "channel";
    let archived = c.archived_at.is_some();
    let general = c.name.as_deref() == Some("general");
    if s.topic_edit.0 != c.id { s.topic_edit = (c.id, c.topic.clone().unwrap_or_default()) }
    egui::Panel::right("details").default_size(300.0).show(ui, |ui| {
        ui.horizontal(|ui| {
            ui.heading("Details");
            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| { if ui.button("Close").clicked() { s.details = false } });
        });
        ui.separator();
        egui::ScrollArea::vertical().auto_shrink([false; 2]).show(ui, |ui| {
            ui.strong(conv_name(c, s.me.id, &s.people));
            if c.is_private && channel { ui.weak("Private channel"); }
            if archived { ui.weak("Archived"); }
            if channel {
                ui.add_space(6.0);
                ui.label("Topic");
                ui.add_enabled(!archived, egui::TextEdit::singleline(&mut s.topic_edit.1).desired_width(f32::INFINITY));
                if s.topic_edit.1.trim() != c.topic.as_deref().unwrap_or("") && ui.button("Save topic").clicked() {
                    go.push(Go::Topic(c.id, s.topic_edit.1.trim().into()));
                }
            }
            ui.add_space(8.0);
            ui.label(egui::RichText::new("Notifications").strong());
            for (value, label) in [("all", "Every message"), ("mentions", "Mentions only"), ("nothing", "Nothing")] {
                if ui.radio(c.notify == value, label).clicked() && c.notify != value { go.push(Go::Prefs(c.id, serde_json::json!({ "notify": value }))) }
            }
            let (mut muted, mut starred) = (c.muted, c.starred);
            if ui.checkbox(&mut muted, "Mute").changed() { go.push(Go::Prefs(c.id, serde_json::json!({ "muted": muted }))) }
            if ui.checkbox(&mut starred, "Star").changed() { go.push(Go::Prefs(c.id, serde_json::json!({ "starred": starred }))) }

            if !s.sections.is_empty() {
                ui.add_space(8.0);
                ui.label(egui::RichText::new("Sidebar section").strong());
                let current = s.sections.iter().find(|x| Some(x.id) == c.section_id).map_or("None", |x| x.name.as_str());
                egui::ComboBox::from_id_salt("section").selected_text(current).show_ui(ui, |ui| {
                    if ui.selectable_label(c.section_id.is_none(), "None").clicked() && c.section_id.is_some() { go.push(Go::SetSection(c.id, None)) }
                    for x in &s.sections { if ui.selectable_label(c.section_id == Some(x.id), &x.name).clicked() && c.section_id != Some(x.id) { go.push(Go::SetSection(c.id, Some(x.id))) } }
                });
            }
            ui.add_space(8.0);
            ui.label(egui::RichText::new(format!("People ({})", c.member_ids.len())).strong());
            for id in &c.member_ids {
                let name = s.people.get(id).map_or("Someone", |n| n.as_str());
                ui.label(if *id == s.me.id { format!("{name} (you)") } else { name.to_string() });
            }
            if channel && !archived && ui.button("Add people").clicked() {
                s.dialog = Some(Dialog::AddPeople { conversation: c.id, picked: HashSet::new(), filter: String::new() });
            }

            ui.add_space(8.0);
            let pins = s.pin_msgs.get(&c.id).map(|v| v.as_slice()).unwrap_or(&[]);
            ui.label(egui::RichText::new(format!("Pinned ({})", pins.len())).strong());
            for m in pins {
                ui.weak(s.people.get(&m.user_id).map_or("Someone", |n| n.as_str()));
                ui.label(snippet(&m.body, 120));
                if ui.small_button("Unpin").clicked() { go.push(Go::Unpin(c.id, m.id)) }
            }

            ui.add_space(8.0);
            let marks: &[Bookmark] = s.bookmarks.get(&c.id).map(|v| v.as_slice()).unwrap_or(&[]);
            ui.label(egui::RichText::new(format!("Bookmarks ({})", marks.len())).strong());
            for b in marks {
                ui.horizontal(|ui| {
                    ui.hyperlink_to(&b.title, &b.url);
                    if ui.small_button("Remove").clicked() { go.push(Go::DelBookmark(c.id, b.id)) }
                });
            }
            if !archived && ui.button("Add bookmark").clicked() { s.dialog = Some(Dialog::Bookmark { title: String::new(), url: String::new() }) }

            if channel && !general {
                ui.add_space(12.0);
                if ui.button("Leave channel").clicked() { go.push(Go::Leave(c.id)) }
                if !archived && ui.button("Archive channel").clicked() { s.dialog = Some(Dialog::Archive(c.id)) }
            }
        });
    });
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
    fn snippets_cut_on_characters_not_bytes() {
        assert_eq!(snippet("hello\nworld", 50), "hello world");
        assert_eq!(snippet("héllo wörld", 5), "héllo…");
    }
}
