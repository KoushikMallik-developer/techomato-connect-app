import { expect, it } from "vitest";
import { dotOf, initialState, reduce, type Conversation } from "../src/state";
import { user } from "./fakeApi";
import { conv } from "./helpers";

// Live events carry no per-person fields.
const live = (id: number, topic: string) => {
  const { unread, lastReadId, ...rest } = conv(id, { topic });
  return rest as unknown as Conversation;
};

it("a live conversation update keeps my unread and read position", () => {
  let s = reduce(initialState(user), { type: "conversation", conversation: conv(5, { unread: 3, lastReadId: 10 }) as Conversation });
  s = reduce(s, { type: "conversation", conversation: live(5, "new topic") });
  expect(s.conversations.get(5)).toMatchObject({ topic: "new topic", unread: 3, lastReadId: 10 });
});

it("a new conversation arriving live starts with unread 0 and lastReadId null", () => {
  const s = reduce(initialState(user), { type: "conversation", conversation: live(6, "t") });
  expect(s.conversations.get(6)).toMatchObject({ unread: 0, lastReadId: null });
});

it("a dot is red while the person is in any huddle, and otherwise their presence", () => {
  const s = initialState(user);
  s.presence.set(7, "online");
  s.presence.set(8, "away");
  s.huddles.set(3, [7]);
  expect(dotOf(s, 7)).toBe("huddle"); // in a huddle beats online
  expect(dotOf(s, 8)).toBe("away");
  expect(dotOf(s, 9)).toBe("offline"); // never seen
  expect(dotOf(s, 9, "online")).toBe("online"); // the caller's fallback
});
