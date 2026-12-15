// Puts the logo into the .exe itself, so Explorer, the taskbar, shortcuts and the installer show it.
fn main() {
    #[cfg(windows)]
    {
        let mut res = winresource::WindowsResource::new();
        res.set_icon("assets/logo.ico");
        res.set("ProductName", "Techomato Connect");
        res.set("FileDescription", "Techomato Connect");
        res.compile().expect("could not embed the icon");
    }
}
