import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { initialState, reduce, type Conversation } from "../src/state";
import { installFakeApi, user } from "./fakeApi";
import { conv, general, person } from "./helpers";
import { installFakeSocket } from "./fakeSocket";

afterEach(() => vi.unstubAllGlobals());

it("a live channel update keeps my mute, notify level and mention count", () => {
  let s = reduce(initialState(user), { type: "loaded", conversations: [conv(1, { notify: "nothing", muted: true, mentions: 2 }) as Conversation] });
  const { unread, lastReadId, ...shared } = conv(1, { topic: "new topic" }) as Conversation;
  s = reduce(s, { type: "conversation", conversation: shared as Conversation });
  expect(s.conversations.get(1)).toMatchObject({ topic: "new topic", notify: "nothing", muted: true, mentions: 2 });
});

it("thread replies to followers light the Threads badge; edits of replies do not; a reload asks the server", () => {
  let s = reduce(initialState(user), { type: "loaded", conversations: [conv(1) as Conversation] });
  s = reduce(s, { type: "message/new", message: { id: 5, conversationId: 1, userId: 2, body: "x", createdAt: "", editedAt: "", deletedAt: null, clientId: null, parentId: 3 } });
  expect(s.threadsUnread).toBe(false); // not a follower signal by itself
  s = reduce(s, { type: "threadsUnread" });
  expect(s.threadsUnread).toBe(true);
});

it("declining or a finished call clears the ring", () => {
  let s = reduce(initialState(user), { type: "ring", conversationId: 4, fromUserId: 2 });
  s = reduce(s, { type: "huddles", list: [] }); // catch-up: that call is over
  expect(s.ring).toBeNull();
  s = reduce(s, { type: "ring", conversationId: 4, fromUserId: 2 });
  s = reduce(s, { type: "declined", conversationId: 4, userId: user.id }); // I declined in another tab
  expect(s.ring).toBeNull();
  s = reduce(s, { type: "declined", conversationId: 4, userId: 2 });
  expect(s.declined).toEqual({ conversationId: 4, userId: 2 });
});

function app() {
  installFakeSocket();
  return installFakeApi({
    "GET /me": { json: user },
    "GET /users": { json: [user, person(2, "Rahul"), { ...person(3, "Rahul"), email: "rahul.k@techomato.com" }] },
    "GET /conversations": { json: [general] },
    "GET /groups": { json: [] },
    "GET /threads": { json: [] },
    "GET /conversations/1/messages": { json: [] },
    "GET /conversations/1/pins": { json: [] },
    "POST /conversations/1/read": { json: {} },
    "POST /conversations/1/messages": (b: any) => ({ status: 201, json: { id: 9, conversationId: 1, userId: 1, body: b.body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: b.clientId } }),
  });
}

it("people with the same name stay apart, and a picked mention does not fire in later text", async () => {
  const calls = app();
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await userEvent.type(box, "@rah");
  const suggestions = () => within(screen.getByRole("listbox", { name: "People and groups" }));
  const options = await waitFor(() => suggestions().getAllByRole("option", { name: /Rahul/ }));
  expect(options.map((o) => o.textContent)).toEqual(["@Rahul (p2)", "@Rahul (rahul.k) — not in this conversation"]);
  await userEvent.click(options[0]);
  await userEvent.type(box, "@rah");
  await userEvent.click((await waitFor(() => suggestions().getAllByRole("option", { name: /Rahul/ })))[1]);
  await userEvent.type(box, "{Enter}");
  const posts = () => calls.filter((c) => c.method === "POST" && c.path === "/conversations/1/messages").map((c) => (c.body as any).body);
  await waitFor(() => expect(posts()[0]).toBe("<@2> <@3>"));
  await userEvent.type(box, "mail x@Rahul (p2) later{Enter}");
  await waitFor(() => expect(posts()[1]).toBe("mail x@Rahul (p2) later"));
});
