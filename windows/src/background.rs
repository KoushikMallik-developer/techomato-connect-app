//! Staying reachable with the window closed: the app hides to the tray, starts with Windows, and remembers the sign-in
//! (in Windows' Credential Manager) so it can reconnect by itself. Notifications arrive over the live connection, so the app must stay running.
use std::net::{TcpListener, TcpStream};
use tray_icon::{menu::{Menu, MenuEvent, MenuItem}, MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};

pub enum Cmd { Show, Quit }

const SERVICE: &str = "Techomato Connect";
fn entry() -> Option<keyring::Entry> { keyring::Entry::new(SERVICE, "session").ok() }

/// The server and token of the last sign-in.
pub fn remember(server: &str, token: &str) { if let Some(e) = entry() { let _ = e.set_password(&format!("{server}\n{token}")); } }
pub fn recall() -> Option<(String, String)> {
    let p = entry()?.get_password().ok()?;
    p.split_once('\n').map(|(s, t)| (s.to_string(), t.to_string()))
}
pub fn forget() { if let Some(e) = entry() { let _ = e.delete_credential(); } }

/// A second copy would double every notification: the one already running is asked to show itself, and this one stops.
/// None = another copy runs. Some(listener) = this is the first copy; the listener (if the port was free) is how a later copy asks it to show its window.
/// The lock is a per-session named mutex, so another program on the port, or another Windows user, can't stop the app starting.
const PORT: u16 = 47831;
pub fn claim() -> Option<Option<TcpListener>> {
    if !first_copy() { let _ = TcpStream::connect(("127.0.0.1", PORT)); return None }
    Some(TcpListener::bind(("127.0.0.1", PORT)).ok())
}

#[cfg(windows)]
fn first_copy() -> bool { lock("Local\\TechomatoConnect") }

#[cfg(windows)]
fn lock(name: &str) -> bool {
    #[link(name = "kernel32")]
    extern "system" { fn CreateMutexW(attrs: *const u8, owner: i32, name: *const u16) -> isize; fn GetLastError() -> u32; }
    let name: Vec<u16> = name.encode_utf16().chain(Some(0)).collect();
    // the handle is kept until the process ends, which is what holds the lock
    unsafe { CreateMutexW(std::ptr::null(), 0, name.as_ptr()) != 0 && GetLastError() != 183 } // 183 = ERROR_ALREADY_EXISTS
}
#[cfg(not(windows))]
fn first_copy() -> bool { TcpListener::bind(("127.0.0.1", PORT)).is_ok() }

/// The app has no console, so a failure to start would otherwise show nothing at all.
#[cfg(windows)]
pub fn alert(text: &str) {
    #[link(name = "user32")]
    extern "system" { fn MessageBoxW(owner: isize, text: *const u16, caption: *const u16, kind: u32) -> i32; }
    let wide = |s: &str| s.encode_utf16().chain(Some(0)).collect::<Vec<u16>>();
    unsafe { MessageBoxW(0, wide(text).as_ptr(), wide("Techomato Connect").as_ptr(), 0x10) }; // 0x10 = the error icon
}
#[cfg(not(windows))]
pub fn alert(text: &str) { eprintln!("{text}"); }

/// The tray icon with "Open" and "Quit"; a click on the icon opens the window.
pub fn tray(icon: &eframe::egui::IconData, send: impl Fn(Cmd) + Send + Sync + Clone + 'static) -> Option<TrayIcon> {
    let menu = Menu::new();
    let (open, quit) = (MenuItem::with_id("open", "Open Techomato Connect", true, None), MenuItem::with_id("quit", "Quit", true, None));
    menu.append_items(&[&open, &quit]).ok()?;
    let s = send.clone();
    MenuEvent::set_event_handler(Some(move |e: MenuEvent| match e.id.0.as_str() { "open" => s(Cmd::Show), "quit" => s(Cmd::Quit), _ => {} }));
    TrayIconEvent::set_event_handler(Some(move |e: TrayIconEvent| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { send(Cmd::Show) }
    }));
    let img = tray_icon::Icon::from_rgba(icon.rgba.clone(), icon.width, icon.height).ok()?;
    TrayIconBuilder::new().with_menu(Box::new(menu)).with_menu_on_left_click(false).with_tooltip("Techomato Connect").with_icon(img).build().ok()
}

/// Takes the window off the taskbar (or puts it back). A hidden or minimised window is never repainted, so toasts would never fire;
/// instead the window stays "visible" off-screen and only loses its taskbar button.
#[cfg(windows)]
pub fn tuck(frame: &eframe::Frame, away: bool) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    #[link(name = "user32")]
    extern "system" { fn GetWindowLongPtrW(h: isize, i: i32) -> isize; fn SetWindowLongPtrW(h: isize, i: i32, v: isize) -> isize; fn ShowWindow(h: isize, c: i32) -> i32; }
    let Ok(handle) = frame.window_handle() else { return };
    let RawWindowHandle::Win32(w) = handle.as_raw() else { return };
    let h = w.hwnd.get();
    const EXSTYLE: i32 = -20;
    const TOOL: isize = 0x80;
    const APP: isize = 0x40000;
    unsafe {
        let s = GetWindowLongPtrW(h, EXSTYLE);
        let want = if away { (s | TOOL) & !APP } else { (s & !TOOL) | APP };
        if want == s { return }
        SetWindowLongPtrW(h, EXSTYLE, want);
        // the taskbar only notices a style change when the window is hidden and shown again
        ShowWindow(h, 0);
        ShowWindow(h, if away { 8 } else { 5 });
    }
}
#[cfg(not(windows))]
pub fn tuck(_: &eframe::Frame, _: bool) {}

/// Plays Windows' own ringtone round and round while `on`.
#[cfg(windows)]
pub fn ring(on: bool) {
    #[link(name = "winmm")]
    unsafe extern "system" { fn PlaySoundW(sound: *const u16, module: *mut std::ffi::c_void, flags: u32) -> i32; }
    static RINGING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if RINGING.swap(on, std::sync::atomic::Ordering::Relaxed) == on { return }
    let file: Vec<u16> = format!("{}\\Media\\Ring01.wav\0", std::env::var("SystemRoot").unwrap_or_else(|_| "C:\\Windows".into())).encode_utf16().collect();
    const ASYNC_LOOP_FILE: u32 = 0x1 | 0x8 | 0x0002_0000;
    // SAFETY: the path is a NUL-terminated UTF-16 string that lives to the end of the call; a null name stops the sound.
    unsafe { PlaySoundW(if on { file.as_ptr() } else { std::ptr::null() }, std::ptr::null_mut(), if on { ASYNC_LOOP_FILE } else { 0 }) };
}
#[cfg(not(windows))]
pub fn ring(_: bool) {}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn only_the_first_copy_gets_the_lock() {
        assert!(super::lock("Local\\TechomatoConnectTest"));
        assert!(!super::lock("Local\\TechomatoConnectTest")); // the handle from the first call is still held
    }
}
