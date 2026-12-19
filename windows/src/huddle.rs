//! A huddle: joins the LiveKit room, sends the microphone (and the camera or screen when asked), plays everyone else,
//! shows their cameras and shared screens, and reports who is in it.
use crate::capture::{self, Capture};
use livekit::options::TrackPublishOptions;
use livekit::prelude::*;
use livekit::webrtc::video_frame::{native::VideoFrameBufferExt, VideoBuffer, VideoFormatType};
use livekit::webrtc::video_source::RtcVideoSource;
use livekit::webrtc::video_stream::native::NativeVideoStream;
use livekit::PlatformAudio;
use std::{collections::HashMap, sync::atomic::{AtomicBool, Ordering}, sync::mpsc, sync::Arc, time::{Duration, Instant}};
use tokio_stream::StreamExt;

/// Pictures wider than this are shrunk before they reach the screen: a shared 4K desktop is no sharper in a window.
const MAX_WIDTH: u32 = 1600;
/// A picture is passed on at most this often.
const FRAME_GAP: Duration = Duration::from_millis(66);

#[derive(Clone, Debug, PartialEq)]
pub struct Member {
    pub identity: String, // the user id, as text: ties a person to their camera
    pub name: String,
    pub speaking: bool,
    pub muted: bool,
    pub me: bool,
}

/// What the person asks of a running huddle.
pub enum Cmd {
    Mute(bool),
    Camera(bool),
    Share(bool), // my screen
    Watch(bool), // whether anyone is looking at the video: when not, frames are not decoded
    Leave,
}

/// What a running huddle reports.
pub enum Msg {
    Roster(Vec<Member>),
    Note(String), // e.g. the microphone could not be opened: you can still listen
    Ended(Option<String>), // None: left normally
    /// What I am sending right now.
    Sending { camera: bool, screen: bool },
    /// A new picture of someone's camera or shared screen, as RGBA.
    Video { identity: String, who: String, screen: bool, size: [usize; 2], rgba: Vec<u8> },
    /// Their camera or screen was switched off or back on.
    VideoOff { identity: String, screen: bool, off: bool },
    /// Their camera or screen is gone.
    VideoGone { identity: String, screen: bool },
}

/// Connects in the background; `report` is called from that thread. Dropping the returned sender also leaves.
pub fn join(url: String, token: String, report: impl Fn(Msg) + Send + Sync + 'static) -> mpsc::Sender<Cmd> {
    let (tx, rx) = mpsc::channel();
    let report: Arc<dyn Fn(Msg) + Send + Sync> = Arc::new(report);
    std::thread::spawn(move || {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().expect("a tokio runtime");
        let err = rt.block_on(run(url, token, rx, report.clone())).err();
        report(Msg::Ended(err));
    });
    tx
}

async fn run(url: String, token: String, cmds: mpsc::Receiver<Cmd>, report: Arc<dyn Fn(Msg) + Send + Sync>) -> Result<(), String> {
    let (room, mut events) = Room::connect(&url, &token, RoomOptions::default()).await.map_err(|e| e.to_string())?;
    // keep `audio` alive for the whole huddle: it owns the microphone and the speakers
    let audio = PlatformAudio::new();
    let mut mic = None;
    let mut mic_note = String::new(); // why nobody can hear me, if so
    match &audio {
        Ok(a) => {
            let track = LocalAudioTrack::create_audio_track("microphone", a.rtc_source());
            let options = TrackPublishOptions { source: TrackSource::Microphone, ..Default::default() };
            match room.local_participant().publish_track(LocalTrack::Audio(track.clone()), options).await {
                Ok(_) => mic = Some(track),
                Err(e) => mic_note = format!("Your microphone could not be shared: {e}"),
            }
        }
        Err(e) => mic_note = format!("No audio device: {e}"),
    }
    report(Msg::Note(mic_note.clone()));
    let mut muted = false;
    let watching = Arc::new(AtomicBool::new(false));
    let mut feeds: HashMap<(String, bool), tokio::task::JoinHandle<()>> = HashMap::new(); // a task per camera or screen being shown
    let (mut camera, mut screen) = (None, None); // what I am sending
    let mut tick = tokio::time::interval(Duration::from_millis(400));
    loop {
        tokio::select! {
            ev = events.recv() => match ev {
                Some(RoomEvent::Disconnected { .. }) | None => break,
                Some(RoomEvent::TrackSubscribed { track: RemoteTrack::Video(video), publication, participant }) => {
                    let (identity, screen) = (participant.identity().to_string(), publication.source() == TrackSource::Screenshare);
                    let who = participant.name();
                    let (r, id, watching) = (report.clone(), identity.clone(), watching.clone());
                    let task = tokio::spawn(async move {
                        let mut stream = NativeVideoStream::new(video.rtc_track());
                        let mut last = Instant::now() - FRAME_GAP;
                        let mut first = true; // one picture of a shared screen always goes up, so the huddle bar can offer it
                        while let Some(frame) = stream.next().await {
                            if last.elapsed() < FRAME_GAP { continue }
                            if !watching.load(Ordering::Relaxed) && !(screen && first) { continue }
                            last = Instant::now();
                            if let Some((size, rgba)) = to_rgba(&*frame.buffer) { first = false; r(Msg::Video { identity: id.clone(), who: who.clone(), screen, size, rgba }) }
                        }
                    });
                    if let Some(old) = feeds.insert((identity, screen), task) { old.abort() }
                }
                Some(RoomEvent::TrackUnsubscribed { track: RemoteTrack::Video(_), publication, participant }) => {
                    let key = (participant.identity().to_string(), publication.source() == TrackSource::Screenshare);
                    if let Some(old) = feeds.remove(&key) { old.abort() }
                    report(Msg::VideoGone { identity: key.0, screen: key.1 });
                }
                Some(RoomEvent::TrackMuted { participant: Participant::Remote(p), publication }) if publication.kind() == TrackKind::Video =>
                    report(Msg::VideoOff { identity: p.identity().to_string(), screen: publication.source() == TrackSource::Screenshare, off: true }),
                Some(RoomEvent::TrackUnmuted { participant: Participant::Remote(p), publication }) if publication.kind() == TrackKind::Video =>
                    report(Msg::VideoOff { identity: p.identity().to_string(), screen: publication.source() == TrackSource::Screenshare, off: false }),
                _ => {}
            },
            _ = tick.tick() => {
                for (sending, screen) in [(&mut camera, false), (&mut screen, true)] {
                    if sending.as_ref().is_some_and(|(c, _): &(Capture, TrackSid)| !c.live()) { stop(&room, sending, screen, &report).await } // it failed
                }
                loop {
                    match cmds.try_recv() {
                        Ok(Cmd::Mute(m)) => {
                            muted = m;
                            if let Some(t) = &mic { if m { t.mute() } else { t.unmute() } }
                        }
                        Ok(Cmd::Camera(on)) => if on { start(&room, &mut camera, false, &mic_note, &watching, &report).await } else { stop(&room, &mut camera, false, &report).await },
                        Ok(Cmd::Share(on)) => if on { start(&room, &mut screen, true, &mic_note, &watching, &report).await } else { stop(&room, &mut screen, true, &report).await },
                        Ok(Cmd::Watch(w)) => watching.store(w, Ordering::Relaxed),
                        Ok(Cmd::Leave) | Err(mpsc::TryRecvError::Disconnected) => { feeds.values().for_each(|t| t.abort()); let _ = room.close().await; drop(audio); return Ok(()) }
                        Err(mpsc::TryRecvError::Empty) => break,
                    }
                }
                report(Msg::Roster(roster(&room, muted)));
                report(Msg::Sending { camera: camera.is_some(), screen: screen.is_some() });
            }
        }
    }
    feeds.values().for_each(|t| t.abort());
    Err("The connection to the huddle was lost".into())
}

/// Starts sending my camera or my screen, unless it is being sent already.
async fn start(room: &Room, sending: &mut Option<(Capture, TrackSid)>, screen: bool, mic_note: &str, watching: &Arc<AtomicBool>, report: &Arc<dyn Fn(Msg) + Send + Sync>) {
    if sending.is_some() { return }
    report(Msg::Note(mic_note.into())); // drops an old camera error, keeps the microphone warning; sent before the thread can post its own
    let me = room.local_participant();
    let (identity, name, watching, preview, failed) = (me.identity().to_string(), me.name(), watching.clone(), report.clone(), report.clone());
    let capture = capture::start(screen,
        move |size, rgba| if watching.load(Ordering::Relaxed) { preview(Msg::Video { identity: identity.clone(), who: name.clone(), screen: false, size, rgba }) },
        move |e| failed(Msg::Note(e)));
    let track = LocalVideoTrack::create_video_track(if screen { "screen" } else { "camera" }, RtcVideoSource::Native(capture.source.clone()));
    let source = if screen { TrackSource::Screenshare } else { TrackSource::Camera };
    let options = TrackPublishOptions { source, simulcast: false, ..Default::default() }; // one size only: easier on this PC
    match me.publish_track(LocalTrack::Video(track), options).await {
        Ok(publication) => *sending = Some((capture, publication.sid())),
        Err(e) => {
            drop(capture);
            if !screen { report(Msg::VideoGone { identity: me.identity().to_string(), screen }) } // my own tile
            report(Msg::Note(format!("Your {} could not be shared: {e}", if screen { "screen" } else { "camera" })));
        }
    }
}

async fn stop(room: &Room, sending: &mut Option<(Capture, TrackSid)>, screen: bool, report: &Arc<dyn Fn(Msg) + Send + Sync>) {
    let Some((capture, sid)) = sending.take() else { return };
    drop(capture);
    let _ = room.local_participant().unpublish_track(&sid).await;
    if !screen { report(Msg::VideoGone { identity: room.local_participant().identity().to_string(), screen }) } // my own tile
}

/// One picture as RGBA bytes (shrunk if it is very wide), or None if it cannot be converted.
fn to_rgba(buf: &dyn VideoBuffer) -> Option<([usize; 2], Vec<u8>)> {
    let (w, h) = (buf.width(), buf.height());
    if w < 2 || h < 2 { return None }
    let mut i420 = buf.as_native().map(|n| n.to_i420()).or_else(|| buf.as_i420().map(|b| b.to_i420()))?;
    let (dw, dh) = if w > MAX_WIDTH { (MAX_WIDTH & !1, ((h as u64 * MAX_WIDTH as u64 / w as u64) as u32).max(2) & !1) } else { (w & !1, h & !1) };
    if (dw, dh) != (i420.width(), i420.height()) { i420 = i420.scale(dw as i32, dh as i32) }
    let mut rgba = vec![0u8; dw as usize * dh as usize * 4];
    i420.to_argb(VideoFormatType::ABGR, &mut rgba, dw * 4, dw as i32, dh as i32); // libyuv's ABGR is the bytes R, G, B, A
    Some(([dw as usize, dh as usize], rgba))
}

fn roster(room: &Room, muted: bool) -> Vec<Member> {
    let me = room.local_participant();
    let mut out = vec![Member { identity: me.identity().to_string(), name: me.name(), speaking: me.is_speaking() && !muted, muted, me: true }];
    for p in room.remote_participants().values() {
        let talking = p.track_publications().values().any(|t| t.source() == TrackSource::Microphone && !t.is_muted());
        out.push(Member { identity: p.identity().to_string(), name: p.name(), speaking: p.is_speaking(), muted: !talking, me: false });
    }
    out
}

#[cfg(test)]
mod tests {
    #[test]
    fn red_video_comes_out_red() { // pins libyuv's ABGR byte order: R, G, B, A
        let mut buf = livekit::webrtc::video_frame::I420Buffer::new(4, 4);
        let (y, u, v) = buf.data_mut();
        y.fill(81); u.fill(90); v.fill(240); // BT.601 red
        let (size, px) = super::to_rgba(&buf).unwrap();
        assert_eq!(size, [4, 4]);
        assert!(px[0] > 200 && px[1] < 60 && px[2] < 60 && px[3] == 255, "first pixel was {:?}", &px[..4]);
    }

    #[test]
    fn a_very_wide_picture_is_shrunk_to_an_even_size() {
        let mut buf = livekit::webrtc::video_frame::I420Buffer::new(3200, 1801);
        let (y, u, v) = buf.data_mut();
        y.fill(81); u.fill(90); v.fill(240);
        let (size, px) = super::to_rgba(&buf).unwrap();
        assert_eq!(size, [1600, 900]);
        assert!(px[0] > 200 && px[2] < 60);
    }

    use super::*;
    use crate::api::{Api, Conversation};
    use std::sync::{Arc, Mutex};
    use std::time::Instant;

    // roster, how it ended, notes, pictures on show, what I send
    type Seen = Arc<Mutex<(Vec<Member>, Option<Option<String>>, Vec<String>, std::collections::HashSet<(String, bool)>, (bool, bool))>>;

    fn join_as(api: &Api, conv: i64) -> (mpsc::Sender<Cmd>, Seen) {
        let (url, token) = api.huddle_join(conv).unwrap();
        let seen: Seen = Arc::default();
        let s = seen.clone();
        let tx = join(url, token, move |m| match m {
            Msg::Roster(r) => s.lock().unwrap().0 = r,
            Msg::Note(n) if !n.is_empty() => s.lock().unwrap().2.push(n),
            // only red counts: LiveKit sends black until the first real picture
            Msg::Video { identity, screen, rgba, .. } if rgba[0] > 200 && rgba[1] < 60 => { s.lock().unwrap().3.insert((identity, screen)); }
            Msg::VideoGone { identity, screen } => { s.lock().unwrap().3.remove(&(identity, screen)); }
            Msg::Sending { camera, screen } => s.lock().unwrap().4 = (camera, screen),
            Msg::Ended(e) => s.lock().unwrap().1 = Some(e),
            _ => {}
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

        // camera and screen (plain red pictures in tests): ben gets both, ana only her own camera, and both go away
        ben_cmd.send(Cmd::Watch(true)).unwrap();
        ana_cmd.send(Cmd::Watch(true)).unwrap();
        ana_cmd.send(Cmd::Camera(true)).unwrap();
        ana_cmd.send(Cmd::Share(true)).unwrap();
        wait("ben sees ana's camera and screen", 30, || ben_seen.lock().unwrap().3.len() == 2);
        assert_eq!(ana_seen.lock().unwrap().4, (true, true));
        assert_eq!(ana_seen.lock().unwrap().3.iter().map(|k| k.1).collect::<Vec<_>>(), [false]);
        ana_cmd.send(Cmd::Camera(false)).unwrap();
        ana_cmd.send(Cmd::Share(false)).unwrap();
        wait("both pictures are gone", 15, || ben_seen.lock().unwrap().3.is_empty() && ana_seen.lock().unwrap().3.is_empty());
        wait("ana sends nothing", 5, || ana_seen.lock().unwrap().4 == (false, false));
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
