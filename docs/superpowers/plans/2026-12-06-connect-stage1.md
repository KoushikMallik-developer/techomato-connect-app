# Techomato Connect Stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Employees sign in with their Techomato mail password and chat live in channels and direct messages.

**Architecture:** Two repos. `techomato-connect-api` is a Fastify (Node.js 22+, TypeScript) server: REST for every
change, one WebSocket per tab that pushes events, PostgreSQL as the only source of truth, Redis for rate limits,
presence and fan-out between API instances. `techomato-connect-app` is a Vite + React single-page app deployed
as a static site. Both run on Techomato Cloud, reached directly over IPv6 (AAAA records only, not proxied).

**Tech Stack:** Node 22+ · TypeScript 5 · fastify 5 · @fastify/websocket 11 · @fastify/cookie · @fastify/cors ·
pg 8 · ioredis 5 · imapflow 1 · vitest 4 · Vite 8 · React 19 · @testing-library/react · Playwright.
Test services in Docker: postgres:16, redis:7, greenmail/standalone (IMAP test server).

**Spec:** [docs/superpowers/specs/2026-12-06-connect-stage1-design.md](../specs/2026-12-06-connect-stage1-design.md)

## Global Constraints

- Sign-in only for addresses ending in `@` + `ALLOWED_DOMAIN` (default `techomato.com`), lower-cased.
- The password is never stored, logged, or put in an error message. `/auth/login` bodies are never logged.
- Failed sign-in limits: 10 per address and 50 per IP, each per 15 minutes (Redis).
- Session token: 32 random bytes, base64url, cookie `connect_session`, `HttpOnly; Secure; SameSite=Lax`,
  `Domain=COOKIE_DOMAIN`, 30 days, renewed on use; only its SHA-256 hex is stored.
- Every non-GET request and the WebSocket upgrade require `Origin === WEB_ORIGIN`, else 403.
- Channel names match `^[a-z0-9_-]{1,80}$`; message body 1–10,000 characters after trim; group DM ≤ 9 people
  including the creator; message pages default 50, max 100.
- WebSocket ping every 25 s; presence "away" after 10 min without activity; typing expires after 5 s.
- `#general` exists from the first migration; every user is a member; it cannot be left, renamed or archived.
- Admins: addresses in `ADMIN_EMAILS` (comma-separated), checked on every request, not stored.
- Markdown subset only: bold, italic, strike, inline code, code block, quote, links (`http`/`https`/`mailto`).
  No HTML from a message is ever rendered as HTML.
- No Slack name, logo, artwork or copied text in the UI.
- API environment: `PORT` (3000), `DATABASE_URL`, `REDIS_URL`, `WEB_ORIGIN`, `COOKIE_DOMAIN`,
  `MAIL_IMAP_HOST`, `MAIL_IMAP_PORT` (993), `ALLOWED_DOMAIN`, `ADMIN_EMAILS`, `TRUST_PROXY` (default `true`).
- Web build variable: `VITE_API_URL` (e.g. `https://connect-api.techomato.com`).
- Do not commit or push unless the user says so.

## Review Focus

1. **A send retried after a drop** (same `client_id`) must not create a second message. Test in Task 6.
2. **A WebSocket that reconnects during a burst of messages** must end with every message exactly once, in
   order. Test in Task 12 (client merge by id) and Task 7 (server `after=` catch-up).
3. **A deactivated user with an open tab** must be cut off: their next request returns 401 and their sockets close.
   Test in Task 4 and Task 7.
4. **A message containing `<img src=x onerror=…>` or a `javascript:` link** must show as text or a dead link.
   Test in Task 11.
5. **Mail server down** must give "Sign-in is unavailable right now" (503), not "wrong password", and must not
   count toward the failed-attempt limit. Test in Task 3.

---

## Part A — `techomato-connect-api`

Working directory: `C:\Users\Koushik Mallik\Desktop\Projects\Techomato\techomato-connect-api`.
Test services: `docker compose -f docker-compose.test.yml up -d` before any test run.

### Task 1: Server skeleton, config, health

**Files:**
- Create: `package.json` (type module; scripts `build`=`tsc`, `start`=`node dist/server.js`, `test`=`vitest run`),
  `tsconfig.json` (strict, NodeNext, outDir `dist`), `.gitignore`, `.nvmrc` (`22`)
- Create: `src/config.ts`, `src/app.ts`, `src/server.ts`, `docker-compose.test.yml`, `test/helpers.ts`
- Test: `test/health.test.ts`

**Interfaces:**
- Produces: `type Config = { port, databaseUrl, redisUrl, webOrigin, cookieDomain, imap: { host, port, tls?: tls.ConnectionOptions }, allowedDomain, adminEmails: Set<string>, trustProxy: boolean }`;
  `loadConfig(env = process.env): Config` (throws naming each missing variable);
  `buildApp(config: Config): Promise<FastifyInstance>` (decorates `app.db: pg.Pool`, `app.redis: Redis`, `app.config`);
  `test/helpers.ts`: `testConfig(overrides?)`, `makeApp(overrides?)` (builds app, migrates, truncates all tables except migrations, re-seeds `#general`, flushes Redis db 15).
- `docker-compose.test.yml`: postgres:16 on 55432 (db `connect_test`), redis:7 on 56379,
  greenmail/standalone on 3993 with `GREENMAIL_OPTS=-Dgreenmail.setup.test.imaps -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=ana:right-pass@techomato.com,ben:right-pass@techomato.com,cara:right-pass@techomato.com -Dgreenmail.users.login=email`.

- [ ] **Step 1: Write the failing tests**

```ts
test("health answers ok", async () => {
  const app = await makeApp();
  const r = await app.inject({ method: "GET", url: "/health" });
  expect(r.statusCode).toBe(200);
  expect(r.json()).toEqual({ ok: true });
});
test("config names every missing variable", () => {
  expect(() => loadConfig({})).toThrow(/DATABASE_URL.*REDIS_URL.*WEB_ORIGIN/s);
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** config, `buildApp`, `/health` (also checks `SELECT 1` and Redis `PING`; 503 if either fails), `server.ts` listening on `0.0.0.0:PORT` with graceful close on SIGTERM.
- [ ] **Step 4: Run** `npm test` — Expected: 2 passed.
- [ ] **Step 5: Commit** (only if the user has allowed commits) `feat: server skeleton and health check`

### Task 2: Database schema and migrations

**Files:**
- Create: `src/db/migrate.ts`, `migrations/001_init.sql`
- Test: `test/migrate.test.ts`

**Interfaces:**
- Produces: `migrate(pool: pg.Pool): Promise<string[]>` (names applied this run); called by `buildApp`.
  Tables exactly as the spec's data model, plus `schema_migrations(name primary key, applied_at)` and on
  `messages`: `client_id uuid`, `UNIQUE (conversation_id, user_id, client_id)`, index `(conversation_id, id)`.
  `001_init.sql` inserts the `#general` channel (`kind='channel'`, `name='general'`, not private).

- [ ] **Step 1: Write the failing test**

```ts
test("two instances migrating at once apply each file once", async () => {
  const [a, b] = await Promise.all([migrate(poolA), migrate(poolB)]); // fresh schema
  expect([...a, ...b]).toEqual(["001_init.sql"]);
  const { rows } = await poolA.query("select name from conversations where kind='channel'");
  expect(rows).toEqual([{ name: "general" }]);
});
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** — one transaction per run holding `pg_advisory_xact_lock(4711)`, apply files in name order that are not in `schema_migrations`.
- [ ] **Step 4: Run** — Expected: PASS. Then full `npm test` passes.
- [ ] **Step 5: Commit** `feat: database schema and migrations`

### Task 3: Sign-in, sessions, request guard

**Files:**
- Create: `src/auth/imap.ts`, `src/auth/sessions.ts`, `src/auth/routes.ts`, `src/auth/guard.ts`, `src/auth/limits.ts`
- Test: `test/imap.test.ts`, `test/auth.test.ts`

**Interfaces:**
- Produces: `checkMailPassword(imap: Config["imap"], email: string, password: string): Promise<"ok" | "denied" | "unavailable">`
  (imapflow, 10 s timeout, `logger: false`; auth failure → `denied`; connect/TLS/timeout → `unavailable`).
- `createSession(db, userId, userAgent): Promise<string>` (returns token); `userForToken(db, token): Promise<User | null>`
  (null if expired or user deactivated; bumps `last_used_at` and `expires_at` at most once per hour).
- Fastify `preHandler` `requireUser` sets `req.user: User & { isAdmin: boolean }`; a global `onRequest` hook enforces the Origin rule.
- Routes: `POST /auth/login {email, password}` → 200 `{user}` + cookie; `POST /auth/logout`; `POST /auth/logout-all`; `GET /me`.
- `User = { id, email, displayName, title, statusText, deactivatedAt }` (camelCase in JSON everywhere).
- First login creates the user (display name from local part: split on `.`/`_`/`-`, capitalise words) and adds them to `#general`.

- [ ] **Step 1: Write the failing tests**

```ts
// imap.test.ts (greenmail, tls rejectUnauthorized:false via testConfig)
expect(await checkMailPassword(cfg.imap, "ana@techomato.com", "right-pass")).toBe("ok");
expect(await checkMailPassword(cfg.imap, "ana@techomato.com", "wrong")).toBe("denied");
expect(await checkMailPassword({ ...cfg.imap, port: 1 }, "ana@techomato.com", "x")).toBe("unavailable");

// auth.test.ts
test("login sets a secure cookie and creates the user in #general", ...)  // Set-Cookie has HttpOnly, Secure, SameSite=Lax, Max-Age=2592000; GET /me → displayName "Ana"; members of general includes ana
test("other domains are refused without contacting the mail server", ...) // "x@gmail.com" → 401, same body as wrong password
test("wrong password gives one generic error", ...) // 401 { error: "Wrong email or password" }
test("mail server down gives 503 and does not count as a failure", ...) // port 1 → 503 "Sign-in is unavailable right now"; 11 such tries, then correct password with good config → 200
test("11th failure for one address within 15 minutes is refused", ...) // 10× wrong → 401, 11th (even correct) → 429
test("POST without the web Origin is 403", ...)
test("logout-all ends every session of that user", ...)
test("the password never reaches the log", ...) // capture logger stream; assert "right-pass" absent
test("stored token is a sha256, not the token", ...)
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the files above. Count a failure only on `denied` or wrong domain; clear the address counter on success. Per-IP uses `req.ip` with Fastify `trustProxy: config.trustProxy`.
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `feat: sign in with mail password`

### Task 4: People, profile, admin

**Files:**
- Create: `src/users/routes.ts`
- Test: `test/users.test.ts`

**Interfaces:**
- Routes: `GET /users` (active and deactivated, sorted by display name), `PATCH /me {displayName?, title?, statusText?}`
  (name 1–80, title ≤ 100, status ≤ 100 chars, trimmed), `POST /admin/users/:id/deactivate`, `POST /admin/users/:id/reactivate` (403 for non-admins).
- Deactivate deletes the user's sessions and publishes `user.deactivated` (consumed in Task 7).
- Test helper produced here: `signIn(app, email): Promise<{ cookie: string, user: User }>` in `test/helpers.ts`.

- [ ] **Step 1: Write the failing tests** — profile edit and length limits (400); non-admin deactivate → 403; admin deactivates ben → ben's next `GET /me` is 401 and his new login is refused with 403 "Your Connect account is deactivated"; reactivate → login works.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** `signIn` helper goes through `/auth/login` against greenmail.
- [ ] **Step 4: Run** — Expected: all pass.
- [ ] **Step 5: Commit** `feat: people directory, profile and admin deactivation`

### Task 5: Channels and direct messages

**Files:**
- Create: `src/conversations/routes.ts`, `src/conversations/access.ts`
- Test: `test/conversations.test.ts`

**Interfaces:**
- `Conversation = { id, kind, name, topic, isPrivate, archivedAt, memberIds: number[], unread: number, lastReadId: number|null, lastMessageId: number|null }` (DM `name` null).
- `canRead(db, userId, conversationId): Promise<boolean>`; `requireMember` preHandler (404 when not allowed, so private channels stay hidden).
- Routes: `GET /conversations` (mine), `GET /channels` (public, not archived, with member count), `POST /channels {name, topic?, isPrivate}`
  (409 if name taken), `PATCH /channels/:id {name?, topic?}` (members; topic ≤ 250), `POST /channels/:id/join` (public only),
  `/leave`, `/archive` (creator or admin), `POST /channels/:id/members {userIds}` (members only), `POST /dms {userIds}`
  (get-or-create; the set includes the caller; 2–9 people; deactivated users refused).
- Every change publishes an event via `publish(app, conversationId, event)` — a stub in this task that records events; Task 7 makes it real.

- [ ] **Step 1: Write the failing tests** — name rule (`"Bad Name"` → 400, `"x".repeat(81)` → 400); duplicate → 409; private channel invisible in `/channels` and 404 to non-members; `#general` leave/archive/rename → 400; DM with the same people twice → same id, order of ids irrelevant; 10-person DM → 400; archived channel refuses new messages (asserted in Task 6).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** DM identity: store a sorted member-id key on the conversation (`dm_key text unique`, added in `migrations/002_dm_key.sql`).
- [ ] **Step 4: Run** — Expected: all pass.
- [ ] **Step 5: Commit** `feat: channels and direct messages`

### Task 6: Messages and unread counts

**Files:**
- Create: `src/messages/routes.ts`
- Test: `test/messages.test.ts`

**Interfaces:**
- `Message = { id, conversationId, userId, body, createdAt, editedAt, deletedAt, clientId }` (deleted → body "").
- Routes: `GET /conversations/:id/messages?before=&after=&limit=` (ascending by id; `before` returns the newest page below it;
  `after` the oldest page above it; neither = newest page), `POST /conversations/:id/messages {body, clientId}` (201 new, 200 replay),
  `PATCH /messages/:id {body}`, `DELETE /messages/:id`, `POST /conversations/:id/read {lastReadId}` (only moves forward).
- Unread = count of non-deleted messages by others with `id > last_read_id`. Sending marks your own message read.

- [ ] **Step 1: Write the failing tests**

```ts
test("same clientId twice makes one message", async () => {
  const a = await send(ana, gen, "hi", cid); const b = await send(ana, gen, "hi", cid);
  expect(a.statusCode).toBe(201); expect(b.statusCode).toBe(200); expect(b.json().id).toBe(a.json().id);
});
// plus: paging before/after over 120 messages returns exact ids; body "" or 10,001 chars → 400;
// only author edits (403), author or admin deletes; deleted message has body "" and stays in history;
// unread: ben sees 3 after ana sends 3, 0 after read; read cannot move backwards; archived channel → 403 on send;
// non-member → 404 on read and send.
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** Insert with `ON CONFLICT (conversation_id, user_id, client_id) DO NOTHING RETURNING *`, then select on conflict. Publish only after commit.
- [ ] **Step 4: Run** — Expected: all pass.
- [ ] **Step 5: Commit** `feat: messages, edits, deletes and unread counts`

### Task 7: Live updates, presence, typing

**Files:**
- Create: `src/live/bus.ts`, `src/live/socket.ts`, `src/live/presence.ts`
- Modify: `src/conversations/routes.ts` (replace the stub `publish`)
- Test: `test/live.test.ts`

**Interfaces:**
- `publish(app, conversationId: number | null, event: LiveEvent)`: `PUBLISH connect:events` JSON `{conversationId, event}`;
  `null` = everyone. Every instance subscribes and sends to its sockets whose user is a member (membership cached per socket, refreshed on `member.*` and `conversation.created` events for that user).
- `LiveEvent` = `message.created|updated|deleted {message}`, `conversation.created|updated {conversation}`,
  `member.joined|left {conversationId, userId}`, `presence {userId, status: "online"|"away"|"offline"}`,
  `typing {conversationId, userId}`, `read {conversationId, lastReadId}` (only to the reader), `user.deactivated {userId}`.
- Socket route `GET /ws`: cookie auth + Origin; client may send `{type:"typing", conversationId}` (members only, at most 1 per 2 s) and `{type:"active"}`.
- Presence: Redis key `presence:<userId>` = last-active ms with 30 s TTL refreshed by each socket's ping; "away" when last-active is older than 10 min.
- `user.deactivated` closes that user's sockets with code 4401.

- [ ] **Step 1: Write the failing tests** — two `buildApp` instances on random ports sharing Postgres/Redis; ana's socket on instance A,
  ben's on B: ben's message arrives at ana exactly once; a non-member's socket never receives it; Origin `https://evil.test` upgrade → 403;
  typing reaches the other member, not the sender; deactivating ben closes his socket with 4401; ana's presence goes online → offline after her socket closes.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `feat: live updates over WebSocket with Redis fan-out`

### Task 8: Ready for Techomato Cloud

**Files:**
- Modify: `README.md` (what it is, env table from Global Constraints, run tests, deploy steps below)
- Create: `.env.example` (no real values)
- Test: `test/build.test.ts`

- [ ] **Step 1: Write the failing test** — `npm run build` then spawn `node dist/server.js` with test env; `GET /health` → 200 within 10 s; SIGTERM → exits 0 within 5 s.
- [ ] **Step 2: Run** — Expected: FAIL until `server.ts` closes the DB pool, Redis and sockets on SIGTERM.
- [ ] **Step 3: Implement** and write the README deploy steps: Node.js app, health path `/health`, managed PostgreSQL and Redis
  connection strings, variables, domain `connect-api.<domain>` with DNS record type AAAA (not proxied).
- [ ] **Step 4: Run** `npm test` — Expected: all pass.
- [ ] **Step 5: Commit** `docs: deploy on Techomato Cloud`

---

## Part B — `techomato-connect-app`

Working directory: `C:\Users\Koushik Mallik\Desktop\Projects\Techomato\techomato-connect-app`.
Component and unit tests use vitest + jsdom + Testing Library with a fake API (`test/fakeApi.ts`); Task 13 runs against the real API.

### Task 9: App skeleton and sign-in

**Files:**
- Create: Vite React TS project (`package.json`, `index.html`, `vite.config.ts`, `src/main.tsx`, `src/App.tsx`),
  `src/api.ts`, `src/pages/SignIn.tsx`, `src/theme.css`, `test/fakeApi.ts`
- Test: `test/signin.test.tsx`

**Interfaces:**
- `api<T>(method, path, body?): Promise<T>` (base `import.meta.env.VITE_API_URL`, `credentials: "include"`, JSON;
  throws `ApiError { status, message }` with the server's `error` text).
- `App` loads `GET /me`: 401 → `SignIn`; else the workspace (Task 10).
- Own look: Techomato colours as CSS variables in `theme.css`, light and dark by `prefers-color-scheme`.

- [ ] **Step 1: Write the failing tests** — sign-in form has labelled Email and Password fields; wrong password shows the server message;
  503 shows "Sign-in is unavailable right now"; success renders the workspace; Enter submits.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: pass; `npm run build` succeeds.
- [ ] **Step 5: Commit** `feat: web app skeleton and sign-in`

### Task 10: Workspace layout, sidebar, channels and DMs

**Files:**
- Create: `src/state.ts`, `src/pages/Workspace.tsx`, `src/components/Sidebar.tsx`, `src/components/ChannelBrowser.tsx`,
  `src/components/NewChannel.tsx`, `src/components/NewDM.tsx`, `src/components/DetailsPanel.tsx`
- Test: `test/sidebar.test.tsx`, `test/channels.test.tsx`

**Interfaces:**
- `state.ts`: one `useReducer` store `{ me, users: Map, conversations: Map, messages: Map<convId, Message[]>, presence: Map, typing: Map, currentId }`
  with `reduce(state, action)` — the only place server events are merged (used by Tasks 11 and 12).
- Sidebar sections Channels and Direct messages; unread conversations bold with count; selected highlighted; DM shows the other people's names and presence dot.
- Details panel: topic edit, members, invite, leave, archive (shown only when allowed).

- [ ] **Step 1: Write the failing tests** — unread bold and count; creating `"Bad Name"` shows the rule before sending; browse lists public channels and Join moves it to the sidebar; new DM with 9 people allowed, 10th checkbox disabled; `#general` has no Leave button.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: pass.
- [ ] **Step 5: Commit** `feat: workspace layout, channels and direct messages`

### Task 11: Messages view and composer

**Files:**
- Create: `src/components/MessageList.tsx`, `src/components/Composer.tsx`, `src/markdown.tsx`
- Test: `test/markdown.test.tsx`, `test/messages.test.tsx`

**Interfaces:**
- `renderMarkdown(text: string): ReactNode` — builds React elements, never `dangerouslySetInnerHTML`; links only `http:`, `https:`, `mailto:`, opened with `rel="noopener noreferrer" target="_blank"`.
- Messages grouped when the same person posts within 5 minutes; day dividers; "New messages" line above the first unread on open; older history loads on scroll to top (`before=`).
- Composer: Enter sends, Shift+Enter newline, ↑ in an empty composer edits your last message, Esc cancels edit; sending shows the message greyed with its `clientId`, replaced by the server copy; failure shows "Not sent — Retry" which resends the same `clientId`.

- [ ] **Step 1: Write the failing tests**

```ts
test("html in a message is shown as text", () => {
  render(<>{renderMarkdown('<img src=x onerror="alert(1)"> **b**')}</>);
  expect(document.querySelector("img")).toBeNull();
  expect(screen.getByText(/<img src=x/)).toBeTruthy();
  expect(screen.getByText("b").tagName).toBe("STRONG");
});
test("javascript: links are not links", () => { /* [x](javascript:alert(1)) → no <a> */ });
// plus: grouping, new-messages line position, retry reuses clientId, ↑ edits last own message
```

- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: pass.
- [ ] **Step 5: Commit** `feat: message list, markdown and composer`

### Task 12: Live connection, presence, typing, quick switcher

**Files:**
- Create: `src/live.ts`, `src/components/QuickSwitcher.tsx`
- Test: `test/live.test.ts`, `test/switcher.test.tsx`

**Interfaces:**
- `connectLive(dispatch, getState): () => void` — opens `wss://…/ws`; on open (first or re-), for each loaded conversation fetch `after=<highest id held>`
  until empty and refetch `/conversations`; reconnect with backoff 1, 2, 4 … max 30 s plus jitter; close code 4401 → back to sign-in.
- Reducer merge rule: messages keyed by id, a server copy replaces the pending entry with the same `clientId`; duplicates ignored; list kept sorted by id.
- Sends `typing` at most every 2 s while typing; `active` on focus/keypress. Shows "Ana is typing…" for 5 s. Ctrl+K / Cmd+K opens a switcher over channels and people.

- [ ] **Step 1: Write the failing tests** — reducer: the same `message.created` twice → one entry; an event and a catch-up page overlapping → each id once, sorted;
  pending replaced by server copy; fake socket drop → reconnect and `after=` request with the highest id; 4401 → sign-in page; switcher filters by typed text and Enter opens.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** — Expected: pass; `npm run build` succeeds.
- [ ] **Step 5: Commit** `feat: live updates, presence, typing and quick switcher`

### Task 13: End-to-end check and deploy notes

**Files:**
- Create: `e2e/chat.spec.ts`, `playwright.config.ts`, `e2e/start.sh` (starts test services, API, and `vite preview`)
- Modify: `README.md` (run, test, build variable, deploy as Static site at `connect.<domain>`)

- [ ] **Step 1: Write the test** — two browser contexts sign in as ana and ben (greenmail); ana posts in `#general`, ben sees it within 2 s;
  ben goes offline (`context.setOffline(true)`), ana sends 3 messages, ben goes online and sees all 3 once, in order; ana opens a DM with ben and ben's sidebar shows 1 unread.
- [ ] **Step 2: Run** `npx playwright test` — Expected: PASS (it exercises Tasks 1–12 together; a failure here goes to systematic debugging, not a test change).
- [ ] **Step 3: Check** keyboard-only use of sign-in, sending and the switcher, and a 360 px wide window, by hand with screenshots.
- [ ] **Step 4: Write** the README deploy steps.
- [ ] **Step 5: Commit** `test: end-to-end chat and reconnect`

### Task 14: First deploy on Techomato Cloud (with the user)

Not code. **Done by the user** in Techomato Cloud (hosting, domains, DNS). Claude supplies the values and checks the result.

- [ ] Create managed PostgreSQL and Redis; deploy the API as a Node.js app with health path `/health` and the variables; domain `connect-api.<domain>`.
- [ ] Deploy the web app as a Static site with build variable `VITE_API_URL`; domain `connect.<domain>`.
- [ ] DNS: AAAA records only (Automatic DNS, type AAAA, not proxied) for both domains; router IPv6 firewall allows TCP 80 and 443 to the server; both get Let's Encrypt certificates (**Network → Internet & HTTPS → Test from the internet** passes over IPv6).
- [ ] From the server: `MAIL_IMAP_HOST:993` reachable (the API health page does not cover this; sign in once to prove it).
- [ ] Two people sign in from a phone on mobile data (IPv6) and a laptop outside the office; redeploy the API during the chat; no message lost.
