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
  | { type: "messages"; conversationId: number; messages: Message[] }; // merge by id

export const initialState = (me: Me): State => ({
  me,
  users: new Map(),
  conversations: new Map(),
  messages: new Map(),
  presence: new Map(),
  typing: new Map(),
  currentId: null,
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
    case "messages": {
      const merged = byId([...(s.messages.get(a.conversationId) ?? []), ...a.messages]);
      return { ...s, messages: new Map(s.messages).set(a.conversationId, [...merged.values()].sort((x, y) => x.id - y.id)) };
    }
  }
}

export function conversationLabel(c: Conversation, s: Pick<State, "me" | "users">): string {
  if (c.kind === "channel") return c.name ?? "";
  const others = c.memberIds.filter((id) => id !== s.me.id).map((id) => s.users.get(id)?.displayName ?? "Unknown");
  return others.length ? others.join(", ") : s.me.displayName;
}
