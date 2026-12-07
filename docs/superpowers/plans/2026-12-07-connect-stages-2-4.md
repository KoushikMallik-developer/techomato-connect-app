# Connect Stages 2–4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add threads, reactions, mentions, notifications, search, pins, saved items, user groups (stage 2),
file sharing (stage 3), and huddles, calls and screen sharing (stage 4) to Techomato Connect.

**Architecture:** Same two repos as stage 1, on a new branch `stage-2-4` cut from `stage-1`. The API
gains new migrations and route modules, following the existing pattern: Fastify plugin per area,
`requireUser`/`requireMember` guards, `publish()` after commit. Files stream through the API to
S3-compatible storage. Huddles get LiveKit tokens from the API, and huddle presence is client-reported
into Redis. The web app extends `state.ts` (reducer) and `live.ts` (events), and adds components.

**Tech Stack:** API: Fastify 5, pg, ioredis, `@fastify/multipart`, `@aws-sdk/client-s3`,
`livekit-server-sdk`. Web: React 19, `livekit-client`, `@livekit/components-react`. Tests: vitest,
plus MinIO and `livekit/livekit-server --dev` in `docker-compose.test.yml`, and Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-connect-stages-2-4-design.md` (and Stage 1's spec for
everything unchanged).

## Global Constraints

- Every conversation-scoped route answers 404 to non-members, never 403, and never leaks private names.
- Writes need `Origin === WEB_ORIGIN`. JSON is camelCase. Errors are `{ error: "<text>" }`.
- Events are published only after commit. Events to all members omit per-person fields.
- Mention tokens: `<@userId>`, `<!here>`, `<!channel>`, `<!group:id>`.
- Default notify level: `mentions` for channels, `all` for DMs.
- Files: 100 MB each and 10 per message. Shown inline only for PNG, JPEG, GIF and WebP images and
  for audio and video (`audio/*` and `video/*` of mp4, webm, ogg, mpeg). Everything else is sent as
  `attachment`. Every file response carries `nosniff` and `Content-Security-Policy: sandbox`.
- Huddle: room `conv-<id>`, token valid 6 h, heartbeat every 15 s, Redis expiry 30 s, at most 50
  people. A ring lasts 30 s.
- If the `S3_*` variables are missing, the file routes answer 503 and `/me` reports
  `features.files=false`. The same goes for `LIVEKIT_*` and `features.huddles`.
- Never `dangerouslySetInnerHTML`. Never log request bodies.
- Commits are local only. No attribution lines.

## Review Focus

1. Search must never return messages from private conversations or DMs the searcher isn't in.
2. Thread replies must not count in the channel's unread count or show in its main list, unless
   they are "also sent to the channel".
3. A file of a type that could run script (SVG, HTML, XML) must never be served inline.
4. A huddle token must be given only to a current member of a non-archived conversation.
5. Catch-up after a reconnect must refresh open threads and the huddle state.

---

### Task 1: Threads (API)

**Files:** `migrations/003_stage2.sql`, `src/messages/routes.ts`, `src/messages/threads.ts`,
`src/conversations/routes.ts` (unread excludes replies), `test/threads.test.ts`.

**Produces:**
- `Message` gains `parentId`, `replyCount`, `lastReplyAt`, `replyUserIds` (≤ 5), `alsoInChannel`,
  `reactions: {emoji, count, userIds}[]` and `files: File[]`. All of it is built by one shared
  `selectMessages(where, params)` in `src/messages/query.ts`.
- `POST /conversations/:id/messages` accepts `parentId` and `alsoInChannel`. A reply to a reply,
  or to a deleted or foreign message, gives 400.
- `GET /messages/:id/replies?after=`, `GET /threads`, `POST /messages/:id/thread/read`,
  `PUT|DELETE /messages/:id/follow`.
- Events: `message.created` with `parentId`, and `thread.updated {message}` for the parent.

Tests:
- A reply is not in the main list and not in `unread`; an "also in channel" reply is in both.
- Reply count and last reply time on the parent.
- Followers are the author, the repliers and the mentioned people.
- `GET /threads` lists only followed threads with unread replies.
- A non-member gets 404 on replies.

### Task 2: Reactions, pins, saved (API)

**Files:** `src/messages/extras.ts`, `test/extras.test.ts`.

**Produces:**
- `PUT|DELETE /messages/:id/reactions/:emoji`. The emoji is URL-encoded, 1–16 characters, with no
  ASCII letters or digits. The calls are idempotent.
- Events: `reaction.added|removed {conversationId, messageId, emoji, userId}`.
- Pins: `GET /conversations/:id/pins`, `PUT|DELETE /conversations/:id/pins/:messageId`, with events
  `pin.added|removed`.
- Saved: `GET /saved`, `PUT|DELETE /saved/:messageId`.

Tests: idempotent toggles, counts and userIds in the message, non-member 404, a pin of a message
from another conversation is 404, saved is per person.

### Task 3: Mentions, groups, prefs (API)

**Files:** `src/mentions.ts` (parse and resolve), `src/groups/routes.ts`, `src/conversations/prefs.ts`,
`test/mentions.test.ts`, `test/groups.test.ts`.

**Produces:**
- `resolveMentions(db, conversationId, body, authorId): Promise<number[]>`.
  - `<!here>` resolves to online members (through `presence.snapshot`).
  - Only members of the conversation are counted.
  - The author is excluded.
  - It is used on send and on edit; on edit, only new mentions are added.
- `mention {message}` is sent to each mentioned person. `GET /mentions?before=`.
- Conversations gain `mentions` (unread mentions), `notify` and `muted`.
- `PATCH /conversations/:id/prefs {notify?, muted?}`.
- `GET|POST /groups`, `PATCH /groups/:id {name?, handle?}`,
  `PUT|DELETE /groups/:id/members/:userId`, `DELETE /groups/:id` (admin only).
- Group handles must match `^[a-z0-9_-]{1,40}$` and be unique. Groups come with `memberIds`.
  Event: `group.updated` to everyone.

Tests:
- A mention of a non-member of a private channel creates no row.
- `<!channel>` reaches all members except the author.
- The mention count drops after read.
- Prefs defaults: channel `mentions`, DM `all`.
- A non-admin cannot delete a group, and a duplicate handle gives 409.

### Task 4: Search (API)

**Files:** `migrations/003_stage2.sql` (tsvector column and GIN index), `src/search/routes.ts`, `test/search.test.ts`.

**Produces:** `GET /search?q=&before=` returns `{messages: Message[]}`, newest first, 20 at a time.
- The parser turns `in:#name`, `from:@handle-or-email-localpart`, `before:YYYY-MM-DD`,
  `after:YYYY-MM-DD` and `has:file` into filters. The remaining words go to
  `websearch_to_tsquery('simple', …)`, and file names match with `ILIKE`.
- Scope: conversations where I am a member, plus public channels.

Tests:
- A private channel I'm not in and other people's DMs never appear.
- A public channel I haven't joined does appear.
- Each filter works.
- Deleted messages never match.

### Task 5: Stage 2 web

**Files:**
- `src/state.ts`: threads, reactions, mentions, groups, prefs, pins
- `src/live.ts`: new events, and a re-fetch of the open thread on catch-up
- `src/markdown.tsx`: mention tokens become chips
- `src/notify.ts`
- components: `MessageActions`, `Reactions`, `EmojiPicker`, `ThreadPanel`, `MentionInput` (in
  Composer), `SearchView`, `ListView` (Threads, Mentions, Saved), `GroupsDialog`, and additions to
  `DetailsPanel` (pins, notify prefs)
- `test/*.test.tsx`, `e2e/stage2.spec.ts`

**Produces:**
- `shouldNotify(state, message, mentioned): boolean`, in `notify.ts`. It is true for a DM with
  `notify all`, a mention, or a followed thread reply. It is never true for my own message, a muted
  conversation, or `nothing`.
- Desktop notifications go out only when `document.hidden`, and permission is asked from a button.

Tests:
- Reducer: a reply bumps the parent's count and does not enter the main list.
- Reaction toggles merge.
- Mention chips render names, and an unknown id renders "@unknown".
- `shouldNotify` table.
- Autocomplete inserts `<@id>` while showing the name.
- e2e: a thread reply and a reaction arrive live in the other browser; search finds the reply.

### Task 6: Files (API)

**Files:**
- `src/files/storage.ts`: S3 client, `put(key, stream, size, mime)`, `get(key, range?)`, `del(keys)`
- `src/files/routes.ts`, `src/files/cleanup.ts`, `migrations/004_files.sql`
- `docker-compose.test.yml` (+ minio), `test/files.test.ts`

**Produces:**
- `POST /conversations/:id/files` (multipart, a single `file` field) returns `{file}`, 201. A file
  over 100 MB gives 413 and nothing is stored.
- Message send accepts `fileIds` (up to 10). They must be the sender's own unattached files in the
  same conversation, otherwise 400. A body may be empty when files are attached.
- `GET /files/:id` streams the file to members only and handles `Range`.
- `GET /conversations/:id/files`.
- Deleting a message deletes its objects.
- `cleanup` removes unattached files older than 24 h. It runs hourly under a Redis lock
  (`SET NX EX`).
- `has:file` search joins `files`.

Tests:
- The upload and download round trip.
- Non-member 404.
- SVG, HTML and `application/octet-stream` are served as attachment; PNG inline.
- Every file response carries `nosniff` and the sandbox CSP.
- A range gives 206.
- An over-limit upload gives 413.
- The `fileIds` ownership rule.
- Delete removes the object.
- Cleanup removes old orphans only.
- Missing config gives 503.

### Task 7: Files (web)

**Files:** `src/components/Attachments.tsx` (render), `src/upload.ts` (XHR with progress and abort), Composer
(pick, drop, paste, chips, Cancel), DetailsPanel Files tab, test, `e2e/files.spec.ts`.

Tests: image, video and file-card rendering by MIME; the upload progress state; sending with files
only. e2e: Ana uploads an image and Ben sees it and downloads it.

### Task 8: Huddles (API)

**Files:** `src/huddles/routes.ts`, `src/config.ts` (+ `livekit`, `s3`), `docker-compose.test.yml` (+ livekit
dev), `test/huddles.test.ts`.

**Produces:**
- `POST /conversations/:id/huddle/join` returns `{url, token}`. The grant is room `conv-<id>`,
  identity `String(userId)` and name displayName, valid 6 h. A 51st person gets 409.
- `heartbeat`, `leave`, `decline` (DM only).
- Redis key `huddle:<convId>` is a hash of userId to expiry. A periodic sweep every 5 s publishes
  `huddle.updated {conversationId, userIds}` when the set changes.
- The first join in a DM publishes `huddle.ring {conversationId, fromUserId}`.
- `GET /huddles` lists active huddles in my conversations, for catch-up.
- `/me` gains `features`.

Tests:
- The token decodes with the right room and identity.
- Non-member and archived conversations get 404 and 403.
- Expiry after missing heartbeats removes the person and publishes the change.
- Ring only in DMs.

### Task 9: Huddles (web)

**Files:** `src/huddle.tsx` (context with `livekit-client` Room), components `HuddleBar`, `HuddleView`,
`IncomingCall`, a sidebar huddle indicator, test, and `e2e/huddle.spec.ts` (Chromium with
`--use-fake-ui-for-media-stream --use-fake-device-for-media-stream`, LiveKit dev server).

Tests: the reducer's huddle state; the incoming-call dialog and its 30 s timeout. e2e: Ana starts a
DM huddle, Ben gets the ring and joins, both see 2 participants, and Ana shares her screen so a
screen tile shows.

### Task 10: Docs and deploy notes

Update both READMEs and `.env.example` with `S3_*` and `LIVEKIT_*`, plus the Cloud steps from the spec.
