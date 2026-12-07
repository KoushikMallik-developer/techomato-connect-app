import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import IncomingCall, { RING_MS } from "../src/components/IncomingCall";
import { initialState, reduce } from "../src/state";
import { user } from "./fakeApi";
import { person } from "./helpers";

afterEach(() => vi.useRealTimers());

it("huddle presence and rings: a ring ends when I join or the huddle empties", () => {
  let s = reduce(initialState(user), { type: "huddles", list: [{ conversationId: 4, userIds: [2] }] });
  expect(s.huddles.get(4)).toEqual([2]);
  s = reduce(s, { type: "ring", conversationId: 4, fromUserId: 2 });
  s = reduce(s, { type: "huddle", conversationId: 4, userIds: [2, 3] });
  expect(s.ring).not.toBeNull(); // someone else joined: still ringing for me
  s = reduce(s, { type: "huddle", conversationId: 4, userIds: [1, 2, 3] });
  expect(s.ring).toBeNull(); // I answered (maybe in another tab)
  s = reduce(s, { type: "ring", conversationId: 4, fromUserId: 2 });
  s = reduce(s, { type: "huddle", conversationId: 4, userIds: [] });
  expect(s.ring).toBeNull();
  expect(s.huddles.has(4)).toBe(false);
});

it("the incoming call names the caller and gives up after 30 s", () => {
  vi.useFakeTimers();
  let s = reduce(initialState(user), { type: "users", users: [user, person(2, "Asha Rao")] });
  s = reduce(s, { type: "ring", conversationId: 4, fromUserId: 2 });
  const onTimeout = vi.fn();
  render(<IncomingCall state={s} onJoin={() => {}} onDecline={() => {}} onTimeout={onTimeout} />);
  expect(screen.getByRole("dialog", { name: "Asha Rao is calling" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Join" })).toBeInTheDocument();
  act(() => vi.advanceTimersByTime(RING_MS - 1));
  expect(onTimeout).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(onTimeout).toHaveBeenCalledOnce();
});
