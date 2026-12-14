import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { renderMarkdown } from "../src/markdown";
import MessageItem from "../src/components/MessageItem";
import { namesFor, shouldNotify, shouldNotifyReply } from "../src/notify";
import { initialState, reduce, type Conversation, type Message, type State } from "../src/state";
import { user } from "./fakeApi";
import { conv, person } from "./helpers";

const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id, conversationId: 1, userId: 2, body: "hi", createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null, ...over,
});
function world(c: Partial<Conversation> = {}): State {
  let s = reduce(initialState(user), { type: "loaded", users: [user, person(2, "Asha Rao")], conversations: [conv(1, { memberIds: [1, 2], ...c }) as Conversation] });
  s = reduce(s, { type: "messages", conversationId: 1, messages: [msg(10, { userId: 1, replyUserIds: [] }), msg(11)] });
  return reduce(s, { type: "select", id: null });
}

it("a thread reply stays out of the channel list and unread count, but reaches an open thread", () => {
  let s = world();
  s = reduce(s, { type: "thread", parent: s.messages.get(1)![0], replies: [] });
  s = reduce(s, { type: "message/new", message: msg(12, { parentId: 10 }) });
  expect(s.messages.get(1)!.map((m) => m.id)).toEqual([10, 11]);
  expect(s.conversations.get(1)!.unread).toBe(0);
  expect(s.threads.get(10)!.replies.map((m) => m.id)).toEqual([12]);
  s = reduce(s, { type: "message/new", message: msg(13, { parentId: 10, alsoInChannel: true }) });
  expect(s.messages.get(1)!.map((m) => m.id)).toEqual([10, 11, 13]);
  expect(s.conversations.get(1)!.unread).toBe(1);
});

it("message/patch and reactions update every shown copy", () => {
  let s = world();
  s = reduce(s, { type: "thread", parent: s.messages.get(1)![0], replies: [] });
  s = reduce(s, { type: "message/patch", message: msg(10, { userId: 1, replyCount: 3 }) });
  expect(s.messages.get(1)![0].replyCount).toBe(3);
  expect(s.threads.get(10)!.parent.replyCount).toBe(3);
  s = reduce(s, { type: "reaction", messageId: 11, emoji: "👍", userId: 2, added: true });
  s = reduce(s, { type: "reaction", messageId: 11, emoji: "👍", userId: 1, added: true });
  s = reduce(s, { type: "reaction", messageId: 11, emoji: "👍", userId: 1, added: true });
  expect(s.messages.get(1)![1].reactions).toEqual([{ emoji: "👍", count: 2, userIds: [2, 1] }]);
  s = reduce(s, { type: "reaction", messageId: 11, emoji: "👍", userId: 2, added: false });
  s = reduce(s, { type: "reaction", messageId: 11, emoji: "👍", userId: 1, added: false });
  expect(s.messages.get(1)![1].reactions).toEqual([]);
});

it("mention chips show names, unknown ids show @unknown, my mentions are highlighted", () => {
  const s = reduce(world(), { type: "groups", groups: [{ id: 7, handle: "design", name: "Design", createdBy: 1, memberIds: [1] }] });
  render(<div>{renderMarkdown("hi <@2> and <@1>, <!channel>, <!group:7>, <@99> <b>x</b>", namesFor(s))}</div>);
  expect(screen.getByText("@Asha Rao")).not.toHaveClass("me");
  expect(screen.getByText("@Koushik Mallik")).toHaveClass("me");
  expect(screen.getByText("@channel")).toHaveClass("me");
  expect(screen.getByText("@design")).toHaveClass("me");
  expect(screen.getByText("@unknown")).toBeInTheDocument();
  expect(document.querySelector("b")).toBeNull(); // still no HTML
});

it("a huddle line shows the server's text, not a message with actions", () => {
  render(<MessageItem state={world()} m={msg(60, { kind: "huddle_ended", body: "Huddle ended · lasted 12 min" })} dispatch={() => {}} />);
  expect(screen.getByText("Huddle ended · lasted 12 min")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /^More actions/ })).toBeNull();
});

it("shouldNotify follows the conversation's settings", () => {
  const cases: [Partial<Conversation>, Partial<Message>, boolean][] = [
    [{ kind: "channel", notify: "mentions" }, {}, false],
    [{ kind: "channel", notify: "mentions" }, { body: "hey <@1>" }, true],
    [{ kind: "channel", notify: "all" }, {}, true],
    [{ kind: "dm", notify: "all" }, {}, true],
    [{ kind: "dm", notify: "nothing" }, { body: "<@1>" }, false],
    [{ kind: "dm", notify: "all", muted: true }, {}, false],
    [{ kind: "dm", notify: "all" }, { userId: 1 }, false], // my own
    [{ kind: "channel", notify: "all" }, { parentId: 10 }, false], // replies come through thread.reply instead
    [{ kind: "channel", notify: "mentions" }, { parentId: 10, body: "<@1>" }, true], // unless they mention me
    [{ kind: "channel", notify: "mentions" }, { body: "<!here> lunch" }, true],
    [{ kind: "channel", notify: "mentions" }, { kind: "huddle_started", body: "Asha started a huddle" }, true], // a huddle pings the channel
    [{ kind: "channel", notify: "mentions", muted: true }, { kind: "huddle_started" }, false],
    [{ kind: "dm", notify: "all" }, { kind: "huddle_started" }, false], // a DM huddle rings instead
    [{ kind: "channel", notify: "all" }, { kind: "huddle_ended" }, false], // the end is only a line in the chat
  ];
  for (const [c, m, want] of cases) expect(shouldNotify(world(c), msg(50, m)), JSON.stringify([c, m])).toBe(want);
  // a reply in a followed thread: notify unless quiet, or already notified as a mention
  expect(shouldNotifyReply(world({ notify: "mentions" }), msg(50, { parentId: 10 }))).toBe(true);
  expect(shouldNotifyReply(world({ notify: "mentions", muted: true }), msg(50, { parentId: 10 }))).toBe(false);
  expect(shouldNotifyReply(world({ notify: "mentions" }), msg(50, { parentId: 10, body: "<@1>" }))).toBe(false);
});

import userEvent from "@testing-library/user-event";
import { waitFor, within } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import App from "../src/App";
import { installFakeApi } from "./fakeApi";
import { general } from "./helpers";
import { installFakeSocket } from "./fakeSocket";

afterEach(() => vi.unstubAllGlobals());

function app(messages: Message[] = [], extra = {}) {
  installFakeSocket();
  return installFakeApi({
    "GET /me": { json: user },
    "GET /users": { json: [user, person(2, "Asha Rao")] },
    "GET /conversations": { json: [general] },
    "GET /groups": { json: [] },
    "GET /conversations/1/messages": { json: messages },
    "GET /conversations/1/pins": { json: [] },
    "POST /conversations/1/read": { json: {} },
    "POST /conversations/1/messages": (b: any) => ({ status: 201, json: msg(99, { userId: 1, body: b.body, clientId: b.clientId, parentId: b.parentId ?? null }) }),
    ...extra,
  });
}

it("@ autocomplete shows the name but sends a mention token", async () => {
  const calls = app();
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await userEvent.type(box, "hi @as");
  const option = await screen.findByRole("option", { name: /@Asha Rao/ });
  expect(option).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{Enter}");
  expect(box).toHaveValue("hi @Asha Rao ");
  await userEvent.type(box, "look{Enter}");
  await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === "/conversations/1/messages")?.body).toMatchObject({ body: "hi <@2> look" }));
});

it("Reply opens the thread and sends a reply with parentId; reactions toggle with PUT", async () => {
  const calls = app([msg(10, { replyCount: 0, reactions: [{ emoji: "👍", count: 1, userIds: [2] }] })], {
    "GET /messages/10": { json: msg(10) },
    "GET /messages/10/replies": { json: [] },
    "PUT /messages/10/reactions/%F0%9F%91%8D": { status: 204 },
  });
  render(<App />);
  const log = await screen.findByRole("log", { name: "Messages in #general" });
  await userEvent.click(await within(log).findByRole("button", { name: /👍 1/ }));
  await waitFor(() => expect(within(log).getByRole("button", { name: /👍 2/ })).toHaveAttribute("aria-pressed", "true"));
  expect(calls.some((c) => c.method === "PUT" && c.path.startsWith("/messages/10/reactions/"))).toBe(true);
  await userEvent.click(within(log).getAllByRole("button", { name: /^More actions/ })[0]);
  await userEvent.click(screen.getByRole("menuitem", { name: /Reply in thread/ }));
  const thread = await screen.findByRole("complementary", { name: "Thread" });
  await userEvent.type(within(thread).getByRole("textbox", { name: "Message reply" }), "in the thread{Enter}");
  await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.path === "/conversations/1/messages")?.body).toMatchObject({ body: "in the thread", parentId: 10, alsoInChannel: false }));
  expect(await within(thread).findByText("in the thread")).toBeInTheDocument();
  expect(within(log).queryByText("in the thread")).toBeNull();
});

it("a message's reactions, reply and save sit behind its ⋯ button", async () => {
  const onReply = vi.fn();
  render(<MessageItem state={world()} m={msg(61)} dispatch={() => {}} onReply={onReply} />);
  expect(screen.queryByRole("button", { name: /^Reply in thread/ })).toBeNull(); // no hover toolbar
  await userEvent.click(screen.getByRole("button", { name: /^More actions/ }));
  for (const name of [/^React with ✅/, /^React to/, /^Save/, /^Copy link$/]) expect(screen.getByRole("menuitem", { name })).toBeTruthy();
  await userEvent.click(screen.getByRole("menuitem", { name: /^Reply in thread/ }));
  expect(onReply).toHaveBeenCalledWith(expect.objectContaining({ id: 61 }));
  expect(screen.queryByRole("menu")).toBeNull(); // choosing closes it
});
