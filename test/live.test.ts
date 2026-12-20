import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { connectLive, sendTyping } from "../src/live";
import { initialState, mergeMessages, reduce, type Message, type State } from "../src/state";
import { installFakeApi, user } from "./fakeApi";
import { conv } from "./helpers";
import { FakeSocket, installFakeSocket, last } from "./fakeSocket";

const msg = (id: number, over: Partial<Message> = {}): Message => ({
  id, conversationId: 5, userId: 2, body: `m${id}`, createdAt: "2026-01-01T00:00:00Z", editedAt: null, deletedAt: null, clientId: null, ...over,
});
const ids = (l: Message[]) => l.map((m) => m.id);

const stops: (() => void)[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  installFakeSocket();
});
afterEach(() => {
  stops.splice(0).forEach((f) => f());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("the same message.created twice leaves one entry", () => {
  let s = reduce(initialState(user), { type: "messages", conversationId: 5, messages: [msg(1)] });
  const ev = { type: "message/new", message: msg(2) } as const;
  s = reduce(reduce(s, ev), ev);
  expect(ids(s.messages.get(5)!)).toEqual([1, 2]);
});

it("an event overlapping a catch-up page keeps each id once, sorted", () => {
  expect(ids(mergeMessages([msg(3), msg(5)], [msg(4), msg(5), msg(2)]))).toEqual([2, 3, 4, 5]);
});

it("a server copy replaces the pending entry with the same clientId, and pending stay last", () => {
  const p = (c: string) => msg(0, { clientId: c, pending: "sending" });
  const out = mergeMessages([msg(1), p("a"), p("b")], [msg(7, { clientId: "a" }), msg(4)]);
  expect(out.map((m) => [m.id, m.clientId])).toEqual([[1, null], [4, null], [7, "a"], [0, "b"]]);
});

const withConvs = (currentId: number): State => ({ ...initialState(user), conversations: new Map([[5, conv(5)], [6, conv(6)]] as any), currentId });

it("a live message bumps unread and lastMessageId of another conversation; read zeroes unread", () => {
  let s = reduce(withConvs(6), { type: "message/new", message: msg(9) });
  expect(s.conversations.get(5)).toMatchObject({ unread: 1, lastMessageId: 9 });
  s = reduce(s, { type: "read", conversationId: 5, lastReadId: 9 });
  expect(s.conversations.get(5)!.unread).toBe(0);
});

it("a live message does not bump unread in the open conversation or when it is mine", () => {
  let s = reduce(withConvs(5), { type: "message/new", message: msg(9) });
  expect(s.conversations.get(5)).toMatchObject({ unread: 0, lastMessageId: 9 });
  s = reduce(withConvs(6), { type: "message/new", message: msg(9, { userId: user.id }) });
  expect(s.conversations.get(5)).toMatchObject({ unread: 0, lastMessageId: 9 });
});

it("a live message for a conversation with no list yet is kept and merged when the list arrives", () => {
  let s = reduce(withConvs(6), { type: "message/new", message: msg(12) });
  s = reduce(s, { type: "message/new", message: msg(12) });
  expect(s.messages.has(5)).toBe(false);
  s = reduce(s, { type: "messages", conversationId: 5, messages: [msg(10), msg(11)] });
  expect(ids(s.messages.get(5)!)).toEqual([10, 11, 12]);
  s = reduce(s, { type: "messages", conversationId: 5, messages: [msg(10)] });
  expect(ids(s.messages.get(5)!)).toEqual([10, 11, 12]);
  expect(s.buffered.get(5)).toBeUndefined();
});

function setup(messages: Message[]) {
  const state: State = { ...initialState(user), messages: new Map([[5, messages]]) };
  const dispatch = vi.fn();
  const onSignedOut = vi.fn();
  const stop = connectLive(dispatch, () => state, onSignedOut);
  stops.push(stop);
  return { dispatch, onSignedOut, stop };
}
const flush = () => vi.advanceTimersByTimeAsync(0);

it("opens wss /ws, pages catch-up from the highest confirmed id and refetches conversations", async () => {
  vi.stubEnv("VITE_API_URL", "https://api.example.com");
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    urls.push(u);
    const body = u.includes("after=10&") ? Array.from({ length: 100 }, (_, i) => msg(11 + i)) : u.includes("after=110&") ? [msg(111)] : u.endsWith("/conversations") ? [conv(5)] : [];
    return new Response(JSON.stringify(body));
  }));
  const { dispatch } = setup([msg(9), msg(10), msg(0, { clientId: "x", pending: "sending" })]);
  expect(last().url).toBe("wss://api.example.com/ws");
  last().open();
  await flush();
  expect(urls).toEqual([
    "https://api.example.com/conversations/5/messages?after=10&limit=100",
    "https://api.example.com/conversations/5/messages?after=110&limit=100",
    "https://api.example.com/conversations/5/messages?limit=100", // the latest page again: edits and deletions made while away
    "https://api.example.com/conversations",
    "https://api.example.com/groups",
    "https://api.example.com/sections",
    "https://api.example.com/huddles",
    "https://api.example.com/reminders",
  ]);
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "loaded", conversations: [conv(5)] }));
  vi.unstubAllEnvs();
});

it("a failed catch-up request closes the socket so the backoff reconnect catches up again", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  let fail = true;
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(u); return fail ? new Response("{}", { status: 500 }) : new Response("[]"); }));
  const { onSignedOut } = setup([msg(10)]);
  last().open();
  await flush();
  expect(last().readyState).toBe(3);
  fail = false;
  await vi.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(2);
  last().open();
  await flush();
  expect(urls.filter((u) => u.includes("after=10"))).toHaveLength(2);
  expect(onSignedOut).not.toHaveBeenCalled();
});

it("a 401 during catch-up signs out and does not reconnect", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
  const { onSignedOut } = setup([msg(10)]);
  last().open();
  await flush();
  await vi.advanceTimersByTimeAsync(60000);
  expect(onSignedOut).toHaveBeenCalledTimes(1);
  expect(FakeSocket.all).toHaveLength(1);
});

it("a reconnect during a burst, with events arriving while catch-up is in flight, ends with each message once in order", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const urls: string[] = [];
  const server = Array.from({ length: 102 }, (_, i) => msg(11 + i)); // ids 11..112
  vi.stubGlobal("fetch", vi.fn(async (u: string) => {
    await gate;
    urls.push(u);
    if (!u.includes("/messages")) return new Response("[]");
    const after = /after=(\d+)/.exec(u);
    return new Response(JSON.stringify(after ? server.filter((m) => m.id > Number(after[1])).slice(0, 100) : server.slice(-100))); // no after: the newest page
  }));
  let state: State = { ...initialState(user), messages: new Map([[5, Array.from({ length: 10 }, (_, i) => msg(1 + i))]]) };
  stops.push(connectLive((a) => (state = reduce(state, a)), () => state, vi.fn()));
  last().open();
  await flush();
  last().emit({ type: "message.created", message: msg(111) });
  last().drop();
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  await flush();
  last().emit({ type: "message.created", message: msg(112) });
  last().emit({ type: "message.created", message: msg(112) });
  release();
  await flush();
  await vi.advanceTimersByTimeAsync(10);
  expect(ids(state.messages.get(5)!)).toEqual(Array.from({ length: 112 }, (_, i) => i + 1));
  expect(urls.filter((u) => u.includes("/messages")).every((u) => u.includes("after=10&") || u.includes("after=110&") || u.endsWith("/messages?limit=100"))).toBe(true);
});

it("catch-up asks for after=<highest id>", async () => {
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(u); return new Response("[]"); }));
  setup([msg(9), msg(10)]);
  last().open();
  await flush();
  expect(urls[0]).toContain("/conversations/5/messages?after=10&limit=100");
});

it("reconnects after a drop with backoff, resets it on open, and catches up again", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(u); return new Response("[]"); }));
  setup([msg(10)]);
  last().open();
  await flush();
  last().drop();
  await vi.advanceTimersByTimeAsync(999);
  expect(FakeSocket.all).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(FakeSocket.all).toHaveLength(2);
  last().drop(); // never opened: backoff doubles
  await vi.advanceTimersByTimeAsync(1999);
  expect(FakeSocket.all).toHaveLength(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(FakeSocket.all).toHaveLength(3);
  last().open();
  await flush();
  expect(urls.filter((u) => u.includes("after=10"))).toHaveLength(2);
  last().drop(); // opened, so the delay is back to 1 s
  await vi.advanceTimersByTimeAsync(1000);
  expect(FakeSocket.all).toHaveLength(4);
});

it("backoff is capped at 30 s plus up to 20 % jitter", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  setup([]);
  for (let i = 0; i < 8; i++) {
    last().drop();
    await vi.advanceTimersByTimeAsync(36000);
  }
  const n = FakeSocket.all.length;
  last().drop();
  await vi.advanceTimersByTimeAsync(29999);
  expect(FakeSocket.all).toHaveLength(n);
  await vi.advanceTimersByTimeAsync(6000);
  expect(FakeSocket.all).toHaveLength(n + 1);
});

it("close code 4401 signs out and does not reconnect", async () => {
  const { onSignedOut } = setup([]);
  last().drop(4401);
  await vi.advanceTimersByTimeAsync(60000);
  expect(onSignedOut).toHaveBeenCalledTimes(1);
  expect(FakeSocket.all).toHaveLength(1);
});

it("stopping cancels the pending reconnect and closes the socket", async () => {
  const { stop } = setup([]);
  const s = last();
  s.drop();
  stop();
  await vi.advanceTimersByTimeAsync(60000);
  expect(FakeSocket.all).toHaveLength(1);
  const { stop: stop2 } = setup([]);
  stop2();
  expect(last().readyState).toBe(3);
});

it("turns wire events into actions", () => {
  const { dispatch } = setup([]);
  last().open();
  last().emit({ type: "message.created", message: msg(3) });
  last().emit({ type: "presence", userId: 2, status: "away" });
  last().emit({ type: "member.left", conversationId: 5, userId: 2 });
  last().emit({ type: "read", conversationId: 5, lastReadId: 3 });
  expect(dispatch.mock.calls.map((c) => c[0].type)).toEqual(["message/new", "presence", "member", "read"]);
});

it("sends typing at most every 2 s and active at most every 30 s", () => {
  vi.setSystemTime(100_000);
  setup([]);
  last().open();
  sendTyping(5);
  sendTyping(5);
  vi.setSystemTime(102_001);
  sendTyping(5);
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  vi.setSystemTime(133_000);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  expect(last().sent).toEqual([
    { type: "typing", conversationId: 5 },
    { type: "typing", conversationId: 5 },
    { type: "active" },
    { type: "active" },
  ]);
});

it("live events for a conversation without a loaded list never seed catch-up for it", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  const urls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (u: string) => { urls.push(u); return new Response("[]"); }));
  setup([msg(10)]);
  last().open();
  await flush();
  last().emit({ type: "message.created", message: msg(50, { conversationId: 6 }) });
  last().drop();
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  await flush();
  expect(urls.filter((u) => u.includes("/conversations/6/"))).toEqual([]);
});

it("an older catch-up finishing while a newer one runs does not mark synced, so a failed newer run retries from the old position", async () => {
  vi.spyOn(Math, "random").mockReturnValue(0);
  const reqs: { url: string; reply: (r: Response) => void }[] = [];
  vi.stubGlobal("fetch", vi.fn((u: string) => new Promise<Response>((reply) => reqs.push({ url: u, reply }))));
  setup([msg(10)]);
  last().open(); // run 1: req 0
  await flush();
  last().drop();
  await vi.advanceTimersByTimeAsync(1000);
  last().open(); // run 2: req 1
  await flush();
  reqs[0].reply(new Response("[]")); // run 1 moves on to GET /conversations: req 2
  await flush();
  reqs[2].reply(new Response("[]")); // run 1 ends while run 2 is still going
  await flush();
  last().emit({ type: "message.created", message: msg(111) });
  reqs[1].reply(new Response("{}", { status: 500 })); // run 2 fails
  await flush();
  await vi.advanceTimersByTimeAsync(1000);
  last().open();
  await flush();
  expect(reqs[reqs.length - 1].url).toContain("after=10&");
});

it("a live message.created before the POST response leaves one confirmed entry and no pending one", () => {
  const pending = msg(0, { userId: 1, clientId: "c1", pending: "sending" });
  let s = reduce(initialState(user), { type: "messages", conversationId: 5, messages: [msg(1)] });
  s = reduce(s, { type: "messageSending", conversationId: 5, message: pending });
  s = reduce(s, { type: "message/new", message: msg(2, { userId: 1, clientId: "c1" }) });
  s = reduce(s, { type: "messageSent", conversationId: 5, message: msg(2, { userId: 1, clientId: "c1" }) });
  const list = s.messages.get(5)!;
  expect(ids(list)).toEqual([1, 2]);
  expect(list.some((m) => m.pending)).toBe(false);
});

it("catch-up skips a thread or conversation I can no longer see instead of reconnecting forever", async () => {
  const parent = msg(3);
  const state: State = { ...initialState(user), messages: new Map([[5, [msg(3)]], [6, [msg(4, { conversationId: 6 })]]]), threads: new Map([[3, { parent, replies: [] }]]) };
  installFakeApi({
    "GET /conversations/5/messages": { json: [] },
    "GET /conversations/6/messages": { status: 404, json: { error: "Not found" } },
    "GET /messages/3": { status: 404, json: { error: "Not found" } },
    "GET /messages/3/replies": { status: 404, json: { error: "Not found" } },
    "GET /conversations": { json: [conv(5)] },
  });
  const dispatch = vi.fn();
  stops.push(connectLive(dispatch, () => state, () => {}));
  last().open();
  await flush();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "loaded" }));
  expect(FakeSocket.all).toHaveLength(1); // no close-and-reconnect
});

it("a change to a message that is not loaded does not add it", () => {
  const msg = (id: number, body: string) => ({ id, conversationId: 1, userId: 2, body, createdAt: "2026-01-05T10:00:00Z", editedAt: null, deletedAt: null, clientId: null });
  let s = reduce(initialState(user), { type: "messages", conversationId: 1, messages: [msg(50, "new")] });
  s = reduce(s, { type: "message/patch", message: msg(1, "old, now kept") });
  s = reduce(s, { type: "message/patch", message: msg(50, "new, edited") });
  expect(s.messages.get(1)!.map((m) => m.body)).toEqual(["new, edited"]);
});

it("a message.updated event patches, it never adds", () => {
  const { dispatch } = setup([msg(10)]);
  last().open();
  last().onmessage?.({ data: JSON.stringify({ type: "message.updated", message: msg(1) }) } as never);
  expect(dispatch).toHaveBeenCalledWith({ type: "message/patch", message: expect.objectContaining({ id: 1 }) });
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "message/new" }));
});

it("tells the server I am here when the mouse moves", () => {
  setup([]);
  last().open();
  window.dispatchEvent(new MouseEvent("mousemove"));
  expect(last().sent).toContainEqual({ type: "active" });
});
