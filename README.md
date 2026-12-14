# techomato-connect-app

The web app for Techomato Connect, Techomato's own chat. Staff sign in with their Techomato mail address and mail password, so there is no separate Connect account. It talks to [`techomato-connect-api`](../techomato-connect-api). React 19, TypeScript, Vite, LiveKit.

## What it does

- **Conversations:** channels (public or private), direct messages and people groups, with sections you can create to organise the sidebar.
- **Messages:** replies in threads, reactions, @mentions with notifications, editing and deleting, forwarding, pins, bookmarks, "Later" (saved items), reminders, drafts, and sending later on a schedule.
- **Finding things:** search across messages, files, channels and people, a quick switcher (Ctrl+K), and All unreads, Threads, Activity and Drafts & sent views.
- **Files:** attachments with previews. The Attach button appears only when the API has storage set up.
- **Huddles:** calls with audio, video and screen sharing, from any channel or DM. They appear only when the API has LiveKit set up.
- **Look:** four themes (Aubergine, Techomato, Light, Dark), chosen in Preferences and remembered per browser, plus sounds and notification settings.
- **Signed-out pages:** a landing page at the plain address and a sign-in page at `#/signin`. "Forgot password?" sends people to `https://email.techomato.com/forgot-password`, because the password is the mail password.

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

- **Windows** (`windows/`, Rust + egui): `cargo build --release`, then run `windows/target/release/techomato-connect.exe`. `cargo test` runs the unit test; with an API running, `CONNECT_TEST_SERVER=http://localhost:3000 cargo test -- --ignored` runs the sign-in/send/live test.
- **Android** (`android/`, Kotlin + Jetpack Compose): `./gradlew assembleDebug` (JDK 17+ and the Android SDK; set `sdk.dir` in `android/local.properties`). The APK is `android/app/build/outputs/apk/debug/app-debug.apk`. Debug builds may use `http://` servers; in the emulator run `adb reverse tcp:3000 tcp:3000` and sign in to `http://localhost:3000`.

Both sign in with the `X-Client: app` header and keep the returned token as a bearer (see the API README). So far: sign-in, channels and DMs, reading and sending messages, live updates. Threads, reactions, files, search, huddles and notifications are not in the native apps yet.
