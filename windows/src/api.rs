//! Talks to the Connect API the way the Android app does: `X-Client: app` plus a bearer token.
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize, Clone, Debug)]
pub struct User {
    pub id: i64,
    #[serde(rename = "displayName")]
    pub display_name: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(rename = "statusText", default)]
    pub status_text: Option<String>,
    #[serde(rename = "statusEmoji", default)]
    pub status_emoji: Option<String>,
    #[serde(rename = "pausedUntil", default)]
    pub paused_until: Option<String>, // notifications are paused until then
    #[serde(rename = "awayManual", default)]
    pub away_manual: bool,
    #[serde(default)]
    pub email: Option<String>,
    #[serde(default)]
    pub avatar: Option<String>, // the photo's version; None means initials only
    #[serde(rename = "statusExpiresAt", default)]
    pub status_expires_at: Option<String>,
    #[serde(rename = "deactivatedAt", default)]
    pub deactivated_at: Option<String>,
    #[serde(rename = "lastSeenAt", default)]
    pub last_seen_at: Option<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Section {
    pub id: i64,
    pub name: String,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Group {
    pub id: i64,
    pub handle: String,
    pub name: String,
    #[serde(rename = "memberIds", default)]
    pub member_ids: Vec<i64>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Reminder {
    pub id: i64,
    #[serde(rename = "remindAt")]
    pub remind_at: String,
    #[serde(rename = "doneAt")]
    pub done_at: Option<String>,
    pub message: Message,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Scheduled {
    pub id: i64,
    #[serde(rename = "conversationId")]
    pub conversation_id: i64,
    pub body: String,
    #[serde(rename = "sendAt")]
    pub send_at: String,
    pub error: Option<String>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct HuddleInfo {
    #[serde(rename = "conversationId")]
    pub conversation_id: i64,
    #[serde(rename = "userIds")]
    pub user_ids: Vec<i64>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct FollowedThread {
    pub message: Message,
    pub unread: i64,
}

#[derive(Deserialize, Clone, Debug)]
pub struct FileRef {
    #[serde(default)]
    pub id: i64,
    #[serde(default)]
    pub mime: String,
    pub name: String,
    pub size: i64,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Reaction {
    pub emoji: String,
    pub count: i64,
    #[serde(rename = "userIds", default)]
    pub user_ids: Vec<i64>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Conversation {
    pub id: i64,
    pub kind: String,
    pub name: Option<String>,
    #[serde(rename = "memberIds")]
    pub member_ids: Vec<i64>,
    #[serde(default)]
    pub unread: i64,
    #[serde(default)]
    pub muted: bool,
    #[serde(default)]
    pub notify: String, // "all", "mentions" or "nothing"
    #[serde(rename = "lastReadId", default)]
    pub last_read_id: Option<i64>,
    #[serde(default)]
    pub topic: Option<String>,
    #[serde(rename = "isPrivate", default)]
    pub is_private: bool,
    #[serde(rename = "archivedAt", default)]
    pub archived_at: Option<String>,
    #[serde(default)]
    pub starred: bool,
    #[serde(rename = "memberCount", default)]
    pub member_count: Option<i64>, // only the channel list sends it
    #[serde(rename = "sectionId", default)]
    pub section_id: Option<i64>, // my own sidebar section
}

#[derive(Deserialize, Clone, Debug)]
pub struct Bookmark {
    pub id: i64,
    pub title: String,
    pub url: String,
}

#[derive(Deserialize)]
pub struct Found {
    pub messages: Vec<Message>,
}

/// One line of the Files list: a file somebody shared, and where.
#[derive(Deserialize, Clone, Debug)]
pub struct FileRow {
    pub id: i64,
    pub name: String,
    pub size: i64,
    #[serde(default)]
    pub mime: String,
    #[serde(rename = "uploaderId")]
    pub uploader_id: i64,
    #[serde(rename = "conversationId", default)]
    pub conversation_id: i64,
    #[serde(rename = "createdAt", default)]
    pub created_at: String,
}

/// The card under a message that has a link: the page's title, text and picture, fetched by the server.
#[derive(Deserialize, Clone, Debug)]
pub struct Preview {
    pub id: i64,
    pub url: String,
    pub title: Option<String>,
    pub description: Option<String>,
    pub site: Option<String>,
    #[serde(default)]
    pub image: bool,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Message {
    pub id: i64,
    #[serde(rename = "conversationId")]
    pub conversation_id: i64,
    #[serde(rename = "userId")]
    pub user_id: i64,
    pub body: String,
    #[serde(default)]
    pub kind: String, // "" or "message": a person wrote it; otherwise a line the server wrote
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "parentId")]
    pub parent_id: Option<i64>,
    #[serde(rename = "deletedAt")]
    pub deleted_at: Option<String>,
    #[serde(rename = "editedAt", default)]
    pub edited_at: Option<String>,
    #[serde(default)]
    pub files: Vec<FileRef>,
    #[serde(default)]
    pub reactions: Vec<Reaction>,
    #[serde(rename = "replyCount", default)]
    pub reply_count: i64,
    #[serde(rename = "replyUserIds", default)]
    pub reply_user_ids: Vec<i64>,
    #[serde(rename = "lastReplyAt", default)]
    pub last_reply_at: Option<String>,
    #[serde(rename = "alsoInChannel", default)]
    pub also_in_channel: bool,
    #[serde(default)]
    pub preview: Option<Preview>,
    #[serde(default)]
    pub kept: bool, // marked to stay past the 30-day removal
}

/// What the live connection can tell us.
#[derive(Debug)]
pub enum Live {
    Created(Message),
    Changed(Message), // edited, deleted, or a thread's reply count moved
    Reacted { message: i64, emoji: String, user: i64, added: bool },
    Pinned { conversation: i64, message: i64, added: bool },
    Typing { conversation: i64, user: i64 },
    Presence { user: i64, status: String, last_seen_at: Option<String> }, // "online", "away" or "offline"
    Refresh, // a conversation, a person or its members changed: reload the lists
    Sections,
    Scheduled,
    Groups,
    Reminder(Message), // a reminder of mine went off
    Nudge(Message), // an @mention of me, or a reply in a thread I follow
    HuddleUpdated { conversation: i64, users: Vec<i64> },
    HuddleRing { conversation: i64, from: i64 },
    HuddleDeclined { conversation: i64, user: i64 },
    Bookmarks(i64),
}

/// One person adding or removing one emoji on a message's reaction list.
pub fn apply_reaction(list: &mut Vec<Reaction>, emoji: &str, user: i64, added: bool) {
    match (list.iter().position(|r| r.emoji == emoji), added) {
        (Some(i), true) => if !list[i].user_ids.contains(&user) { list[i].user_ids.push(user); list[i].count = list[i].user_ids.len() as i64 },
        (None, true) => list.push(Reaction { emoji: emoji.into(), count: 1, user_ids: vec![user] }),
        (Some(i), false) => {
            list[i].user_ids.retain(|&u| u != user);
            list[i].count = list[i].user_ids.len() as i64;
            if list[i].count == 0 { list.remove(i); }
        }
        (None, false) => {}
    }
}

/// The error `listen` returns when the server says the session is over.
pub const SIGNED_OUT: &str = "signed out";

#[derive(Clone)]
pub struct Api {
    pub base: String,
    token: String,
    agent: ureq::Agent,
}

fn agent() -> ureq::Agent {
    // Read 4xx bodies ourselves: the API explains them in `{ "error": … }`.
    ureq::Agent::config_builder().http_status_as_error(false).build().into()
}

fn read<T: serde::de::DeserializeOwned>(mut res: ureq::http::Response<ureq::Body>) -> Result<T, String> {
    let status = res.status().as_u16();
    if status >= 400 {
        let msg = res.body_mut().read_json::<serde_json::Value>().ok()
            .and_then(|v| v["error"].as_str().map(String::from));
        return Err(msg.unwrap_or_else(|| format!("Server answered {status}")));
    }
    res.body_mut().read_json().map_err(|e| e.to_string())
}

impl Api {
    pub fn login(base: &str, email: &str, password: &str) -> Result<(Api, User), String> {
        let base = base.trim().trim_end_matches('/').to_string();
        if !secure(&base) { return Err("Use an https:// server address (http is only for localhost)".into()) }
        let agent = agent();
        let res = agent.post(&format!("{base}/auth/login")).header("X-Client", "app")
            .send_json(json!({ "email": email.trim(), "password": password }))
            .map_err(|e| e.to_string())?;
        #[derive(Deserialize)]
        struct Login { user: User, token: String }
        let Login { user, token } = read(res)?;
        Ok((Api { base, token, agent }, user))
    }

    /// Signs back in with a remembered token. `Err(None)`: the server no longer accepts it; `Err(Some(_))`: the server could not be reached, so try again later.
    pub fn restore(base: &str, token: &str) -> Result<(Api, User), Option<String>> {
        if !secure(base) { return Err(None) }
        let api = Api { base: base.to_string(), token: token.to_string(), agent: agent() };
        let res = api.agent.get(&format!("{base}/me")).header("Authorization", format!("Bearer {token}")).header("X-Client", "app").call().map_err(|e| Some(e.to_string()))?;
        match res.status().as_u16() {
            401 => Err(None),
            s if s >= 500 => Err(Some(format!("Server answered {s}"))),
            _ => read::<User>(res).map(|u| (api.clone(), u)).map_err(Some),
        }
    }

    pub fn token(&self) -> &str { &self.token }

    pub fn get<T: serde::de::DeserializeOwned>(&self, path: &str) -> Result<T, String> {
        let res = self.agent.get(&format!("{}{path}", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .call().map_err(|e| e.to_string())?;
        read(res)
    }

    /// POST with an optional JSON body, reading the answer (new DM, channel, bookmark …).
    pub fn post<T: serde::de::DeserializeOwned>(&self, path: &str, body: Option<serde_json::Value>) -> Result<T, String> {
        let req = self.agent.post(&format!("{}{path}", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app");
        read(match body { Some(b) => req.send_json(b), None => req.send_empty() }.map_err(|e| e.to_string())?)
    }

    /// `parent` makes it a reply in that message's thread.
    pub fn send(&self, conversation: i64, body: &str, parent: Option<i64>, files: &[i64]) -> Result<Message, String> {
        let mut payload = json!({ "body": body, "clientId": uuid::Uuid::new_v4().to_string() });
        if let Some(p) = parent { payload["parentId"] = p.into() }
        if !files.is_empty() { payload["fileIds"] = files.into() }
        let res = self.agent.post(&format!("{}/conversations/{conversation}/messages", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .send_json(payload)
            .map_err(|e| e.to_string())?;
        read(res)
    }

    /// Uploads one file to a conversation; the returned id goes into `send`'s `files`.
    /// The whole file is read into memory: at most 50 MB, the server's limit.
    pub fn upload(&self, conversation: i64, path: &std::path::Path) -> Result<FileRef, String> {
        let name = path.file_name().and_then(|n| n.to_str()).ok_or("That file has no usable name")?;
        if std::fs::metadata(path).map_err(|e| e.to_string())?.len() > 50 * 1024 * 1024 { return Err("Files can be at most 50 MB".into()) }
        let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
        let mime = mime_guess::from_path(path).first_or_octet_stream();
        let boundary = format!("----connect{}", uuid::Uuid::new_v4().simple());
        let name = name.replace(['"', '\r', '\n'], "_");
        let mut body = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\nContent-Type: {mime}\r\n\r\n").into_bytes();
        body.extend_from_slice(&bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        let res = self.agent.post(&format!("{}/conversations/{conversation}/files", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
            .send(body).map_err(|e| e.to_string())?;
        #[derive(Deserialize)]
        struct Uploaded { file: FileRef }
        read::<Uploaded>(res).map(|u| u.file)
    }

    /// Starts or joins the huddle in a conversation: the LiveKit address and my token for it.
    pub fn huddle_join(&self, conversation: i64) -> Result<(String, String), String> {
        let v: serde_json::Value = self.post(&format!("/conversations/{conversation}/huddle/join"), None)?;
        match (v["url"].as_str(), v["token"].as_str()) {
            (Some(u), Some(t)) => Ok((u.into(), t.into())),
            _ => Err("The server sent no huddle details".into()),
        }
    }

    /// Sets my profile picture from PNG bytes (the server wants a small square one).
    pub fn set_avatar(&self, png: Vec<u8>) -> Result<(), String> {
        let boundary = format!("----connect{}", uuid::Uuid::new_v4().simple());
        let mut body = format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"me.png\"\r\nContent-Type: image/png\r\n\r\n").into_bytes();
        body.extend_from_slice(&png);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        let res = self.agent.put(&format!("{}/me/avatar", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .header("Content-Type", format!("multipart/form-data; boundary={boundary}"))
            .send(body).map_err(|e| e.to_string())?;
        read::<serde_json::Value>(res).map(|_| ())
    }

    /// The bytes of a file (up to the server's 100 MB limit).
    pub fn download(&self, id: i64) -> Result<Vec<u8>, String> { self.bytes(&format!("/files/{id}")) }

    /// A person's profile photo.
    pub fn avatar_image(&self, id: i64, version: &str) -> Result<Vec<u8>, String> { self.bytes(&format!("/users/{id}/avatar?v={}", version.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_' && c != '.', ""))) }

    /// The picture of a link preview card.
    pub fn preview_image(&self, id: i64) -> Result<Vec<u8>, String> { self.bytes(&format!("/previews/{id}/image")) }

    /// Takes the preview card off my own message; returns the message as it now is.
    pub fn remove_preview(&self, message: i64) -> Result<Message, String> {
        read(self.agent.delete(&format!("{}/messages/{message}/preview", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .call().map_err(|e| e.to_string())?)
    }

    pub fn keep(&self, message: i64, keep: bool) -> Result<Message, String> {
        let url = format!("{}/messages/{message}/keep", self.base);
        let auth = format!("Bearer {}", self.token);
        read(if keep { self.agent.put(&url).header("Authorization", &auth).header("X-Client", "app").send_empty() }
             else { self.agent.delete(&url).header("Authorization", &auth).header("X-Client", "app").call() }.map_err(|e| e.to_string())?)
    }

    fn bytes(&self, path: &str) -> Result<Vec<u8>, String> {
        let mut res = self.agent.get(&format!("{}{path}", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .call().map_err(|e| e.to_string())?;
        if res.status().as_u16() >= 400 { return Err(format!("Server answered {}", res.status().as_u16())) }
        res.body_mut().with_config().limit(110 * 1024 * 1024).read_to_vec().map_err(|e| e.to_string())
    }

    /// POST, PUT, PATCH or DELETE with an optional JSON body, for the many small actions (react, pin, save, edit, delete …).
    pub fn act(&self, method: &str, path: &str, body: Option<serde_json::Value>) -> Result<(), String> {
        let url = format!("{}{path}", self.base);
        let auth = format!("Bearer {}", self.token);
        let res = match (method, body) {
            ("PUT", None) => self.agent.put(&url).header("Authorization", &auth).header("X-Client", "app").send_empty(),
            ("PUT", Some(b)) => self.agent.put(&url).header("Authorization", &auth).header("X-Client", "app").send_json(b),
            ("POST", None) => self.agent.post(&url).header("Authorization", &auth).header("X-Client", "app").send_empty(),
            ("POST", Some(b)) => self.agent.post(&url).header("Authorization", &auth).header("X-Client", "app").send_json(b),
            ("PATCH", Some(b)) => self.agent.patch(&url).header("Authorization", &auth).header("X-Client", "app").send_json(b),
            ("DELETE", _) => self.agent.delete(&url).header("Authorization", &auth).header("X-Client", "app").call(),
            _ => return Err(format!("{method} is not supported here")),
        }.map_err(|e| e.to_string())?;
        if res.status().as_u16() == 204 { return Ok(()) }
        read::<serde_json::Value>(res).map(|_| ())
    }

    /// Changes my own settings (away, pause) and returns me as the server now has me.
    pub fn patch_me(&self, body: serde_json::Value) -> Result<User, String> {
        read(self.agent.patch(&format!("{}/me", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .send_json(body).map_err(|e| e.to_string())?)
    }

    /// Marks a conversation unread from this message on; returns it with its new unread count.
    pub fn mark_unread(&self, conversation: i64, message: i64) -> Result<Conversation, String> {
        self.post(&format!("/conversations/{conversation}/unread"), Some(json!({ "messageId": message })))
    }

    pub fn mark_read(&self, conversation: i64, last_read_id: i64) -> Result<(), String> {
        let res = self.agent.post(&format!("{}/conversations/{conversation}/read", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .send_json(json!({ "lastReadId": last_read_id })).map_err(|e| e.to_string())?;
        read::<serde_json::Value>(res).map(|_| ())
    }

    /// Blocks, forwarding each new top-level message until the connection drops.
    /// Returns `SIGNED_OUT` when the server ends the session; any other error means "reconnect".
    pub fn listen(&self, on_open: impl FnOnce(), outgoing: &std::sync::mpsc::Receiver<String>, mut on_event: impl FnMut(Live)) -> Result<(), String> {
        use tungstenite::client::IntoClientRequest;
        let url = self.base.replacen("http", "ws", 1) + "/ws";
        let mut req = url.into_client_request().map_err(|e| e.to_string())?;
        req.headers_mut().insert("Authorization", format!("Bearer {}", self.token).parse().unwrap());
        req.headers_mut().insert("X-Client", "app".parse().unwrap());
        let (mut ws, _) = tungstenite::connect(req).map_err(|e| e.to_string())?;
        // The server pings every 25 s; silence for 60 s means the link died without telling us.
        // Reads give up after a second so that anything waiting in `outgoing` (typing notices) goes out promptly.
        let quiet = Some(std::time::Duration::from_secs(1));
        let mut heard = std::time::Instant::now();
        match ws.get_mut() {
            tungstenite::stream::MaybeTlsStream::Plain(s) => s.set_read_timeout(quiet),
            tungstenite::stream::MaybeTlsStream::NativeTls(s) => s.get_ref().set_read_timeout(quiet),
            _ => Ok(()),
        }.map_err(|e| e.to_string())?;
        on_open();
        let mut said: Option<std::time::Instant> = None; // when I last told the server someone is at this computer
        loop {
            if says_active(said.map(|t| t.elapsed()), idle()) {
                ws.send(tungstenite::Message::text(r#"{"type":"active"}"#)).map_err(|e| e.to_string())?;
                said = Some(std::time::Instant::now());
            }
            while let Ok(text) = outgoing.try_recv() { ws.send(tungstenite::Message::text(text)).map_err(|e| e.to_string())? }
            match ws.read() {
                Ok(message) => {
                    heard = std::time::Instant::now();
                    match message {
                        tungstenite::Message::Text(text) => if let Some(e) = parse_live(&text) { on_event(e) },
                        tungstenite::Message::Close(Some(f)) if u16::from(f.code) == 4401 => return Err(SIGNED_OUT.into()),
                        _ => {}
                    }
                }
                Err(tungstenite::Error::Io(e)) if matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut) => {
                    if heard.elapsed() > std::time::Duration::from_secs(60) { return Err("the connection went quiet".into()) }
                }
                Err(e) => return Err(e.to_string()),
            }
        }
    }
}

/// Time since the last key press or mouse movement anywhere on this computer, not only in this window.
fn idle() -> std::time::Duration {
    #[repr(C)] struct LastInput { size: u32, time: u32 }
    #[link(name = "user32")] unsafe extern "system" { fn GetLastInputInfo(info: *mut LastInput) -> i32; }
    #[link(name = "kernel32")] unsafe extern "system" { fn GetTickCount() -> u32; }
    let mut last = LastInput { size: 8, time: 0 };
    if unsafe { GetLastInputInfo(&mut last) } == 0 { return std::time::Duration::MAX }
    std::time::Duration::from_millis(unsafe { GetTickCount() }.wrapping_sub(last.time) as u64)
}

/// At most every 30 s, and only while the computer is in use; the server turns 5 quiet minutes into "away".
fn says_active(since_said: Option<std::time::Duration>, idle: std::time::Duration) -> bool {
    let tick = std::time::Duration::from_secs(30);
    idle < tick && since_said.is_none_or(|t| t >= tick)
}

/// The password and token must not cross the network in the clear; plain http is for a local test server only.
fn secure(base: &str) -> bool {
    if base.contains('@') { return false } // `http://localhost:1@evil.com` is really evil.com
    let Some(rest) = base.strip_prefix("http://") else { return base.starts_with("https://") };
    matches!(rest.split(['/', ':']).next(), Some("localhost" | "127.0.0.1"))
}

/// A live event this app understands; anything else is ignored.
pub fn parse_live(text: &str) -> Option<Live> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    let message = || serde_json::from_value::<Message>(v["message"].clone()).ok();
    match v["type"].as_str()? {
        "message.created" => message().map(Live::Created),
        "mention" | "thread.reply" => message().map(Live::Nudge),
        "message.updated" | "message.deleted" | "thread.updated" => message().map(Live::Changed),
        t @ ("reaction.added" | "reaction.removed") => Some(Live::Reacted {
            message: v["messageId"].as_i64()?, emoji: v["emoji"].as_str()?.into(), user: v["userId"].as_i64()?, added: t == "reaction.added",
        }),
        t @ ("pin.added" | "pin.removed") => Some(Live::Pinned {
            conversation: v["conversationId"].as_i64()?, message: v["messageId"].as_i64()?, added: t == "pin.added",
        }),
        "conversation.created" | "conversation.updated" | "member.joined" | "member.left" | "prefs" | "user.updated" => Some(Live::Refresh),
        "huddle.updated" => Some(Live::HuddleUpdated {
            conversation: v["conversationId"].as_i64()?,
            users: v["userIds"].as_array()?.iter().filter_map(|u| u.as_i64()).collect(),
        }),
        "huddle.ring" => Some(Live::HuddleRing { conversation: v["conversationId"].as_i64()?, from: v["fromUserId"].as_i64()? }),
        "huddle.declined" => Some(Live::HuddleDeclined { conversation: v["conversationId"].as_i64()?, user: v["userId"].as_i64()? }),
        "sections.changed" => Some(Live::Sections),
        "scheduled.changed" => Some(Live::Scheduled),
        "group.updated" | "group.deleted" => Some(Live::Groups),
        "reminder" => serde_json::from_value(v["reminder"]["message"].clone()).ok().map(Live::Reminder),
        "bookmarks.changed" => Some(Live::Bookmarks(v["conversationId"].as_i64()?)),
        "presence" => Some(Live::Presence { user: v["userId"].as_i64()?, status: v["status"].as_str()?.into(), last_seen_at: v["lastSeenAt"].as_str().map(Into::into) }),
        "typing" => Some(Live::Typing { conversation: v["conversationId"].as_i64()?, user: v["userId"].as_i64()? }),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_user_knows_when_notifications_are_paused_and_if_they_are_away() {
        let u: User = serde_json::from_str(r#"{"id":1,"displayName":"Ana","pausedUntil":"2026-12-16T09:00:00Z","awayManual":true}"#).unwrap();
        assert_eq!((u.paused_until.as_deref(), u.away_manual), (Some("2026-12-16T09:00:00Z"), true));
        let plain: User = serde_json::from_str(r#"{"id":1,"displayName":"Ana"}"#).unwrap();
        assert_eq!((plain.paused_until, plain.away_manual), (None, false));
    }

    #[test]
    fn reads_a_new_message_and_ignores_other_events() {
        let m = r#"{"type":"message.created","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null,"reactions":[]}}"#;
        let Some(Live::Created(got)) = parse_live(m) else { panic!("not a created message") };
        assert_eq!((got.id, got.conversation_id, got.body.as_str()), (7, 2, "hi"));
        assert!(parse_live(r#"{"type":"presence"}"#).is_none());
        assert!(parse_live("not json").is_none());
    }

    #[test]
    fn refuses_plain_http_except_locally() {
        assert!(secure("https://connect-api.techomato.com") && secure("http://localhost:3000"));
        assert!(!secure("http://connect-api.techomato.com") && !secure("http://localhost.evil.com") && !secure("ftp://x") && !secure("http://localhost:3000@evil.com"));
    }

    /// Needs a running API: `CONNECT_TEST_SERVER=http://localhost:3000 cargo test -- --ignored` (ana and ben, password right-pass).
    #[test]
    #[ignore]
    fn signs_in_sends_and_hears_a_live_message() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, _) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        let (ben, _) = Api::login(&server, "ben@techomato.com", "right-pass").unwrap();
        let general = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter()
            .find(|c| c.name.as_deref() == Some("general")).unwrap().id;
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || { let _ = ana.listen(|| {}, &std::sync::mpsc::channel().1, |e| { if let Live::Created(m) = e { let _ = tx.send(m); } }); });
        std::thread::sleep(std::time::Duration::from_secs(3)); // let the socket connect
        ben.send(general, "from the rust test", None, &[]).unwrap();
        let heard = rx.recv_timeout(std::time::Duration::from_secs(5)).expect("no live message");
        assert_eq!(heard.body, "from the rust test");
        assert!(Api::login(&server, "ana@techomato.com", "wrong").is_err());
    }

    /// Same setup as above: every message action reaches the server and comes back as a live event.
    #[test]
    #[ignore]
    fn message_actions_reach_the_server() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, me) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        let general = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter()
            .find(|c| c.name.as_deref() == Some("general")).unwrap().id;
        let (tx, rx) = std::sync::mpsc::channel();
        let listener = ana.clone();
        std::thread::spawn(move || { let _ = listener.listen(|| {}, &std::sync::mpsc::channel().1, |e| { let _ = tx.send(e); }); });
        std::thread::sleep(std::time::Duration::from_secs(3));
        let m = ana.send(general, "act on me", None, &[]).unwrap();
        let heard = |want: &dyn Fn(&Live) -> bool| {
            let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
            loop {
                let left = end.saturating_duration_since(std::time::Instant::now());
                match rx.recv_timeout(left) { Ok(e) if want(&e) => return, Ok(_) => {}, Err(_) => panic!("event never came") }
            }
        };
        let thumbs = crate::text::pct("\u{1F44D}");
        ana.act("PUT", &format!("/messages/{}/reactions/{thumbs}", m.id), None).unwrap();
        heard(&|e| matches!(e, Live::Reacted { added: true, user, .. } if *user == me.id));
        ana.act("DELETE", &format!("/messages/{}/reactions/{thumbs}", m.id), None).unwrap();
        heard(&|e| matches!(e, Live::Reacted { added: false, .. }));
        ana.act("PUT", &format!("/conversations/{general}/pins/{}", m.id), None).unwrap();
        heard(&|e| matches!(e, Live::Pinned { added: true, .. }));
        ana.act("PUT", &format!("/saved/{}", m.id), None).unwrap();
        assert!(ana.get::<Vec<Message>>("/saved").unwrap().iter().any(|x| x.id == m.id));
        ana.act("DELETE", &format!("/saved/{}", m.id), None).unwrap();
        let reply = ana.send(general, "a reply", Some(m.id), &[]).unwrap();
        assert_eq!(ana.get::<Vec<Message>>(&format!("/messages/{}/replies", m.id)).unwrap()[0].id, reply.id);
        ana.act("PATCH", &format!("/messages/{}", m.id), Some(json!({ "body": "act on me, edited" }))).unwrap();
        heard(&|e| matches!(e, Live::Changed(x) if x.id == m.id && x.edited_at.is_some()));
        ana.act("DELETE", &format!("/messages/{}", m.id), None).unwrap();
        heard(&|e| matches!(e, Live::Changed(x) if x.id == m.id && x.deleted_at.is_some()));
    }

    /// Same setup as above: a file goes up, comes back down unchanged, and typing notices cross between two people.
    #[test]
    #[ignore]
    fn files_and_typing_reach_the_server() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, _) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        let (ben, ben_user) = Api::login(&server, "ben@techomato.com", "right-pass").unwrap();
        let general = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter()
            .find(|c| c.name.as_deref() == Some("general")).unwrap().id;
        let path = std::env::temp_dir().join("connect-upload-test.txt");
        std::fs::write(&path, "hello from a file").unwrap();
        let file = ana.upload(general, &path).unwrap();
        assert_eq!((file.name.as_str(), file.size), ("connect-upload-test.txt", 17));
        let m = ana.send(general, "", None, &[file.id]).unwrap();
        assert_eq!(m.files[0].id, file.id);
        assert_eq!(ben.download(file.id).unwrap(), b"hello from a file");

        let (tx, rx) = std::sync::mpsc::channel();
        let listener = ana.clone();
        std::thread::spawn(move || { let _ = listener.listen(|| {}, &std::sync::mpsc::channel().1, |e| { let _ = tx.send(e); }); });
        let (out_tx, out_rx) = std::sync::mpsc::channel::<String>();
        let talker = ben.clone();
        std::thread::spawn(move || { let _ = talker.listen(|| {}, &out_rx, |_| {}); });
        std::thread::sleep(std::time::Duration::from_secs(3));
        out_tx.send(json!({ "type": "typing", "conversationId": general }).to_string()).unwrap();
        let end = std::time::Instant::now() + std::time::Duration::from_secs(5);
        loop {
            let left = end.saturating_duration_since(std::time::Instant::now());
            match rx.recv_timeout(left) {
                Ok(Live::Typing { conversation, user }) if conversation == general && user == ben_user.id => break,
                Ok(_) => {}
                Err(_) => panic!("typing notice never came"),
            }
        }
    }

    /// Same setup as above: new channel and DM, browse and join, settings, topic, bookmarks, search, members, leave, archive.
    #[test]
    #[ignore]
    fn finding_and_managing_conversations_reaches_the_server() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, _) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        let (ben, ben_user) = Api::login(&server, "ben@techomato.com", "right-pass").unwrap();
        let name = format!("t{}", uuid::Uuid::new_v4().simple());
        let ch: Conversation = ana.post("/channels", Some(json!({ "name": name, "topic": "first", "isPrivate": false }))).unwrap();
        assert_eq!(ch.topic.as_deref(), Some("first"));
        assert!(ben.get::<Vec<Conversation>>("/channels").unwrap().iter().any(|c| c.id == ch.id && c.member_count == Some(1)));
        let joined: Conversation = ben.post(&format!("/channels/{}/join", ch.id), None).unwrap();
        assert!(joined.member_ids.contains(&ben_user.id));
        ana.act("PATCH", &format!("/channels/{}", ch.id), Some(json!({ "topic": "second" }))).unwrap();
        ana.act("PATCH", &format!("/conversations/{}/prefs", ch.id), Some(json!({ "muted": true, "notify": "nothing" }))).unwrap();
        let mine = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.id == ch.id).unwrap();
        assert_eq!((mine.topic.as_deref(), mine.muted, mine.notify.as_str()), (Some("second"), true, "nothing"));

        let mark: serde_json::Value = ana.post(&format!("/conversations/{}/bookmarks", ch.id), Some(json!({ "title": "Docs", "url": "https://example.com" }))).unwrap();
        let marks = ben.get::<Vec<Bookmark>>(&format!("/conversations/{}/bookmarks", ch.id)).unwrap();
        assert_eq!(marks[0].title, "Docs");
        ana.act("DELETE", &format!("/conversations/{}/bookmarks/{}", ch.id, mark["id"]), None).unwrap();

        ana.send(ch.id, "needlephrase in a channel", None, &[]).unwrap();
        let found = ben.get::<Found>(&format!("/search?q={}", crate::text::pct("needlephrase"))).unwrap();
        assert_eq!(found.messages[0].conversation_id, ch.id);

        let dm: Conversation = ana.post("/dms", Some(json!({ "userIds": [ben_user.id] }))).unwrap();
        assert_eq!((dm.kind.as_str(), dm.member_ids.len()), ("dm", 2));
        let again: Conversation = ana.post("/dms", Some(json!({ "userIds": [ben_user.id] }))).unwrap();
        assert_eq!(again.id, dm.id); // the same two people share one conversation

        ben.act("POST", &format!("/channels/{}/leave", ch.id), None).unwrap();
        ana.act("POST", &format!("/channels/{}/members", ch.id), Some(json!({ "userIds": [ben_user.id] }))).unwrap();
        ana.act("POST", &format!("/channels/{}/archive", ch.id), None).unwrap();
        let end = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.id == ch.id).unwrap();
        assert!(end.archived_at.is_some() && end.member_ids.contains(&ben_user.id));
    }

    /// Same setup as above: reminders, scheduled messages, followed threads, mentions, profile, avatar, groups and sections.
    #[test]
    #[ignore]
    fn away_pause_unread_and_files_reach_the_server() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, me) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        assert!(!me.away_manual && me.paused_until.is_none());
        let u = ana.patch_me(json!({ "awayManual": true, "pausedUntil": "2099-01-01T09:00:00Z" })).unwrap();
        assert!(u.away_manual && u.paused_until.is_some());
        let u = ana.patch_me(json!({ "awayManual": false, "pausedUntil": null })).unwrap();
        assert!(!u.away_manual && u.paused_until.is_none());
        let general = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.name.as_deref() == Some("general")).unwrap().id;
        let (ben, _) = Api::login(&server, "ben@techomato.com", "right-pass").unwrap();
        let m = ben.send(general, &format!("unread test {}", uuid::Uuid::new_v4().simple()), None, &[]).unwrap(); // my own messages never count as unread
        ana.mark_read(general, m.id).unwrap();
        let c = ana.mark_unread(general, m.id).unwrap();
        assert!(c.unread >= 1 && c.last_read_id == Some(m.id - 1));
        ana.mark_read(general, m.id).unwrap();
        let _files: Vec<FileRow> = ana.get("/files").unwrap(); // the list answers (it may be empty)
        let users: Vec<User> = ana.get("/users").unwrap();
        assert!(users.iter().any(|u| u.email.as_deref() == Some("ana@techomato.com")));
    }

    #[test]
    #[ignore]
    fn personal_screens_reach_the_server() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, me) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        let (ben, ben_user) = Api::login(&server, "ben@techomato.com", "right-pass").unwrap();
        let general = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.name.as_deref() == Some("general")).unwrap().id;
        let m = ana.send(general, "remember this", None, &[]).unwrap();
        let soon = (chrono::Utc::now() + chrono::Duration::hours(1)).to_rfc3339_opts(chrono::SecondsFormat::Secs, true);
        let r: serde_json::Value = ana.post(&format!("/messages/{}/remind", m.id), Some(json!({ "at": soon }))).unwrap();
        assert!(ana.get::<Vec<Reminder>>("/reminders").unwrap().iter().any(|x| x.message.id == m.id));
        ana.act("DELETE", &format!("/reminders/{}", r["id"]), None).unwrap();
        let later: serde_json::Value = ana.post(&format!("/conversations/{general}/scheduled"), Some(json!({ "body": "later", "sendAt": soon }))).unwrap();
        assert!(ana.get::<Vec<Scheduled>>("/scheduled").unwrap().iter().any(|x| x.body == "later"));
        ana.act("DELETE", &format!("/scheduled/{}", later["id"]), None).unwrap();

        ana.act("PUT", &format!("/messages/{}/follow", m.id), None).unwrap();
        ben.send(general, "a reply", Some(m.id), &[]).unwrap();
        assert!(ana.get::<Vec<FollowedThread>>("/threads").unwrap().iter().any(|t| t.message.id == m.id && t.unread >= 1));
        ben.send(general, &format!("hi <@{}>", me.id), None, &[]).unwrap();
        assert!(ana.get::<Vec<Message>>("/mentions").unwrap().iter().any(|x| x.body.contains("hi <@")));

        ana.act("PATCH", "/me", Some(json!({ "title": "Tester", "statusText": "testing", "statusEmoji": null }))).unwrap();
        let mine = ben.get::<Vec<User>>("/users").unwrap().into_iter().find(|u| u.id == me.id).unwrap();
        assert_eq!((mine.title.as_deref(), mine.status_text.as_deref()), (Some("Tester"), Some("testing")));
        // a 1x1 PNG
        let png = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0x0D, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1F, 0x15, 0xC4, 0x89, 0, 0, 0, 0x0D, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0xF8, 0xFF, 0xFF, 0x3F, 0, 5, 0xFE, 2, 0xFE, 0xA7, 0x35, 0x81, 0x84, 0, 0, 0, 0, 0x49, 0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82];
        ana.set_avatar(png.to_vec()).unwrap();
        ana.act("DELETE", "/me/avatar", None).unwrap();

        let handle = format!("g{}", &uuid::Uuid::new_v4().simple().to_string()[..8]);
        let g: Group = ana.post("/groups", Some(json!({ "handle": handle, "name": "Testers" }))).unwrap();
        ana.act("PUT", &format!("/groups/{}/members/{}", g.id, ben_user.id), None).unwrap();
        assert_eq!(ben.get::<Vec<Group>>("/groups").unwrap().into_iter().find(|x| x.id == g.id).unwrap().member_ids, vec![ben_user.id]);

        let sec: Section = ana.post("/sections", Some(json!({ "name": "Work" }))).unwrap();
        ana.act("PUT", &format!("/conversations/{general}/section"), Some(json!({ "sectionId": sec.id }))).unwrap();
        assert_eq!(ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.id == general).unwrap().section_id, Some(sec.id));
        ana.act("PATCH", &format!("/sections/{}", sec.id), Some(json!({ "name": "Work 2" }))).unwrap();
        ana.act("DELETE", &format!("/sections/{}", sec.id), None).unwrap();
        assert_eq!(ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.id == general).unwrap().section_id, None);
        ana.act("DELETE", &format!("/groups/{}", g.id), None).ok(); // only admins may; the test person is not one
    }

    #[test]
    fn reads_edits_reactions_and_pins() {
        let u = r#"{"type":"message.updated","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null,"editedAt":"2026-01-02T03:05:00Z","replyCount":2}}"#;
        assert!(matches!(parse_live(u), Some(Live::Changed(m)) if m.reply_count == 2 && m.edited_at.is_some()));
        let r = r#"{"type":"reaction.added","conversationId":2,"messageId":7,"emoji":"x","userId":3}"#;
        assert!(matches!(parse_live(r), Some(Live::Reacted { message: 7, user: 3, added: true, .. })));
        assert!(matches!(parse_live(r#"{"type":"pin.removed","conversationId":2,"messageId":7,"userId":3}"#), Some(Live::Pinned { added: false, .. })));
        assert!(matches!(parse_live(r#"{"type":"typing","conversationId":2,"userId":3}"#), Some(Live::Typing { conversation: 2, user: 3 })));
        assert!(parse_live(r#"{"type":"presence"}"#).is_none());
        assert!(matches!(parse_live(r#"{"type":"member.joined","conversationId":2,"userId":3}"#), Some(Live::Refresh)));
        assert!(matches!(parse_live(r#"{"type":"bookmarks.changed","conversationId":2}"#), Some(Live::Bookmarks(2))));
        assert!(matches!(parse_live(r#"{"type":"sections.changed"}"#), Some(Live::Sections)));
        assert!(matches!(parse_live(r#"{"type":"huddle.updated","conversationId":2,"userIds":[1,3]}"#), Some(Live::HuddleUpdated { conversation: 2, users }) if users == [1, 3]));
        assert!(matches!(parse_live(r#"{"type":"huddle.ring","conversationId":2,"fromUserId":5}"#), Some(Live::HuddleRing { conversation: 2, from: 5 })));
        assert!(matches!(parse_live(r#"{"type":"huddle.declined","conversationId":2,"userId":5}"#), Some(Live::HuddleDeclined { conversation: 2, user: 5 })));
        let r = r#"{"type":"reminder","reminder":{"id":1,"remindAt":"x","doneAt":"y","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null}}}"#;
        assert!(matches!(parse_live(r), Some(Live::Reminder(m)) if m.id == 7));
        let mut list = vec![];
        apply_reaction(&mut list, "x", 1, true);
        apply_reaction(&mut list, "x", 2, true);
        apply_reaction(&mut list, "x", 2, true); // twice is the same as once
        assert_eq!((list[0].count, list[0].user_ids.clone()), (2, vec![1, 2]));
        apply_reaction(&mut list, "x", 1, false);
        apply_reaction(&mut list, "x", 2, false);
        assert!(list.is_empty());
    }
}

#[cfg(test)]
mod presence_tests {
    use std::time::Duration;

    #[test]
    fn says_active_only_while_someone_is_at_the_computer() {
        let s = Duration::from_secs;
        assert!(super::says_active(None, s(1)));
        assert!(super::says_active(Some(s(600)), s(0))); // back from away: told at once
        assert!(!super::says_active(Some(s(5)), s(0))); // not more than once per 30 s
        assert!(!super::says_active(None, s(300)));
    }
}
