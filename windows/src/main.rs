#![windows_subsystem = "windows"]
mod api;
mod huddle;
mod library;
mod panels;
mod slack;
mod stage;
use slack::Lead;
mod text;
mod theme;

use api::{Api, Bookmark, Group, Section, Conversation, FileRef, Live, Message, User, SIGNED_OUT};
use eframe::egui;
use panels::{Dialog, Go};
use library::{Later, Lists};
use std::sync::mpsc::Sender;
use std::{collections::{HashMap, HashSet}, sync::{mpsc, Arc}, thread, time::{Duration, Instant}};

/// How many messages one request loads; a full page means there may be earlier ones.
const PAGE: usize = 100;

enum Event {
    SignedIn(Result<(Api, User), String>),
    Loaded(Vec<Conversation>, Vec<User>),
    History(i64, Vec<Message>),
    Older(i64, Vec<Message>), // the page before the oldest one shown
    Changed(Message), // edited, deleted, or a thread's reply count moved
    Reacted { message: i64, emoji: String, user: i64, added: bool },
    Pinned { conversation: i64, message: i64, added: bool },
    Pins(i64, Vec<Message>),
    SavedAll(Vec<Message>),
    SavedOne(i64, bool),
    Replies(i64, Vec<Message>),
    Done, // an action went through; the live connection brings the change itself
    Live(Message),
    Reconnected,
    Link(bool), // the live connection came up (true) or dropped (false)
    Refreshed(Vec<Conversation>, Vec<User>),
    SignedOut,
    SendFailed(i64, String, Vec<FileRef>, String),
    Uploaded(i64, Result<FileRef, String>), // an empty error means the person closed the file dialog
    Image(i64, Option<egui::ColorImage>),
    Saved(Result<String, String>), // where a downloaded file went
    Typing { conversation: i64, user: i64 },
    Opened(Conversation), // a new or joined conversation: add it and open it
    Browse(Vec<Conversation>),
    Found(Vec<Message>),
    Bookmarks(i64, Vec<Bookmark>),
    BookmarksStale(i64), // someone changed a conversation's bookmarks
    Reload, // something changed in the conversation list
    Left(i64),
    Lists(Lists),
    ListsStale,
    Sections(Vec<Section>),
    SectionsStale,
    Groups(Vec<Group>),
    GroupsStale,
    Reminder(Message),
    Notice(String),
    Huddles(Vec<api::HuddleInfo>),
    HuddleUpdated(i64, Vec<i64>),
    HuddleRing(i64, i64),
    HuddleDeclined(i64, i64),
    HuddleToken(i64, Result<(String, String), String>),
    HuddleMsg(huddle::Msg),
    Failed(String),
}

/// What a person can do to a message from its right-click menu.
enum Act {
    React(i64, String),
    Thread(Message),
    Edit(Message),
    Delete(i64),
    Pin(i64, i64, bool), // conversation, message, pin or unpin
    Save(i64, bool),
    Copy(String),
    LoadImage(i64),
    Download(FileRef),
    Remind(i64),
}

/// A picture attachment being fetched or on screen.
enum Img {
    Loading,
    Ready(egui::TextureHandle),
    Failed,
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

/// A huddle start pings me unless I started it, the conversation is muted or silent, or the window is in front.
fn pings_for_huddle(kind: &str, mine: bool, muted: bool, notify: &str, focused: bool) -> bool {
    kind == "huddle_started" && !mine && !muted && notify != "nothing" && !focused
}

struct Session {
    api: Api,
    me: User,
    conversations: Vec<Conversation>,
    people: HashMap<i64, String>,
    open: Option<i64>,
    messages: HashMap<i64, Vec<Message>>,
    attach: HashMap<i64, Vec<FileRef>>, // per conversation, uploaded files waiting to go with the next message
    uploading: HashSet<i64>,
    typing: HashMap<(i64, i64), Instant>, // (conversation, person) -> when they last typed
    typed_at: Option<Instant>, // when I last told the server I was typing
    socket: mpsc::Sender<String>, // things to say over the live connection
    images: HashMap<i64, Img>,
    thread: Option<Message>, // the message whose replies are open on the right
    replies: Vec<Message>,
    thread_draft: String,
    editing: Option<i64>, // the message being edited in the composer
    edit_text: String,
    deleting: Option<i64>, // asking "delete this message?"
    pinned: HashMap<i64, HashSet<i64>>, // per conversation, the ids of pinned messages
    saved: HashSet<i64>,
    older: HashMap<i64, bool>, // whether a conversation may have messages before the ones loaded
    divider: Option<i64>, // the last message I had read when I opened this conversation with unread ones: "New messages" goes after it
    drafts: HashMap<i64, String>, // one unsent message per conversation, as on the web
    online: bool, // false while the live connection is down, so people know messages may be late
    reloading: bool, // one list reload at a time; a message that arrives meanwhile asks for one more
    reload_again: bool,
    dialog: Option<Dialog>,
    details: bool, // the details panel is showing
    topic_edit: (i64, String), // the topic being typed for a conversation
    bookmarks: HashMap<i64, Vec<Bookmark>>,
    pin_msgs: HashMap<i64, Vec<Message>>,
    lists: Lists,
    sections: Vec<Section>,
    groups: Option<Vec<Group>>,
    prefs: theme::Prefs,
    huddles: HashMap<i64, Vec<i64>>, // conversation -> who is in its huddle
    call: Option<Call>, // the huddle I am in
    ringing: Option<(i64, i64, Instant)>, // (conversation, caller, since): someone is calling me
    rail: u8, // 0 Home, 1 DMs: what the sidebar lists
    only_unread: bool, // "All unreads" is on
    closed: HashSet<String>, // the sidebar headings I folded away
}

/// A huddle I am in (or joining).
struct Call {
    conversation: i64,
    cmd: Option<Sender<huddle::Cmd>>, // None until the audio connection exists
    members: Vec<huddle::Member>,
    note: String,
    muted: bool,
    beat: Instant, // when I last told the server I am still here
    stage: stage::Stage, // cameras and shared screens
    watching: bool, // what the audio thread was last told: whether the stage is open
}

/// How long a call rings, as on the web.
const RING: Duration = Duration::from_secs(30);
/// The server forgets someone it has not heard from for 30 s; the web app beats every 15.
const BEAT: Duration = Duration::from_secs(15);

struct App {
    tx: mpsc::Sender<Event>,
    rx: mpsc::Receiver<Event>,
    server: String,
    email: String,
    password: String,
    busy: bool,
    show_password: bool,
    title: String,
    bar: Option<(egui::Color32, egui::Color32)>, // the colours the window title bar was last given
    notice: String, // a calm message, e.g. where a downloaded file went
    auto_sign_in: bool, // debug builds only: sign in at once with CONNECT_EMAIL and CONNECT_PASSWORD, for screenshots and tests
    focus_email: bool, // put the cursor in the first empty field once, when the sign-in screen first shows
    error: String,
    session: Option<Session>,
}

const DEFAULT_SERVER: &str = "https://connect-api.techomato.com";

impl App {
    fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        let mut app = Self {
            tx, rx, server: DEFAULT_SERVER.into(),
            email: String::new(), password: String::new(), busy: false, show_password: false, title: String::new(), bar: None, notice: String::new(), focus_email: true, error: String::new(), session: None, auto_sign_in: false,
        };
        #[cfg(debug_assertions)]
        if let Ok(server) = std::env::var("CONNECT_SERVER") { app.server = server } // for testing against a local server; release builds ignore it
        #[cfg(debug_assertions)]
        if let (Ok(email), Ok(password)) = (std::env::var("CONNECT_EMAIL"), std::env::var("CONNECT_PASSWORD")) { app.email = email; app.password = password; app.auto_sign_in = true }
        app
    }

    /// Runs `job` off the UI thread and wakes the UI with its event.
    fn spawn(&self, ctx: &egui::Context, job: impl FnOnce() -> Event + Send + 'static) {
        let (tx, ctx) = (self.tx.clone(), ctx.clone());
        thread::spawn(move || { let _ = tx.send(job()); ctx.request_repaint(); });
    }

    fn open(&mut self, ctx: &egui::Context, id: i64) {
        let Some(s) = self.session.as_mut() else { return };
        if s.open != Some(id) { // a reconnect reopens the same conversation: keep the line where it is
            s.divider = s.conversations.iter().find(|c| c.id == id && c.unread > 0).map(|c| c.last_read_id.unwrap_or(0));
        }
        s.open = Some(id);
        for c in s.conversations.iter_mut().filter(|c| c.id == id) { c.unread = 0 }
        self.error.clear();
        let api = s.api.clone();
        let pins = api.clone();
        self.spawn(ctx, move || match pins.get::<Vec<Message>>(&format!("/conversations/{id}/pins")) {
            Ok(m) => Event::Pins(id, m),
            Err(e) => Event::Failed(e),
        });
        self.spawn(ctx, move || match api.get::<Vec<Message>>(&format!("/conversations/{id}/messages?limit={PAGE}")) {
            Ok(m) => Event::History(id, m),
            Err(e) => Event::Failed(e),
        });
        self.load_bookmarks(ctx, id);
    }

    fn load_bookmarks(&self, ctx: &egui::Context, id: i64) {
        let Some(s) = self.session.as_ref() else { return };
        let api = s.api.clone();
        self.spawn(ctx, move || match api.get::<Vec<Bookmark>>(&format!("/conversations/{id}/bookmarks")) {
            Ok(b) => Event::Bookmarks(id, b),
            Err(e) => Event::Failed(e),
        });
    }

    fn load_sections(&self, ctx: &egui::Context) {
        let Some(s) = self.session.as_ref() else { return };
        let api = s.api.clone();
        self.spawn(ctx, move || match api.get::<Vec<Section>>("/sections") { Ok(l) => Event::Sections(l), Err(e) => Event::Failed(e) });
    }

    fn load_groups(&self, ctx: &egui::Context) {
        let Some(s) = self.session.as_ref() else { return };
        let api = s.api.clone();
        self.spawn(ctx, move || match api.get::<Vec<Group>>("/groups") { Ok(l) => Event::Groups(l), Err(e) => Event::Failed(e) });
    }

    fn load_lists(&self, ctx: &egui::Context) {
        let Some(s) = self.session.as_ref() else { return };
        let api = s.api.clone();
        self.spawn(ctx, move || {
            let l = (|| Ok::<_, String>(Lists {
                loaded: true,
                saved: api.get("/saved")?, reminders: api.get("/reminders")?, scheduled: api.get("/scheduled")?,
                threads: api.get("/threads")?, mentions: api.get("/mentions")?,
            }))();
            match l { Ok(l) => Event::Lists(l), Err(e) => Event::Failed(e) }
        });
    }

    /// Does what a screen in `panels` asked for; the server's live events bring most results back.
    fn go(&mut self, ctx: &egui::Context, go: Go) {
        let ask = match &go {
            Go::Leave(_) => Some("Leave this channel?"),
            Go::DelGroup(_) => Some("Delete this group? People will no longer be notified by its @handle."),
            Go::DelSection(_) => Some("Delete this section? Its conversations go back to the main list."),
            Go::DelReminder(_) => Some("Delete this reminder?"),
            Go::SignOut => Some("Sign out? You will need your password to sign back in."),
            _ => None,
        };
        if let (Some(text), Some(s)) = (ask, self.session.as_mut()) { s.dialog = Some(Dialog::Confirm { text: text.into(), then: Some(go) }); return }
        match go { Go::Sure(inner) => self.do_go(ctx, *inner), go => self.do_go(ctx, go) }
    }

    fn do_go(&mut self, ctx: &egui::Context, go: Go) {
        let Some(s) = self.session.as_mut() else { return };
        let api = s.api.clone();
        let done = |r: Result<(), String>| match r { Ok(()) => Event::Reload, Err(e) => Event::Failed(e) };
        let opened = |r: Result<Conversation, String>| match r { Ok(c) => Event::Opened(c), Err(e) => Event::Failed(e) };
        match go {
            Go::Dm(ids) => self.spawn(ctx, move || opened(api.post("/dms", Some(serde_json::json!({ "userIds": ids }))))),
            Go::Channel { name, topic, private } => {
                let mut body = serde_json::json!({ "name": name, "isPrivate": private });
                if !topic.is_empty() { body["topic"] = topic.into() }
                self.spawn(ctx, move || opened(api.post("/channels", Some(body))));
            }
            Go::Join(id) => self.spawn(ctx, move || opened(api.post(&format!("/channels/{id}/join"), None))),
            Go::Leave(id) => self.spawn(ctx, move || match api.act("POST", &format!("/channels/{id}/leave"), None) { Ok(()) => Event::Left(id), Err(e) => Event::Failed(e) }),
            Go::Archive(id) => self.spawn(ctx, move || done(api.act("POST", &format!("/channels/{id}/archive"), None))),
            Go::AddPeople(id, ids) => self.spawn(ctx, move || done(api.act("POST", &format!("/channels/{id}/members"), Some(serde_json::json!({ "userIds": ids }))))),
            Go::Prefs(id, body) => {
                for c in s.conversations.iter_mut().filter(|c| c.id == id) { // show it now; the server's answer follows
                    if let Some(n) = body["notify"].as_str() { c.notify = n.into() }
                    if let Some(m) = body["muted"].as_bool() { c.muted = m }
                    if let Some(m) = body["starred"].as_bool() { c.starred = m }
                }
                self.spawn(ctx, move || done(api.act("PATCH", &format!("/conversations/{id}/prefs"), Some(body))));
            }
            Go::Topic(id, topic) => self.spawn(ctx, move || done(api.act("PATCH", &format!("/channels/{id}"), Some(serde_json::json!({ "topic": topic }))))),
            Go::AddBookmark(id, title, url) => self.spawn(ctx, move || match api.post::<serde_json::Value>(&format!("/conversations/{id}/bookmarks"), Some(serde_json::json!({ "title": title, "url": url }))) {
                Ok(_) => Event::BookmarksStale(id),
                Err(e) => Event::Failed(e),
            }),
            Go::DelBookmark(id, bookmark) => self.spawn(ctx, move || match api.act("DELETE", &format!("/conversations/{id}/bookmarks/{bookmark}"), None) {
                Ok(()) => Event::BookmarksStale(id),
                Err(e) => Event::Failed(e),
            }),
            Go::Unpin(c, m) => self.run(ctx, Act::Pin(c, m, false)),
            Go::Open(id) => self.open(ctx, id),
            Go::Search(q) => self.spawn(ctx, move || match api.get::<api::Found>(&format!("/search?q={}", text::pct(&q))) {
                Ok(f) => Event::Found(f.messages),
                Err(e) => Event::Failed(e),
            }),
            Go::LoadLists => self.load_lists(ctx),
            Go::Unsave(id) => self.spawn(ctx, move || match api.act("DELETE", &format!("/saved/{id}"), None) { Ok(()) => Event::SavedOne(id, false), Err(e) => Event::Failed(e) }),
            Go::DelReminder(id) => self.spawn(ctx, move || match api.act("DELETE", &format!("/reminders/{id}"), None) { Ok(()) => Event::ListsStale, Err(e) => Event::Failed(e) }),
            Go::DelScheduled(id) => self.spawn(ctx, move || match api.act("DELETE", &format!("/scheduled/{id}"), None) { Ok(()) => Event::ListsStale, Err(e) => Event::Failed(e) }),
            Go::SendScheduled(id) => self.spawn(ctx, move || match api.act("POST", &format!("/scheduled/{id}/send"), None) { Ok(()) => Event::ListsStale, Err(e) => Event::Failed(e) }),
            Go::OpenThread(m) => { self.open(ctx, m.conversation_id); self.open_thread(ctx, m) }
            Go::Remind(id, at) => self.spawn(ctx, move || match api.post::<serde_json::Value>(&format!("/messages/{id}/remind"), Some(serde_json::json!({ "at": at }))) {
                Ok(_) => Event::Notice("Reminder set".into()),
                Err(e) => Event::Failed(e),
            }),
            Go::Schedule { conversation, body, parent, at } => {
                let mut payload = serde_json::json!({ "body": body, "sendAt": at });
                if let Some(p) = parent { payload["parentId"] = p.into() }
                self.spawn(ctx, move || match api.post::<serde_json::Value>(&format!("/conversations/{conversation}/scheduled"), Some(payload)) {
                    Ok(_) => Event::Notice("Scheduled".into()),
                    Err(e) => Event::Failed(e),
                });
            }
            Go::SaveProfile { name, title, status, emoji } => self.spawn(ctx, move || match api.act("PATCH", "/me", Some(serde_json::json!({
                "displayName": name, "title": title, "statusText": status, "statusEmoji": if emoji.is_empty() { serde_json::Value::Null } else { emoji.into() },
            }))) { Ok(()) => Event::Reload, Err(e) => Event::Failed(e) }),
            Go::PickAvatar => self.spawn(ctx, move || {
                let Some(path) = rfd::FileDialog::new().add_filter("Pictures", &["png", "jpg", "jpeg", "webp"]).pick_file() else { return Event::Notice(String::new()) };
                match (|| {
                    let img = image::open(&path).map_err(|e| e.to_string())?.resize_to_fill(256, 256, image::imageops::FilterType::Lanczos3);
                    let mut png = std::io::Cursor::new(vec![]);
                    img.write_to(&mut png, image::ImageFormat::Png).map_err(|e| e.to_string())?;
                    api.set_avatar(png.into_inner())
                })() { Ok(()) => Event::Notice("Picture updated".into()), Err(e) => Event::Failed(e) }
            }),
            Go::RemoveAvatar => self.spawn(ctx, move || match api.act("DELETE", "/me/avatar", None) { Ok(()) => Event::Notice("Picture removed".into()), Err(e) => Event::Failed(e) }),
            Go::SetTheme(t) => { s.prefs.theme = t; s.prefs.save(); s.prefs.apply(ctx) }
            Go::SetNotify(on) => { s.prefs.notify = on; s.prefs.save() }
            Go::LoadGroups => self.load_groups(ctx),
            Go::NewGroup(handle, name) => self.spawn(ctx, move || match api.post::<serde_json::Value>("/groups", Some(serde_json::json!({ "handle": handle, "name": name }))) { Ok(_) => Event::GroupsStale, Err(e) => Event::Failed(e) }),
            Go::DelGroup(id) => self.spawn(ctx, move || match api.act("DELETE", &format!("/groups/{id}"), None) { Ok(()) => Event::GroupsStale, Err(e) => Event::Failed(e) }),
            Go::GroupMember(g, u, add) => self.spawn(ctx, move || match api.act(if add { "PUT" } else { "DELETE" }, &format!("/groups/{g}/members/{u}"), None) { Ok(()) => Event::GroupsStale, Err(e) => Event::Failed(e) }),
            Go::NewSection(name) => self.spawn(ctx, move || match api.post::<serde_json::Value>("/sections", Some(serde_json::json!({ "name": name }))) { Ok(_) => Event::SectionsStale, Err(e) => Event::Failed(e) }),
            Go::RenameSection(id, name) => self.spawn(ctx, move || match api.act("PATCH", &format!("/sections/{id}"), Some(serde_json::json!({ "name": name }))) { Ok(()) => Event::SectionsStale, Err(e) => Event::Failed(e) }),
            Go::DelSection(id) => self.spawn(ctx, move || match api.act("DELETE", &format!("/sections/{id}"), None) { Ok(()) => Event::SectionsStale, Err(e) => Event::Failed(e) }),
            Go::SetSection(id, section) => {
                for c in s.conversations.iter_mut().filter(|c| c.id == id) { c.section_id = section }
                self.spawn(ctx, move || match api.act("PUT", &format!("/conversations/{id}/section"), Some(serde_json::json!({ "sectionId": section }))) { Ok(()) => Event::SectionsStale, Err(e) => Event::Failed(e) })
            }
            Go::StartHuddle(id) => {
                if s.call.is_some() { return }
                s.call = Some(Call { conversation: id, cmd: None, members: vec![], note: String::new(), muted: false, beat: Instant::now(), stage: Default::default(), watching: false });
                self.error.clear();
                self.spawn(ctx, move || Event::HuddleToken(id, api.huddle_join(id)));
            }
            Go::SignOut => {
                let api = s.api.clone();
                self.session = None;
                self.password.clear();
                std::thread::spawn(move || { let _ = api.act("POST", "/auth/logout", Some(serde_json::json!({}))); });
            }
            Go::Sure(_) => {}
            Go::LeaveHuddle => if let Some(c) = s.call.as_mut() {
                match &c.cmd {
                    Some(cmd) => { let _ = cmd.send(huddle::Cmd::Leave); } // the audio thread reports Ended, which tells the server
                    None => { let id = c.conversation; s.call = None; thread::spawn(move || { let _ = api.act("POST", &format!("/conversations/{id}/huddle/leave"), None); }); }
                }
            },
            Go::MuteHuddle(m) => if let Some(c) = s.call.as_mut() { c.muted = m; if let Some(cmd) = &c.cmd { let _ = cmd.send(huddle::Cmd::Mute(m)); } },
            Go::AcceptRing(id) => { s.ringing = None; self.open(ctx, id); self.go(ctx, Go::StartHuddle(id)) }
            Go::DeclineRing(id) => {
                s.ringing = None;
                self.spawn(ctx, move || match api.act("POST", &format!("/conversations/{id}/huddle/decline"), None) { Ok(()) => Event::Done, Err(e) => Event::Failed(e) });
            }
            Go::LoadBrowse => self.spawn(ctx, move || match api.get::<Vec<Conversation>>("/channels") {
                Ok(l) => Event::Browse(l),
                Err(e) => Event::Failed(e),
            }),
        }
    }

    fn open_thread(&mut self, ctx: &egui::Context, m: Message) {
        let Some(s) = self.session.as_mut() else { return };
        let (api, id) = (s.api.clone(), m.id);
        s.thread = Some(m);
        s.details = false;
        s.replies.clear();
        s.thread_draft.clear();
        self.spawn(ctx, move || match api.get::<Vec<Message>>(&format!("/messages/{id}/replies")) {
            Ok(r) => Event::Replies(id, r),
            Err(e) => Event::Failed(e),
        });
    }

    /// Does what the person chose in a message's menu; the server's live events bring the result back.
    fn run(&mut self, ctx: &egui::Context, act: Act) {
        let Some(s) = self.session.as_mut() else { return };
        let api = s.api.clone();
        let done = |r: Result<(), String>| match r { Ok(()) => Event::Done, Err(e) => Event::Failed(e) };
        match act {
            Act::React(id, emoji) => {
                let mine = s.messages.values().flatten().chain(s.replies.iter()).chain(s.thread.iter()).filter(|m| m.id == id)
                    .any(|m| m.reactions.iter().any(|r| r.emoji == emoji && r.user_ids.contains(&s.me.id)));
                let path = format!("/messages/{id}/reactions/{}", text::pct(&emoji));
                self.spawn(ctx, move || done(api.act(if mine { "DELETE" } else { "PUT" }, &path, None)));
            }
            Act::Thread(m) => self.open_thread(ctx, m),
            Act::Edit(m) => { s.editing = Some(m.id); s.edit_text = m.body }
            Act::Delete(id) => s.deleting = Some(id),
            Act::Pin(conversation, id, add) => {
                let path = format!("/conversations/{conversation}/pins/{id}");
                self.spawn(ctx, move || done(api.act(if add { "PUT" } else { "DELETE" }, &path, None)));
            }
            Act::Save(id, add) => {
                let path = format!("/saved/{id}");
                self.spawn(ctx, move || match api.act(if add { "PUT" } else { "DELETE" }, &path, None) {
                    Ok(()) => Event::SavedOne(id, add),
                    Err(e) => Event::Failed(e),
                });
            }
            Act::Copy(text) => ctx.copy_text(text),
            Act::Remind(id) => s.dialog = Some(Dialog::When(Later::Remind(id))),
            Act::LoadImage(id) => {
                if s.images.contains_key(&id) { return }
                s.images.insert(id, Img::Loading);
                self.spawn(ctx, move || Event::Image(id, api.download(id).ok().and_then(|bytes| {
                    let img = image::load_from_memory(&bytes).ok()?.thumbnail(1024, 1024).to_rgba8();
                    Some(egui::ColorImage::from_rgba_unmultiplied([img.width() as usize, img.height() as usize], img.as_raw()))
                })));
            }
            Act::Download(f) => self.spawn(ctx, move || Event::Saved(save_download(&api, &f))),
        }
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
                let (sock_tx, sock_rx) = mpsc::channel::<String>();
                thread::spawn(move || for attempt in 0.. {
                    if attempt > 0 {
                        // catch up once the new socket is registered (the server needs about a second)
                        let (tx, ctx) = (tx.clone(), ctx2.clone());
                        thread::spawn(move || { thread::sleep(Duration::from_secs(3)); let _ = tx.send(Event::Reconnected); ctx.request_repaint(); });
                    }
                    let up = || { let _ = tx.send(Event::Link(true)); ctx2.request_repaint(); };
                    let ended = live.listen(up, &sock_rx, |e| {
                        let _ = tx.send(match e {
                            Live::Created(m) => Event::Live(m),
                            Live::Changed(m) => Event::Changed(m),
                            Live::Reacted { message, emoji, user, added } => Event::Reacted { message, emoji, user, added },
                            Live::Pinned { conversation, message, added } => Event::Pinned { conversation, message, added },
                            Live::Typing { conversation, user } => Event::Typing { conversation, user },
                            Live::Refresh => Event::Reload,
                            Live::Sections => Event::SectionsStale,
                            Live::Scheduled => Event::ListsStale,
                            Live::Groups => Event::GroupsStale,
                            Live::Reminder(m) => Event::Reminder(m),
                            Live::HuddleUpdated { conversation, users } => Event::HuddleUpdated(conversation, users),
                            Live::HuddleRing { conversation, from } => Event::HuddleRing(conversation, from),
                            Live::HuddleDeclined { conversation, user } => Event::HuddleDeclined(conversation, user),
                            Live::Bookmarks(c) => Event::BookmarksStale(c),
                        });
                        ctx2.request_repaint();
                    });
                    if ended.err().as_deref() == Some(SIGNED_OUT) {
                        let _ = tx.send(Event::SignedOut);
                        ctx2.request_repaint();
                        break;
                    }
                    let _ = tx.send(Event::Link(false));
                    ctx2.request_repaint();
                    thread::sleep(Duration::from_secs(3)); // dropped: reconnect
                });
                self.session = Some(Session {
                    api: api.clone(), me, conversations: vec![], people: HashMap::new(),
                    open: None, messages: HashMap::new(), attach: HashMap::new(), uploading: HashSet::new(), typing: HashMap::new(), typed_at: None, socket: sock_tx, images: HashMap::new(), thread: None, replies: vec![], thread_draft: String::new(), editing: None, edit_text: String::new(), deleting: None, pinned: HashMap::new(), saved: HashSet::new(), older: HashMap::new(), divider: None, drafts: HashMap::new(), online: true, reloading: false, reload_again: false, dialog: None, details: false, topic_edit: (0, String::new()), bookmarks: HashMap::new(), pin_msgs: HashMap::new(), lists: Lists::default(), sections: vec![], groups: None, prefs: theme::Prefs::load(), huddles: HashMap::new(), call: None, ringing: None, rail: 0, only_unread: false, closed: HashSet::new(),
                });
                if let Some(s) = self.session.as_ref() { s.prefs.apply(ctx) }
                let saved = api.clone();
                self.spawn(ctx, move || match saved.get::<Vec<Message>>("/saved") {
                    Ok(m) => Event::SavedAll(m),
                    Err(e) => Event::Failed(e),
                });
                self.load_sections(ctx);
                let huddles = api.clone();
                self.spawn(ctx, move || match huddles.get::<Vec<api::HuddleInfo>>("/huddles") { Ok(h) => Event::Huddles(h), Err(e) => Event::Failed(e) });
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
                    if let Some(me) = users.iter().find(|u| u.id == s.me.id) { s.me = me.clone() }
                    s.people = users.into_iter().map(|u| (u.id, u.display_name)).collect();
                }
                if let Some(id) = first { self.open(ctx, id) }
            }
            Event::History(id, m) => if let Some(s) = self.session.as_mut() {
                if let (true, Some(last)) = (s.open == Some(id), m.last()) { Self::mark_read(&s.api, id, last.id) }
                s.older.insert(id, m.len() >= PAGE);
                s.messages.insert(id, m);
            },
            Event::Older(id, mut m) => if let Some(s) = self.session.as_mut() {
                s.older.insert(id, m.len() >= PAGE);
                let list = s.messages.entry(id).or_default();
                m.retain(|x| !list.iter().any(|y| y.id == x.id));
                list.splice(0..0, m);
            },
            Event::Live(m) => if let Some(s) = self.session.as_mut() {
                if let (Some(parent), false) = (m.parent_id, m.also_in_channel) {
                    // a thread reply belongs in the open thread, not in the channel
                    if s.thread.as_ref().map(|t| t.id) == Some(parent) && !s.replies.iter().any(|r| r.id == m.id) { s.replies.push(m) }
                    return;
                }
                let focused = ctx.input(|i| i.viewport().focused.unwrap_or(true));
                if let Some(c) = s.conversations.iter().find(|c| c.id == m.conversation_id) {
                    if s.prefs.notify && pings_for_huddle(&m.kind, m.user_id == s.me.id, c.muted, &c.notify, focused) {
                        let title = c.name.as_deref().map_or("Direct message".to_string(), |n| format!("# {n}"));
                        let body = m.body.clone();
                        thread::spawn(move || { let _ = notify_rust::Notification::new().summary(&title).body(&body).show(); });
                    }
                }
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
            Event::Changed(m) => if let Some(s) = self.session.as_mut() {
                for x in s.messages.get_mut(&m.conversation_id).into_iter().flatten().chain(s.replies.iter_mut()).filter(|x| x.id == m.id) { *x = m.clone() }
                if s.thread.as_ref().map(|t| t.id) == Some(m.id) { s.thread = Some(m) }
            },
            Event::Reacted { message, emoji, user, added } => if let Some(s) = self.session.as_mut() {
                for x in s.messages.values_mut().flatten().chain(s.replies.iter_mut()).chain(s.thread.iter_mut()).filter(|x| x.id == message) {
                    api::apply_reaction(&mut x.reactions, &emoji, user, added);
                }
            },
            Event::Pinned { conversation, message, added } => if let Some(s) = self.session.as_mut() {
                let set = s.pinned.entry(conversation).or_default();
                if added { set.insert(message); } else { set.remove(&message); }
                let api = s.api.clone();
                self.spawn(ctx, move || match api.get::<Vec<Message>>(&format!("/conversations/{conversation}/pins")) {
                    Ok(m) => Event::Pins(conversation, m),
                    Err(e) => Event::Failed(e),
                });
            },
            Event::Pins(id, list) => if let Some(s) = self.session.as_mut() {
                s.pinned.insert(id, list.iter().map(|m| m.id).collect());
                s.pin_msgs.insert(id, list);
            },
            Event::Opened(c) => {
                let id = c.id;
                if let Some(s) = self.session.as_mut() {
                    match s.conversations.iter_mut().find(|x| x.id == id) {
                        Some(x) => *x = c,
                        None => s.conversations.push(c),
                    }
                }
                self.open(ctx, id);
            }
            Event::Browse(list) => if let Some(Dialog::Browse { list: shown, .. }) = self.session.as_mut().and_then(|s| s.dialog.as_mut()) { *shown = Some(list) },
            Event::Found(list) => if let Some(Dialog::Search { results, waiting, .. }) = self.session.as_mut().and_then(|s| s.dialog.as_mut()) { *results = Some(list); *waiting = false },
            Event::Bookmarks(id, list) => if let Some(s) = self.session.as_mut() { s.bookmarks.insert(id, list); },
            Event::BookmarksStale(id) => if self.session.as_ref().is_some_and(|s| s.open == Some(id)) { self.load_bookmarks(ctx, id) },
            Event::Reload => self.reload(ctx),
            Event::Lists(l) => if let Some(s) = self.session.as_mut() { s.lists = l },
            Event::ListsStale => if matches!(self.session.as_ref().and_then(|s| s.dialog.as_ref()), Some(Dialog::Lists { .. })) { self.load_lists(ctx) },
            Event::Sections(list) => if let Some(s) = self.session.as_mut() { s.sections = list },
            Event::SectionsStale => self.load_sections(ctx),
            Event::Groups(list) => if let Some(s) = self.session.as_mut() { s.groups = Some(list) },
            Event::GroupsStale => if matches!(self.session.as_ref().and_then(|s| s.dialog.as_ref()), Some(Dialog::Groups { .. })) { self.load_groups(ctx) },
            Event::Reminder(m) => {
                let body = panels::snippet(&m.body, 140);
                self.notice = format!("Reminder: {body}");
                if self.session.as_ref().is_some_and(|s| s.prefs.notify) {
                    thread::spawn(move || { let _ = notify_rust::Notification::new().summary("Reminder").body(&body).show(); });
                }
                self.handle(ctx, Event::ListsStale);
            }
            Event::Notice(n) => self.notice = n,
            Event::Huddles(list) => if let Some(s) = self.session.as_mut() { s.huddles = list.into_iter().map(|h| (h.conversation_id, h.user_ids)).collect() },
            Event::HuddleUpdated(conversation, users) => if let Some(s) = self.session.as_mut() {
                if users.is_empty() || users.contains(&s.me.id) { if s.ringing.is_some_and(|r| r.0 == conversation) { s.ringing = None } } // answered, or the caller hung up
                if users.is_empty() { s.huddles.remove(&conversation); } else { s.huddles.insert(conversation, users); }
            },
            Event::HuddleRing(conversation, from) => if let Some(s) = self.session.as_mut() {
                if s.call.is_none() {
                    s.ringing = Some((conversation, from, Instant::now()));
                    if s.prefs.notify {
                        let who = s.people.get(&from).cloned().unwrap_or_else(|| "Someone".into());
                        thread::spawn(move || { let _ = notify_rust::Notification::new().summary("Incoming huddle").body(&format!("{who} is calling you")).show(); });
                    }
                }
            },
            Event::HuddleDeclined(conversation, user) => if let Some(s) = self.session.as_mut() {
                if let Some(c) = s.call.as_mut().filter(|c| c.conversation == conversation) {
                    c.note = format!("{} declined", s.people.get(&user).map_or("Someone", |n| n.as_str()));
                }
            },
            Event::HuddleToken(conversation, result) => {
                let (tx, ctx2) = (self.tx.clone(), ctx.clone());
                let Some(s) = self.session.as_mut() else { return };
                if s.call.as_ref().map(|c| c.conversation) != Some(conversation) { // left before it connected
                    let api = s.api.clone();
                    thread::spawn(move || { let _ = api.act("POST", &format!("/conversations/{conversation}/huddle/leave"), None); });
                    return;
                }
                match result {
                    Ok((url, token)) => {
                        let cmd = huddle::join(url, token, move |m| { let _ = tx.send(Event::HuddleMsg(m)); ctx2.request_repaint(); });
                        if let Some(c) = s.call.as_mut() { c.cmd = Some(cmd); c.beat = Instant::now() }
                    }
                    Err(e) => { s.call = None; self.error = e }
                }
            }
            Event::HuddleMsg(m) => if let Some(s) = self.session.as_mut() {
                match m {
                    huddle::Msg::Roster(list) => if let Some(c) = s.call.as_mut() { c.members = list },
                    huddle::Msg::Note(n) => if let Some(c) = s.call.as_mut() { c.note = n },
                    huddle::Msg::Ended(err) => if let Some(mut c) = s.call.take() {
                        c.stage.leave_full(ctx);
                        let api = s.api.clone();
                        let id = c.conversation;
                        thread::spawn(move || { let _ = api.act("POST", &format!("/conversations/{id}/huddle/leave"), None); });
                        if let Some(e) = err { self.error = e }
                    },
                    video => if let Some(c) = s.call.as_mut() { c.stage.apply(ctx, video) },
                }
            },
            Event::Left(id) => {
                if let Some(s) = self.session.as_mut() {
                    s.conversations.retain(|c| c.id != id);
                    if s.open == Some(id) { s.open = None }
                }
                self.reload(ctx);
            }
            Event::SavedAll(list) => if let Some(s) = self.session.as_mut() { s.saved = list.iter().map(|m| m.id).collect() },
            Event::SavedOne(id, add) => if let Some(s) = self.session.as_mut() { if add { s.saved.insert(id); } else { s.saved.remove(&id); } },
            Event::Replies(id, list) => if let Some(s) = self.session.as_mut() {
                if s.thread.as_ref().map(|t| t.id) == Some(id) { s.replies = list }
            },
            Event::Done => {}
            Event::Refreshed(conversations, users) => {
                let Some(s) = self.session.as_mut() else { return };
                s.reloading = false;
                s.conversations = conversations;
                if let Some(me) = users.iter().find(|u| u.id == s.me.id) { s.me = me.clone() }
                s.people = users.into_iter().map(|u| (u.id, u.display_name)).collect();
                if std::mem::take(&mut s.reload_again) { self.reload(ctx) }
            }
            Event::Reconnected => if let Some(id) = self.session.as_ref().and_then(|s| s.open) { self.open(ctx, id) },
            Event::Link(up) => if let Some(s) = self.session.as_mut() { s.online = up },
            Event::SignedOut => { self.session = None; self.error = "Your session ended. Sign in again.".into() }
            Event::SendFailed(id, body, files, e) => {
                self.error = e;
                if let Some(s) = self.session.as_mut() {
                    let d = s.drafts.entry(id).or_default();
                    if d.is_empty() { *d = body }
                    s.attach.entry(id).or_default().extend(files);
                }
            }
            Event::Uploaded(id, result) => if let Some(s) = self.session.as_mut() {
                s.uploading.remove(&id);
                match result {
                    Ok(f) => s.attach.entry(id).or_default().push(f),
                    Err(e) if e.is_empty() => {}
                    Err(e) => self.error = e,
                }
            },
            Event::Image(id, image) => if let Some(s) = self.session.as_mut() {
                s.images.insert(id, match image {
                    Some(img) => Img::Ready(ctx.load_texture(format!("file-{id}"), img, Default::default())),
                    None => Img::Failed,
                });
            },
            Event::Saved(Ok(path)) => self.notice = format!("Saved to {path}"),
            Event::Saved(Err(e)) => self.error = e,
            Event::Typing { conversation, user } => if let Some(s) = self.session.as_mut() { s.typing.insert((conversation, user), Instant::now()); },
            Event::Failed(e) => {
                self.error = e;
                if let Some(s) = self.session.as_mut() { s.reloading = false; s.reload_again = false }
            }
        }
    }

    /// The sign-in page, as the web app's: the aubergine brand panel, and the form.
    fn sign_in(&mut self, ui: &mut egui::Ui) {
        let pal = theme::pal(ui.visuals().dark_mode);
        let mut go = std::mem::take(&mut self.auto_sign_in);
        let wide = ui.available_width() >= 820.0;
        if wide {
            egui::Panel::left("brand").exact_size(ui.available_width() / 2.0).resizable(false).frame(egui::Frame::new().fill(pal.chrome).inner_margin(egui::Margin::symmetric(72, 0))).show_inside(ui, |ui| {
                let white = |a: u8| pal.ink(a);
                ui.vertical(|ui| {
                    ui.add_space((ui.available_height() - 470.0).max(40.0) / 2.0);
                    ui.horizontal(|ui| {
                        slack::logo(ui, 84.0);
                        ui.add_space(8.0);
                        ui.label(slack::black("techomato", 38.0).color(pal.on));
                        ui.label(egui::RichText::new("connect").size(38.0).color(white(235)));
                    });
                    ui.add_space(40.0);
                    ui.label(slack::black("Where\nTechomato talks.", 52.0).color(pal.on));
                    ui.add_space(12.0);
                    ui.label(egui::RichText::new("Techomato's own chat, on servers Techomato runs.").size(18.0).color(white(217)));
                    ui.add_space(28.0);
                    for point in ["A channel for every team", "Threads that keep the channel tidy", "Huddles when talking is faster", "Search that finds it again"] {
                        ui.horizontal(|ui| {
                            let (dot, _) = ui.allocate_exact_size(egui::vec2(8.0, 20.0), egui::Sense::hover());
                            ui.painter().circle_filled(dot.center(), 4.0, pal.badge);
                            ui.add_space(6.0);
                            ui.label(egui::RichText::new(point).size(16.0).color(white(230)));
                        });
                        ui.add_space(4.0);
                    }
                });
            });
        }
        egui::CentralPanel::default().frame(egui::Frame::new().fill(pal.bg)).show_inside(ui, |ui| {
            let width = 400.0_f32.min(ui.available_width() - 48.0);
            ui.vertical_centered(|ui| {
                ui.add_space((ui.available_height() - 470.0).max(24.0) / 2.0);
                ui.scope(|ui| {
                    ui.set_width(width);
                    ui.with_layout(egui::Layout::top_down(egui::Align::Min), |ui| {
                        if !wide { slack::logo(ui, 56.0); ui.add_space(12.0) }
                        ui.label(slack::black("Sign in to Techomato", 30.0).color(pal.text));
                        ui.add_space(4.0);
                        ui.label(egui::RichText::new("Use your Techomato email address and mail password.").size(16.0).color(pal.muted));
                        ui.add_space(14.0);
                        let show = self.show_password;
                        let field = |ui: &mut egui::Ui, label: &str, value: &mut String, secret: bool, hint: &str| {
                            ui.label(slack::bold(label, 15.0).color(pal.text));
                            ui.visuals_mut().selection.stroke = egui::Stroke::new(1.5, pal.link); // the focus outline
                            let edit = egui::TextEdit::singleline(value).password(secret && !show).hint_text(hint)
                                .font(egui::FontId::proportional(16.0)).margin(egui::Margin::symmetric(12, 11)).desired_width(width);
                            ui.add(edit)
                        };
                        let email = field(ui, "Email", &mut self.email, false, "name@techomato.com");
                        if std::mem::take(&mut self.focus_email) { email.request_focus() }
                        go |= email.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                        ui.add_space(6.0);
                        let secret = field(ui, "Password", &mut self.password, true, "Your mail password");
                        go |= secret.lost_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter));
                        if email.changed() || secret.changed() { self.error.clear() } // a stale error goes once they type again
                        ui.horizontal(|ui| {
                            ui.checkbox(&mut self.show_password, "Show password");
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| { ui.hyperlink_to(slack::bold("Forgot password?", 14.0).color(pal.link), "https://email.techomato.com/forgot-password"); });
                        });
                        ui.add_space(8.0);
                        let ready = !self.busy && !self.email.is_empty() && !self.password.is_empty();
                        let button = egui::Button::new(slack::bold(if self.busy { "Signing in…" } else { "Sign in" }, 17.0).color(egui::Color32::WHITE)).fill(pal.brand).min_size(egui::vec2(width, 48.0));
                        go = (ui.add_enabled(ready, button).clicked() || go) && ready;
                        if !self.error.is_empty() { ui.add_space(4.0); ui.colored_label(pal.error_text, &self.error); }
                        ui.add_space(10.0);
                        ui.label(egui::RichText::new("It's the same password as your Techomato email, so you reset it there.").size(13.5).color(pal.muted));
                    });
                });
            });
        });
        if go {
            self.busy = true;
            self.error.clear();
            let (server, email, pass) = (self.server.clone(), self.email.clone(), self.password.clone());
            self.spawn(ui.ctx(), move || Event::SignedIn(Api::login(&server, &email, &pass)));
        }
    }

    fn workspace(&mut self, ui: &mut egui::Ui) {
        let ctx = ui.ctx().clone();
        let ctx = &ctx;
        let mut pick = None;
        let mut send: Option<(i64, String, Vec<FileRef>)> = None;
        let mut attach_pick = None;
        let mut unattach: Option<(i64, usize)> = None;
        let mut older = None;
        let mut acts: Vec<Act> = vec![];
        let mut edited: Option<(i64, String)> = None;
        let mut thread_send: Option<(i64, i64, String)> = None;
        let mut close_thread = false;
        let Some(s) = self.session.as_mut() else { return };
        let name_of = |c: &Conversation, s: &Session| panels::conv_name(c, s.me.id, &s.people);
        let mut gos: Vec<Go> = vec![];
        let mut later: Option<Dialog> = None;
        let pal = theme::pal(ctx.global_style().visuals.dark_mode);
        if ctx.input(|i| i.modifiers.command && i.key_pressed(egui::Key::K)) { s.dialog = Some(Dialog::Switcher { query: String::new() }) }
        let jump = ctx.input(|i| match (i.modifiers.alt, i.key_pressed(egui::Key::ArrowDown), i.key_pressed(egui::Key::ArrowUp)) {
            (true, true, _) => 1, (true, _, true) => -1, _ => 0,
        });
        if jump != 0 { // Alt+Down / Alt+Up: next or previous conversation, in the order the sidebar shows them
            let ids: Vec<i64> = panels::blocks(&s.conversations, &s.sections).iter().flat_map(|(_, v)| v.iter().map(|&i| s.conversations[i].id)).collect();
            pick = text::step(&ids, s.open, jump);
        }
        let unread_all: i64 = s.conversations.iter().filter(|c| !c.muted).map(|c| c.unread).sum();
        let unread_dms: i64 = s.conversations.iter().filter(|c| !c.muted && c.kind != "channel").map(|c| c.unread).sum();
        let white = |a: u8| pal.ink(a);
        egui::Panel::top("topbar").exact_size(40.0).resizable(false).frame(egui::Frame::new().fill(pal.chrome)).show(ui, |ui| {
            let rect = ui.max_rect();
            ui.horizontal_centered(|ui| {
                ui.add_space(14.0);
                slack::logo(ui, 26.0);
                ui.label(slack::black("techomato", 17.0).color(pal.on));
                ui.label(egui::RichText::new("connect").size(17.0).color(white(217)));
            });
            let width = (rect.width() - 460.0).min(640.0);
            if width > 140.0 { // the search pill, centred; it opens search
                let pill = egui::Rect::from_center_size(rect.center(), egui::vec2(width, 28.0));
                let hit = ui.interact(pill, ui.id().with("search-pill"), egui::Sense::click());
                ui.painter().rect(pill, 6.0, white(if hit.hovered() { 46 } else { 30 }), egui::Stroke::new(1.0, white(90)), egui::StrokeKind::Inside);
                slack::paint_icon(ui, "search", pill.left_center() + egui::vec2(16.0, 0.0), 15.0, white(225));
                ui.painter().text(pill.left_center() + egui::vec2(32.0, 0.0), egui::Align2::LEFT_CENTER, "Search Techomato", egui::FontId::proportional(14.0), white(225));
                if hit.on_hover_cursor(egui::CursorIcon::Text).clicked() { s.dialog = Some(Dialog::Search { query: String::new(), results: None, waiting: false }) }
            }
        });
        egui::Panel::left("rail").exact_size(68.0).resizable(false).frame(egui::Frame::new().fill(pal.chrome).inner_margin(egui::Margin::symmetric(0, 6))).show(ui, |ui| {
            if slack::rail_item(ui, "home", "Home", s.rail == 0, 0, &pal).clicked() { s.rail = 0; s.only_unread = false }
            if slack::rail_item(ui, "message", "DMs", s.rail == 1, unread_dms, &pal).clicked() { s.rail = 1; s.only_unread = false }
            if slack::rail_item(ui, "bell", "Activity", false, 0, &pal).clicked() { s.lists.loaded = false; s.dialog = Some(Dialog::Lists { tab: 4 }); gos.push(Go::LoadLists) }
            if slack::rail_item(ui, "bookmark", "Later", false, 0, &pal).clicked() { s.lists.loaded = false; s.dialog = Some(Dialog::Lists { tab: 0 }); gos.push(Go::LoadLists) }
            let more = slack::rail_item(ui, "dots", "More", false, 0, &pal);
            egui::Popup::menu(&more).show(|ui| {
                if ui.button("Saved items and activity").clicked() { s.lists.loaded = false; s.dialog = Some(Dialog::Lists { tab: 0 }); gos.push(Go::LoadLists); ui.close() }
                if ui.button("User groups").clicked() { s.groups = None; s.dialog = Some(Dialog::Groups { handle: String::new(), name: String::new() }); gos.push(Go::LoadGroups); ui.close() }
                if ui.button("Sidebar sections").clicked() { s.dialog = Some(Dialog::Sections { new: String::new(), edits: HashMap::new() }); ui.close() }
                if ui.button("Browse channels").clicked() { s.dialog = Some(Dialog::Browse { list: None, filter: String::new() }); gos.push(Go::LoadBrowse); ui.close() }
            });
            ui.with_layout(egui::Layout::bottom_up(egui::Align::Center), |ui| {
                ui.add_space(8.0);
                let me = slack::avatar(ui, &s.me.display_name, 36.0, Some(true), pal.chrome).on_hover_cursor(egui::CursorIcon::PointingHand);
                egui::Popup::menu(&me).show(|ui| {
                    ui.label(slack::bold(&s.me.display_name, 15.0));
                    if ui.button("Your profile").clicked() {
                        let m = &s.me;
                        s.dialog = Some(Dialog::Profile { name: m.display_name.clone(), title: m.title.clone().unwrap_or_default(), status: m.status_text.clone().unwrap_or_default(), emoji: m.status_emoji.clone().unwrap_or_default() });
                        ui.close()
                    }
                    if ui.button("Preferences").clicked() { s.dialog = Some(Dialog::Preferences); ui.close() }
                    ui.separator();
                    if ui.button("Sign out").clicked() { gos.push(Go::SignOut); ui.close() }
                });
            });
        });
        egui::Panel::left("nav").default_size(250.0).size_range(200.0..=380.0).frame(egui::Frame::new().fill(pal.side).inner_margin(egui::Margin::symmetric(8, 8))).show(ui, |ui| {
            if slack::new_message(ui, &pal) { s.dialog = Some(Dialog::NewDm { picked: HashSet::new(), filter: String::new() }) }
            ui.add_space(6.0);
            if slack::side_row(ui, Lead::Icon("inbox"), "All unreads", s.only_unread || unread_all > 0, s.only_unread, 0, &pal).clicked() { s.only_unread = !s.only_unread; s.rail = 0 }
            if slack::side_row(ui, Lead::Icon("threads"), "Threads", false, false, 0, &pal).clicked() { s.lists.loaded = false; s.dialog = Some(Dialog::Lists { tab: 3 }); gos.push(Go::LoadLists) }
            if slack::side_row(ui, Lead::Icon("send"), "Drafts & sent", false, false, 0, &pal).clicked() { s.lists.loaded = false; s.dialog = Some(Dialog::Lists { tab: 2 }); gos.push(Go::LoadLists) }
            if slack::side_row(ui, Lead::Icon("people"), "People groups", false, false, 0, &pal).clicked() { s.groups = None; s.dialog = Some(Dialog::Groups { handle: String::new(), name: String::new() }); gos.push(Go::LoadGroups) }
            ui.add_space(6.0);
            egui::ScrollArea::vertical().auto_shrink([false; 2]).show(ui, |ui| {
                for (heading, rows) in panels::blocks(&s.conversations, &s.sections) {
                    let is_dm = heading == "Direct messages";
                    if rows.is_empty() && !matches!(heading.as_str(), "Channels" | "Direct messages") { continue }
                    if s.rail == 1 && !is_dm { continue }
                    let open = !s.closed.contains(&heading);
                    if slack::side_heading(ui, &heading, open, &pal) { if open { s.closed.insert(heading.clone()); } else { s.closed.remove(&heading); } }
                    if open {
                        for c in rows.iter().map(|&i| &s.conversations[i]).filter(|c| !s.only_unread || c.unread > 0 || s.open == Some(c.id)) {
                            let unread = c.unread > 0 && !c.muted;
                            let full = name_of(c, s);
                            let plain = full.strip_prefix("# ").unwrap_or(&full).to_string();
                            let lead = if c.kind == "channel" { Lead::Icon(if c.is_private { "lock" } else { "hash" }) } else { Lead::Person(&plain, None) };
                            if slack::side_row(ui, lead, &plain, unread, s.open == Some(c.id), if c.muted { 0 } else { c.unread }, &pal).clicked() { pick = Some(c.id) }
                        }
                        if !s.only_unread {
                            if is_dm {
                                if slack::side_row(ui, Lead::Icon("plus"), "Message a coworker", false, false, 0, &pal).clicked() { s.dialog = Some(Dialog::NewDm { picked: HashSet::new(), filter: String::new() }) }
                            } else if heading == "Channels" && s.rail == 0 {
                                if slack::side_row(ui, Lead::Icon("plus"), "Add channels", false, false, 0, &pal).clicked() { s.dialog = Some(Dialog::Browse { list: None, filter: String::new() }); gos.push(Go::LoadBrowse) }
                            }
                        }
                        ui.add_space(6.0);
                    }
                }
                if s.rail == 0 && !s.only_unread && slack::side_row(ui, Lead::Icon("plus"), "Create a section", false, false, 0, &pal).clicked() { s.dialog = Some(Dialog::Sections { new: String::new(), edits: HashMap::new() }) }
            });
        });
        if s.thread.is_none() && s.details {
            if let Some(c) = s.open.and_then(|id| s.conversations.iter().find(|c| c.id == id)).cloned() { gos.extend(panels::details(ui, s, &c)) }
        }
        if let Some(parent) = s.thread.clone() {
            egui::Panel::right("thread").default_size(340.0).show(ui, |ui| {
                ui.horizontal(|ui| {
                    ui.label(slack::black("Thread", 18.0));
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| { if slack::icon_button(ui, "close", 16.0, pal.muted, "Close thread").clicked() { close_thread = true } });
                });
                ui.separator();
                egui::Panel::bottom("thread_composer").show(ui, |ui| {
                    ui.add_space(4.0);
                    let box_id = egui::Id::new("thread_reply");
                    let format = ui.horizontal(|ui| { ui.spacing_mut().item_spacing.x = 0.0; slack::format_bar(ui, &pal) }).inner;
                    let edit = ui.add(egui::TextEdit::multiline(&mut s.thread_draft).id(box_id).desired_rows(2).desired_width(f32::INFINITY).hint_text("Reply"));
                    slack::apply_format(ctx, box_id, &mut s.thread_draft, &format);
                    let enter = edit.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter) && !i.modifiers.shift);
                    let click = ui.add_enabled(!s.thread_draft.trim().is_empty(), theme::primary(ctx, "Reply")).clicked();
                    if (enter || click) && !s.thread_draft.trim().is_empty() {
                        thread_send = Some((parent.conversation_id, parent.id, s.thread_draft.trim().to_string()));
                        s.thread_draft.clear();
                    }
                    ui.add_space(4.0);
                });
                egui::ScrollArea::vertical().stick_to_bottom(true).auto_shrink([false; 2]).show(ui, |ui| {
                    let view = View { me: s.me.id, people: &s.people, pinned: None, saved: &s.saved, images: &s.images };
                    let who = |m: &Message| s.people.get(&m.user_id).cloned().unwrap_or_else(|| "Someone".into());
                    let current = s.thread.as_ref().unwrap_or(&parent);
                    message_view(ui, current, &view, Some((&who(current), text::local(&current.created_at))), None, true, &mut acts);
                    ui.separator();
                    ui.weak(format!("{} {}", s.replies.len(), if s.replies.len() == 1 { "reply" } else { "replies" }));
                    for r in s.replies.iter().filter(|r| r.deleted_at.is_none()) {
                        ui.add_space(6.0);
                        message_view(ui, r, &view, Some((&who(r), text::local(&r.created_at))), None, true, &mut acts);
                    }
                });
            });
        }
        let mut beat = false;
        if let Some(call) = s.call.as_mut() {
            ctx.request_repaint_after(Duration::from_millis(500));
            if let Some(cmd) = call.cmd.as_ref().filter(|_| call.watching != call.stage.open) { call.watching = call.stage.open; let _ = cmd.send(huddle::Cmd::Watch(call.watching)); } // retried until the connection exists
            if call.cmd.is_some() && call.beat.elapsed() > BEAT { call.beat = Instant::now(); beat = true }
        }
        let mut open_stage = false;
        if let Some(call) = s.call.as_ref().filter(|c| !c.stage.open) { // an open stage has its own controls
            egui::Panel::top("huddle").show(ui, |ui| {
                ui.add_space(4.0);
                let place = s.conversations.iter().find(|c| c.id == call.conversation).map(|c| panels::conv_name(c, s.me.id, &s.people)).unwrap_or_default();
                ui.horizontal_wrapped(|ui| {
                    ui.strong(format!("Huddle · {place}"));
                    if call.cmd.is_none() || call.members.is_empty() { ui.weak("Connecting…"); }
                    for m in &call.members {
                        let mark = if m.muted { " (muted)" } else if m.speaking { " ●" } else { "" };
                        let text = egui::RichText::new(format!("{}{mark}", if m.me { "You".to_string() } else { m.name.clone() }));
                        ui.label(if m.speaking { text.strong().color(pal.primary) } else { text });
                    }
                    ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                        if ui.add(egui::Button::new(egui::RichText::new("Leave").color(egui::Color32::WHITE).strong()).fill(pal.badge)).clicked() { gos.push(Go::LeaveHuddle) }
                        if ui.button(if call.muted { "Unmute" } else { "Mute" }).clicked() { gos.push(Go::MuteHuddle(!call.muted)) }
                        if ui.button(if call.stage.open { "Back to chat" } else { "Open huddle" }).clicked() { open_stage = true }
                    });
                });
                if let Some(who) = call.stage.sharing() {
                    if ui.add(theme::primary(ctx, &format!("{who} is sharing a screen · Watch"))).clicked() { open_stage = true }
                }
                if !call.note.is_empty() { ui.colored_label(ui.visuals().warn_fg_color, &call.note); }
                ui.add_space(4.0);
            });
        }
        if open_stage { if let Some(c) = s.call.as_mut() { c.stage.toggle() } }
        if let Some((conversation, from, since)) = s.ringing {
            if since.elapsed() > RING { s.ringing = None } else {
                ctx.request_repaint_after(Duration::from_secs(1));
                egui::Window::new("Incoming huddle").collapsible(false).resizable(false).anchor(egui::Align2::RIGHT_TOP, [-12.0, 12.0]).show(ctx, |ui| {
                    ui.label(format!("{} is calling you", s.people.get(&from).map_or("Someone", |n| n.as_str())));
                    ui.horizontal(|ui| {
                        if ui.add_enabled(s.call.is_none(), theme::primary(ctx, "Join")).clicked() { gos.push(Go::AcceptRing(conversation)) }
                        if ui.button("Decline").clicked() { gos.push(Go::DeclineRing(conversation)) }
                    });
                    if s.call.is_some() { ui.weak("Leave your current huddle first."); }
                });
            }
        }
        let stage_rect = ui.available_rect_before_wrap(); // the whole conversation, composer included
        egui::Panel::bottom("composer").frame(egui::Frame::new().fill(pal.bg).inner_margin(egui::Margin { left: 20, right: 20, top: 6, bottom: 14 })).show(ui, |ui| {
            if !s.online { ui.colored_label(ui.visuals().warn_fg_color, "Reconnecting… new messages may be late"); }
            if !self.error.is_empty() { ui.colored_label(ui.visuals().error_fg_color, &self.error); }
            if let Some(eid) = s.editing {
                ui.label(slack::bold("Editing message", 14.0));
                let edit = ui.add(egui::TextEdit::multiline(&mut s.edit_text).desired_rows(2).desired_width(f32::INFINITY));
                let enter = edit.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter) && !i.modifiers.shift);
                ui.horizontal(|ui| {
                    let save = ui.add_enabled(!s.edit_text.trim().is_empty(), theme::primary(ctx, "Save")).clicked();
                    if ui.button("Cancel").clicked() { s.editing = None }
                    if (save || enter) && !s.edit_text.trim().is_empty() { edited = Some((eid, s.edit_text.trim().to_string())) }
                });
            } else if s.open.and_then(|id| s.conversations.iter().find(|c| c.id == id)).is_some_and(|c| c.archived_at.is_some()) {
                ui.weak("This channel is archived. It is read-only.");
            } else if let Some(id) = s.open {
                let names: Vec<String> = s.typing.iter()
                    .filter(|((c, u), t)| *c == id && *u != s.me.id && t.elapsed() < Duration::from_secs(4))
                    .filter_map(|((_, u), _)| s.people.get(u).cloned()).collect();
                if !names.is_empty() { ui.weak(text::typing_line(&names)); ctx.request_repaint_after(Duration::from_secs(1)) }
                if !self.notice.is_empty() { ui.weak(&self.notice); }
                let waiting = s.attach.get(&id).cloned().unwrap_or_default();
                for (i, f) in waiting.iter().enumerate() {
                    ui.horizontal(|ui| {
                        ui.label(format!("{} ({})", f.name, text::size_label(f.size)));
                        if ui.small_button("Remove").clicked() { unattach = Some((id, i)) }
                    });
                }
                if s.uploading.contains(&id) { ui.weak("Uploading…"); }
                let place = s.conversations.iter().find(|c| c.id == id).map(|c| name_of(c, s)).unwrap_or_default();
                let box_id = egui::Id::new(("composer", id));
                let draft = s.drafts.entry(id).or_default();
                let (mut typed, mut enter_hit, mut click, mut later_click) = (false, false, false, false);
                let mut format = slack::Format::default();
                let can = (!draft.trim().is_empty() || !waiting.is_empty()) && !s.uploading.contains(&id);
                ui.scope(|ui| {
                    ui.visuals_mut().selection.stroke = egui::Stroke::new(1.5, pal.link);
                    egui::Frame::new().stroke(egui::Stroke::new(1.0, pal.field)).corner_radius(8.0).inner_margin(egui::Margin::symmetric(8, 4)).show(ui, |ui| {
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 0.0;
                            format = slack::format_bar(ui, &pal);
                        });
                        let edit = ui.add(egui::TextEdit::multiline(draft).id(box_id).frame(egui::Frame::NONE).desired_rows(2).desired_width(f32::INFINITY)
                            .margin(egui::Margin::symmetric(4, 4)).hint_text(format!("Message {place}")));
                        typed = edit.changed();
                        enter_hit = edit.has_focus() && ui.input(|i| i.key_pressed(egui::Key::Enter) && !i.modifiers.shift);
                        ui.horizontal(|ui| {
                            ui.spacing_mut().item_spacing.x = 0.0;
                            if slack::icon_button(ui, "paperclip", 17.0, pal.muted, "Attach a file").clicked() { attach_pick = Some(id) }
                            let smile = slack::icon_button(ui, "smile", 17.0, pal.muted, "Emoji");
                            egui::Popup::menu(&smile).show(|ui| if let Some(e) = emoji_picker(ui) { draft.push_str(&e); ui.close() });
                            if slack::icon_button(ui, "at", 17.0, pal.muted, "Mention someone").clicked() { draft.push('@') }
                            ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                                let more = slack::icon_button(ui, "chevron", 14.0, pal.muted, "More ways to send");
                                egui::Popup::menu(&more).show(|ui| {
                                    if ui.add_enabled(!draft.trim().is_empty() && waiting.is_empty(), egui::Button::new("Send later…")).clicked() { later_click = true; ui.close() }
                                });
                                let (rect, r) = ui.allocate_exact_size(egui::vec2(34.0, 28.0), egui::Sense::click());
                                ui.painter().rect_filled(rect, 6.0, if can { pal.primary } else { pal.raised });
                                if r.has_focus() { ui.painter().rect_stroke(rect, 6.0, egui::Stroke::new(2.0, pal.link), egui::StrokeKind::Outside); }
                                slack::paint_icon(ui, "send", rect.center(), 16.0, if can { egui::Color32::WHITE } else { pal.muted });
                                click = r.on_hover_cursor(egui::CursorIcon::PointingHand).on_hover_text("Send").clicked();
                            });
                        });
                    });
                });
                if typed && !draft.is_empty() && s.typed_at.is_none_or(|t| t.elapsed() > Duration::from_secs(2)) {
                    let _ = s.socket.send(serde_json::json!({ "type": "typing", "conversationId": id }).to_string());
                    s.typed_at = Some(Instant::now());
                }
                slack::apply_format(ctx, box_id, draft, &format);
                if later_click { later = Some(Dialog::When(Later::Schedule { conversation: id, body: draft.trim().to_string(), parent: None })) }
                if (enter_hit && can) || (click && can) {
                    let body = draft.trim().to_string();
                    draft.clear(); // the trailing newline Enter typed is trimmed away above
                    send = Some((id, body, waiting));
                }
            }
        });
        egui::CentralPanel::default().frame(egui::Frame::new().fill(pal.bg)).show(ui, |ui| {
            if let Some(c) = s.open.and_then(|id| s.conversations.iter().find(|c| c.id == id)) {
                let full = name_of(c, s);
                let plain = full.strip_prefix("# ").unwrap_or(&full).to_string();
                let topic = c.topic.clone().filter(|t| !t.is_empty());
                let (cid, is_channel, private, starred) = (c.id, c.kind == "channel", c.is_private, c.starred);
                let members: Vec<String> = c.member_ids.iter().filter_map(|id| s.people.get(id).cloned()).collect();
                let member_count = c.member_count.unwrap_or(c.member_ids.len() as i64);
                let (in_huddle, active) = (s.call.as_ref().map(|c| c.conversation), s.huddles.get(&c.id).map_or(0, |v| v.len()));
                let mut toggle = false;
                egui::Frame::new().inner_margin(egui::Margin { left: 20, right: 16, top: 10, bottom: 0 }).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        if is_channel {
                            let (r, _) = ui.allocate_exact_size(egui::vec2(20.0, 26.0), egui::Sense::hover());
                            slack::paint_icon(ui, if private { "lock" } else { "hash" }, r.center(), 18.0, pal.text);
                        }
                        let title = ui.add(egui::Label::new(slack::black(&plain, 20.0).color(pal.text)).sense(egui::Sense::click()));
                        toggle |= title.on_hover_cursor(egui::CursorIcon::PointingHand).clicked();
                        toggle |= slack::icon_button(ui, "chevron", 14.0, pal.muted, "Details").clicked();
                        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                            let people = egui::Frame::new().stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(6.0).inner_margin(egui::Margin::symmetric(6, 3)).show(ui, |ui| {
                                ui.horizontal(|ui| {
                                    ui.spacing_mut().item_spacing.x = -6.0;
                                    for name in members.iter().take(3) { slack::avatar(ui, name, 22.0, None, pal.bg); }
                                    ui.spacing_mut().item_spacing.x = 8.0;
                                    ui.label(slack::bold(member_count.to_string(), 14.0).color(pal.muted));
                                });
                            });
                            toggle |= people.response.interact(egui::Sense::click()).on_hover_cursor(egui::CursorIcon::PointingHand).clicked();
                            if in_huddle.is_none() {
                                let label = if active > 0 { format!("Join huddle ({active})") } else { "Huddle".into() };
                                if ui.add(egui::Button::new(slack::bold(label, 14.0).color(pal.text)).fill(pal.bg).stroke(egui::Stroke::new(1.0, pal.field))).clicked() { gos.push(Go::StartHuddle(cid)) }
                            }
                            let gold = egui::Color32::from_rgb(0xB7, 0x79, 0x1F);
                            if slack::icon_button(ui, "star", 18.0, if starred { gold } else { pal.muted }, if starred { "Unstar" } else { "Star" }).clicked() {
                                gos.push(Go::Prefs(cid, serde_json::json!({ "starred": !starred })))
                            }
                        });
                    });
                    if let Some(t) = topic { ui.label(egui::RichText::new(t).size(13.5).color(pal.muted)); }
                    ui.horizontal(|ui| {
                        let tab = ui.add(egui::Label::new(slack::bold("Messages", 14.0).color(pal.text)).sense(egui::Sense::click()));
                        ui.painter().hline(tab.rect.x_range(), tab.rect.bottom() + 3.0, egui::Stroke::new(2.5, pal.brand));
                        ui.add_space(14.0);
                        if ui.add(egui::Label::new(slack::bold("Pins", 14.0).color(pal.muted)).sense(egui::Sense::click())).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() { toggle = !s.details }
                    });
                    ui.add_space(6.0);
                });
                ui.separator();
                egui::Frame::new().inner_margin(egui::Margin::symmetric(20, 0)).show(ui, |ui| {
                    ui.horizontal(|ui| {
                        for b in s.bookmarks.get(&cid).into_iter().flatten() { ui.hyperlink_to(egui::RichText::new(&b.title).size(13.5), &b.url); }
                        if ui.add(egui::Label::new(egui::RichText::new("+  Add a bookmark").size(13.5).color(pal.muted)).sense(egui::Sense::click())).on_hover_cursor(egui::CursorIcon::PointingHand).clicked() {
                            s.dialog = Some(Dialog::Bookmark { title: String::new(), url: String::new() })
                        }
                    });
                });
                ui.separator();
                if toggle { s.details = !s.details; if s.details { s.thread = None; s.replies.clear() } }
            } else {
                ui.add_space(20.0);
                ui.vertical_centered(|ui| ui.weak("Pick a conversation on the left."));
            }
            egui::Frame::new().inner_margin(egui::Margin::symmetric(20, 0)).show(ui, |ui| {
            egui::ScrollArea::vertical().stick_to_bottom(true).auto_shrink([false; 2]).show(ui, |ui| {
                let today = chrono::Local::now().date_naive();
                let mut last_day = None;
                let mut block: Option<(i64, chrono::DateTime<chrono::Local>)> = None;
                let mut divided = s.divider.is_none();
                if let Some(id) = s.open.filter(|id| s.older.get(id) == Some(&true)) {
                    if ui.button("Load earlier messages").clicked() {
                        older = s.messages.get(&id).and_then(|l| l.first()).map(|m| (id, m.id));
                    }
                }
                if let Some(c) = s.open.and_then(|id| s.conversations.iter().find(|c| c.id == id)).filter(|c| c.kind == "channel" && s.older.get(&c.id) != Some(&true)) {
                    let (cid, plain) = (c.id, name_of(c, s));
                    ui.add_space(14.0);
                    ui.label(slack::black(format!("This is the very beginning of the {plain} channel"), 22.0).color(pal.text));
                    if let Some(t) = c.topic.as_ref().filter(|t| !t.is_empty()) { ui.label(egui::RichText::new(t).size(15.0).color(pal.muted)); }
                    ui.add_space(8.0);
                    if ui.add(egui::Button::new(slack::bold("Add people", 14.0).color(pal.text)).fill(pal.bg).stroke(egui::Stroke::new(1.0, pal.field))).clicked() {
                        s.dialog = Some(Dialog::AddPeople { conversation: cid, picked: HashSet::new(), filter: String::new() })
                    }
                    ui.add_space(10.0);
                }
                for m in s.open.and_then(|id| s.messages.get(&id)).into_iter().flatten().filter(|m| m.deleted_at.is_none()) {
                    let at = text::local(&m.created_at);
                    if let Some(day) = at.map(|t| t.date_naive()).filter(|d| last_day != Some(*d)) {
                        last_day = Some(day);
                        ui.add_space(10.0);
                        let y = ui.cursor().min.y + 13.0;
                        ui.painter().hline(ui.max_rect().x_range(), y, egui::Stroke::new(1.0, pal.border));
                        ui.vertical_centered(|ui| {
                            egui::Frame::new().fill(pal.bg).stroke(egui::Stroke::new(1.0, pal.border)).corner_radius(14.0).inner_margin(egui::Margin::symmetric(12, 3))
                                .show(ui, |ui| ui.label(slack::bold(text::day_label(day, today), 13.0).color(pal.text)));
                        });
                        ui.add_space(6.0);
                        block = None;
                    }
                    if !m.kind.is_empty() && m.kind != "message" {
                        ui.weak(&m.body); // e.g. "Huddle ended · lasted 12 min"
                        ui.add_space(8.0);
                        block = None;
                        continue;
                    }
                    if let (false, Some(after)) = (divided, s.divider) {
                        if m.id > after && m.user_id != s.me.id {
                            divided = true;
                            ui.add_space(6.0);
                            ui.colored_label(ui.visuals().error_fg_color, "─── New messages ───");
                            block = None;
                        }
                    }
                    let continues = at.zip(block.as_ref()).is_some_and(|(at, prev)| text::continues(prev, m.user_id, at));
                    if !continues { ui.add_space(6.0) }
                    let who = s.people.get(&m.user_id).map_or("Someone", |n| n.as_str());
                    let view = View { me: s.me.id, people: &s.people, pinned: s.open.and_then(|id| s.pinned.get(&id)), saved: &s.saved, images: &s.images };
                    let hover = at.filter(|_| continues).map(|t| t.format(text::hm()).to_string());
                    message_view(ui, m, &view, if continues { None } else { Some((who, at)) }, hover, false, &mut acts);
                    block = at.map(|t| (m.user_id, t));
                }
            });
            });
        });
        if let Some(s) = self.session.as_mut() {
            if let Some(id) = s.deleting {
                let mut answer = None;
                egui::Window::new("Delete message?").collapsible(false).resizable(false).anchor(egui::Align2::CENTER_CENTER, [0.0, 0.0]).show(ctx, |ui| {
                    ui.label("This cannot be undone.");
                    ui.horizontal(|ui| {
                        if ui.button("Delete").clicked() { answer = Some(true) }
                        if ui.button("Cancel").clicked() { answer = Some(false) }
                    });
                });
                if let Some(yes) = answer {
                    s.deleting = None;
                    if yes {
                        let api = s.api.clone();
                        self.spawn(ctx, move || match api.act("DELETE", &format!("/messages/{id}"), None) { Ok(()) => Event::Done, Err(e) => Event::Failed(e) });
                    }
                }
            }
        }
        if close_thread { if let Some(s) = self.session.as_mut() { s.thread = None; s.replies.clear() } }
        if beat {
            if let Some(s) = self.session.as_ref().filter(|s| s.call.is_some()) {
                let (api, id) = (s.api.clone(), s.call.as_ref().unwrap().conversation);
                thread::spawn(move || { let _ = api.act("POST", &format!("/conversations/{id}/huddle/heartbeat"), None); });
            }
        }
        if let Some(s) = self.session.as_mut() {
            let place = s.call.as_ref().and_then(|c| s.conversations.iter().find(|v| v.id == c.conversation)).map(|v| panels::conv_name(v, s.me.id, &s.people)).unwrap_or_default();
            if let Some(call) = s.call.as_mut().filter(|c| c.stage.open) {
                let rect = if call.stage.full { ctx.content_rect() } else { stage_rect };
                let connecting = call.cmd.is_none() || call.members.is_empty();
                let Call { stage, members, muted, note, .. } = call;
                egui::Area::new(egui::Id::new("stage")).order(egui::Order::Foreground).fixed_pos(rect.min).show(ctx, |ui| {
                    ui.allocate_rect(rect, egui::Sense::click_and_drag()); // nothing under the stage gets my clicks
                    ui.scope_builder(egui::UiBuilder::new().max_rect(rect), |ui| gos.extend(stage.show(ui, members, *muted, &place, connecting, note)));
                });
            }
        }
        if let Some(s) = self.session.as_mut() {
            if later.is_some() { s.dialog = later }
            gos.extend(panels::dialogs(ctx, s))
        }
        for g in gos { self.go(ctx, g) }
        if let Some((id, text)) = edited {
            let api = self.session.as_mut().map(|s| { s.editing = None; s.api.clone() }).unwrap();
            self.spawn(ctx, move || match api.act("PATCH", &format!("/messages/{id}"), Some(serde_json::json!({ "body": text }))) {
                Ok(()) => Event::Done,
                Err(e) => Event::Failed(e),
            });
        }
        if let Some((conversation, parent, body)) = thread_send {
            let api = self.session.as_ref().unwrap().api.clone();
            self.spawn(ctx, move || match api.send(conversation, &body, Some(parent), &[]) { Ok(m) => Event::Live(m), Err(e) => Event::Failed(e) });
        }
        for act in acts { self.run(ctx, act) }
        if let Some((id, before)) = older {
            let api = self.session.as_ref().unwrap().api.clone();
            self.spawn(ctx, move || match api.get::<Vec<Message>>(&format!("/conversations/{id}/messages?limit={PAGE}&before={before}")) {
                Ok(m) => Event::Older(id, m),
                Err(e) => Event::Failed(e),
            });
        }
        if let Some(id) = pick { self.open(ctx, id) }
        if let Some((id, i)) = unattach { if let Some(list) = self.session.as_mut().and_then(|s| s.attach.get_mut(&id)) { if i < list.len() { list.remove(i); } } }
        if let Some(id) = attach_pick {
            let s = self.session.as_mut().unwrap();
            s.uploading.insert(id);
            let api = s.api.clone();
            self.error.clear();
            self.spawn(ctx, move || match rfd::FileDialog::new().pick_file() {
                None => Event::Uploaded(id, Err(String::new())),
                Some(path) => Event::Uploaded(id, api.upload(id, &path)),
            });
        }
        if let Some((id, body, files)) = send {
            let s = self.session.as_mut().unwrap();
            s.attach.remove(&id);
            let api = s.api.clone();
            self.error.clear();
            self.notice.clear();
            self.spawn(ctx, move || match api.send(id, &body, None, &files.iter().map(|f| f.id).collect::<Vec<_>>()) {
                Ok(m) => Event::Live(m),
                Err(e) => Event::SendFailed(id, body, files, e),
            });
        }
    }
}

/// The window title; unread messages (muted conversations left out) show first, so the taskbar tells you something arrived.
fn window_title(unread: i64) -> String {
    if unread > 0 { format!("({unread}) Techomato Connect") } else { "Techomato Connect".into() }
}

/// What a message needs to know to draw itself.
struct View<'a> {
    me: i64,
    people: &'a HashMap<i64, String>,
    pinned: Option<&'a HashSet<i64>>, // None inside a thread, where pinning is not offered
    saved: &'a HashSet<i64>,
    images: &'a HashMap<i64, Img>,
}

const QUICK: [&str; 6] = ["👍", "❤️", "😂", "🎉", "👀", "✅"];

/// One message: the sender line (when `header` is given), text, files, reactions, reply count, and a right-click menu.
fn message_view(ui: &mut egui::Ui, m: &Message, v: &View, header: Option<(&str, Option<chrono::DateTime<chrono::Local>>)>,
                hover: Option<String>, in_thread: bool, acts: &mut Vec<Act>) {
    let pal = theme::pal(ui.visuals().dark_mode);
    let scope = ui.scope_builder(egui::UiBuilder::new().sense(egui::Sense::click()), |ui| {
      ui.horizontal_top(|ui| {
        if let Some((who, _)) = header { slack::avatar(ui, who, 36.0, None, pal.bg); } else { ui.add_space(36.0) }
        ui.add_space(2.0);
        ui.vertical(|ui| {
        if let Some((who, at)) = header {
            ui.horizontal(|ui| {
                ui.label(slack::bold(who, 15.0).color(pal.text));
                if let Some(at) = at { ui.label(egui::RichText::new(at.format(text::hm()).to_string()).size(12.0).color(pal.muted)); }
            });
        }
        if !m.body.is_empty() { message_body(ui, &m.body, v.people) }
        for f in &m.files {
            let picture = f.mime.starts_with("image/") && !matches!(v.images.get(&f.id), Some(Img::Failed));
            match (picture, v.images.get(&f.id)) {
                (true, Some(Img::Ready(tex))) => { ui.add(egui::Image::new((tex.id(), tex.resolution_vec2())).max_size(egui::vec2(360.0, 280.0))); }
                (true, None) => { acts.push(Act::LoadImage(f.id)); ui.weak("Loading picture…"); }
                (true, _) => { ui.weak("Loading picture…"); }
                _ => if ui.link(format!("{} ({})", f.name, text::size_label(f.size))).on_hover_text("Save to Downloads").clicked() { acts.push(Act::Download(f.clone())) },
            }
        }
        if m.edited_at.is_some() { ui.weak("(edited)"); }
        if v.pinned.is_some_and(|p| p.contains(&m.id)) { ui.weak("(pinned)"); }
        if !m.reactions.is_empty() {
            ui.horizontal_wrapped(|ui| {
                for r in &m.reactions {
                    let mine = r.user_ids.contains(&v.me);
                    let pill = egui::Button::new(egui::RichText::new(format!("{} {}", r.emoji, r.count)).size(13.5).color(if mine { pal.link } else { pal.muted }))
                        .corner_radius(12.0).fill(if mine { pal.link.gamma_multiply(0.12) } else { pal.raised }).stroke(egui::Stroke::new(1.0, if mine { pal.link } else { pal.border }));
                    if ui.add(pill).clicked() { acts.push(Act::React(m.id, r.emoji.clone())) }
                }
            });
        }
        if !in_thread && m.reply_count > 0 {
            let n = m.reply_count;
            if ui.link(egui::RichText::new(format!("{n} {}", if n == 1 { "reply" } else { "replies" })).size(13.5).color(pal.link)).clicked() { acts.push(Act::Thread(m.clone())) }
        }
        });
      });
    });
    let response = scope.response;
    if let Some(t) = hover { response.clone().on_hover_text(t); }
    response.context_menu(|ui| {
        ui.horizontal(|ui| for e in QUICK {
            if ui.button(e).clicked() { acts.push(Act::React(m.id, e.into())); ui.close() }
        });
        ui.menu_button("More reactions…", |ui| if let Some(e) = emoji_picker(ui) { acts.push(Act::React(m.id, e)); ui.close() });
        if !in_thread && ui.button("Reply in thread").clicked() { acts.push(Act::Thread(m.clone())); ui.close() }
        if ui.button("Copy text").clicked() { acts.push(Act::Copy(m.body.clone())); ui.close() }
        if let Some(pins) = v.pinned {
            let pinned = pins.contains(&m.id);
            if ui.button(if pinned { "Unpin from conversation" } else { "Pin to conversation" }).clicked() {
                acts.push(Act::Pin(m.conversation_id, m.id, !pinned));
                ui.close()
            }
        }
        let saved = v.saved.contains(&m.id);
        if ui.button(if saved { "Remove from saved" } else { "Save for later" }).clicked() { acts.push(Act::Save(m.id, !saved)); ui.close() }
        if ui.button("Remind me about this").clicked() { acts.push(Act::Remind(m.id)); ui.close() }
        if m.user_id == v.me {
            ui.separator();
            if ui.button("Edit message").clicked() { acts.push(Act::Edit(m.clone())); ui.close() }
            if ui.button("Delete message").clicked() { acts.push(Act::Delete(m.id)); ui.close() }
        }
    });
}

/// Saves a downloaded file into Downloads (never next to anything that could run it by itself) and shows it in Explorer.
fn save_download(api: &Api, f: &FileRef) -> Result<String, String> {
    let bytes = api.download(f.id)?;
    let dir = std::path::PathBuf::from(std::env::var("USERPROFILE").map_err(|e| e.to_string())?).join("Downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let clean = std::path::Path::new(&f.name).file_name().and_then(|n| n.to_str()).unwrap_or("file");
    let (stem, ext) = clean.rsplit_once('.').map_or((clean, String::new()), |(s, e)| (s, format!(".{e}")));
    let mut path = dir.join(clean);
    for n in 1.. {
        if !path.exists() { break }
        path = dir.join(format!("{stem} ({n}){ext}"));
    }
    std::fs::write(&path, bytes).map_err(|e| e.to_string())?;
    // reveal it instead of running it: a downloaded file might be a program
    let _ = std::process::Command::new("explorer").arg(format!("/select,{}", path.display())).spawn();
    Ok(path.display().to_string())
}

/// The emoji picker: groups and a search box; gives back the emoji that was clicked.
fn emoji_picker(ui: &mut egui::Ui) -> Option<String> {
    let key = ui.make_persistent_id("emoji-picker");
    let mut search: String = ui.data_mut(|d| d.get_temp(key)).unwrap_or_default();
    let mut group: u8 = ui.data_mut(|d| d.get_temp(key.with("group"))).unwrap_or(0);
    let mut picked = None;
    ui.set_min_width(320.0);
    ui.add(egui::TextEdit::singleline(&mut search).hint_text("Search emoji"));
    ui.horizontal_wrapped(|ui| for (g, icon) in text::EMOJI_GROUPS { if ui.selectable_label(group == g, icon).clicked() { group = g } });
    let q = search.trim().to_lowercase();
    egui::ScrollArea::vertical().max_height(220.0).show(ui, |ui| {
        ui.horizontal_wrapped(|ui| {
            let shown = text::emoji().iter().filter(|e| if q.is_empty() { e.group == group } else { e.name.contains(&q) || e.tags.contains(&q) }).take(300);
            for e in shown {
                if ui.button(e.ch).on_hover_text(e.name).clicked() { picked = Some(e.ch.to_string()) }
            }
        });
    });
    ui.data_mut(|d| { d.insert_temp(key, search); d.insert_temp(key.with("group"), group); });
    picked
}

/// A small coloured tile with the person's initial, the same colour every time.
fn avatar(ui: &mut egui::Ui, name: &str) {
    const TILES: [(u8, u8, u8); 6] = [(0x36, 0x7C, 0x9A), (0x2E, 0x8B, 0x57), (0xB0, 0x5D, 0x1C), (0x8A, 0x4F, 0xA8), (0xC0, 0x39, 0x4F), (0x4B, 0x5B, 0xA8)];
    let (initial, slot) = text::avatar(name);
    let (r, g, b) = TILES[slot];
    let (rect, _) = ui.allocate_exact_size(egui::vec2(18.0, 18.0), egui::Sense::hover());
    ui.painter().rect_filled(rect, 3.0, egui::Color32::from_rgb(r, g, b));
    ui.painter().text(rect.center(), egui::Align2::CENTER_CENTER, initial, egui::FontId::proportional(12.0), egui::Color32::WHITE);
}

/// The text of a message with bold, italic, strike, code, quotes, lists, links and @mentions drawn as on the web.
fn message_body(ui: &mut egui::Ui, body: &str, people: &HashMap<i64, String>) {
    let name = |kind: char, id: i64| if kind == 'u' { people.get(&id).cloned().unwrap_or_else(|| "unknown".into()) } else { "group".into() };
    let pal = theme::pal(ui.visuals().dark_mode);
    let spans = |ui: &mut egui::Ui, spans: &[text::Span]| {
        ui.horizontal_wrapped(|ui| {
            ui.spacing_mut().item_spacing.x = 0.0;
            for s in spans {
                let mut t = egui::RichText::new(&s.text);
                if s.bold { t = t.strong() }
                if s.italic { t = t.italics() }
                if s.strike { t = t.strikethrough() }
                if s.code { t = t.monospace().background_color(pal.field).color(pal.error_text) }
                if s.mention { t = t.color(pal.link).background_color(pal.highlight) }
                if let Some(url) = &s.link { ui.hyperlink_to(t, url) } else { ui.label(t) };
            }
        });
    };
    for line in text::lines(body, &name) {
        match line {
            text::Line::Text(l) => spans(ui, &l),
            text::Line::Quote(l) => { ui.horizontal(|ui| { ui.weak("▎"); spans(ui, &l) }); }
            text::Line::Item(marker, l) => { ui.horizontal(|ui| { ui.label(marker); spans(ui, &l) }); }
            text::Line::Code(c) => { egui::Frame::new().fill(pal.field).inner_margin(6.0).corner_radius(4.0).show(ui, |ui| ui.label(egui::RichText::new(c).monospace())); }
        }
    }
}

/// The logo, for the window and taskbar.
fn icon() -> egui::IconData {
    let img = image::load_from_memory(include_bytes!("../assets/logo.png")).expect("the bundled logo is a valid picture").into_rgba8();
    egui::IconData { width: img.width(), height: img.height(), rgba: img.into_raw() }
}

impl eframe::App for App {
    fn ui(&mut self, ui: &mut egui::Ui, frame: &mut eframe::Frame) {
        let ctx = ui.ctx().clone();
        if self.session.is_none() { theme::Prefs::sign_in_look(&ctx) }
        let p = theme::pal(ui.visuals().dark_mode);
        if self.bar != Some((p.chrome, p.on)) && theme::title_bar(frame, &p) { self.bar = Some((p.chrome, p.on)) } // retried until the window exists
        while let Ok(event) = self.rx.try_recv() { self.handle(&ctx, event) }
        let title = window_title(self.session.as_ref().map_or(0, |s| s.conversations.iter().filter(|c| !c.muted).map(|c| c.unread).sum()));
        if title != self.title {
            ctx.send_viewport_cmd(egui::ViewportCommand::Title(title.clone()));
            self.title = title;
        }
        if self.session.is_some() { self.workspace(ui) } else { egui::CentralPanel::default().frame(egui::Frame::NONE).show(ui, |ui| self.sign_in(ui)); }
    }
}

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1100.0, 720.0]).with_min_inner_size([640.0, 420.0])
            .with_title("Techomato Connect").with_icon(Arc::new(icon())),
        ..Default::default()
    };
    eframe::run_native("Techomato Connect", options, Box::new(|cc| {
        slack::install_fonts(&cc.egui_ctx);
        theme::apply(&cc.egui_ctx);
        theme::Prefs::default().apply(&cc.egui_ctx); // the sign-in page is always Light; the saved theme applies after signing in
        Ok(Box::new(App::new()))
    }))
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

    #[test]
    fn the_title_shows_unread() {
        assert_eq!(window_title(0), "Techomato Connect");
        assert_eq!(window_title(3), "(3) Techomato Connect");
    }

    #[test]
    fn the_window_icon_is_a_full_square() {
        let i = icon();
        assert_eq!(i.rgba.len(), (i.width * i.height * 4) as usize);
    }

    #[test]
    fn a_huddle_start_pings_only_when_i_should_hear_it() {
        assert!(pings_for_huddle("huddle_started", false, false, "mentions", false));
        assert!(!pings_for_huddle("huddle_started", false, false, "mentions", true)); // window in front
        assert!(!pings_for_huddle("huddle_started", true, false, "all", false)); // my own
        assert!(!pings_for_huddle("huddle_started", false, true, "all", false)); // muted
        assert!(!pings_for_huddle("huddle_started", false, false, "nothing", false));
        assert!(!pings_for_huddle("huddle_ended", false, false, "all", false));
        assert!(!pings_for_huddle("", false, false, "all", false));
    }
}
