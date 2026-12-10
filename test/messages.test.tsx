import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import App from "../src/App";
import { installFakeApi, user, type Routes } from "./fakeApi";
import { addChannels, general, messageMenu, person } from "./helpers";
import { installFakeSocket, last } from "./fakeSocket";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const msg = (id: number, userId: number, body: string, createdAt: string, over = {}) => ({
  id, conversationId: 1, userId, body, createdAt, editedAt: null, deletedAt: null, clientId: null, ...over,
});
const base = (messages: unknown[], conv = general): Routes => ({
  "GET /me": { json: user },
  "GET /users": { json: [user, person(2, "Asha Rao")] },
  "GET /conversations": { json: [conv] },
  "GET /conversations/1/messages": { json: messages },
  "POST /conversations/1/read": { json: {} },
});

it("groups messages from one person within 5 minutes and adds day dividers", async () => {
  installFakeApi(base([
    msg(1, 2, "first", "2026-01-05T10:00:00Z"),
    msg(2, 2, "second", "2026-01-05T10:02:00Z"),
    msg(3, 2, "third", "2026-01-05T10:30:00Z"),
    msg(4, 2, "next day", "2026-01-07T10:00:00Z"),
  ]));
  render(<App />);
  const log = await screen.findByRole("log", { name: "Messages in #general" });
  await within(log).findByText("first");
  expect(within(log).getAllByText("Asha Rao")).toHaveLength(3); // first, third, next day
  expect(within(log).getAllByRole("separator")).toHaveLength(2);
  expect(screen.getByRole("textbox", { name: "Message #general" })).toBeInTheDocument();
});

it("puts the New messages line above the first unread and marks the newest as read", async () => {
  const calls = installFakeApi(base(
    [msg(1, 2, "old", "2026-01-05T10:00:00Z"), msg(2, 2, "fresh", "2026-01-05T11:00:00Z"), msg(3, 2, "fresher", "2026-01-05T11:01:00Z")],
    { ...general, unread: 2, lastReadId: 1 } as unknown as typeof general,
  ));
  render(<App />);
  const log = await screen.findByRole("log");
  const line = await within(log).findByText("New messages");
  expect(line.nextElementSibling).toHaveTextContent("fresh");
  expect(line.previousElementSibling).toHaveTextContent("old");
  await waitFor(() => expect(calls).toContainEqual({ method: "POST", path: "/conversations/1/read", body: { lastReadId: 3 } }));
  expect(screen.getByText("New messages")).toBeInTheDocument(); // stays after being marked read
});

it("a failed send shows Not sent and Retry resends the same clientId", async () => {
  let n = 0;
  const posts: any[] = [];
  const calls = installFakeApi({
    ...base([]),
    "POST /conversations/1/messages": (b) => {
      posts.push(b);
      return ++n === 1 ? { status: 500, json: { error: "boom" } } : { status: 201, json: msg(10, 1, b.body, "2026-01-05T12:00:00Z", { clientId: b.clientId }) };
    },
  });
  render(<App />);
  await userEvent.type(await screen.findByRole("textbox", { name: "Message #general" }), "hello{Enter}");
  await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
  await screen.findByRole("button", { name: /^More actions for message/ }); // server copy replaced the pending one
  expect(posts).toHaveLength(2);
  expect(posts[0].clientId).toBeTruthy();
  expect(posts[1]).toEqual(posts[0]);
  expect(screen.getAllByText("hello")).toHaveLength(1);
  expect(screen.queryByText(/Not sent/)).toBeNull();
  expect(calls.filter((c) => c.method === "POST" && c.path.endsWith("/messages"))).toHaveLength(2);
});

it("Shift+Enter makes a newline and does not send", async () => {
  const calls = installFakeApi(base([]));
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await userEvent.type(box, "a{Shift>}{Enter}{/Shift}b");
  expect(box).toHaveValue("a\nb");
  expect(calls.some((c) => c.method === "POST" && c.path.endsWith("/messages"))).toBe(false);
});

it("ArrowUp in an empty composer edits your last message; Escape cancels", async () => {
  const calls = installFakeApi({
    ...base([msg(1, 1, "mine", "2026-01-05T10:00:00Z"), msg(2, 2, "theirs", "2026-01-05T10:01:00Z")]),
    "PATCH /messages/1": (b) => ({ json: msg(1, 1, b.body, "2026-01-05T10:00:00Z", { editedAt: "2026-01-05T10:05:00Z" }) }),
  });
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await screen.findByText("theirs");
  await userEvent.type(box, "{ArrowUp}");
  // The message opens its own editor in place, as Slack's does; the box at the bottom stays free.
  const edit = await screen.findByRole("textbox", { name: "Edit message" });
  expect(edit).toHaveValue("mine");
  expect(edit).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("textbox", { name: "Edit message" })).not.toBeInTheDocument();
  expect(box).toHaveValue("");
  await userEvent.type(box, "{ArrowUp}");
  await userEvent.type(await screen.findByRole("textbox", { name: "Edit message" }), " edited{Enter}");
  expect(await screen.findByText("(edited)")).toBeInTheDocument();
  expect(calls).toContainEqual({ method: "PATCH", path: "/messages/1", body: { body: "mine edited" } });
});

it("loads older history with before= when scrolled to the top", async () => {
  const page = (from: number) => Array.from({ length: 50 }, (_, i) => msg(from + i, 2, `m${from + i}`, "2026-01-05T10:00:00Z"));
  let n = 0;
  installFakeApi({ ...base([]), "GET /conversations/1/messages": () => ({ json: ++n === 1 ? page(51) : page(1) }) });
  render(<App />);
  const log = await screen.findByRole("log");
  await within(log).findByText("m51");
  fireEvent.scroll(log);
  await within(log).findByText("m1");
  const urls = vi.mocked(fetch).mock.calls.map((c) => String(c[0]));
  expect(urls.some((u) => u.includes("/conversations/1/messages") && u.includes("before=51"))).toBe(true);
});

it("shows a message that fails to load without breaking the view", async () => {
  installFakeApi({ ...base([]), "GET /conversations/1/messages": { status: 500, json: { error: "down" } } });
  render(<App />);
  expect(await screen.findByText("down")).toBeInTheDocument();
  expect(screen.getByRole("textbox", { name: "Message #general" })).toBeInTheDocument();
});

it("the ⋮ menu is a focusable button and holds Edit and Delete with distinguishing names", async () => {
  installFakeApi(base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]));
  render(<App />);
  const more = await screen.findByRole("button", { name: /^More actions for message from Koushik Mallik at / });
  more.focus();
  expect(more).toHaveFocus();
  const menu = await messageMenu();
  expect(within(menu).getAllByRole("menuitem")[0]).toHaveFocus(); // the menu takes focus
  expect(within(menu).getByRole("menuitem", { name: /^Edit message from Koushik Mallik at / })).toBeInTheDocument();
  expect(within(menu).getByRole("menuitem", { name: /^Delete message from Koushik Mallik at / })).toBeInTheDocument();
});

it("delete replaces the message with the server copy", async () => {
  installFakeApi({
    ...base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]),
    "DELETE /messages/1": { json: msg(1, 1, "", "2026-01-05T10:00:00Z", { deletedAt: "2026-01-05T10:09:00Z" }) },
  });
  render(<App />);
  await userEvent.click(within(await messageMenu()).getByRole("menuitem", { name: /^Delete message/ }));
  await userEvent.click(within(await screen.findByRole("dialog", { name: "Delete message" })).getByRole("button", { name: "Delete" }));
  expect(await screen.findByText("This message was deleted")).toBeInTheDocument();
});

it("delete asks first; saying no keeps the message", async () => {
  const calls = installFakeApi(base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]));
  render(<App />);
  await userEvent.click(within(await messageMenu()).getByRole("menuitem", { name: /^Delete message/ }));
  const dialog = await screen.findByRole("dialog", { name: "Delete message" }); // the app's own dialog, with a red Delete
  expect(within(dialog).getByText("Are you sure you want to delete this message? This can't be undone.")).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  expect(screen.getByText("mine")).toBeInTheDocument();
});

it("a failed delete shows its own error, not the load banner with Retry", async () => {
  installFakeApi({
    ...base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]),
    "DELETE /messages/1": { status: 403, json: { error: "Cannot delete" } },
  });
  render(<App />);
  await userEvent.click(within(await messageMenu()).getByRole("menuitem", { name: /^Delete message/ }));
  await userEvent.click(within(await screen.findByRole("dialog", { name: "Delete message" })).getByRole("button", { name: "Delete" }));
  const alert = await screen.findByRole("alert");
  expect(alert).toHaveTextContent("Cannot delete");
  expect(within(alert).queryByRole("button", { name: "Retry" })).toBeNull();
  expect(screen.getByText("mine")).toBeInTheDocument();
});

it("an edit in progress does not leak into a conversation opened from the channel browser", async () => {
  const random = { ...general, id: 2, name: "random", memberIds: [1] };
  const calls = installFakeApi({
    ...base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]),
    "GET /channels": { json: [{ ...random, memberCount: 1 }] },
    "POST /channels/2/join": { json: random },
    "GET /conversations/2/messages": { json: [] },
    "POST /conversations/2/messages": (b) => ({ status: 201, json: msg(20, 1, b.body, "2026-01-05T12:00:00Z", { conversationId: 2, clientId: b.clientId }) }),
  });
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await screen.findByText("mine");
  await userEvent.type(box, "{ArrowUp}");
  expect(await screen.findByRole("textbox", { name: "Edit message" })).toHaveValue("mine");
  await addChannels("Browse channels");
  await userEvent.click(await screen.findByRole("button", { name: "Join random" }));
  const next = await screen.findByRole("textbox", { name: "Message #random" });
  expect(next).toHaveValue("");
  await userEvent.type(next, "hi{Enter}");
  await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.path === "/conversations/2/messages")).toBe(true));
  expect(calls.some((c) => c.method === "PATCH")).toBe(false);
});

it("typing in the composer sends one throttled typing event", async () => {
  installFakeSocket();
  installFakeApi(base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]));
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  last().open();
  await userEvent.type(box, "hi");
  expect(last().sent.filter((e) => e.type === "typing")).toEqual([{ type: "typing", conversationId: 1 }]);
});

it("does not send typing while editing a message", async () => {
  installFakeSocket();
  installFakeApi(base([msg(1, 1, "mine", "2026-01-05T10:00:00Z")]));
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  last().open();
  await screen.findByText("mine");
  box.focus();
  await userEvent.keyboard("{ArrowUp}");
  const edit = await screen.findByRole("textbox", { name: "Edit message" });
  expect(edit).toHaveValue("mine");
  await userEvent.type(edit, "x");
  expect(last().sent.filter((e) => e.type === "typing")).toEqual([]);
  await userEvent.keyboard("{Escape}"); // control: once not editing, typing does send
  await userEvent.type(box, "y");
  expect(last().sent.filter((e) => e.type === "typing")).toEqual([{ type: "typing", conversationId: 1 }]);
});

it("sends my messages one at a time, so the server numbers them in the order I typed", async () => {
  const bodies: string[] = [];
  let release!: () => void;
  const firstHeld = new Promise<void>((r) => (release = r));
  let n = 0;
  installFakeApi({
    ...base([]),
    "POST /conversations/1/messages": async (b) => {
      bodies.push(b.body);
      const id = 10 + ++n;
      if (id === 11) await firstHeld; // the first send is slow
      return { status: 201, json: msg(id, 1, b.body, "2026-01-05T12:00:00Z", { clientId: b.clientId }) };
    },
  });
  render(<App />);
  const box = await screen.findByRole("textbox", { name: "Message #general" });
  await userEvent.type(box, "one{Enter}");
  await userEvent.type(box, "two{Enter}");
  await new Promise((r) => setTimeout(r, 50));
  expect(bodies).toEqual(["one"]); // "two" waits for "one"
  release();
  await waitFor(() => expect(bodies).toEqual(["one", "two"]));
});
