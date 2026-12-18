<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/banners/connect-banner-dark.webp"><img src="docs/banners/connect-banner-light.webp" alt="Connect on every screen: Techomato Connect on the web, Windows and Android." width="900"></picture></p>

<p align="center"><img src="public/favicon.svg" alt="" width="72"></p>
<h1 align="center">Techomato Connect</h1>
<p align="center"><b>Where Techomato talks.</b><br>Techomato's own team chat: channels, direct messages, threads, search and huddles.<br>On the web, on Windows and on Android, running on servers Techomato operates.</p>

<p align="center">
  <a href="https://github.com/KoushikMallik-developer/techomato-connect-app/releases/latest"><img src="https://img.shields.io/github/v/release/KoushikMallik-developer/techomato-connect-app?label=release&color=c8452d" alt="Latest release"></a>
  <img src="https://img.shields.io/badge/platforms-Web%20%C2%B7%20Windows%20%C2%B7%20Android-c8452d" alt="Platforms: Web, Windows, Android">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-0078d4?logo=windows&logoColor=white" alt="Windows 10 and 11">
  <img src="https://img.shields.io/badge/Android-8.0%2B-3ddc84?logo=android&logoColor=white" alt="Android 8.0 and newer">
  <img src="https://img.shields.io/badge/React-19-149eca?logo=react&logoColor=white" alt="React 19">
  <img src="https://img.shields.io/badge/Rust-egui-b7410e?logo=rust&logoColor=white" alt="Rust">
  <img src="https://img.shields.io/badge/Kotlin-Compose-7f52ff?logo=kotlin&logoColor=white" alt="Kotlin">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-1264a3" alt="License: MIT"></a>
</p>

<p align="center"><img src="docs/screenshots/web-light.webp" alt="Techomato Connect in the browser: the design-team channel with a thread, reactions and the sidebar" width="900"></p>

Staff sign in with their Techomato mail address and mail password, so there is no separate Connect account. Every app talks to the same API, [`techomato-connect-api`](../techomato-connect-api), so a message sent from a phone shows up on the desktop at once.

| | Web | Windows | Android |
|---|---|---|---|
| Channels, DMs, groups, threads | yes | yes | yes |
| Reactions, mentions, pins, bookmarks, Later | yes | yes | yes |
| Search | yes | yes | yes |
| Quick switcher | yes (Ctrl+K) | yes | no (search jumps to a chat) |
| Forwarding a message, mark unread, copy link | yes | yes | yes |
| Files and previews | yes | yes | yes |
| Link previews under a message | yes | yes | yes (no picture) |
| Profile cards and a People directory | yes | yes | yes |
| Presence dots: online, away, in a huddle | yes | yes | yes |
| Away status and pausing notifications | yes | yes | yes |
| Follow or unfollow a thread, "Also send to the channel" | yes | no | yes |
| Huddles: audio, camera, screen share | yes | audio only: it shows others' cameras and shared screens but does not send yours | yes |
| Notifications while the app is closed | no (the tab must be open) | yes (tray) | yes (Firebase push) |
| New versions | not needed | installs from inside the app | notifies you; download from the web |
| Four themes | yes | yes | yes |
| Built with | React 19, TypeScript, Vite | Rust, egui | Kotlin, Jetpack Compose |

## Take a tour

### Web

Open the site in any modern browser. Signed out you see a short landing page and a sign-in page; signed in you get the full workspace.

The landing page and the sign-in page follow the system: Light by day, the Techomato theme when the system is dark. Signed in, the website uses the theme the person picked.

| Landing page (system light) | Landing page (system dark) |
|---|---|
| <img src="docs/screenshots/web-landing.webp" alt="The landing page in the Light theme" width="440"> | <img src="docs/screenshots/web-landing-dark.webp" alt="The landing page in the Techomato theme" width="440"> |
| **Sign in (system light)** | **Sign in (system dark)** |
| <img src="docs/screenshots/web-signin.webp" alt="The sign-in page in the Light theme" width="440"> | <img src="docs/screenshots/web-signin-dark.webp" alt="The sign-in page in the Techomato theme" width="440"> |

The landing page also offers the Windows and Android apps. Its **Download** page has one button per app, pointing at the newest file of the latest GitHub release (and at the releases page if GitHub can't be reached).

<p align="center"><img src="docs/screenshots/web-download.webp" alt="The download page" width="600"></p>

| Replies stay in a thread | Jump anywhere with Ctrl+K |
|---|---|
| <img src="docs/screenshots/web-thread.webp" alt="A message with its thread open beside the channel" width="440"> | <img src="docs/screenshots/web-switcher.webp" alt="The quick switcher listing matching channels and people" width="440"> |

The layout follows the screen. On a phone-sized window the sidebar becomes the whole page and the Home, DMs, Activity, Later and More tabs sit at the bottom.

<p align="center"><img src="docs/screenshots/web-phone.webp" alt="The web app at phone width" width="260"></p>

### Windows

A native desktop app (not a website in a frame). The sign-in screen is always Light; after signing in the app uses the theme you picked. There is no separate title bar: the app's own top bar (logo, search and the window buttons) is the title bar, so it takes the colours of the theme. Closing the window keeps the app running in the tray so messages and huddles still notify you.

| Sign in | Channels and a thread |
|---|---|
| <img src="docs/screenshots/win-signin.webp" alt="The Windows sign-in screen" width="440"> | <img src="docs/screenshots/win-light.webp" alt="The Windows app in the Light theme" width="440"> |

### Android

A native app for phones and tablets. Sign-in is always Light. On a phone the chat fills the screen, the channel list is a side drawer, and the Home, DMs, Activity, Later and More tabs stay at the bottom. On a tablet or in landscape the list and the chat sit side by side.

<p align="center"><img src="docs/screenshots/android-tour.webp" alt="The Android app: the Light sign-in screen, then the home list, a channel and a thread in the Techomato theme" width="900"></p>

## What it does

- **Conversations:** channels (public or private), direct messages and people groups, with sections you can create to organise the sidebar.
- **Messages:** replies in threads, reactions, @mentions with notifications, editing and deleting, forwarding, marking as unread, copying a link, link previews, pins, bookmarks, "Later" (saved items), reminders, drafts, and sending later on a schedule. The composer has bold, italic, strike-through, links, lists, quotes and code.
- **Finding things:** search across messages, files, channels and people, a quick switcher (Ctrl+K on the web, Android uses search), and All unreads, Threads, Activity and Drafts & sent views.
- **People:** profile cards with a photo, title and status, a People directory, and presence dots on avatars (green online, yellow away, red in a huddle). You can set yourself as away or pause notifications.
- **Files:** attachments with previews. The Attach button appears only when the API has storage set up.
- **Huddles:** calls from any channel or DM with audio, video and screen sharing. Anyone can watch a shared screen, pick whose video to focus on, and go full screen; on Android a shared screen turns the phone sideways. Huddles appear only when the API has LiveKit set up.
- **Staying current:** the Windows and Android apps check GitHub for a newer release. Windows installs it from inside the app; Android tells you and opens the download page at connect.techomato.com. They also notify you of new messages and huddles while closed (see Native apps below).
- **Look:** four themes, chosen in Preferences and remembered per browser (and per device in the Windows and Android apps), plus sounds and notification settings.
- **Signed-out pages:** a landing page at the plain address and a sign-in page at `#/signin`. "Forgot password?" sends people to `https://email.techomato.com/forgot-password`, because the password is the mail password.

## Four themes

**Light** is the default, with a pale sidebar and the Techomato orange. **Aubergine** has a purple sidebar. **Techomato** is dark with the same orange. **Dark** is plain dark. The web, Windows and Android apps follow the same four.

| Light | Aubergine |
|---|---|
| <img src="docs/screenshots/web-light.webp" alt="Web, Light theme" width="440"> | <img src="docs/screenshots/web-slack.webp" alt="Web, Aubergine theme" width="440"> |
| **Techomato** | **Dark** |
| <img src="docs/screenshots/web-techomato.webp" alt="Web, Techomato theme" width="440"> | <img src="docs/screenshots/web-dark.webp" alt="Web, Dark theme" width="440"> |

Windows has the same four:

| Light | Aubergine |
|---|---|
| <img src="docs/screenshots/win-light.webp" alt="Windows, Light theme" width="440"> | <img src="docs/screenshots/win-slack.webp" alt="Windows, Aubergine theme" width="440"> |
| **Techomato** | **Dark** |
| <img src="docs/screenshots/win-techomato.webp" alt="Windows, Techomato theme" width="440"> | <img src="docs/screenshots/win-dark.webp" alt="Windows, Dark theme" width="440"> |

And so does Android (Light, Aubergine, Techomato, Dark):

<p align="center"><img src="docs/screenshots/android-themes.webp" alt="The Android app in the Light, Aubergine, Techomato and Dark themes" width="900"></p>

> The screenshots show made-up people and messages from a test server. The web ones come from `npm run demo`, which needs no backend (see below).

## Run it locally

1. Start the API (see its README) on port 3000, with `WEB_ORIGIN=http://localhost:5173`.
2. Here: `npm ci`, then `VITE_API_URL=http://localhost:3000 npm run dev`, and open http://localhost:5173. You can also copy `.env.example` to `.env.local` and set the value there.

## Try it without the API

`npm run demo` runs the app on made-up people, channels and messages, with no backend, database or mail server. It opens signed in. Add `?signedout` to the address to see the landing page (`/?signedout`) or the sign-in page (`/?signedout#/signin`). Huddles, file upload and real sign-in do not work in demo mode. The demo code is loaded only in demo mode and is left out of production builds (a unit test guards that).

## Build variable

`VITE_API_URL` is the API's address, for example `https://connect-api.techomato.com`. It is baked in at build time, so change it and rebuild to point the app elsewhere.

## Tests

- Unit tests: `npm test`. They run in jsdom against a fake API and a fake WebSocket.
- End-to-end tests (a real browser against the real API): the repo `techomato-connect-api` must sit next to this one, with Docker running. Once: `npx playwright install chromium`. Then `npx playwright test`. It starts the test database, Redis, a test mail server, Garage object storage and a LiveKit dev server (Chromium uses a fake camera and microphone), builds and starts the API on port 3100 and the app on port 4173, runs the tests, and stops them again. Screenshots at 360 px width land in `e2e/screenshots/`.
- Type check and build: `npm run build`.

## Where things are

- `src/pages/`: `Landing` and `SignIn` (signed out), `Workspace` (the app).
- `src/components/`: the sidebar, message list, composer, thread panel, huddle, dialogs and the other pieces.
- `src/theme.css`: the app's styles and the four themes, set on `<html data-theme>`. `src/landing.css` styles the landing page.
- `src/demo.ts`: the fake API behind `npm run demo`.
- `public/landing/`: the screenshots on the landing page, taken from the real app. Retake them when the app's look changes.
- `public/favicon.svg`: the logo, used in the browser tab, the sign-in page and the top bar.
- `PRODUCT.md`: who the app is for and the brand rules.

## Deploy on Techomato Cloud

1. Create a new app of type **Static site** from this repository.
2. Build command `npm run build`, publish folder `dist`.
3. Build variable: `VITE_API_URL=https://connect-api.<your domain>`.
4. Domain: `connect.<your domain>`. Add a DNS record of type **AAAA**, **not proxied**.
5. The API must be deployed first, with `WEB_ORIGIN=https://connect.<your domain>` and `COOKIE_DOMAIN` empty (see the API's README).

## Native apps

Two separate apps that talk to the same API; neither wraps this website.

- **Windows** (`windows/`, Rust + egui): `cargo build --release`, then run `windows/target/release/techomato-connect.exe`. Pushing a tag like `v0.1.0` releases it: the signed APK, `techomato-connect_<version>_windows-x64-setup.exe` (Inno Setup, `windows/installer.iss`; installs per user with a Start menu entry and an uninstaller) and `..._windows-x64.msi` (`cargo packager`, settings in `windows/Cargo.toml`) are attached to one GitHub Release. CI builds both installers on every push too. Both apps ask GitHub for the latest release at sign-in, then daily, and the account menu has "Check for updates". Windows downloads the setup file, runs it quietly and restarts; Android shows a notification that opens https://connect.techomato.com/#/download, where the person downloads and installs the APK. The app draws on the PC's built-in graphics (a dedicated card only if that is all there is), and falls back to Windows' software renderer on a PC with no graphics chip. `cargo test` runs the unit test; with an API running, `CONNECT_TEST_SERVER=http://localhost:3000 cargo test -- --ignored` runs the sign-in/send/live test.
- **Android** (`android/`, Kotlin + Jetpack Compose): `./gradlew assembleDebug` (JDK 17+ and the Android SDK; set `sdk.dir` in `android/local.properties`). The APK is `android/app/build/outputs/apk/debug/app-debug.apk`. Both apps sign in to `https://connect-api.techomato.com` (there is no server field); a Windows debug build can point at another server with the `CONNECT_SERVER` environment variable.

**Notifications while the app is closed.** The Windows app keeps its own connection: it stays in the tray when its window is closed and starts with Windows (an option in the installer). The Android app uses Firebase Cloud Messaging and runs nothing in the background. Messages play the system notification sound, and an incoming huddle rings with the phone's (or Windows') ringtone for up to 30 seconds. The server pushes only ids, and the app fetches the title and text from the API, so message text never passes through Google. Phones without Google services get no notifications while the app is closed. To set it up:

1. In the [Firebase console](https://console.firebase.google.com) create a project and add an Android app with the package name `com.techomato.connect`.
2. Save its `google-services.json` as `android/app/google-services.json` (ignored by git). For releases, add it, base64-encoded, as the repository secret `GOOGLE_SERVICES_JSON_BASE64`.
3. Under Project settings > Service accounts, generate a private key. Base64-encode the file and set it as `FCM_SERVICE_ACCOUNT_BASE64` on the API.

Both sign in with the `X-Client: app` header and keep the returned token as a bearer (see the API README). The apps use the Lato font, which is under the SIL Open Font License (`LICENSE-Lato.txt`).
