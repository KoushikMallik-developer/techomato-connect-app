# Techomato Connect — Stage 1 design

Date: 2026-12-06 · Status: approved 2026-12-06

## Intent

Techomato Connect is Techomato's own internal team chat, replacing the need for Slack, for up to
1,000 employees. It is built and self-hosted by Techomato on Techomato Cloud, so the code and the
messages stay with the company. The long-term goal is everything Slack does (huddles, video calls,
screen sharing, threads, files, apps, desktop and mobile). Stage 1 is the foundation every later
stage stands on: people sign in, talk in channels and direct messages, and see messages arrive live.

## Goals (stage 1)

1. Employees sign in with their `@techomato.com` address and their existing mail password.
2. Public and private channels: create, browse, join, leave, invite (private), set a topic, archive.
3. Direct messages: one-to-one and group (up to 9 people including you).
4. Messages appear live for everyone in the conversation; send, edit and delete your own.
5. Unread counts per conversation, a "new messages" line, online/away presence, typing indicator.
6. No message is lost or missed across a network drop or a Connect redeploy.
7. Basic admin: list people, deactivate someone (signs them out everywhere), archive any channel.

## Non-goals (later stages, data model leaves room)

Threads, reactions, @mentions and notifications, file uploads, search, huddles/calls/screen sharing
(LiveKit), user groups, bots and integrations, desktop and mobile apps, workflows, canvases.

## Anti-goals (a failure even if it works)

- Storing or logging anyone's mail password.
- A message the sender saw as "sent" that others never get, or that disappears after a redeploy.
- Slack's name, logo, artwork or copied text. Behaviour may match Slack; the look is Techomato's own.
- Anyone without an active `@techomato.com` mailbox getting in.

## Constraints

- Hosting: Techomato Cloud on one Ubuntu server behind CGNAT, reachable over IPv6 and WireGuard.
  Cloud provides: Static site and Node.js app types, managed PostgreSQL and Redis, health-checked
  deploys that switch traffic only when the new version answers, graceful stop of the old version.
- App containers have no persistent disk: all state lives in PostgreSQL/Redis.
- App variables are not passed into builds: the web app's public settings come from build variables
  (Cloud gap 5, now fixed) or a committed `.env.production` with public values only.
- Camera and microphone (stage 3) need HTTPS, so Connect is served over HTTPS from the start.
- Load: up to 1,000 people, all connected during work hours → about 1,000–2,000 WebSockets and
  a few messages per second at peak. One API instance handles this; the design still allows two.
- Mail server: Dovecot on `mail.techomato.com`, IMAPS 993, passwords kept in sync by Techomato Email.

## Approaches considered

Chosen earlier with the user: **own chat app + LiveKit for calls (A)** over writing a video server
too (B) or modifying Mattermost/Rocket.Chat (C). A keeps code, data and design in Techomato's hands
without solving video streaming.

Sign-in, chosen by the user: **A. the existing mail password**, checked against the mail server,
over B (separate Connect passwords managed by an admin) and C (emailed login codes). A means nothing
new to remember and leavers lose access when their mailbox closes; it depends on the mail server
being up when someone signs in.

## The design

### Parts and hosting

| Part | Repo | Cloud app type | Address |
|---|---|---|---|
| Web app (React + TypeScript, Vite) | `techomato-connect-app` | Static site | `connect.<domain>` |
| API + live updates (Node.js 22 + TypeScript, Fastify, `ws`) | `techomato-connect-api` | Node.js, health path `/health` | `connect-api.<domain>` |
| PostgreSQL 16 | — | managed database | — |
| Redis | — | managed Redis | — |

**Reachable from anywhere over IPv6** (decided by the user). The server is behind CGNAT, so both
domains get **AAAA records only, not proxied** (Techomato Cloud's Automatic DNS with record type
"AAAA" keeps them on the current IPv6 address if the provider changes the prefix). Ports 80 and 443
TCP are allowed in the router's IPv6 firewall; Let's Encrypt issues certificates over IPv6.
Consequences the design accepts: anyone on a network without IPv6 cannot reach Connect (nor the
WireGuard VPN, which uses the same address); no third party sees messages in transit. The API trusts
`X-Forwarded-For` only from Traefik for per-IP limits. Calls (stage 3) can use the same IPv6 route.

Both addresses share a parent domain, so the session cookie (`SameSite=Lax`) is sent to the API by
the web app's `fetch(..., {credentials: "include"})` and by the WebSocket. The API allows CORS with
credentials for the exact web origin only.

### Sign-in

- `POST /auth/login {email, password}`: email is lower-cased and must end in `@techomato.com`
  (setting `ALLOWED_DOMAIN`). The API opens IMAPS to `MAIL_IMAP_HOST:993` with certificate
  checking on, sends `LOGIN`, then `LOGOUT`. Success → session; failure → one generic error.
- Rate limits in Redis: 10 failed tries per address per 15 min, 50 per IP per 15 min.
- Mail server unreachable → "Sign-in is unavailable right now", distinct from wrong password;
  existing sessions keep working.
- The password is held only in memory for the IMAP call. Request bodies of `/auth/login` are
  never logged.
- First successful login creates the user: display name from the address (`koushik.mallik` →
  "Koushik Mallik"), editable later; joined to `#general`.
- Session: 32 random bytes in an `HttpOnly; Secure; SameSite=Lax` cookie, scoped to the parent
  domain; only its SHA-256 is stored. Lasts 30 days, renewed on use. Sign out, and "sign out
  everywhere".
- Leavers: closing their mailbox stops new sign-ins; an admin **deactivates** them in Connect to end
  current sessions at once. Admins are the addresses in `ADMIN_EMAILS`.
- Every write request must carry `Origin` equal to the web origin (CSRF guard); the WebSocket
  upgrade checks `Origin` too.

### Data model (PostgreSQL)

```
users(id, email unique, display_name, title, status_text, is_admin, deactivated_at, created_at)
sessions(id, user_id, token_hash unique, created_at, last_used_at, expires_at, user_agent)
conversations(id, kind 'channel'|'dm', name unique among channels, topic, is_private,
              created_by, archived_at, created_at)
members(conversation_id, user_id, joined_at, last_read_id, PRIMARY KEY (conversation_id, user_id))
messages(id bigserial, conversation_id, user_id, body text, created_at, edited_at, deleted_at,
         parent_id null)              -- parent_id unused until threads (stage 2)
```

- Message ids are a single increasing sequence: clients use them as the cursor for history and for
  catching up after a reconnect.
- A DM is a conversation of kind `dm`; the same set of people always maps to the same DM.
- Deleted messages keep their row (`deleted_at`, body cleared) so ids and unread counts stay right.
- Channel names: lowercase letters, digits, `-` and `_`, 1–80 characters (Slack's rule).
- Message body: 1–10,000 characters, stored as typed; rendered with a small, safe markdown subset
  (bold, italic, strike, inline code, code block, quote, links) — no raw HTML ever rendered.
- Schema changes as numbered SQL files applied by the API at startup inside a transaction with an
  advisory lock, so two starting instances never apply one twice.

### API

REST for everything that changes data; WebSocket only pushes events out (plus typing from client).

- `GET /me`, `PATCH /me` (name, title, status)
- `GET /users` (directory), `POST /admin/users/:id/deactivate`, `.../reactivate`
- `GET /conversations` (mine, with unread counts), `GET /channels` (browse public),
  `POST /channels`, `PATCH /channels/:id` (topic, name), `POST /channels/:id/join|leave|archive`,
  `POST /channels/:id/members` (invite), `POST /dms {user_ids}` (get or create)
- `GET /conversations/:id/messages?before=<id>|after=<id>&limit=50`
- `POST /conversations/:id/messages {body, client_id}` — `client_id` makes a retried send
  idempotent; `PATCH|DELETE /messages/:id` (own only; admins may delete any)
- `POST /conversations/:id/read {last_read_id}`
- Members only: every conversation route checks membership (public channels: readable after join).

### Live updates

- One WebSocket per open tab at `wss://connect-api.<domain>/ws`, authenticated by the cookie.
- Server → client events: `message.created|updated|deleted`, `conversation.created|updated`,
  `member.joined|left`, `presence`, `typing`, `read` (your other tabs).
- After a message is committed to PostgreSQL, the API publishes it on Redis; every API instance
  delivers it to its connected members. Redis carries events only; PostgreSQL is the truth.
- On (re)connect, the client asks `after=<last id it has>` for each open conversation and refreshes
  the conversation list, so drops and redeploys never lose a message.
- Presence: "online" while any tab is connected and active in the last 10 minutes, else "away";
  kept in Redis with expiry. Typing events expire after 5 seconds.
- Ping every 25 seconds to keep the connection alive through proxies.

### Web app

Layout like Slack's, in Techomato's own colours and type: a left sidebar (workspace name, Channels,
Direct messages, unread in bold with counts), the conversation in the middle (header with name,
topic, member count; messages grouped by person and day; "new messages" line; composer at the
bottom), and a right panel for channel details and people. Light and dark mode follow the system.
Keyboard: Enter sends, Shift+Enter new line, ↑ edits your last message, Ctrl+K quick switcher.
Messages being sent show greyed until confirmed; failed ones offer "retry".
Works in current Chrome, Edge, Firefox and Safari; usable at 360 px wide; screen-reader labels on
every control.

### Testing

- API: integration tests against a real PostgreSQL and Redis in Docker, with a fake IMAP server
  for sign-in; covers sign-in, access checks, send/edit/delete, unread counts, reconnect catch-up,
  idempotent send, two API instances delivering via Redis.
- Web: component tests for message list grouping, markdown rendering (incl. HTML injection),
  unread line; one browser end-to-end test: two people sign in, talk, one reconnects.
- Before release: a deploy of both apps on Techomato Cloud and a redeploy during live chat.

## Calls made by Claude (correct any)

- Node.js + Fastify + `ws` + `pg` for the API; Vite + React for the web app; no ORM.
- 30-day sessions plus admin deactivation, rather than short sessions that force frequent sign-in.
- Admins come from the `ADMIN_EMAILS` setting, not an in-app role editor.
- Group DMs capped at 9 people, channel names and limits as in Slack, message limit 10,000 chars.
- One workspace ("Techomato"), no multi-workspace support.
- Editing and deleting your own messages has no time limit.
- `#general` cannot be left or archived; everyone is in it.

## Left to the builder

File layout inside each repo, component library choice (or none), exact colours and type within
"Techomato's own look", logging format, and test tooling.

## Open risks

- Sign-in depends on the mail server; if it is down, new sign-ins fail (existing sessions work).
- The Connect server must reach `mail.techomato.com:993`; not yet tested from the server.
- IPv6 only: people on IPv4-only Wi-Fi or mobile networks cannot connect. Adding Cloudflare's proxy
  later fixes this without code changes, at the cost of Cloudflare seeing traffic.
- The router's IPv6 firewall must allow inbound TCP 80 and 443 to the server.
