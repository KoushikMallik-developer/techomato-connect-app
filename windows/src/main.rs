#![windows_subsystem = "windows"]
mod api;

use api::{Api, Conversation, Message, User, SIGNED_OUT};
use eframe::egui;
use std::{collections::HashMap, sync::mpsc, thread, time::Duration};

enum Event {
    SignedIn(Result<(Api, User), String>),
    Loaded(Vec<Conversation>, Vec<User>),
    History(i64, Vec<Message>),
    Live(Message),
    Reconnected,
    Refreshed(Vec<Conversation>, Vec<User>),
    SignedOut,
    SendFailed(i64, String, String),
    Failed(String),
}

#[derive(PartialEq, Debug)]
enum Plan { Reload, MarkRead, Unread, Nothing }

/// What a live message means for me: an unknown conversation needs a reload; someone else's message is read if open, else unread.
fn plan(known: bool, mine: bool, open: bool) -> Plan {
    match (known, mine, open) {
        (false, _, _) => Plan::Reload,
        (_, true, _) => Plan::Nothing,
        (_, _, true) => Plan::MarkRead,
        _ => Plan::Unread,
    }
}

struct Session {
    api: Api,
    me: User,
    conversations: Vec<Conversation>,
    people: HashMap<i64, String>,
    open: Option<i64>,
    messages: HashMap<i64, Vec<Message>>,
    draft: String,
    reloading: bool, // one list reload at a time; a message that arrives meanwhile asks for one more
    reload_again: bool,
}

struct App {
    tx: mpsc::Sender<Event>,
    rx: mpsc::Receiver<Event>,
    server: String,
    email: String,
    password: String,
    busy: bool,
    error: String,
    session: Option<Session>,
}

impl App {
    fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            tx, rx, server: "https://connect-api.techomato.com".into(),
            email: String::new(), password: String::new(), busy: false, error: String::new(), session: None,
        }
    }

    /// Runs `job` off the UI thread and wakes the UI with its event.
    fn spawn(&self, ctx: &egui::Context, job: impl FnOnce() -> Event + Send + 'static) {
        let (tx, ctx) = (self.tx.clone(), ctx.clone());
        thread::spawn(move || { let _ = tx.send(job()); ctx.request_repaint(); });
    }

    fn open(&mut self, ctx: &egui::Context, id: i64) {
        let Some(s) = self.session.as_mut() else { return };
        s.open = Some(id);
        for c in s.conversations.iter_mut().filter(|c| c.id == id) { c.unread = 0 }
        self.error.clear();
        let api = s.api.clone();
        self.spawn(ctx, move || match api.get::<Vec<Message>>(&format!("/conversations/{id}/messages?limit=100")) {
            Ok(m) => Event::History(id, m),
            Err(e) => Event::Failed(e),
        });
    }

    /// Reloads the conversation and people lists; while one is running, asks for one more after it.
    fn reload(&mut self, ctx: &egui::Context) {
        let Some(s) = self.session.as_mut() else { return };
        if s.reloading { s.reload_again = true; return }
        s.reloading = true;
        let api = s.api.clone();
        self.spawn(ctx, move || match (api.get::<Vec<Conversation>>("/conversations"), api.get::<Vec<User>>("/users")) {
            (Ok(c), Ok(u)) => Event::Refreshed(c, u),
            (Err(e), _) | (_, Err(e)) => Event::Failed(e),
        });
    }

    fn mark_read(api: &Api, id: i64, last: i64) {
        let api = api.clone();
        thread::spawn(move || { let _ = api.mark_read(id, last); });
    }

    fn handle(&mut self, ctx: &egui::Context, event: Event) {
        match event {
            Event::SignedIn(Err(e)) => { self.busy = false; self.error = e }
            Event::SignedIn(Ok((api, me))) => {
                self.busy = false;
                self.password.clear();
                let (tx, ctx2, live) = (self.tx.clone(), ctx.clone(), api.clone());
                thread::spawn(move || for attempt in 0.. {
                    if attempt > 0 {
                        // catch up once the new socket is registered (the server needs about a second)
                        let (tx, ctx) = (tx.clone(), ctx2.clone());
                        thread::spawn(move || { thread::sleep(Duration::from_secs(3)); let _ = tx.send(Event::Reconnected); ctx.request_repaint(); });
                    }
                    if live.listen(|m| { let _ = tx.send(Event::Live(m)); ctx2.request_repaint(); }).err().as_deref() == Some(SIGNED_OUT) {
                        let _ = tx.send(Event::SignedOut);
                        ctx2.request_repaint();
                        break;
                    }
                    thread::sleep(Duration::from_secs(3)); // dropped: reconnect
                });
                self.session = Some(Session {
                    api: api.clone(), me, conversations: vec![], people: HashMap::new(),
                    open: None, messages: HashMap::new(), draft: String::new(), reloading: false, reload_again: false,
                });
                self.spawn(ctx, move || {
                    match (api.get::<Vec<Conversation>>("/conversations"), api.get::<Vec<User>>("/users")) {
                        (Ok(c), Ok(u)) => Event::Loaded(c, u),
                        (Err(e), _) | (_, Err(e)) => Event::Failed(e),
                    }
                });
            }
            Event::Loaded(conversations, users) => {
                let first = conversations.iter().find(|c| c.name.as_deref() == Some("general")).or(conversations.first()).map(|c| c.id);
                if let Some(s) = self.session.as_mut() {
                    s.conversations = conversations;
                    s.people = users.into_iter().map(|u| (u.id, u.display_name)).collect();
                }
                if let Some(id) = first { self.open(ctx, id) }
            }
            Event::History(id, m) => if let Some(s) = self.session.as_mut() {
                if let (true, Some(last)) = (s.open == Some(id), m.last()) { Self::mark_read(&s.api, id, last.id) }
                s.messages.insert(id, m);
            },
            Event::Live(m) => if let Some(s) = self.session.as_mut() {
                if m.parent_id.is_some() { return } // thread replies are not shown yet
                let plan = plan(s.conversations.iter().any(|c| c.id == m.conversation_id), m.user_id == s.me.id, s.open == Some(m.conversation_id));
                if plan == Plan::Reload {
                    // a new DM or channel: reload the list (it carries the unread count too)
                    self.reload(ctx);
                    return;
                }
                match plan {
                    Plan::MarkRead => Self::mark_read(&s.api, m.conversation_id, m.id),
                    Plan::Unread => if let Some(c) = s.conversations.iter_mut().find(|c| c.id == m.conversation_id) { c.unread += 1 },
                    _ => {}
                }
                let list = s.messages.entry(m.conversation_id).or_default();
                if !list.iter().any(|x| x.id == m.id) { list.push(m) }
            },
            Event::Refreshed(conversations, users) => {
                let Some(s) = self.session.as_mut() else { return };
                s.reloading = false;
                s.conversations = conversations;
                s.people = users.into_iter().map(|u| (u.id, u.display_name)).collect();
                if std::mem::take(&mut s.reload_again) { self.reload(ctx) }
            }
            Event::Reconnected => if let Some(id) = self.session.as_ref().and_then(|s| s.open) { self.open(ctx, id) },
            Event::SignedOut => { self.session = None; self.error = "Your session ended. Sign in again.".into() }
            Event::SendFailed(id, body, e) => {
                self.error = e;
                if let Some(s) = self.session.as_mut() { if s.draft.is_empty() && s.open == Some(id) { s.draft = body } }
            }
            Event::Failed(e) => {
                self.error = e;
                if let Some(s) = self.session.as_mut() { s.reloading = false; s.reload_again = false }
            }
        }
    }

    fn sign_in(&mut self, ui: &mut egui::Ui) {
        ui.vertical_centered(|ui| {
            ui.add_space(80.0);
            ui.heading("Techomato Connect");
            ui.add_space(16.0);
            ui.set_max_width(320.0);
            for (label, value, secret) in [("Server", &mut self.server, false), ("Email", &mut self.email, false), ("Password", &mut self.password, true)] {
                ui.label(label);
                ui.add(egui::TextEdit::singleline(value).password(secret).desired_width(f32::INFINITY));
            }
            ui.add_space(12.0);
            let ready = !self.busy && !self.email.is_empty() && !self.password.is_empty();
            if ui.add_enabled(ready, egui::Button::new(if self.busy { "Signing in…" } else { "Sign in" })).clicked() {
                self.busy = true;
                self.error.clear();
                let (server, email, pass) = (self.server.clone(), self.email.clone(), self.password.clone());
                self.spawn(ui.ctx(), move || Event::SignedIn(Api::login(&server, &email, &pass)));
            }
            if !self.error.is_empty() { ui.colored_label(egui::Color32::LIGHT_RED, &self.error); }
        });
    }

    fn workspace(&mut self, ui: &mut egui::Ui) {
        let ctx = ui.ctx().clone();
        let ctx = &ctx;
        let mut pick = None;
        let mut send = None;
        let Some(s) = self.session.as_mut() else { return };
        let name_of = |c: &Conversation, s: &Session| match (&c.kind[..], &c.name) {
            ("channel", Some(n)) => format!("# {n}"),
            _ => c.member_ids.iter().filter(|&&id| id != s.me.id).filter_map(|id| s.people.get(id)).cloned().collect::<Vec<_>>().join(", "),
        };
        egui::Panel::left("nav").default_size(230.0).show(ui, |ui| {
            ui.heading("Connect");
            ui.label(&s.me.display_name);
            ui.separator();
            egui::ScrollArea::vertical().show(ui, |ui| {
                for c in &s.conversations {
                    let mut label = egui::RichText::new(name_of(c, s));
                    if c.unread > 0 { label = label.strong() }
                    if ui.selectable_label(s.open == Some(c.id), label).clicked() { pick = Some(c.id) }
                }
            });
        });
        egui::Panel::bottom("composer").show(ui, |ui| {
            ui.add_space(6.0);
            if !self.error.is_empty() { ui.colored_label(egui::Color32::LIGHT_RED, &self.error); }
            let edit = ui.add(egui::TextEdit::multiline(&mut s.draft).desired_rows(2).desired_width(f32::INFINITY)
                .hint_text("Message (Enter sends, Shift+Enter adds a line)"));
            let enter = edit.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter) && !i.modifiers.shift);
            if enter {
                let body = s.draft.trim().to_string();
                s.draft.clear(); // the trailing newline Enter typed is trimmed away above
                if let (false, Some(id)) = (body.is_empty(), s.open) { send = Some((id, body)) }
            }
            ui.add_space(6.0);
        });
        egui::CentralPanel::default().show(ui, |ui| {
            if let Some(c) = s.open.and_then(|id| s.conversations.iter().find(|c| c.id == id)) {
                ui.heading(name_of(c, s));
                ui.separator();
            }
            egui::ScrollArea::vertical().stick_to_bottom(true).auto_shrink([false; 2]).show(ui, |ui| {
                for m in s.open.and_then(|id| s.messages.get(&id)).into_iter().flatten().filter(|m| m.deleted_at.is_none()) {
                    ui.horizontal(|ui| {
                        ui.strong(s.people.get(&m.user_id).map_or("Someone", |n| n.as_str()));
                        // shortcut: shows the UTC time of day as sent; convert to local time when a date crate is worth adding
                        ui.weak(m.created_at.get(11..16).unwrap_or(""));
                    });
                    ui.label(&m.body);
                    ui.add_space(8.0);
                }
            });
        });
        if let Some(id) = pick { self.open(ctx, id) }
        if let Some((id, body)) = send {
            let api = self.session.as_ref().unwrap().api.clone();
            self.error.clear();
            self.spawn(ctx, move || match api.send(id, &body) {
                Ok(m) => Event::Live(m),
                Err(e) => Event::SendFailed(id, body, e),
            });
        }
    }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        while let Ok(event) = self.rx.try_recv() { self.handle(&ctx, event) }
        if self.session.is_some() { self.workspace(ui) } else { egui::CentralPanel::default().show(ui, |ui| self.sign_in(ui)); }
    }
}

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default().with_inner_size([1100.0, 720.0]).with_title("Techomato Connect"),
        ..Default::default()
    };
    eframe::run_native("Techomato Connect", options, Box::new(|_| Ok(Box::new(App::new()))))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_live_message_is_reloaded_read_or_counted_unread() {
        assert_eq!(plan(false, false, false), Plan::Reload);
        assert_eq!(plan(true, true, true), Plan::Nothing);
        assert_eq!(plan(true, false, true), Plan::MarkRead);
        assert_eq!(plan(true, false, false), Plan::Unread);
    }
}
