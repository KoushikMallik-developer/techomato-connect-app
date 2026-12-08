# Connect Slack parity (A–D) Implementation Plan

> Executed inline on `master` in both repos, uncommitted (the user commits).

**Goal:** Build batches A–D of the spec.
**Spec:** `docs/superpowers/specs/2026-12-08-connect-slack-parity-design.md`
**Tech:** API Fastify 5 + pg + ioredis + S3; app React 19 + Vite. Tests: API vitest against docker services; app vitest + fakeApi; Playwright e2e.

## Global constraints
- No commits, no pushes; master only.
- One migration: `005_parity.sql`.
- One new app dependency: `emojibase-data` (lazy-loaded). No new API dependency.
- Previews and their images are fetched by the server only; public addresses only, checked on every hop.

## Review focus
1. A status whose "clear after" passed must not show (server hides it in `userColumns`; app hides it by `statusExpiresAt`).
2. A draft must never be overwritten by an empty box on load (only write on change; remove when emptied by the user or sent).
3. Scheduled send of a message whose author left / channel archived: kept with an `error`, not silently lost.
4. Preview fetch to `localhost`, `10.x`, `169.254.169.254`, `[::1]`, `::ffff:127.0.0.1`, or a public URL redirecting to one: refused.
5. Mark unread then staying in the conversation must not instantly mark it read again.

## API tasks (`techomato-connect-api`)
1. **Profile + presence** — migration 005; `userColumns` adds `statusEmoji`, `statusExpiresAt`, `avatar`, `awayManual`, `pausedUntil` (status hidden once expired). `PATCH /me` takes those fields (null clears), publishes `user.updated {user}` to everyone. `awayManual` stored in Redis `away-manual:<id>` too; presence reports `away` while set. Test: `test/parity.test.ts`.
2. **Avatar** — `PUT /me/avatar` (multipart, PNG/JPEG/WebP by magic bytes, ≤1 MB), `DELETE /me/avatar`, `GET /users/:id/avatar` (signed-in, immutable cache). Lives in `files/routes.ts` (multipart is registered there).
3. **Star + mark unread** — `PATCH /conversations/:id/prefs {starred}`; `starred` in the conversation list; `POST /conversations/:id/unread {messageId}` sets `last_read_id = messageId - 1`, publishes `read` with `unread: true`.
4. **Later** — `messages/later.ts`: `GET/POST /scheduled`, `PATCH/DELETE /scheduled/:id`, `POST /scheduled/:id/send`; `GET /reminders`, `POST /messages/:id/remind {at}`, `DELETE /reminders/:id`. `runDue(app)` sends due scheduled messages through the shared `postMessage()` (deterministic clientId → idempotent) and fires due reminders as `reminder` events; 30 s timer under a Redis lock.
5. **Link previews** — `previews.ts`: `firstUrl(body)`, `parseMeta(html)`, `safeFetch(url)` (DNS lookup pinned, private ranges via `net.BlockList`, ≤3 redirects, 5 s, 1 MB, html only), cache in `link_previews`, image to S3, `GET /previews/:id/image`, `DELETE /messages/:id/preview`. Message JSON gains `preview`.

## App tasks (`techomato-connect-app`)
6. **State** — `User` fields, `user.updated`, `starred`, `read` with unread, `reminder` event; `Avatar` shows the photo; `statusOf(user)`.
7. **Profile** — `ProfileDialog` (name, title, status emoji+text+clear after, photo crop to 256² via canvas), `ProfileCard` (click names/pictures), People page `#/people`.
8. **Drafts** — `drafts.ts` (localStorage `connect-draft:<conv>[:<thread>]`), composer restores/saves, sidebar pencil, `#/drafts` (drafts + scheduled).
9. **Messages** — edit in place, lists, bare-URL links, preview card, lightbox, copy link + `#/c/:id/m/:msgId` jump (pages back ≤1,000).
10. **Emoji** — `emoji.ts` loads `emojibase-data` compact + shortcodes on first use; picker with search and categories; `:sm` autocomplete.
11. **Navigation** — `#/unreads`, Starred section, shortcuts (Alt+↑/↓, Alt+Shift+↑/↓, Ctrl+Shift+A, Ctrl+/, Esc), pause notifications, away, mark unread, schedule (Send ▾), reminders.
12. **Verify** — API + app unit tests, typecheck/build, e2e, screenshots.
