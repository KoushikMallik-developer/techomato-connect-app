# techomato-connect-app

The web app for Techomato Connect, the internal chat. Staff sign in with their company mail address and password. Channels, DMs, threads, reactions, @mentions with notifications, search, pins, saved items, people groups, files, and huddles with video and screen sharing. It talks to `techomato-connect-api`. React, TypeScript, Vite, LiveKit.

## Run it locally

1. Start the API (see its README) on port 3000, with `WEB_ORIGIN=http://localhost:5173`.
2. Here: `npm ci`, then `VITE_API_URL=http://localhost:3000 npm run dev`, and open http://localhost:5173.

## Build variable

`VITE_API_URL` is the API's address, for example `https://connect-api.techomato.com`. It is baked in at build time, so change it and rebuild to point the app elsewhere.

## Tests

- Unit tests: `npm test`
- End-to-end test (a real browser against the real API): the repo `techomato-connect-api` must sit next to this one, with Docker running. Once: `npx playwright install chromium`. Then `npx playwright test`. It starts the test database, Redis, a test mail server, Garage object storage and a LiveKit dev server (Chromium uses a fake camera and microphone), builds and starts the API on port 3100 and the app on port 4173, runs the tests, and stops them again. Screenshots at 360 px width land in `e2e/screenshots/`.

## Deploy on Techomato Cloud

1. Create a new app of type **Static site** from this repository.
2. Build command `npm run build`, publish folder `dist`.
3. Build variable: `VITE_API_URL=https://connect-api.<your domain>`.
4. Domain: `connect.<your domain>`. Add a DNS record of type **AAAA**, **not proxied**.
5. The API must be deployed first, with `WEB_ORIGIN=https://connect.<your domain>` and `COOKIE_DOMAIN` empty (see the API's README). The Attach and Huddle buttons appear only when the API has storage and LiveKit set up.
