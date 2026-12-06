# Techomato Connect — Stages 2, 3 and 4 design

Date: 2026-12-07 · Status: draft, awaiting approval · Builds on: `2026-12-06-connect-stage1-design.md`

## Intent

Stage 1 gave Techomato a working chat. These three stages make it a place people can run their day
in instead of Slack: talk in threads, react, get pulled in when someone needs them, find old
messages, share files, and jump on a huddle or video call with screen sharing. The user asked for
all three stages built together. Everything still runs on Techomato Cloud, inside Techomato.

## Goals

**Stage 2: conversations**
1. Threads: reply to any message in a side panel. People see the reply count, who replied, and
   when the last reply came. "Also send to #channel" is an option. A **Threads** view lists the
   threads you follow that have new replies.
2. Emoji reactions on any message, shown as counts with who reacted. You toggle your own.
3. @mentions: `@person`, `@here` (online members), `@channel` (all members), `@group`. The
   composer autocompletes. A **Mentions** view lists mentions of you. Unread mentions show as a
   separate badge.
4. Notifications in the browser while Connect is open in a tab and not focused. They fire for DMs,
   mentions, and replies in threads you follow. Each conversation can be set to **All**,
   **Mentions** (the default for channels) or **Nothing**, or muted. A muted conversation is not
   shown in bold.
5. Search messages in the conversations you're in plus all public channels. Filters:
   `in:#channel`, `from:@person`, `before:` and `after:` dates, `has:file`. Results are ranked by
   match quality, then by date.
6. Pinned messages per conversation, shown in the Details panel. Saved messages per person
   (a **Saved** view).
7. User groups: a handle such as `@design`, a name, and members. Any employee may create one or
   edit its members. Admins may delete groups.

**Stage 3: files**
8. Attach up to 10 files to a message, 100 MB each, by drag-and-drop, paste or picker. A message
   may carry files with no text.
9. Images (PNG, JPEG, GIF, WebP) show inline. Video and audio play inline. Everything else shows
   as a card with name, size and Download.
10. Files are stored in Techomato Cloud object storage. Only members of the conversation can
    fetch them. Deleting a message deletes its files.
11. File names are searchable (`has:file`, and name matches). The Details panel has a **Files**
    tab per conversation.

**Stage 4: huddles and calls**
12. Start or join a huddle in any channel or DM. Audio starts by default. Camera and screen
    sharing are optional. The sidebar and the header show who is in a huddle.
13. A huddle in a DM rings the other people. They get an incoming-call prompt with Join and
    Decline, plus a browser notification. A "video call" is a huddle started with the camera on.
14. Screen sharing from desktop browsers. Several people can share at once. A shared screen gets
    the big tile.
15. Mute and unmute, camera on and off, leave, who is speaking, and a device picker. Each huddle
    holds up to 50 people, with up to 16 video tiles shown at once.

## Non-goals

Recording huddles, huddle chat threads, noise suppression beyond the browser's own, push
notifications when no tab is open (stage 5 with the apps), file previews for Office or PDF
documents, image thumbnails generated on the server, link previews, custom emoji, scheduled
messages, reminders, message formatting beyond Stage 1's subset, guest accounts.

## Anti-goals

- Anyone outside a conversation fetching its files, joining its huddle, or seeing it in search.
- A file served in a way that runs script in Connect's origin (for example SVG or HTML shown inline).
- A notification revealing a private conversation's text to someone not in it.
- Everything from Stage 1 still holds: no stored passwords, no lost messages, no Slack branding.

## Constraints (new)

- Object storage is Techomato Cloud's S3-compatible store: a private bucket, with an access key
  given to the API through variables. App containers still have no disk.
- LiveKit is Techomato Cloud's one-click catalog app, with key name `techomato` and a generated
  secret. It needs its own address `livekit.<domain>` (AAAA record), plus ports 7881 TCP and 7882
  UDP opened over IPv6 under Network → Custom ports and in the router's IPv6 firewall.
- The IPv6-only limit from Stage 1 applies to calls too. A network that blocks UDP falls back to
  TCP 7881.

## Approaches

**Files:** (a) send all file traffic through the API, with the bucket private and never exposed;
(b) let browsers upload and download straight to the bucket with signed links. **Chosen: (a).**
The bucket needs no public address, CORS rules or firewall opening, the API checks membership on
every download, and the load is small (1,000 people). The cost is that file bytes pass through the
API; streaming keeps memory flat.

**Who is in a huddle:** (a) LiveKit webhooks tell the API; (b) each client tells the API it joined,
and refreshes that every 15 s in Redis with a 30 s expiry. **Chosen: (b).** The catalog's LiveKit
has no webhook setting, and (b) needs no LiveKit configuration. The cost is that a crashed tab
lingers for up to 30 s.

**Search:** PostgreSQL full-text search (a generated `tsvector` column with a GIN index,
`simple` configuration so Bengali, Hindi and English all work) versus a separate search engine.
**Chosen: PostgreSQL.** It is plenty at this size and adds no new service.

**Call UI:** `livekit-client` plus `@livekit/components-react` for tracks and devices, styled in
Techomato's look. Hand-writing the WebRTC plumbing gains nothing.

## The design

### Data model (new migrations)

```
messages: + reply_count int, last_reply_at, also_in_channel bool,
            + search tsvector GENERATED (simple, body) STORED, GIN index
            (parent_id already exists; replies have parent_id set)
thread_followers(message_id, user_id, last_read_reply_id)        -- author, repliers, mentioned
reactions(message_id, user_id, emoji, created_at, PK all three)  -- emoji: one Unicode emoji, ≤ 16 chars
mentions(message_id, user_id, conversation_id, read bool)       -- resolved at send/edit time
member_prefs on members: notify 'all'|'mentions'|'nothing', muted bool
pins(conversation_id, message_id, pinned_by, created_at)
saved(user_id, message_id, created_at)
user_groups(id, handle unique, name, created_by, created_at); user_group_members(group_id, user_id)
files(id, conversation_id, uploader_id, message_id null, name, size, mime, storage_key, created_at)
```

- Mentions are stored in the body as tokens: `<@123>`, `<!here>`, `<!channel>` and `<!group:7>`.
  The client renders them as names and the server resolves them to `mentions` rows. Mentioning
  someone who is not in a private conversation does not notify them; the composer warns.
- A thread reply counts toward the thread's unread state, not the channel's, unless it is "also
  sent to the channel".
- Unattached files (uploaded but never sent) are deleted after 24 h by a periodic job. A Redis lock
  makes sure only one instance runs it.

### API (new)

- Threads: `GET /messages/:id/replies?after=`. Sending a reply is
  `POST /conversations/:id/messages {body, clientId, parentId, alsoInChannel}`.
  `POST /messages/:id/thread/read {lastReadReplyId}`, `GET /threads` (followed threads with unread
  replies), `POST|DELETE /messages/:id/follow`.
- Reactions: `PUT|DELETE /messages/:id/reactions/:emoji`. Messages include `reactions: [{emoji,
  count, userIds}]`.
- Mentions: `GET /mentions?before=`. Conversations gain `mentions` (an unread mention count).
- Prefs: `PATCH /conversations/:id/prefs {notify, muted}`.
- Search: `GET /search?q=&before=` gives messages with their conversation, newest page of 20,
  covering member conversations plus public channels.
- Pins: `GET /conversations/:id/pins`, `PUT|DELETE /conversations/:id/pins/:messageId`.
  Saved: `GET /saved`, `PUT|DELETE /saved/:messageId`.
- Groups: `GET /groups`, `POST /groups`, `PATCH /groups/:id`, `PUT|DELETE /groups/:id/members/:userId`,
  `DELETE /groups/:id` (admin).
- Files:
  - `POST /conversations/:id/files` (multipart, streamed to the bucket, 100 MB cap) returns
    `{file}`. Sending a message accepts `fileIds` (the uploader's own unattached files in the same
    conversation).
  - `GET /files/:id` streams the file. It supports byte ranges for video, and sends
    `X-Content-Type-Options: nosniff` and `Content-Security-Policy: sandbox`. It sends
    `Content-Disposition: inline` only for PNG, JPEG, GIF, WebP and common audio and video types,
    and `attachment` for everything else, including SVG and HTML.
  - `GET /conversations/:id/files` lists a conversation's files.
- Huddles:
  - `POST /conversations/:id/huddle/join` returns a LiveKit token (room `conv-<id>`, identity = user
    id, 6 h). Members only; not in archived channels.
  - `POST /conversations/:id/huddle/heartbeat` and `.../leave`.
  - `POST /conversations/:id/huddle/decline` (DMs).
- All new routes keep the Stage 1 rules: membership checks give 404, the Origin check applies to
  writes, JSON is camelCase.

### Live events (new)

`reaction.added|removed {messageId, emoji, userId}`, `thread.updated {message}` (reply count etc.),
`mention {message}` (to the mentioned person only), `pin.added|removed`, `group.updated`,
`huddle.updated {conversationId, userIds}`, `huddle.ring {conversationId, fromUserId}` and
`huddle.declined` (to the DM's people). Replies reach clients through `message.created`, which
carries `parentId`. Catch-up after a reconnect also re-fetches open threads and huddle state.

### Web app

- Messages get a hover bar: React, Reply in thread, Pin, Save, Edit, Delete. Under each message:
  reaction chips and a thread summary ("3 replies · last reply 2 min ago").
- The right panel shows Details, Thread or Huddle. On phones each takes the full screen, with Back.
- Sidebar entries: **Threads**, **Mentions**, **Saved**, **Search** (Ctrl+F or `/`). Muted
  conversations are greyed. Mention badges are shown separately from unread counts.
- Composer: mention autocomplete, emoji picker (a built-in list of common emoji plus recently used),
  file attach with upload progress and Cancel.
- Huddle bar in the sidebar while in a huddle: who's in, mute, camera, share screen, leave. The
  huddle view is a tile grid, with the screen share large.
- Incoming call: a dialog with Join and Decline and a ringing sound, plus a browser notification if
  the tab is hidden. It stops after 30 s.
- Notifications ask for permission once, from a visible "Turn on notifications" prompt, never on
  page load.

### Deploy additions (done by the user on Techomato Cloud)

- Object storage: turn it on, create the bucket `connect-files` with a quota, and create an access
  key. Set API variables `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` and
  `S3_REGION`.
- LiveKit: install it from the catalog with the domain `livekit.<domain>` (AAAA) and open
  7881/TCP and 7882/UDP over IPv6. Set API variables `LIVEKIT_URL` (wss://livekit.<domain>),
  `LIVEKIT_API_KEY=techomato` and `LIVEKIT_API_SECRET`.
- Each feature turns off cleanly when its variables are missing: no file button, or no huddle
  button.

### Testing

- API integration tests against real PostgreSQL and Redis, plus MinIO and a LiveKit dev server in
  `docker-compose.test.yml`:
  - threads, reactions, mention resolution (including private-conversation non-members), prefs,
    search scope (nothing from private conversations you're not in), pins, saved, groups
  - upload limits, download access, unsafe types served as attachment, byte ranges, delete
    cascade, orphan cleanup
  - huddle token only for members, heartbeat expiry, ring and decline
- Web component tests for each new UI piece.
- End to end with two browsers:
  - a thread reply and a reaction arrive live
  - a mention notifies
  - upload, then the other person downloads
  - both join a huddle with fake camera and mic, see each other's tiles, and one shares the screen

### Order of building

Stage 2 → Stage 3 → Stage 4, on a new branch `stage-2-4` from `stage-1` in both repos. One fresh
review of the whole branch at the end of each stage. Fixes go in before the next stage starts.

## Calls made by Claude (correct any)

- File limits: 100 MB each, 10 per message. No server-made thumbnails; images load lazily at full
  size.
- Default notification level for channels is **Mentions**, for DMs **All**.
- Search covers public channels you haven't joined, as Slack does.
- Anyone can create and edit user groups; admins can delete them.
- Huddles cap at 50 people, with 16 video tiles shown.
- A huddle is the only call type. A DM huddle rings, a channel huddle doesn't.
- The emoji picker is a built-in list, not a full emoji library.
- Built by me in this session, without a chain of subagents.

## Left to the builder

File layout, component structure, the exact emoji list, colours within the Techomato look, the
S3 client (the AWS SDK v3 S3 client), multipart handling (`@fastify/multipart`), and the LiveKit
token library (`livekit-server-sdk`).

## Open risks

- Calls are IPv6 only. People on IPv4-only networks can't join, the same as for chat.
- Corporate networks that block UDP and TCP 7881 can't make calls. A TURN server on 443 would fix
  this later.
- Browser notifications only work while a Connect tab is open; real push arrives with the stage 5
  apps.
- Phone browsers can't share their screen. Joining and watching work.
