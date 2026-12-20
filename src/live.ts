import { api, ApiError } from "./api";
import type { Action, Conversation, Group, Message, Section, State } from "./state";

const PAGE = 100;
export const TYPING_MS = 5000;

let send: ((data: object) => void) | null = null;
let lastTyping = 0;

// Tell the others we are typing; at most every 2 s.
export function sendTyping(conversationId: number) {
  const now = Date.now();
  if (now - lastTyping < 2000) return;
  lastTyping = now;
  send?.({ type: "typing", conversationId });
}

const wsUrl = () => new URL("/ws", import.meta.env.VITE_API_URL || location.origin).href.replace(/^http/, "ws");

/** A 404 means I can no longer see it (left, removed): skip it rather than fail the whole catch-up. */
const gone = (e: unknown): null => {
  if (e instanceof ApiError && e.status === 404) return null;
  throw e;
};

export function connectLive(
  dispatch: (a: Action) => void,
  getState: () => State,
  onSignedOut: () => void,
  onNewMessage: (m: Message) => void = () => {}, // a message from someone else arrived live (for notifications)
  onThreadReply: (m: Message) => void = () => {}, // a reply in a thread I follow
  onReminder: (m: Message) => void = () => {}, // a reminder I set is due
): () => void {
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  lastTyping = 0; // a new session starts unthrottled
  let closed = false;
  let lastActive = 0;
  // Per conversation: the id everything up to which is known to be held. Live events do not move it
  // while a catch-up is running, so a reconnect mid catch-up still asks from the old position.
  const mark = new Map<number, number>();
  let synced = false;
  let run = 0; // only the latest catch-up run may set synced
  // Reminders reach only open tabs: one that went off with none open is shown at the next catch-up, once.
  const seenKey = () => `connect-reminder-seen:${getState().me.id}`;
  const seenReminder = () => {
    try {
      return localStorage.getItem(seenKey());
    } catch {
      return null;
    }
  };
  const markReminder = (doneAt: string) => {
    try {
      localStorage.setItem(seenKey(), doneAt);
    } catch {
      /* no storage: a missed reminder is only listed in Activity */
    }
  };

  async function catchUp() {
    const me = ++run;
    synced = false;
    for (const [id, list] of getState().messages) {
      if (!mark.has(id)) mark.set(id, list.reduce((n, m) => (m.pending ? n : Math.max(n, m.id)), 0));
    }
    for (const id of [...getState().messages.keys()]) {
      const top = mark.get(id) ?? 0;
      // Nothing confirmed held: take the latest page instead of the whole history.
      let after = top;
      for (;;) {
        const page = await api<Message[]>("GET", `/conversations/${id}/messages?${top ? `after=${after}&` : ""}limit=${PAGE}`).catch(gone);
        if (closed) return;
        if (!page) break; // I left it meanwhile: the conversation list below drops it
        dispatch({ type: "messages", conversationId: id, messages: page });
        after = page.reduce((n, m) => Math.max(n, m.id), after);
        mark.set(id, after);
        if (!top || page.length < PAGE) break;
      }
      if (top) {
        // Edits, deletions and reactions made while away: the latest page again (the merge replaces by id).
        const recent = await api<Message[]>("GET", `/conversations/${id}/messages?limit=${PAGE}`).catch(gone);
        if (closed) return;
        if (recent) dispatch({ type: "messages", conversationId: id, messages: recent });
      }
    }
    // Open threads: replies that arrived while away.
    for (const [parentId, t] of [...getState().threads]) {
      const after = t.replies.reduce((n, m) => Math.max(n, m.id), 0);
      const [parent, replies] = await Promise.all([
        api<Message>("GET", `/messages/${parentId}`).catch(gone),
        api<Message[]>("GET", `/messages/${parentId}/replies${after ? `?after=${after}` : ""}`).catch(gone),
      ]);
      if (closed) return;
      if (parent && replies) dispatch({ type: "thread", parent, replies });
    }
    const [conversations, groups, sections] = await Promise.all([
      api<Conversation[]>("GET", "/conversations"),
      api<Group[]>("GET", "/groups").catch(() => null), // groups only name mentions: not worth a reconnect
      api<Section[]>("GET", "/sections").catch(() => null),
    ]);
    if (closed) return;
    dispatch({ type: "loaded", conversations });
    if (groups) dispatch({ type: "groups", groups });
    if (sections) dispatch({ type: "sections", sections });
    const huddles = await api<{ conversationId: number; userIds: number[] }[]>("GET", "/huddles").catch(() => null);
    if (closed) return;
    if (huddles) dispatch({ type: "huddles", list: huddles });
    const reminders = await api<{ doneAt: string | null; message: Message }[]>("GET", "/reminders").catch(() => null);
    if (closed) return;
    const since = seenReminder();
    const newest = reminders?.find((r) => r.doneAt); // newest first
    if (reminders && since === null) markReminder(new Date().toISOString()); // first visit: nothing counts as missed
    else if (since && newest && Date.parse(newest.doneAt!) > Date.parse(since)) {
      markReminder(newest.doneAt!);
      onReminder(newest.message);
    }
    if (me === run) synced = true;
  }

  function handle(e: any) {
    switch (e.type) {
      case "message.created":
      case "message.updated":
      case "message.deleted": {
        const m: Message = e.message;
        const inList = !m.parentId || m.alsoInChannel;
        if (inList && synced && getState().messages.has(m.conversationId)) mark.set(m.conversationId, Math.max(mark.get(m.conversationId) ?? 0, m.id));
        // a changed message only updates what is loaded: adding an old one would leave a hole above the latest page
        if (e.type !== "message.created") return dispatch({ type: "message/patch", message: m });
        if (m.userId !== getState().me.id) onNewMessage(m);
        return dispatch({ type: "message/new", message: m });
      }
      case "thread.updated":
        return dispatch({ type: "message/patch", message: e.message });
      case "reaction.added":
      case "reaction.removed":
        return dispatch({ type: "reaction", messageId: e.messageId, emoji: e.emoji, userId: e.userId, added: e.type === "reaction.added" });
      case "pin.added":
      case "pin.removed":
        return dispatch({ type: "pins" });
      case "group.updated":
        return dispatch({ type: "group", group: e.group });
      case "group.deleted":
        return dispatch({ type: "group/removed", id: e.id });
      case "mention":
        return dispatch({ type: "mention", conversationId: e.message.conversationId });
      case "prefs":
        return dispatch({ type: "prefs", conversationId: e.conversationId, notify: e.notify, muted: e.muted, starred: e.starred });
      case "user.updated":
        return dispatch({ type: "user", user: e.user });
      case "bookmarks.changed":
        return dispatch({ type: "bookmarks" });
      case "sections.changed": // in another tab: my sections and where my conversations sit
        void Promise.all([api<Section[]>("GET", "/sections"), api<Conversation[]>("GET", "/conversations")]).then(([sections, conversations]) => {
          dispatch({ type: "sections", sections });
          dispatch({ type: "loaded", conversations });
        }, () => {});
        return;
      case "scheduled.changed":
        return dispatch({ type: "later" });
      case "reminder":
        dispatch({ type: "later" });
        if (e.reminder.doneAt) markReminder(e.reminder.doneAt);
        return onReminder(e.reminder.message);
      case "huddle.updated":
        return dispatch({ type: "huddle", conversationId: e.conversationId, userIds: e.userIds });
      case "huddle.ring":
        return dispatch({ type: "ring", conversationId: e.conversationId, fromUserId: e.fromUserId });
      case "huddle.declined":
        return dispatch({ type: "declined", conversationId: e.conversationId, userId: e.userId });
      case "thread.reply":
        dispatch({ type: "threadsUnread" });
        return onThreadReply(e.message);
      case "conversation.created":
      case "conversation.updated":
        return dispatch({ type: "conversation", conversation: e.conversation });
      case "member.joined":
      case "member.left":
        return dispatch({ type: "member", conversationId: e.conversationId, userId: e.userId, joined: e.type === "member.joined" });
      case "presence":
        return dispatch({ type: "presence", userId: e.userId, presence: e.status, lastSeenAt: e.lastSeenAt });
      case "typing":
        return dispatch({ type: "typing", conversationId: e.conversationId, userId: e.userId, until: Date.now() + TYPING_MS });
      case "read":
        return dispatch({ type: "read", conversationId: e.conversationId, lastReadId: e.lastReadId, unread: e.unread, mentions: e.mentions });
    }
  }

  function open() {
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl());
    } catch {
      return retry();
    }
    ws = socket;
    const live = () => !closed && ws === socket;
    socket.onopen = () => {
      attempt = 0;
      send = (d) => socket.readyState === 1 && socket.send(JSON.stringify(d));
      catchUp().catch((err) => {
        if (!live()) return;
        if (err instanceof ApiError && err.status === 401) onSignedOut();
        else socket.close(); // onclose runs the backoff reconnect, which catches up again
      });
    };
    socket.onmessage = (ev) => {
      try {
        handle(JSON.parse(ev.data));
      } catch {
        /* ignore a malformed frame */
      }
    };
    socket.onclose = (ev) => {
      if (!live()) return;
      send = null;
      if (ev.code === 4401) onSignedOut();
      else retry();
    };
  }

  function retry() {
    const delay = Math.min(1000 * 2 ** attempt++, 30000) * (1 + Math.random() * 0.2);
    timer = setTimeout(open, delay);
  }

  const active = () => {
    const now = Date.now();
    if (now - lastActive < 30000) return;
    lastActive = now;
    send?.({ type: "active" });
  };
  // shortcut: a page only sees input inside itself; Chrome's IdleDetector (asks permission) would see the whole computer.
  const input = ["focus", "keydown", "mousemove", "mousedown", "wheel", "touchstart"];
  input.forEach((e) => window.addEventListener(e, active, { passive: true }));
  open();

  return () => {
    closed = true;
    clearTimeout(timer);
    input.forEach((e) => window.removeEventListener(e, active));
    send = null;
    ws?.close();
  };
}
