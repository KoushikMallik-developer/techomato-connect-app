//! Talks to the Connect API the way the Android app does: `X-Client: app` plus a bearer token.
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize, Clone, Debug)]
pub struct User {
    pub id: i64,
    #[serde(rename = "displayName")]
    pub display_name: String,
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
}

#[derive(Deserialize, Clone, Debug)]
pub struct Message {
    pub id: i64,
    #[serde(rename = "conversationId")]
    pub conversation_id: i64,
    #[serde(rename = "userId")]
    pub user_id: i64,
    pub body: String,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "parentId")]
    pub parent_id: Option<i64>,
    #[serde(rename = "deletedAt")]
    pub deleted_at: Option<String>,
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

    pub fn get<T: serde::de::DeserializeOwned>(&self, path: &str) -> Result<T, String> {
        let res = self.agent.get(&format!("{}{path}", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .call().map_err(|e| e.to_string())?;
        read(res)
    }

    pub fn send(&self, conversation: i64, body: &str) -> Result<Message, String> {
        let res = self.agent.post(&format!("{}/conversations/{conversation}/messages", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .send_json(json!({ "body": body, "clientId": uuid::Uuid::new_v4().to_string() }))
            .map_err(|e| e.to_string())?;
        read(res)
    }

    pub fn mark_read(&self, conversation: i64, last_read_id: i64) -> Result<(), String> {
        let res = self.agent.post(&format!("{}/conversations/{conversation}/read", self.base))
            .header("Authorization", format!("Bearer {}", self.token)).header("X-Client", "app")
            .send_json(json!({ "lastReadId": last_read_id })).map_err(|e| e.to_string())?;
        read::<serde_json::Value>(res).map(|_| ())
    }

    /// Blocks, forwarding each new top-level message until the connection drops.
    /// Returns `SIGNED_OUT` when the server ends the session; any other error means "reconnect".
    pub fn listen(&self, mut on_message: impl FnMut(Message)) -> Result<(), String> {
        use tungstenite::client::IntoClientRequest;
        let url = self.base.replacen("http", "ws", 1) + "/ws";
        let mut req = url.into_client_request().map_err(|e| e.to_string())?;
        req.headers_mut().insert("Authorization", format!("Bearer {}", self.token).parse().unwrap());
        req.headers_mut().insert("X-Client", "app".parse().unwrap());
        let (mut ws, _) = tungstenite::connect(req).map_err(|e| e.to_string())?;
        // The server pings every 25 s; silence for 60 s means the link died without telling us.
        let quiet = Some(std::time::Duration::from_secs(60));
        match ws.get_mut() {
            tungstenite::stream::MaybeTlsStream::Plain(s) => s.set_read_timeout(quiet),
            tungstenite::stream::MaybeTlsStream::NativeTls(s) => s.get_ref().set_read_timeout(quiet),
            _ => Ok(()),
        }.map_err(|e| e.to_string())?;
        loop {
            match ws.read().map_err(|e| e.to_string())? {
                tungstenite::Message::Text(text) => if let Some(m) = parse_event(&text) { on_message(m) },
                tungstenite::Message::Close(Some(f)) if u16::from(f.code) == 4401 => return Err(SIGNED_OUT.into()),
                _ => {}
            }
        }
    }
}

/// The password and token must not cross the network in the clear; plain http is for a local test server only.
fn secure(base: &str) -> bool {
    if base.contains('@') { return false } // `http://localhost:1@evil.com` is really evil.com
    let Some(rest) = base.strip_prefix("http://") else { return base.starts_with("https://") };
    matches!(rest.split(['/', ':']).next(), Some("localhost" | "127.0.0.1"))
}

/// A `message.created` event as a message; anything else is ignored.
pub fn parse_event(text: &str) -> Option<Message> {
    let v: serde_json::Value = serde_json::from_str(text).ok()?;
    if v["type"] != "message.created" { return None }
    serde_json::from_value(v["message"].clone()).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_new_message_and_ignores_other_events() {
        let m = r#"{"type":"message.created","message":{"id":7,"conversationId":2,"userId":3,"body":"hi","createdAt":"2026-01-02T03:04:05Z","parentId":null,"deletedAt":null,"reactions":[]}}"#;
        let got = parse_event(m).unwrap();
        assert_eq!((got.id, got.conversation_id, got.body.as_str()), (7, 2, "hi"));
        assert!(parse_event(r#"{"type":"typing","conversationId":2,"userId":3}"#).is_none());
        assert!(parse_event("not json").is_none());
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
        std::thread::spawn(move || { let _ = ana.listen(|m| { let _ = tx.send(m); }); });
        std::thread::sleep(std::time::Duration::from_secs(3)); // let the socket connect
        ben.send(general, "from the rust test").unwrap();
        let heard = rx.recv_timeout(std::time::Duration::from_secs(5)).expect("no live message");
        assert_eq!(heard.body, "from the rust test");
        assert!(Api::login(&server, "ana@techomato.com", "wrong").is_err());
    }
}
