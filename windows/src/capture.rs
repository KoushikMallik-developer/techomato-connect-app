//! My camera and my screen: a thread each, grabbing pictures and handing them to a LiveKit video source.
use livekit::webrtc::desktop_capturer::{CaptureError, DesktopCaptureSourceType, DesktopCapturer, DesktopCapturerOptions};
use livekit::webrtc::native::yuv_helper;
use livekit::webrtc::video_frame::{I420Buffer, VideoFrame, VideoRotation};
use livekit::webrtc::video_source::{native::NativeVideoSource, VideoResolution};
use nokhwa::pixel_format::RgbAFormat;
use nokhwa::utils::{CameraFormat, CameraIndex, FrameFormat, RequestedFormat, RequestedFormatType, Resolution};
use std::sync::{atomic::{AtomicBool, Ordering}, Arc};
use std::{thread, time::{Duration, Instant}};

/// A shared screen wider than this is shrunk before it is sent.
const MAX_SENT: u32 = 1920;
/// shortcut: a fixed 10 pictures a second is plenty for documents and code; raise it if people share video.
const SCREEN_GAP: Duration = Duration::from_millis(100);

/// A running capture. Dropping it tells the thread to stop.
pub struct Capture {
    pub source: NativeVideoSource,
    live: Arc<AtomicBool>,
}

impl Capture {
    /// False once the thread has given up (no camera, it was unplugged, the screen cannot be read).
    pub fn live(&self) -> bool { self.live.load(Ordering::Relaxed) }
}

impl Drop for Capture {
    fn drop(&mut self) {
        self.live.store(false, Ordering::Relaxed); // not joined: a stuck camera may never return, and the huddle must not wait for it
    }
}

/// Starts grabbing. `preview` gets my own camera (width, height, RGBA, mirrored); `failed` says why it stopped.
pub fn start(screen: bool, preview: impl FnMut([usize; 2], Vec<u8>) + Send + 'static, failed: impl FnOnce(String) + Send + 'static) -> Capture {
    let resolution = if screen { VideoResolution { width: 1920, height: 1080 } } else { VideoResolution { width: 640, height: 480 } };
    let source = NativeVideoSource::new(resolution, screen);
    let live = Arc::new(AtomicBool::new(true));
    let (src, on) = (source.clone(), live.clone());
    thread::spawn(move || guard(screen, &on, failed, || {
        if cfg!(test) { test_picture(screen, &src, &on, preview) } // tests never touch the real camera or screen
        else if screen { grab_screen(&src, &on) } else { grab_camera(&src, &on, preview) }
    }));
    Capture { source, live }
}

/// Runs a capture to its end, then marks it dead. A crash counts: the camera library panics on a badly damaged picture.
fn guard(screen: bool, live: &AtomicBool, failed: impl FnOnce(String), work: impl FnOnce() -> Result<(), String>) {
    let crashed = || format!("Your {} stopped working", if screen { "screen sharing" } else { "camera" });
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work)).unwrap_or_else(|_| Err(crashed()));
    if let Err(e) = result { failed(e) }
    live.store(false, Ordering::Relaxed);
}

type ToI420 = fn(&[u8], u32, &mut [u8], u32, &mut [u8], u32, &mut [u8], u32, i32, i32);

fn to_i420(pixels: &[u8], stride: u32, w: u32, h: u32, convert: ToI420) -> I420Buffer {
    let mut buf = I420Buffer::new(w, h);
    let (sy, su, sv) = buf.strides();
    let (y, u, v) = buf.data_mut();
    convert(pixels, stride, y, sy, u, su, v, sv, w as i32, h as i32);
    if w > MAX_SENT { buf = buf.scale(MAX_SENT as i32, (h as u64 * MAX_SENT as u64 / w as u64) as i32 & !1) }
    buf
}

fn send(source: &NativeVideoSource, buffer: I420Buffer) {
    source.capture_frame(&VideoFrame { rotation: VideoRotation::VideoRotation0, timestamp_us: 0, frame_metadata: None, buffer });
}

fn grab_screen(source: &NativeVideoSource, live: &Arc<AtomicBool>) -> Result<(), String> {
    let mut options = DesktopCapturerOptions::new(DesktopCaptureSourceType::Screen);
    options.set_include_cursor(true);
    let mut capturer = DesktopCapturer::new(options).ok_or("Your screen could not be captured")?;
    // shortcut: the first screen only; add a picker if people with two monitors ask for the other one
    let screen = capturer.get_source_list().into_iter().next();
    let (src, broken) = (source.clone(), Arc::new(AtomicBool::new(false)));
    let gone = broken.clone();
    capturer.start_capture(screen, move |frame| match frame {
        Ok(f) if f.width() > 1 && f.height() > 1 => send(&src, to_i420(f.data(), f.stride(), f.width() as u32, f.height() as u32, yuv_helper::argb_to_i420)), // the bytes are B, G, R, A
        Err(CaptureError::Permanent) => gone.store(true, Ordering::Relaxed),
        _ => {} // e.g. the lock screen: try again
    });
    while live.load(Ordering::Relaxed) {
        let at = Instant::now();
        capturer.capture_frame();
        if broken.load(Ordering::Relaxed) { return Err("Screen sharing stopped: the screen can no longer be captured".into()) }
        thread::sleep(SCREEN_GAP.saturating_sub(at.elapsed()));
    }
    Ok(())
}

/// 640×480 in whichever format the camera offers, else whatever it lists first.
fn open_camera() -> Result<nokhwa::Camera, nokhwa::NokhwaError> {
    let small = |f| RequestedFormatType::Closest(CameraFormat::new(Resolution::new(640, 480), f, 30));
    let mut last = None;
    for wanted in [small(FrameFormat::MJPEG), small(FrameFormat::YUYV), small(FrameFormat::NV12), RequestedFormatType::None] {
        match nokhwa::Camera::new(CameraIndex::Index(0), RequestedFormat::new::<RgbAFormat>(wanted)).and_then(|mut c| c.open_stream().map(|()| c)) {
            Ok(camera) => return Ok(camera),
            Err(e) => last = Some(e),
        }
    }
    Err(last.expect("at least one format was tried"))
}

fn grab_camera(source: &NativeVideoSource, live: &AtomicBool, mut preview: impl FnMut([usize; 2], Vec<u8>)) -> Result<(), String> {
    let failed = |e: nokhwa::NokhwaError| format!("Your camera could not be used: {e}");
    let mut camera = open_camera().map_err(failed)?;
    let mut shown = Instant::now() - SCREEN_GAP;
    while live.load(Ordering::Relaxed) {
        let frame = camera.frame().map_err(failed)?;
        if !live.load(Ordering::Relaxed) { break } // stopped while waiting: show nothing more
        let (w, h) = (frame.resolution().width(), frame.resolution().height());
        let mut rgba = vec![0u8; w as usize * h as usize * 4];
        frame.decode_image_to_buffer::<RgbAFormat>(&mut rgba).map_err(failed)?;
        send(source, to_i420(&rgba, w * 4, w, h, yuv_helper::abgr_to_i420)); // libyuv's ABGR is the bytes R, G, B, A
        if shown.elapsed() >= Duration::from_millis(66) {
            shown = Instant::now();
            mirror(&mut rgba, w as usize);
            preview([w as usize, h as usize], rgba);
        }
    }
    Ok(())
}

/// I see myself as in a mirror; the others get the picture as it is.
fn mirror(rgba: &mut [u8], width: usize) {
    for row in rgba.chunks_exact_mut(width * 4) {
        let (pixels, _) = row.as_chunks_mut::<4>();
        pixels.reverse();
    }
}

/// Stands in for the camera and the screen in tests: plain red.
fn test_picture(screen: bool, source: &NativeVideoSource, live: &AtomicBool, mut preview: impl FnMut([usize; 2], Vec<u8>)) -> Result<(), String> {
    let red = [255u8, 0, 0, 255].repeat(320 * 240);
    while live.load(Ordering::Relaxed) {
        send(source, to_i420(&red, 320 * 4, 320, 240, yuv_helper::abgr_to_i420));
        if !screen { preview([320, 240], red.clone()) }
        thread::sleep(SCREEN_GAP);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use livekit::webrtc::video_frame::VideoBuffer;

    #[test]
    fn screen_pixels_keep_their_colour_and_are_shrunk() {
        let blue = [255u8, 0, 0, 255].repeat(3840 * 2160); // B, G, R, A, as Windows hands over a screen
        let buf = to_i420(&blue, 3840 * 4, 3840, 2160, yuv_helper::argb_to_i420);
        assert_eq!((buf.width(), buf.height()), (1920, 1080));
        let (y, u, v) = buf.data();
        assert!(y[0] < 60 && u[0] > 200 && v[0] < 130, "Y {} U {} V {} is not blue", y[0], u[0], v[0]);
    }

    #[test]
    fn a_crashed_capture_says_so_and_is_marked_dead() {
        let (live, mut said) = (AtomicBool::new(true), String::new());
        guard(false, &live, |e| said = e, || panic!("damaged picture"));
        assert_eq!(said, "Your camera stopped working");
        assert!(!live.load(Ordering::Relaxed));
    }

    #[test]
    fn my_own_picture_is_mirrored() {
        let mut two = [1, 1, 1, 1, 2, 2, 2, 2];
        mirror(&mut two, 2);
        assert_eq!(two, [2, 2, 2, 2, 1, 1, 1, 1]);
    }
}
