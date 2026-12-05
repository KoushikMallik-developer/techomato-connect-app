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

it("typing and unread bookkeeping", () => {
  let s: State = { ...initialState(user), conversations: new Map([[5, conv(5)], [6, conv(6)]] as any), currentId: 6 };
  s = reduce(s, { type: "message/new", message: msg(9) });
  expect(s.conversations.get(5)).toMatchObject({ unread: 1, lastMessageId: 9 });
  s = reduce(s, { type: "read", conversationId: 5, lastReadId: 9 });
  expect(s.conversations.get(5)!.unread).toBe(0);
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

it("opens wss /ws, catches up after the highest confirmed id in pages and refetches conversations", async () => {
  vi.stubEnv("VITE_API_URL", "https://api.example.com");
  const page1 = Array.from({ length: 100 }, (_, i) => msg(11 + i));
  const calls = installFakeApi({
    "GET /conversations/5/messages": (() => {
      let n = 0;
      return () => ({ json: n++ === 0 ? page1 : [msg(111)] });
    })() as any,
    "GET /conversations": { json: [conv(5)] },
  });
  const { dispatch } = setup([msg(9), msg(10), msg(0, { clientId: "x", pending: "sending" })]);
  expect(last().url).toBe("wss://api.example.com/ws");
  last().open();
  await flush();
  const gets = calls.filter((c) => c.path.startsWith("/conversations"));
  expect(gets.map((c) => c.path)).toEqual(["/conversations/5/messages", "/conversations/5/messages", "/conversations"]);
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "loaded", conversations: [conv(5)] }));
  vi.unstubAllEnvs();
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
