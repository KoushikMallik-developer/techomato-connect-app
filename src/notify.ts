import { mentionText, type Names } from "./markdown";
import { followsThread, type Message, type State } from "./state";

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

/** Whether a new message deserves a desktop notification, by the conversation's settings. */
export function shouldNotify(s: State, m: Message): boolean {
  const c = s.conversations.get(m.conversationId);
  if (m.userId === s.me.id || !c || c.muted || c.notify === "nothing") return false;
  if (mentionsMe(s, m.body)) return true;
  if (m.parentId) {
    const parent = [...(s.messages.get(m.conversationId) ?? [])].find((x) => x.id === m.parentId) ?? s.threads.get(m.parentId)?.parent;
    return !!parent && followsThread(s, parent);
  }
  return (c.notify ?? (c.kind === "dm" ? "all" : "mentions")) === "all";
}

/** Shows a desktop notification while Connect is in a background tab. */
export function showNotification(s: State, m: Message, title: string, onClick: () => void) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted" || !document.hidden) return;
  const who = s.users.get(m.userId)?.displayName ?? "Someone";
  const text = mentionText(m.body, namesFor(s)).slice(0, 140);
  const n = new Notification(title, { body: `${who}: ${text}`, tag: `m${m.id}` });
  n.onclick = () => {
    window.focus();
    onClick();
    n.close();
  };
}
