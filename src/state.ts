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
  presence: Map<number, Presence>;
  typing: Map<number, Map<number, number>>; // convId -> userId -> expiry (ms)
  currentId: number | null;
};

export type Action =
  | { type: "loaded"; users: User[]; conversations: Conversation[] }
  | { type: "conversation"; conversation: Conversation } // create or update
  | { type: "conversation/removed"; id: number }
  | { type: "select"; id: number | null }
  | { type: "presence"; userId: number; presence: Presence }
  | { type: "messages"; conversationId: number; messages: Message[] } // merge by id
  | { type: "messageSending"; conversationId: number; message: Message } // append pending, or flip a failed one back
  | { type: "messageSent" | "messageEdited"; conversationId: number; message: Message }
  | { type: "messageFailed"; conversationId: number; clientId: string }
  | { type: "messageDeleted"; conversationId: number; id: number; deletedAt: string };

export const initialState = (me: Me): State => ({
  me,
  users: new Map(),
  conversations: new Map(),
  messages: new Map(),
  presence: new Map(),
  typing: new Map(),
  currentId: null,
});

// TODO(task 12): its mergeMessages replaces this stub at merge.
export function mergeMessages(list: Message[], incoming: Message[]): Message[] {
  const out = [...list];
  for (const m of incoming) {
    let i = out.findIndex((x) => !x.pending && x.id === m.id);
    if (i < 0) i = out.findIndex((x) => x.pending && x.clientId === m.clientId);
    if (i < 0) out.push(m);
    else out[i] = m;
  }
  return [...out.filter((m) => !m.pending).sort((x, y) => x.id - y.id), ...out.filter((m) => m.pending)];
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
      return { ...s, users: byId(a.users), conversations, currentId: keep ? s.currentId : (general ?? a.conversations[0])?.id ?? null };
    }
    case "conversation":
      return { ...s, conversations: new Map(s.conversations).set(a.conversation.id, a.conversation) };
    case "conversation/removed": {
      const conversations = new Map(s.conversations);
      conversations.delete(a.id);
      return { ...s, conversations, currentId: s.currentId === a.id ? null : s.currentId };
    }
    case "select":
      return { ...s, currentId: a.id };
    case "presence":
      return { ...s, presence: new Map(s.presence).set(a.userId, a.presence) };
    case "messages":
      return setList(s, a.conversationId, (l) => mergeMessages(l, a.messages));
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
  }
}

export function conversationLabel(c: Conversation, s: Pick<State, "me" | "users">): string {
  if (c.kind === "channel") return c.name ?? "";
  const others = c.memberIds.filter((id) => id !== s.me.id).map((id) => s.users.get(id)?.displayName ?? "Unknown");
  return others.length ? others.join(", ") : s.me.displayName;
}
