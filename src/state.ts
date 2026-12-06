import type { User } from "./api";

export type Me = User & { isAdmin?: boolean };
export type Conversation = {
  id: number;
  kind: "channel" | "dm";
  name: string | null;
  topic: string;
  isPrivate: boolean;
  archivedAt: string | null;
  createdBy: number | null;
  memberIds: number[];
  unread: number;
  lastReadId: number | null;
  lastMessageId: number | null;
};
export type Message = {
  id: number;
  conversationId: number;
  userId: number;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  clientId: string | null;
  pending?: "sending" | "failed"; // local only: id is 0 until the server copy arrives
};
export type Presence = "online" | "away" | "offline";

export type State = {
  me: Me;
  users: Map<number, User>;
  conversations: Map<number, Conversation>;
  messages: Map<number, Message[]>;
  buffered: Map<number, Message[]>; // live messages for conversations whose list is not loaded yet
  presence: Map<number, Presence>;
  typing: Map<number, Map<number, number>>; // convId -> userId -> expiry (ms)
  currentId: number | null;
};

export type Action =
  | { type: "loaded"; users?: User[]; conversations: Conversation[] } // users omitted on a refetch
  | { type: "users"; users: User[] } // refreshed people list
  | { type: "conversation"; conversation: Conversation } // create or update
  | { type: "conversation/removed"; id: number }
  | { type: "select"; id: number | null }
  | { type: "presence"; userId: number; presence: Presence }
  | { type: "messages"; conversationId: number; messages: Message[] } // merge (see mergeMessages)
  | { type: "messageSending"; conversationId: number; message: Message } // append pending, or flip a failed one back
  | { type: "messageSent" | "messageEdited"; conversationId: number; message: Message }
  | { type: "messageFailed"; conversationId: number; clientId: string }
  | { type: "messageDeleted"; conversationId: number; id: number; deletedAt: string }
  | { type: "message/new"; message: Message } // live event: also bumps unread/lastMessageId
  | { type: "member"; conversationId: number; userId: number; joined: boolean }
  | { type: "typing"; conversationId: number; userId: number; until: number }
  | { type: "read"; conversationId: number; lastReadId: number };

export const initialState = (me: Me): State => ({
  me,
  users: new Map(),
  conversations: new Map(),
  messages: new Map(),
  buffered: new Map(),
  presence: new Map(),
  typing: new Map(),
  currentId: null,
});

// Confirmed messages by id ascending, then pending ones in the order added. A server copy replaces
// the entry with the same id, else the pending entry with the same clientId, else is inserted.
export function mergeMessages(list: Message[], incoming: Message[]): Message[] {
  const confirmed = new Map(list.filter((m) => !m.pending).map((m) => [m.id, m]));
  let pending = list.filter((m) => m.pending);
  for (const m of incoming) {
    if (m.clientId) pending = pending.filter((p) => p.clientId !== m.clientId);
    confirmed.set(m.id, m);
  }
  return [...[...confirmed.values()].sort((x, y) => x.id - y.id), ...pending];
}

const setList = (s: State, id: number, f: (l: Message[]) => Message[]): State => ({
  ...s,
  messages: new Map(s.messages).set(id, f(s.messages.get(id) ?? [])),
});

const byId = <T extends { id: number }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));

export function reduce(s: State, a: Action): State {
  switch (a.type) {
    case "loaded": {
      const conversations = byId(a.conversations);
      const keep = s.currentId !== null && conversations.has(s.currentId);
      const general = a.conversations.find((c) => c.kind === "channel" && c.name === "general");
      return { ...s, users: a.users ? byId(a.users) : s.users, conversations, currentId: keep ? s.currentId : (general ?? a.conversations[0])?.id ?? null };
    }
    case "users":
      return { ...s, users: byId(a.users) };
    case "conversation": {
      // live events omit the per-person fields, so keep my own copy of them
      const old = s.conversations.get(a.conversation.id);
      const c = { ...a.conversation, unread: a.conversation.unread ?? old?.unread ?? 0, lastReadId: a.conversation.lastReadId ?? old?.lastReadId ?? null };
      return { ...s, conversations: new Map(s.conversations).set(c.id, c) };
    }
    case "conversation/removed": {
      const conversations = new Map(s.conversations);
      conversations.delete(a.id);
      return { ...s, conversations, currentId: s.currentId === a.id ? null : s.currentId };
    }
    case "select":
      return { ...s, currentId: a.id };
    case "presence":
      return { ...s, presence: new Map(s.presence).set(a.userId, a.presence) };
    case "messages": {
      const buffered = new Map(s.buffered);
      const early = buffered.get(a.conversationId) ?? [];
      buffered.delete(a.conversationId);
      return { ...s, buffered, messages: new Map(s.messages).set(a.conversationId, mergeMessages(s.messages.get(a.conversationId) ?? [], [...a.messages, ...early])) };
    }
    case "messageSending":
      return setList(s, a.conversationId, (l) =>
        l.some((m) => m.pending && m.clientId === a.message.clientId)
          ? l.map((m) => (m.clientId === a.message.clientId ? { ...m, pending: "sending" } : m))
          : [...l, a.message],
      );
    case "messageSent":
    case "messageEdited":
      return setList(s, a.conversationId, (l) => mergeMessages(l, [a.message]));
    case "messageFailed":
      return setList(s, a.conversationId, (l) => l.map((m) => (m.pending && m.clientId === a.clientId ? { ...m, pending: "failed" } : m)));
    case "messageDeleted":
      return setList(s, a.conversationId, (l) => l.map((m) => (m.id === a.id && !m.pending ? { ...m, body: "", deletedAt: a.deletedAt } : m)));
    case "message/new": {
      const m = a.message;
      const next = { ...s };
      const list = s.messages.get(m.conversationId);
      if (list) next.messages = new Map(s.messages).set(m.conversationId, mergeMessages(list, [m]));
      else next.buffered = new Map(s.buffered).set(m.conversationId, mergeMessages(s.buffered.get(m.conversationId) ?? [], [m]));
      const c = s.conversations.get(m.conversationId);
      if (c && m.id > (c.lastMessageId ?? 0)) {
        const quiet = m.userId === s.me.id || s.currentId === c.id;
        next.conversations = new Map(s.conversations).set(c.id, { ...c, lastMessageId: m.id, unread: quiet ? c.unread : c.unread + 1 });
      }
      return next;
    }
    case "member": {
      const c = s.conversations.get(a.conversationId);
      if (!c) return s;
      const memberIds = c.memberIds.filter((id) => id !== a.userId);
      if (a.joined) memberIds.push(a.userId);
      return { ...s, conversations: new Map(s.conversations).set(c.id, { ...c, memberIds }) };
    }
    case "typing": {
      const inConv = new Map(s.typing.get(a.conversationId)).set(a.userId, a.until);
      return { ...s, typing: new Map(s.typing).set(a.conversationId, inConv) };
    }
    case "read": {
      const c = s.conversations.get(a.conversationId);
      if (!c) return s;
      return { ...s, conversations: new Map(s.conversations).set(c.id, { ...c, lastReadId: a.lastReadId, unread: 0 }) };
    }
  }
}

export function conversationLabel(c: Conversation, s: Pick<State, "me" | "users">): string {
  if (c.kind === "channel") return c.name ?? "";
  const others = c.memberIds.filter((id) => id !== s.me.id).map((id) => s.users.get(id)?.displayName ?? "Unknown");
  return others.length ? others.join(", ") : s.me.displayName;
}
