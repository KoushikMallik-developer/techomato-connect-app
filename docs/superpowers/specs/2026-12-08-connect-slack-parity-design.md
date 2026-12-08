# Techomato Connect — Slack parity (batches A–D)

## Why

The UI looks like Slack, but everyday Slack features are missing. The goal is that people coming from Slack find the things they reach for every day: profiles and statuses, drafts, editing in place, emoji, unreads, stars, reminders, scheduled sends and link previews.

## Goals

**A. Profiles & people**
- **Edit profile** (You menu → Profile): display name, job title, status (emoji + text + "clear after": don't clear, 30 min, 1 h, 4 h, today, this week), and profile photo (batch D).
- **Profile card:** click any name or picture in messages, member lists, DMs, the call screen or the sidebar. Shows a big picture, name, title, status, local presence and a **Message** button (opens or creates the DM).
- **Status everywhere:** the emoji shows after the name in messages, the sidebar DM list and the people list.
- **People page** (`#/people`, rail item "People"): everyone, searchable by name, email or title, sorted A–Z, with presence. Clicking a person opens the card.
- **Live:** profile edits reach everyone at once (new `user.updated` event).

**B. Composer & messages**
- **Drafts:** unsent text is kept per conversation and thread, in this browser, and comes back when you return. The sidebar shows a pencil on conversations with a draft. A **Drafts & sent** page (`#/drafts`) lists drafts and scheduled messages (D).
- **Edit in place:** editing (⋮ → Edit, or ↑ in an empty box) opens the message's own editor inside the message, with Cancel and Save, as Slack does. The bottom box stays free.
- **Lists:** `- item` and `1. item` render as bulleted and numbered lists. The formatting bar gets two list buttons.
- **Emoji:** a full emoji set with search, categories, skin tone not included, and the recent row. Typing `:smi` in the composer suggests emoji (`:smile:` → 😄). The data is loaded only when first needed, so the app stays fast.
- **Pictures:** click a picture to open it full size (dark overlay, ✕, Esc, download link).
- **Copy link:** ⋮ → Copy link copies `…/#/c/<id>/m/<msgId>`. Opening it scrolls to the message and highlights it, loading older pages if needed (up to 1,000 messages back).

**C. Navigation & focus**
- **All unreads** (`#/unreads`, top of the sidebar): unread messages grouped by conversation, newest conversations first, each with "Mark as read".
- **Starred:** ⋮ on a channel or DM (header menu) → Star. Starred conversations get their own sidebar section at the top. Saved on the server, so it follows you.
- **Keyboard shortcuts:**
  - Alt+↑ / Alt+↓: previous / next conversation
  - Alt+Shift+↑ / ↓: previous / next unread
  - Ctrl+Shift+A: All unreads
  - Ctrl+/: shortcuts list
  - Esc in the message list: mark the conversation read
- **Pause notifications:** You menu → Pause notifications for 30 min, 1 h, 2 h, until tomorrow 9:00, or a custom time. While paused there are no sounds and no desktop notifications, and a small "z" shows on your picture. Saved on the server, so others see "Notifications paused" on your profile card.

**D. Server features**
- **Profile photo:** pick a PNG, JPEG or WebP. The app crops it to a 256×256 square in the browser before uploading. The server only checks the type and size (at most 1 MB) and saves it to object storage, so no image library is needed on the server. Everyone signed in can see it. Pictures fall back to initials.
- **Away:** You menu → "Set yourself as away" / "active". The server reports you as away until you switch back, even when you're active.
- **Mark unread:** ⋮ → Mark unread on a message moves your read marker back to just before it, so the conversation is unread again from there.
- **Scheduled messages:** the Send button gets a ▾ menu: "Schedule for later" (tomorrow 9:00, Monday 9:00, custom). Scheduled messages show in Drafts & sent, where you can edit, send now or delete them. A server job sends them on time; it runs on one server copy at a time.
- **Reminders:** ⋮ → Remind me about this (in 20 min, 1 h, 3 h, tomorrow 9:00). At the time you get a notification, a tone and an entry in Activity ("Reminder: …").
- **Link previews:** the first http(s) link in a message gets a card (site name, title, description, image), fetched by the server and cached. Security: only public addresses (no private, loopback or link-local IPv4/IPv6, checked after every redirect), 5 s timeout, at most 1 MB read, HTML only. The image goes through our server, so people's browsers don't reach other sites. ✕ on your own message removes the preview.

## Non-goals

Canvases, workflows, apps and integrations, Slack Connect, custom emoji upload, message translation, AI features, and keeping drafts across devices. Drafts stay in the browser, as with Slack's offline drafts. Also no mobile push notifications.

## Anti-goals

- No external calls from people's browsers: previews and their images go through our server.
- No data loss: a draft must never be overwritten by an empty box after a reload.
- No noisy notifications: the existing per-conversation notification setting still decides what makes a sound, and pause overrides everything.

## Approaches considered

1. **One pass, all four batches** (chosen). One server migration (`005_parity.sql`) for all new columns and tables, then app work, batch by batch. The server parts are small and share patterns we already have: per-person events with `to`, swept jobs under a Redis lock, and storage for files.
2. Server-free first (A–C now, D later). Faster to show, but starring, pausing and the profile status's "clear after" would be built twice, once local and once on the server.
3. Third-party services for previews and emoji. Rejected: previews must not leak who reads what, and an emoji data package (`emojibase-data`, MIT) covers the emoji need inside the app.

## Data (migration 005)

- `users`: `status_emoji text`, `status_expires_at timestamptz`, `avatar_key text`, `away_manual boolean default false`, `paused_until timestamptz`
- `members`: `starred boolean default false`
- `scheduled_messages`: `id`, `user_id`, `conversation_id`, `parent_id`, `body`, `send_at`, `created_at`, plus an index on `send_at`
- `reminders`: `id`, `user_id`, `message_id`, `remind_at`, `done_at`, plus an index on `remind_at` where `done_at` is null
- `link_previews`: `url` (PK), `title`, `description`, `site`, `image_key`, `fetched_at`, `failed`
- `messages`: `preview_url text`, `preview_hidden boolean default false`

## Builder's calls

These are left to the builder, within the decisions above:
- exact component split, CSS, icons
- test cases beyond one per feature
- the sweep interval (30 s is fine)
