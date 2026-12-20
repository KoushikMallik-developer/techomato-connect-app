import type { User } from "./api";
import type { FileInfo } from "./upload";

export type Me = User & { isAdmin?: boolean; features?: { files: boolean; huddles: boolean } };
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
  mentions?: number; // unread mentions of me
  notify?: "all" | "mentions" | "nothing";
  muted?: boolean;
  starred?: boolean;
  sectionId?: number | null; // my own sidebar section
};
export type Preview = { id: number; url: string; title: string | null; description: string | null; site: string | null; image: boolean };
export type Reaction = { emoji: string; count: number; userIds: number[] };
export type Group = { id: number; handle: string; name: string; createdBy: number | null; memberIds: number[] };
export type Thread = { parent: Message; replies: Message[] };
export type Message = {
  id: number;
  conversationId: number;
  userId: number;
  body: string;
  kind?: string; // absent or "message": a person wrote it; "huddle_started" / "huddle_ended": the server did
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  clientId: string | null;
  parentId?: number | null;
  replyCount?: number;
  lastReplyAt?: string | null;
  replyUserIds?: number[];
  alsoInChannel?: boolean;
  kept?: boolean; // marked to stay past the 30-day removal
  reactions?: Reaction[];
  files?: FileInfo[];
  preview?: Preview | null;
  fileIds?: number[]; // local only: uploads to attach when (re)sending
  pending?: "sending" | "failed"; // local only: id is 0 until the server copy arrives
};
export type Presence = "online" | "away" | "offline";
export type Dot = Presence | "huddle";

/** What a person's dot shows: red while they are in any huddle, otherwise their presence. */
export function dotOf(s: Pick<State, "presence" | "huddles">, id: number, fallback: Presence = "offline"): Dot {
  for (const people of s.huddles.values()) if (people.includes(id)) return "huddle";
  return s.presence.get(id) ?? fallback;
}

/** One of my own sidebar sections. */
export type Section = { id: number; name: string; position: number };

export type State = {
  me: Me;
  users: Map<number, User>;
  conversations: Map<number, Conversation>;
  messages: Map<number, Message[]>;
  buffered: Map<number, Message[]>; // live messages for conversations whose list is not loaded yet
  presence: Map<number, Presence>;
  typing: Map<number, Map<number, number>>; // convId -> userId -> expiry (ms)
  currentId: number | null;
  threads: Map<number, Thread>; // open or recently opened threads, by parent id
  groups: Map<number, Group>;
  threadsUnread: boolean; // a reply arrived in a thread I started or replied to
  pinsVersion: number; // bumped by pin events so an open pin list refetches
  huddles: Map<number, number[]>; // conversation id -> people in its huddle
  ring: { conversationId: number; fromUserId: number } | null; // an incoming call
  declined: { conversationId: number; userId: number } | null; // someone turned down my call
  laterVersion: number; // bumped by scheduled-message and reminder events so open lists refetch
  sections: Section[];
  bookmarksVersion: number; // bumped by bookmark events so the open bar refetches
};

export type Action =
  | { type: "loaded"; users?: User[]; conversations: Conversation[] } // users omitted on a refetch
  | { type: "users"; users: User[] } // refreshed people list
  | { type: "conversation"; conversation: Conversation } // create or update
  | { type: "conversation/removed"; id: number }
  | { type: "select"; id: number | null }
  | { type: "presence"; userId: number; presence: Presence; lastSeenAt?: string }
  | { type: "messages"; conversationId: number; messages: Message[] } // merge (see mergeMessages)
  | { type: "messageSending"; conversationId: number; message: Message } // append pending, or flip a failed one back
  | { type: "messageSent" | "messageEdited"; conversationId: number; message: Message }
  | { type: "messageFailed"; conversationId: number; clientId: string }
  | { type: "messageDeleted"; conversationId: number; id: number; deletedAt: string }
  | { type: "message/new"; message: Message } // live event: also bumps unread/lastMessageId
  | { type: "member"; conversationId: number; userId: number; joined: boolean }
  | { type: "typing"; conversationId: number; userId: number; until: number }
  | { type: "read"; conversationId: number; lastReadId: number; unread?: number; mentions?: number } // counts are set by "mark unread"
  | { type: "thread"; parent: Message; replies: Message[] } // merge
  | { type: "message/patch"; message: Message } // a newer copy of a message, wherever it is shown
  | { type: "reaction"; messageId: number; emoji: string; userId: number; added: boolean }
  | { type: "groups"; groups: Group[] }
  | { type: "group"; group: Group }
  | { type: "group/removed"; id: number }
  | { type: "prefs"; conversationId: number; notify: Conversation["notify"]; muted: boolean; starred?: boolean }
  | { type: "user"; user: User } // a profile changed
  | { type: "later" }
  | { type: "sections"; sections: Section[] }
  | { type: "bookmarks" }
  | { type: "mention"; conversationId: number }
  | { type: "threadsSeen" }
  | { type: "pins" }
  | { type: "huddles"; list: { conversationId: number; userIds: number[] }[] }
  | { type: "huddle"; conversationId: number; userIds: number[] }
  | { type: "ring"; conversationId: number; fromUserId: number }
  | { type: "ring/clear" }
  | { type: "threadsUnread" } // a reply arrived in a thread I follow
  | { type: "declined"; conversationId: number; userId: number };

export const initialState = (me: Me): State => ({
  me,
  users: new Map(),
  conversations: new Map(),
  messages: new Map(),
  buffered: new Map(),
  presence: new Map(),
  typing: new Map(),
  currentId: null,
  threads: new Map(),
  groups: new Map(),
  threadsUnread: false,
  pinsVersion: 0,
  huddles: new Map(),
  ring: null,
  declined: null,
  laterVersion: 0,
  sections: [],
  bookmarksVersion: 0,
});

/** The status someone shows now: nothing once its "clear after" time has passed. */
export function statusOf(u: User | undefined): { emoji: string; text: string } | null {
  if (!u || (!u.statusEmoji && !u.statusText)) return null;
  if (u.statusExpiresAt && new Date(u.statusExpiresAt).getTime() <= Date.now()) return null;
  return { emoji: u.statusEmoji ?? "", text: u.statusText ?? "" };
}
/** "Last seen 5 min ago", for someone who is offline; empty when the server never saw them. */
export function lastSeenText(iso: string | null | undefined, now = new Date()): string {
  if (!iso) return "";
  const at = new Date(iso);
  const min = Math.floor((now.getTime() - at.getTime()) / 60000);
  if (min < 1) return "Last seen just now";
  if (min < 60) return `Last seen ${min} min ago`;
  const time = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (at.toDateString() === now.toDateString()) return `Last seen today at ${time}`;
  return `Last seen ${at.toLocaleDateString(undefined, { month: "short", day: "numeric" })} at ${time}`;
}
export const pausedNow = (u: User) => !!u.pausedUntil && new Date(u.pausedUntil).getTime() > Date.now();

/** Applies f to every shown copy of message `id`: channel lists, thread parents and replies. */
function patchMessage(s: State, id: number, f: (m: Message) => Message): State {
  const fix = (l: Message[]) => (l.some((m) => m.id === id && !m.pending) ? l.map((m) => (m.id === id && !m.pending ? f(m) : m)) : l);
  const messages = new Map([...s.messages].map(([k, l]) => [k, fix(l)]));
  const threads = new Map([...s.threads].map(([k, t]) => [k, { parent: t.parent.id === id ? f(t.parent) : t.parent, replies: fix(t.replies) }]));
  const buffered = new Map([...s.buffered].map(([k, l]) => [k, fix(l)]));
  return { ...s, messages, buffered, threads };
}

export function toggleReaction(m: Message, emoji: string, userId: number, added: boolean): Message {
  const list = (m.reactions ?? []).map((r) => ({ ...r, userIds: [...r.userIds] }));
  let r = list.find((x) => x.emoji === emoji);
  if (added) {
    if (!r) list.push((r = { emoji, count: 0, userIds: [] }));
    if (!r.userIds.includes(userId)) r.userIds.push(userId);
  } else if (r) r.userIds = r.userIds.filter((id) => id !== userId);
  return { ...m, reactions: list.map((x) => ({ ...x, count: x.userIds.length })).filter((x) => x.count > 0) };
}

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
      const c = {
        ...a.conversation,
        unread: a.conversation.unread ?? old?.unread ?? 0,
        lastReadId: a.conversation.lastReadId ?? old?.lastReadId ?? null,
        mentions: a.conversation.mentions ?? old?.mentions,
        notify: a.conversation.notify ?? old?.notify,
        muted: a.conversation.muted ?? old?.muted,
        starred: a.conversation.starred ?? old?.starred,
        sectionId: "sectionId" in a.conversation ? a.conversation.sectionId : old?.sectionId,
      };
      return { ...s, conversations: new Map(s.conversations).set(c.id, c) };
    }
    case "conversation/removed": {
      const conversations = new Map(s.conversations);
      conversations.delete(a.id);
      return { ...s, conversations, currentId: s.currentId === a.id ? null : s.currentId };
    }
    case "select":
      return { ...s, currentId: a.id };
    case "presence": {
      const next = { ...s, presence: new Map(s.presence).set(a.userId, a.presence) };
      // going offline: the people list still holds the time from when it was fetched
      const u = s.users.get(a.userId);
      if (u && a.lastSeenAt) next.users = new Map(s.users).set(u.id, { ...u, lastSeenAt: a.lastSeenAt });
      return next;
    }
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
      if (m.parentId) {
        const t = s.threads.get(m.parentId);
        if (t) next.threads = new Map(s.threads).set(m.parentId, { ...t, replies: mergeMessages(t.replies, [m]) });
        if (!m.alsoInChannel) return next; // a reply only in its thread does not touch the channel list or unread
      }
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
      return { ...s, conversations: new Map(s.conversations).set(c.id, { ...c, lastReadId: a.lastReadId, unread: a.unread ?? 0, mentions: a.mentions ?? 0 }) };
    }
    case "thread": {
      const old = s.threads.get(a.parent.id);
      return { ...s, threads: new Map(s.threads).set(a.parent.id, { parent: a.parent, replies: mergeMessages(old?.replies ?? [], a.replies) }) };
    }
    case "message/patch":
      return patchMessage(s, a.message.id, (m) => ({ ...m, ...a.message }));
    case "reaction":
      return patchMessage(s, a.messageId, (m) => toggleReaction(m, a.emoji, a.userId, a.added));
    case "groups":
      return { ...s, groups: byId(a.groups) };
    case "group":
      return { ...s, groups: new Map(s.groups).set(a.group.id, a.group) };
    case "group/removed": {
      const groups = new Map(s.groups);
      groups.delete(a.id);
      return { ...s, groups };
    }
    case "prefs": {
      const c = s.conversations.get(a.conversationId);
      if (!c) return s;
      return { ...s, conversations: new Map(s.conversations).set(c.id, { ...c, notify: a.notify, muted: a.muted, starred: a.starred ?? c.starred }) };
    }
    case "user": {
      const me = a.user.id === s.me.id ? { ...s.me, ...a.user } : s.me;
      return { ...s, me, users: new Map(s.users).set(a.user.id, { ...s.users.get(a.user.id), ...a.user }) };
    }
    case "sections":
      return { ...s, sections: [...a.sections].sort((x, y) => x.position - y.position || x.id - y.id) };
    case "bookmarks":
      return { ...s, bookmarksVersion: s.bookmarksVersion + 1 };
    case "later":
      return { ...s, laterVersion: s.laterVersion + 1 };
    case "mention": {
      const c = s.conversations.get(a.conversationId);
      if (!c || s.currentId === c.id) return s;
      return { ...s, conversations: new Map(s.conversations).set(c.id, { ...c, mentions: (c.mentions ?? 0) + 1 }) };
    }
    case "threadsSeen":
      return { ...s, threadsUnread: false };
    case "pins":
      return { ...s, pinsVersion: s.pinsVersion + 1 };
    case "huddles": {
      const huddles = new Map(a.list.map((h) => [h.conversationId, h.userIds]));
      return { ...s, huddles, ring: s.ring && huddles.has(s.ring.conversationId) ? s.ring : null }; // a call that ended while away
    }
    case "threadsUnread":
      return { ...s, threadsUnread: true };
    case "declined":
      return a.userId === s.me.id ? { ...s, ring: s.ring?.conversationId === a.conversationId ? null : s.ring } : { ...s, declined: { conversationId: a.conversationId, userId: a.userId } };
    case "huddle": {
      const huddles = new Map(s.huddles);
      if (a.userIds.length) huddles.set(a.conversationId, a.userIds);
      else huddles.delete(a.conversationId);
      // the call I was being rung for ended, or I answered it elsewhere
      const ringOver = s.ring?.conversationId === a.conversationId && (!a.userIds.length || a.userIds.includes(s.me.id));
      return { ...s, huddles, ring: ringOver ? null : s.ring };
    }
    case "ring":
      return { ...s, ring: { conversationId: a.conversationId, fromUserId: a.fromUserId } };
    case "ring/clear":
      return { ...s, ring: null };
  }
}

export function conversationLabel(c: Conversation, s: Pick<State, "me" | "users">): string {
  if (c.kind === "channel") return c.name ?? "";
  const others = c.memberIds.filter((id) => id !== s.me.id).map((id) => s.users.get(id)?.displayName ?? "Unknown");
  return others.length ? others.join(", ") : s.me.displayName;
}
