// Demo mode (`npm run demo`): the whole app runs in the browser against made-up data, with no backend.
// It replaces fetch and WebSocket with an in-memory fake, so every change is lost on reload. Never part of a production build.
import type { Conversation, Message, Section } from "./state";

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const person = (id: number, displayName: string, title: string, over = {}) => ({
  id, email: `${displayName.split(" ")[0].toLowerCase()}@techomato.com`, displayName, title, statusText: "", deactivatedAt: null, ...over,
});

const ME = 1;
const users = [
  person(1, "Ana Rao", "Product designer"),
  person(2, "Ben Okafor", "Frontend engineer", { statusEmoji: "🎧", statusText: "Heads down until 2" }),
  person(3, "Cara Lin", "Engineering manager"),
  person(4, "Dev Patel", "Backend engineer", { statusEmoji: "🌴", statusText: "On holiday" }),
  person(5, "Maya Chen", "QA"),
];
const me = users[0];

let nextId = 100;
const conv = (id: number, name: string | null, kind: "channel" | "dm", memberIds: number[], over: Partial<Conversation> = {}): Conversation => ({
  id, kind, name, topic: "", isPrivate: false, archivedAt: null, createdBy: 1, memberIds, unread: 0, lastReadId: null, lastMessageId: null, ...over,
});
const convs: Conversation[] = [
  conv(1, "general", "channel", [1, 2, 3, 4, 5], { topic: "Company-wide announcements and good news" }),
  conv(2, "design-team", "channel", [1, 2, 3], { topic: "Product design, reviews and handoffs" }),
  conv(3, "releases", "channel", [1, 2, 3, 4, 5], { topic: "What shipped, and when" }),
  conv(4, "random", "channel", [1, 2, 3, 4, 5], { topic: "Everything else" }),
  conv(5, null, "dm", [1, 2]),
  conv(6, null, "dm", [1, 3]),
];
const joined = new Set([1, 2, 3, 5, 6]);

const store = new Map<number, Message[]>();
const msg = (conversationId: number, userId: number, body: string, minutesAgo: number, over: Partial<Message> = {}): Message => ({
  id: nextId++, conversationId, userId, body, createdAt: ago(minutesAgo), editedAt: null, deletedAt: null, clientId: null, reactions: [], ...over,
});
const seed = (id: number, list: Message[]) => {
  store.set(id, list);
  const c = convs.find((x) => x.id === id)!;
  c.lastMessageId = list[list.length - 1]?.id ?? null;
};

const welcome = msg(1, 3, "Welcome to Connect, everyone. This is where Techomato talks. Say hello below 👋", 600, { reactions: [{ emoji: "🎉", count: 3, userIds: [1, 2, 5] }] });
seed(1, [
  welcome,
  msg(1, 4, "Reminder: the office is closed on Friday for the company offsite.", 420),
  msg(1, 5, "Thanks Dev! Is lunch included?", 400),
  msg(1, 3, "Yes, lunch and a table full of snacks.", 395, { reactions: [{ emoji: "😋", count: 2, userIds: [1, 5] }] }),
]);

const review = msg(2, 1, "Onboarding screens are up for review. The Figma link is in the bookmarks.", 130, {
  reactions: [{ emoji: "👍", count: 2, userIds: [2, 3] }, { emoji: "🎉", count: 1, userIds: [3] }],
});
const replies = [
  msg(2, 2, "Looks good. I left two comments on the empty state, in the thread.", 118, { parentId: review.id }),
  msg(2, 3, "Agreed on the empty state. Can we shorten the welcome line?", 110, { parentId: review.id }),
  msg(2, 1, "Done, pushed a new version. Thanks both.", 96, { parentId: review.id }),
];
review.replyCount = replies.length;
review.lastReplyAt = replies[2].createdAt;
review.replyUserIds = [2, 3, 1];
seed(2, [
  review,
  msg(2, 2, "Quick huddle at 11 to go through them together?", 60, { reactions: [{ emoji: "👀", count: 1, userIds: [1] }] }),
  msg(2, 3, "Works for me.", 58),
  msg(2, 1, "Yes. I'll start it from here.", 55),
]);
const threadReplies = new Map<number, Message[]>([[review.id, replies]]);

seed(3, [
  msg(3, 2, "Connect 1.4 is out: sections in the sidebar and a Files page.", 90),
  msg(3, 3, "Release notes are in the channel bookmarks.", 85),
  msg(3, 5, "Smoke tests passed on staging and production.", 80, { reactions: [{ emoji: "✅", count: 2, userIds: [2, 3] }] }),
]);
seed(4, [msg(4, 4, "Anyone tried the new coffee place on the corner?", 300), msg(4, 5, "Yes, the flat white is excellent.", 290)]);
seed(5, [msg(5, 2, "Do you have five minutes to look at the empty state?", 30), msg(5, 1, "Sure, send it over.", 28)]);
seed(6, [msg(6, 3, "Can you review the roadmap draft before Thursday?", 12)]);
convs.find((c) => c.id === 3)!.unread = 3;
convs.find((c) => c.id === 6)!.unread = 1;
convs.find((c) => c.id === 6)!.lastReadId = 0;

let sections: Section[] = [];
const bookmarks = new Map<number, { id: number; title: string; url: string; createdBy: number; createdAt: string }[]>([
  [2, [{ id: 1, title: "Figma: onboarding", url: "https://www.figma.com", createdBy: 1, createdAt: ago(200) }]],
  [3, [{ id: 2, title: "Release notes", url: "https://example.com/notes", createdBy: 3, createdAt: ago(150) }]],
]);
const groups = [{ id: 1, handle: "design", name: "Design team", createdBy: 1, memberIds: [1, 2, 3] }];

// ---- the fake socket: opens at once, announces who is online, and can push events
type Handler = (e: { data: string }) => void;
class DemoSocket {
  static current: DemoSocket | null = null;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: Handler | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  constructor(public url: string) {
    DemoSocket.current = this;
    setTimeout(() => {
      this.readyState = 1;
      this.onopen?.();
      for (const [id, status] of [[2, "online"], [3, "online"], [4, "away"]] as const) this.emit({ type: "presence", userId: id, status });
    }, 50);
  }
  send() {}
  close() { this.readyState = 3; this.onclose?.({ code: 1005 }); }
  emit(e: object) { this.onmessage?.({ data: JSON.stringify(e) }); }
}

// A few seconds after you write, someone answers, so a DM or channel feels alive.
const answers = ["Got it, thanks!", "Sounds good to me 👍", "Let me take a look and get back to you.", "Nice. I'll add it to the notes."];
function answer(conversationId: number) {
  const c = convs.find((x) => x.id === conversationId);
  const from = c?.memberIds.find((id) => id !== ME);
  if (!c || !from) return;
  setTimeout(() => DemoSocket.current?.emit({ type: "typing", conversationId, userId: from }), 900);
  setTimeout(() => {
    const m = msg(conversationId, from, answers[Math.floor(Math.random() * answers.length)], 0);
    store.get(conversationId)!.push(m);
    c.lastMessageId = m.id;
    DemoSocket.current?.emit({ type: "message.created", message: m });
  }, 2600);
}

type Reply = { status?: number; json?: unknown };
const ok = (json: unknown = {}): Reply => ({ json });
const find = (id: number) => [...store.values()].flat().concat([...threadReplies.values()].flat()).find((m) => m.id === id);
const asConv = (c: Conversation) => ({ ...c, lastReadId: c.lastReadId ?? (c.unread ? 0 : c.lastMessageId) });

function handle(method: string, path: string, query: URLSearchParams, body: any): Reply {
  let m: RegExpMatchArray | null;
  if (method === "GET") {
    if (path === "/me") return location.search.includes("signedout") ? { status: 401, json: { error: "Not signed in" } } : ok(me); // ?signedout shows the landing and sign-in pages
    if (path === "/users") return ok(users);
    if (path === "/conversations") return ok(convs.filter((c) => joined.has(c.id)).map(asConv));
    if (path === "/channels") return ok(convs.filter((c) => c.kind === "channel").map((c) => ({ ...asConv(c), memberCount: c.memberIds.length })));
    if (path === "/sections") return ok(sections);
    if (path === "/groups") return ok(groups);
    if (["/threads", "/reminders", "/saved", "/mentions", "/scheduled", "/huddles", "/files"].includes(path)) return ok([]);
    if (path === "/search") {
      const q = (query.get("q") ?? "").toLowerCase();
      return ok({ messages: [...store.values()].flat().filter((x) => q && x.body.toLowerCase().includes(q) && joined.has(x.conversationId)).slice(-20).reverse() });
    }
    if ((m = path.match(/^\/conversations\/(\d+)\/messages$/))) {
      const all = (store.get(Number(m[1])) ?? []).filter((x) => !x.parentId);
      const before = Number(query.get("before") ?? 0), after = Number(query.get("after") ?? 0), limit = Number(query.get("limit") ?? 50);
      return ok(before ? all.filter((x) => x.id < before).slice(-limit) : after ? all.filter((x) => x.id > after).slice(0, limit) : all.slice(-limit));
    }
    if ((m = path.match(/^\/conversations\/(\d+)\/bookmarks$/))) return ok(bookmarks.get(Number(m[1])) ?? []);
    if (path.match(/^\/conversations\/\d+\/(pins|files)$/)) return ok([]);
    if ((m = path.match(/^\/messages\/(\d+)$/))) { const x = find(Number(m[1])); return x ? ok(x) : { status: 404, json: { error: "Not found" } }; }
    if ((m = path.match(/^\/messages\/(\d+)\/replies$/))) {
      const after = Number(query.get("after") ?? 0);
      return ok((threadReplies.get(Number(m[1])) ?? []).filter((x) => x.id > after));
    }
  }
  if (method === "POST") {
    if ((m = path.match(/^\/conversations\/(\d+)\/messages$/))) {
      const id = Number(m[1]);
      const made = msg(id, ME, body.body, 0, { clientId: body.clientId, parentId: body.parentId ?? null });
      if (body.parentId) {
        const parent = find(body.parentId)!;
        const list = threadReplies.get(parent.id) ?? [];
        list.push(made);
        threadReplies.set(parent.id, list);
        parent.replyCount = list.length; parent.lastReplyAt = made.createdAt; parent.replyUserIds = [...new Set([...(parent.replyUserIds ?? []), ME])];
      } else {
        store.get(id)!.push(made);
        convs.find((c) => c.id === id)!.lastMessageId = made.id;
        answer(id);
      }
      return { status: 201, json: made };
    }
    if (path.match(/^\/conversations\/\d+\/read$/)) {
      const c = convs.find((x) => x.id === Number(path.split("/")[2]));
      if (c) { c.unread = 0; c.lastReadId = body?.lastReadId ?? c.lastMessageId; }
      return ok();
    }
    if (path.match(/^\/messages\/\d+\/thread\/read$/)) return ok();
    if ((m = path.match(/^\/conversations\/(\d+)\/bookmarks$/))) {
      const list = bookmarks.get(Number(m[1])) ?? [];
      const b = { id: nextId++, title: body.title, url: body.url, createdBy: ME, createdAt: ago(0) };
      bookmarks.set(Number(m[1]), [...list, b]);
      return { status: 201, json: b };
    }
    if (path === "/sections") { const s = { id: nextId++, name: body.name, position: sections.length }; sections = [...sections, s]; return { status: 201, json: s }; }
    if ((m = path.match(/^\/channels\/(\d+)\/join$/))) { joined.add(Number(m[1])); return ok(convs.find((c) => c.id === Number(m![1]))); }
    if (path === "/auth/logout") return { status: 204 };
  }
  if (method === "PUT" || method === "DELETE") {
    if ((m = path.match(/^\/messages\/(\d+)\/reactions\/(.+)$/))) {
      const x = find(Number(m[1]));
      const emoji = decodeURIComponent(m[2]);
      if (!x) return { status: 404, json: { error: "Not found" } };
      const rest = (x.reactions ?? []).filter((r) => r.emoji !== emoji);
      const old = (x.reactions ?? []).find((r) => r.emoji === emoji);
      const userIds = method === "PUT" ? [...new Set([...(old?.userIds ?? []), ME])] : (old?.userIds ?? []).filter((u) => u !== ME);
      x.reactions = userIds.length ? [...rest, { emoji, count: userIds.length, userIds }] : rest;
      return { status: 204 };
    }
    if ((m = path.match(/^\/conversations\/(\d+)\/section$/)) && method === "PUT") {
      const c = convs.find((x) => x.id === Number(m![1]));
      if (c) c.sectionId = body.sectionId;
      return ok({ conversationId: Number(m[1]), sectionId: body.sectionId });
    }
    if ((m = path.match(/^\/sections\/(\d+)$/)) && method === "DELETE") {
      sections = sections.filter((s) => s.id !== Number(m![1]));
      for (const c of convs) if (c.sectionId === Number(m[1])) c.sectionId = null;
      return { status: 204 };
    }
    if ((m = path.match(/^\/messages\/(\d+)$/)) && method === "DELETE") {
      const x = find(Number(m[1]));
      if (x) x.deletedAt = ago(0);
      return { status: 204 };
    }
  }
  if (method === "PATCH") {
    if (path === "/me") { Object.assign(me, body); return ok(me); }
    if ((m = path.match(/^\/conversations\/(\d+)\/prefs$/))) { const c = convs.find((x) => x.id === Number(m![1]))!; Object.assign(c, body); return ok(asConv(c)); }
    if ((m = path.match(/^\/sections\/(\d+)$/))) { const s = sections.find((x) => x.id === Number(m![1])); if (s) s.name = body.name; sections = [...sections]; return ok(s); }
    if ((m = path.match(/^\/messages\/(\d+)$/))) { const x = find(Number(m[1])); if (x) { x.body = body.body; x.editedAt = ago(0); } return ok(x); }
  }
  return { status: 404, json: { error: "That needs the real server, and the demo has none." } };
}

export function installDemo() {
  (window as any).WebSocket = DemoSocket;
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : (input as Request).url, location.href);
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    await new Promise((r) => setTimeout(r, 60)); // a little latency, so loading states are seen
    const { status = 200, json = {} } = handle(init.method ?? "GET", url.pathname, url.searchParams, body);
    return new Response(status === 204 ? null : JSON.stringify(json), { status });
  };
}
