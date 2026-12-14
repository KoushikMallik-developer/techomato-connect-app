import { mentionText, type Names } from "./markdown";
import type { Message, State } from "./state";

/** Name lookups for rendering mention tokens. */
export function namesFor(s: State): Names {
  const myGroups = new Set([...s.groups.values()].filter((g) => g.memberIds.includes(s.me.id)).map((g) => g.id));
  return { user: (id) => s.users.get(id)?.displayName, group: (id) => s.groups.get(id)?.handle, me: s.me.id, myGroups };
}

/** Does this message mention me directly, by @channel/@here, or through one of my groups? */
export function mentionsMe(s: State, body: string): boolean {
  if (body.includes(`<@${s.me.id}>`) || /<!(here|channel)>/.test(body)) return true;
  for (const [, id] of body.matchAll(/<!group:(\d{1,15})>/g)) if (s.groups.get(Number(id))?.memberIds.includes(s.me.id)) return true;
  return false;
}

const quiet = (s: State, m: Message) => {
  const c = s.conversations.get(m.conversationId);
  return m.userId === s.me.id || !c || !!c.muted || c.notify === "nothing";
};

/** Whether a new message deserves a desktop notification, by the conversation's settings. */
export function shouldNotify(s: State, m: Message): boolean {
  if (quiet(s, m)) return false;
  // Someone is calling the room: worth a ping whatever the channel's setting. A DM already rings (IncomingCall).
  if (m.kind === "huddle_started") return s.conversations.get(m.conversationId)!.kind !== "dm";
  if (m.kind === "huddle_ended") return false;
  if (mentionsMe(s, m.body)) return true;
  if (m.parentId) return false; // replies notify followers through the thread.reply event (shouldNotifyReply)
  const c = s.conversations.get(m.conversationId)!;
  return (c.notify ?? (c.kind === "dm" ? "all" : "mentions")) === "all";
}

/** A reply in a thread I follow; a reply that mentions me was already announced by shouldNotify. */
export function shouldNotifyReply(s: State, m: Message): boolean {
  return !quiet(s, m) && !mentionsMe(s, m.body);
}

/** Shows a desktop notification while Connect is in a background tab. */
export function showNotification(s: State, m: Message, title: string, onClick: () => void) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || !document.hidden) return;
  const who = s.users.get(m.userId)?.displayName ?? "Someone";
  const text = mentionText(m.body, namesFor(s)).slice(0, 140);
  const n = new Notification(title, { body: m.kind && m.kind !== "message" ? text : `${who}: ${text}`, tag: `m${m.id}` });
  n.onclick = () => {
    window.focus();
    onClick();
    n.close();
  };
}
