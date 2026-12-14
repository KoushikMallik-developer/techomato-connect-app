# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack
Existing: React 19 + Vite, plain CSS tokens in `src/theme.css`, hash routing. The landing page is `src/pages/Landing.tsx`, shown to signed-out visitors at the plain address.

## Users
Techomato staff: people with a Techomato company email who talk to each other all day in channels, direct messages and quick voice/video calls (huddles). A second audience is outside visitors (clients, prospects, new hires before their first sign-in) who open the address and want to know what Connect is.

## Product Purpose
Techomato Connect is Techomato's own team chat: channels, DMs, threads, file sharing, search, reminders and huddles with screen sharing. It exists so the company's conversations live on infrastructure Techomato runs itself (self-hosted API, Postgres, Redis, object storage, LiveKit) rather than in a third-party chat product. Success: staff sign in with their company email and use it as their daily workspace.

## Positioning
Slack-familiar behaviour, run by Techomato: sign in with your Techomato mailbox (no separate account), and the data stays on Techomato's own servers.

## Operating Context
Sign-in checks the person's Techomato email and password against the company mail server. Four themes ship in the web app: Light (default, Techomato orange accents), Aubergine, Techomato (dark with Techomato orange) and Dark. The Windows and Android apps have the same four.

## Capabilities and Constraints
Real, shipped features: channels (public and private), direct messages, threads, mentions, reactions, pins, file sharing, search with tabs, saved items (Later), reminders, drafts and scheduled sending, huddles with video and screen sharing, bookmarks, sidebar sections, status and notification preferences, forwarding. Not built and not to be claimed: Canvases, Lists, Workflows, Clips, sign-in by Google or emailed code, any Slack integrations or apps directory.

## Brand Commitments
Name: "Techomato Connect". Logo mark: a flat tomato-red (#c8381f) speech bubble with three typing dots cut out, built from simple shapes in the same style as the Techomato Cloud logo, with no tile behind it, in `public/favicon.svg`. The Android launcher icon is the same bubble in white on a tomato-red tile. No letters in the mark. The brand colour is tomato red; the app's Techomato theme uses #c8452d. Must be an original page, not a copy of Slack's marketing pages, text or artwork.

## Evidence on Hand
Real screenshots can be captured from the running app. No customer logos, testimonials, user counts, benchmarks or prices exist, and none may be invented. No team photos supplied yet.

## Product Principles
1. Show the real product, not a drawing of it.
2. Say only what is true and shipped.
3. Staff get in fast; outsiders get one clear explanation of what Connect is.
4. Company-owned data is the reason Connect exists; lead with it.

## Accessibility & Inclusion
Keyboard and screen-reader access, 4.5:1 text contrast, reduced-motion respected; already enforced across the app.
