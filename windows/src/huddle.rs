//! A huddle's audio: joins the LiveKit room, sends the microphone, plays everyone else, and reports who is in it.
use livekit::options::TrackPublishOptions;
use livekit::prelude::*;
use livekit::PlatformAudio;
use std::{sync::mpsc, time::Duration};

#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    pub name: String,
    pub speaking: bool,
    pub muted: bool,
    pub me: bool,
}

/// What the person asks of a running huddle.
pub enum Cmd {
    Mute(bool),
    Leave,
}

/// What a running huddle reports.
pub enum Msg {
    Roster(Vec<Member>),
    Note(String), // e.g. the microphone could not be opened: you can still listen
    Ended(Option<String>), // None: left normally
}

/// Connects in the background; `report` is called from that thread. Dropping the returned sender also leaves.
pub fn join(url: String, token: String, report: impl Fn(Msg) + Send + 'static) -> mpsc::Sender<Cmd> {
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().expect("a tokio runtime");
        let err = rt.block_on(run(url, token, rx, &report)).err();
        report(Msg::Ended(err));
    });
    tx
}

async fn run(url: String, token: String, cmds: mpsc::Receiver<Cmd>, report: &impl Fn(Msg)) -> Result<(), String> {
    let (room, mut events) = Room::connect(&url, &token, RoomOptions::default()).await.map_err(|e| e.to_string())?;
    // keep `audio` alive for the whole huddle: it owns the microphone and the speakers
    let audio = PlatformAudio::new();
    let mut mic = None;
    match &audio {
        Ok(a) => {
            let track = LocalAudioTrack::create_audio_track("microphone", a.rtc_source());
            let options = TrackPublishOptions { source: TrackSource::Microphone, ..Default::default() };
            match room.local_participant().publish_track(LocalTrack::Audio(track.clone()), options).await {
                Ok(_) => mic = Some(track),
                Err(e) => report(Msg::Note(format!("Your microphone could not be shared: {e}"))),
            }
        }
        Err(e) => report(Msg::Note(format!("No audio device: {e}"))),
    }
    let mut muted = false;
    let mut tick = tokio::time::interval(Duration::from_millis(400));
    loop {
        tokio::select! {
            ev = events.recv() => match ev {
                Some(RoomEvent::Disconnected { .. }) | None => break,
                _ => {}
            },
            _ = tick.tick() => {
                loop {
                    match cmds.try_recv() {
                        Ok(Cmd::Mute(m)) => {
                            muted = m;
                            if let Some(t) = &mic { if m { t.mute() } else { t.unmute() } }
                        }
                        Ok(Cmd::Leave) | Err(mpsc::TryRecvError::Disconnected) => { let _ = room.close().await; drop(audio); return Ok(()) }
                        Err(mpsc::TryRecvError::Empty) => break,
                    }
                }
                report(Msg::Roster(roster(&room, muted)));
            }
        }
    }
    Err("The connection to the huddle was lost".into())
}

fn roster(room: &Room, muted: bool) -> Vec<Member> {
    let me = room.local_participant();
    let mut out = vec![Member { name: me.name(), speaking: me.is_speaking() && !muted, muted, me: true }];
    for p in room.remote_participants().values() {
        let talking = p.track_publications().values().any(|t| t.source() == TrackSource::Microphone && !t.is_muted());
        out.push(Member { name: p.name(), speaking: p.is_speaking(), muted: !talking, me: false });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::{Api, Conversation};
    use std::sync::{Arc, Mutex};
    use std::time::Instant;

    type Seen = Arc<Mutex<(Vec<Member>, Option<Option<String>>, Vec<String>)>>; // roster, how it ended, notes

    fn join_as(api: &Api, conv: i64) -> (mpsc::Sender<Cmd>, Seen) {
        let (url, token) = api.huddle_join(conv).unwrap();
        let seen: Seen = Arc::default();
        let s = seen.clone();
        let tx = join(url, token, move |m| match m {
            Msg::Roster(r) => s.lock().unwrap().0 = r,
            Msg::Note(n) => s.lock().unwrap().2.push(n),
            Msg::Ended(e) => s.lock().unwrap().1 = Some(e),
        });
        (tx, seen)
    }

    fn wait(what: &str, secs: u64, mut ok: impl FnMut() -> bool) {
        let end = Instant::now() + Duration::from_secs(secs);
        while !ok() { assert!(Instant::now() < end, "never happened: {what}"); std::thread::sleep(Duration::from_millis(200)) }
    }

    /// Needs the test stack with LiveKit: `CONNECT_TEST_SERVER=http://localhost:3100 cargo test -- --ignored` (ana and ben, password right-pass).
    /// Uses this computer's microphone and speakers; if there is no microphone it still checks that both people see each other.
    #[test]
    #[ignore]
    fn two_people_meet_in_a_huddle_and_mute_and_leave() {
        let server = std::env::var("CONNECT_TEST_SERVER").expect("CONNECT_TEST_SERVER");
        let (ana, _) = Api::login(&server, "ana@techomato.com", "right-pass").unwrap();
        let (ben, _) = Api::login(&server, "ben@techomato.com", "right-pass").unwrap();
        let general = ana.get::<Vec<Conversation>>("/conversations").unwrap().into_iter().find(|c| c.name.as_deref() == Some("general")).unwrap().id;
        let (ana_cmd, ana_seen) = join_as(&ana, general);
        let (ben_cmd, ben_seen) = join_as(&ben, general);
        wait("both see two people", 30, || ana_seen.lock().unwrap().0.len() == 2 && ben_seen.lock().unwrap().0.len() == 2);
        assert!(ana.get::<Vec<crate::api::HuddleInfo>>("/huddles").unwrap().iter().any(|h| h.conversation_id == general && h.user_ids.len() == 2));

        let mic_works = ana_seen.lock().unwrap().2.is_empty();
        if mic_works {
            wait("ben sees ana's microphone", 15, || ben_seen.lock().unwrap().0.iter().any(|m| !m.me && !m.muted));
            ana_cmd.send(Cmd::Mute(true)).unwrap();
            wait("ben sees ana muted", 15, || ben_seen.lock().unwrap().0.iter().any(|m| !m.me && m.muted));
            assert!(ana_seen.lock().unwrap().0[0].muted);
        } else {
            println!("no microphone here, skipped the mute check: {:?}", ana_seen.lock().unwrap().2);
        }
        ana_cmd.send(Cmd::Leave).unwrap();
        wait("ana left", 15, || ana_seen.lock().unwrap().1 == Some(None));
        ana.act("POST", &format!("/conversations/{general}/huddle/leave"), None).unwrap();
        wait("ben sees only himself", 15, || ben_seen.lock().unwrap().0.len() == 1);
        ben_cmd.send(Cmd::Leave).unwrap();
        wait("ben left", 15, || ben_seen.lock().unwrap().1 == Some(None));
        ben.act("POST", &format!("/conversations/{general}/huddle/leave"), None).unwrap();
        assert!(!ben.get::<Vec<crate::api::HuddleInfo>>("/huddles").unwrap().iter().any(|h| h.conversation_id == general));
    }
}
