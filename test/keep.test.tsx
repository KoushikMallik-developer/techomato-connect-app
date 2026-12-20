import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { initialState, lastSeenText, reduce } from "../src/state";
import { installFakeApi, user } from "./fakeApi";
import { installFakeSocket, last } from "./fakeSocket";
import { general, person } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const msg = (id: number, body: string, over = {}) => ({
  id, conversationId: 1, userId: 2, body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null, ...over,
});

it("keeps a message, and offers Join huddle on the line of the running huddle only", async () => {
  const calls = installFakeApi({
    "GET /me": { json: { ...user, features: { files: true, huddles: true } } },
    "GET /users": { json: [user, person(2, "Asha Rao")] },
    "GET /conversations": { json: [general] },
    "GET /huddles": { json: [{ conversationId: 1, userIds: [2] }] },
    "GET /conversations/1/messages": { json: [
      msg(1, "Asha started a huddle", { kind: "huddle_started" }),
      msg(2, "Huddle ended", { kind: "huddle_ended" }),
      msg(3, "Asha started a huddle", { kind: "huddle_started" }),
      msg(4, "keep me"),
    ] },
    "POST /conversations/1/read": { json: {} },
    "PUT /messages/4/keep": { json: msg(4, "keep me", { kept: true }) },
  });
  installFakeSocket();
  render(<App />);
  const log = await screen.findByRole("log");
  await waitFor(() => expect(last()).toBeDefined());
  act(() => last().open());
  const join = await within(log).findByRole("button", { name: "Join huddle" }); // one button, on the last start
  expect(join.parentElement).toHaveAttribute("data-id", "3");

  await userEvent.click(within(log.querySelector<HTMLElement>('[data-id="4"]')!).getByRole("button", { name: /^More actions/ }));
  await userEvent.click(screen.getByRole("menuitem", { name: "Keep message" }));
  await within(log).findByText(/Kept: not deleted/);
  await waitFor(() => expect(calls).toContainEqual({ method: "PUT", path: "/messages/4/keep", body: undefined }));
});

it("after a link, loading older messages does not throw you to the latest", async () => {
  const page = Array.from({ length: 50 }, (_, i) => msg(100 + i, `m${100 + i}`));
  installFakeApi({
    "GET /me": { json: user },
    "GET /users": { json: [user, person(2, "Asha Rao")] },
    "GET /conversations": { json: [general] },
    "GET /conversations/1/messages": (_b, url) => ({ json: url.includes("before=") ? [msg(1, "much older")] : page }),
    "POST /conversations/1/read": { json: {} },
  });
  installFakeSocket();
  location.hash = "#/c/1/m/120";
  render(<App />);
  const log = await screen.findByRole("log");
  await waitFor(() => expect(log.querySelector('[data-id="120"].highlight')).not.toBeNull());
  Object.defineProperty(log, "scrollHeight", { configurable: true, value: 1000 });
  Object.defineProperty(log, "scrollTop", { configurable: true, writable: true, value: 0 });
  fireEvent.scroll(log);
  await within(log).findByText("much older");
  expect(log.scrollTop).not.toBe(1000);
  location.hash = "";
});

it("says when someone was last seen", () => {
  const now = new Date("2026-01-05T12:00:00Z");
  expect(lastSeenText(null, now)).toBe("");
  expect(lastSeenText("2026-01-05T11:59:40Z", now)).toBe("Last seen just now");
  expect(lastSeenText("2026-01-05T11:55:00Z", now)).toBe("Last seen 5 min ago");
  expect(lastSeenText("2026-01-02T08:00:00Z", now)).toMatch(/^Last seen .+ at /);
});

it("takes the last seen time from the server when someone goes offline", () => {
  const s = reduce({ ...initialState(user), users: new Map([[2, person(2, "Asha Rao")]]) }, { type: "presence", userId: 2, presence: "offline", lastSeenAt: "2026-01-05T08:00:00Z" });
  expect(s.users.get(2)!.lastSeenAt).toBe("2026-01-05T08:00:00Z");
});
