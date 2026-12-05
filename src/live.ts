import { api } from "./api";
import type { Action, Conversation, Message, State } from "./state";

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

export function connectLive(dispatch: (a: Action) => void, getState: () => State, onSignedOut: () => void): () => void {
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let closed = false;
  let lastActive = 0;

  async function catchUp(isOpen: () => boolean) {
    for (const [id, list] of getState().messages) {
      const top = list.reduce((n, m) => (m.pending ? n : Math.max(n, m.id)), 0);
      // Nothing confirmed held: take the latest page instead of the whole history.
      let after = top;
      for (;;) {
        const page = await api<Message[]>("GET", `/conversations/${id}/messages?${top ? `after=${after}&` : ""}limit=${PAGE}`);
        if (!isOpen()) return;
        dispatch({ type: "messages", conversationId: id, messages: page });
        if (!top || page.length < PAGE) break;
        after = page.reduce((n, m) => Math.max(n, m.id), after);
      }
    }
    const conversations = await api<Conversation[]>("GET", "/conversations");
    if (isOpen()) dispatch({ type: "loaded", conversations });
  }

  function handle(e: any) {
    switch (e.type) {
      case "message.created":
      case "message.updated":
      case "message.deleted":
        return dispatch({ type: "message/new", message: e.message });
      case "conversation.created":
      case "conversation.updated":
        return dispatch({ type: "conversation", conversation: e.conversation });
      case "member.joined":
      case "member.left":
        return dispatch({ type: "member", conversationId: e.conversationId, userId: e.userId, joined: e.type === "member.joined" });
      case "presence":
        return dispatch({ type: "presence", userId: e.userId, presence: e.status });
      case "typing":
        return dispatch({ type: "typing", conversationId: e.conversationId, userId: e.userId, until: Date.now() + TYPING_MS });
      case "read":
        return dispatch({ type: "read", conversationId: e.conversationId, lastReadId: e.lastReadId });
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
      catchUp(live).catch(() => {}); // the next reconnect catches up again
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
  window.addEventListener("focus", active);
  window.addEventListener("keydown", active);
  open();

  return () => {
    closed = true;
    clearTimeout(timer);
    window.removeEventListener("focus", active);
    window.removeEventListener("keydown", active);
    send = null;
    ws?.close();
  };
}
