import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import { setDraft, useDrafts } from "../drafts";
import { schedulePresets, whenText } from "../context";
import { mentionText, renderMarkdown } from "../markdown";
import Icon, { Avatar } from "./Icon";
import { fileUrl, formatSize, type FileInfo } from "../upload";
import { namesFor } from "../notify";
import { onMessagesKeyDown, onTabsKeyDown } from "../a11y";
import MessageItem from "./MessageItem";
import WhenDialog from "./WhenDialog";
import Dialog from "./Dialog";

const where = (state: State, c?: Conversation) => (c ? (c.kind === "channel" ? `#${c.name}` : conversationLabel(c, state)) : "a conversation you left");

/** All unreads: new messages from every conversation, newest conversations first, each with "Mark as read". */
export function UnreadsView({ state, dispatch, onOpen }: { state: State; dispatch: Dispatch<Action>; onOpen: (id: number) => void }) {
  const convs = [...state.conversations.values()]
    .filter((c) => c.unread > 0 && !c.muted && !c.archivedAt)
    .sort((a, b) => (b.lastMessageId ?? 0) - (a.lastMessageId ?? 0));
  const [lists, setLists] = useState(() => new Map<number, Message[]>());
  const [error, setError] = useState("");
  const ids = convs.map((c) => `${c.id}:${c.lastMessageId}`).join(",");
  const fetched = useRef(new Map<number, number | null | undefined>()); // conversation -> newest message when fetched
  useEffect(() => {
    for (const c of convs) {
      if (fetched.current.has(c.id) && fetched.current.get(c.id) === c.lastMessageId) continue;
      fetched.current.set(c.id, c.lastMessageId);
      const after = c.lastReadId ? `after=${c.lastReadId}&` : "";
      api<Message[]>("GET", `/conversations/${c.id}/messages?${after}limit=50`).then(
        (page) => setLists((m) => new Map(m).set(c.id, page.filter((x) => x.id > (c.lastReadId ?? 0)))),
        (e) => {
          fetched.current.delete(c.id); // asked again next time
          setError(e instanceof Error ? e.message : "Could not load unread messages");
        },
      );
    }
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const markRead = async (c: Conversation) => {
    if (!c.lastMessageId) return;
    try {
      await api("POST", `/conversations/${c.id}/read`, { lastReadId: c.lastMessageId });
      dispatch({ type: "read", conversationId: c.id, lastReadId: c.lastMessageId });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mark as read");
    }
  };
  return (
    <section className="listview" aria-label="All unreads">
      <header className="convhead list-head"><h1>All unreads</h1></header>
      {error && <p role="alert" className="error">{error}</p>}
      <div className="messages" tabIndex={0} onKeyDown={onMessagesKeyDown}>
        {convs.length === 0 && <p className="muted empty-note">You're all caught up. 🎉</p>}
        {convs.map((c) => (
          <section key={c.id} className="unread-group" aria-label={where(state, c)}>
            <header>
              <h2>{where(state, c)} <span className="muted">{c.unread} new</span></h2>
              <button className="secondary small" onClick={() => onOpen(c.id)}>Open</button>
              <button className="secondary small" onClick={() => void markRead(c)}>Mark as read</button>
            </header>
            {(lists.get(c.id) ?? []).map((m) => <MessageItem key={m.id} state={state} m={m} conv={c} dispatch={dispatch} />)}
          </section>
        ))}
      </div>
    </section>
  );
}

const shortTime = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

/** Direct messages, newest first, each with its latest message: Slack's DMs tab. */
export function DmsView({ state, onOpen, onNew }: { state: State; onOpen: (id: number) => void; onNew: () => void }) {
  const dms = [...state.conversations.values()].filter((c) => c.kind === "dm").sort((a, b) => (b.lastMessageId ?? 0) - (a.lastMessageId ?? 0));
  const [last, setLast] = useState(() => new Map<number, Message>());
  const fetched = useRef(new Map<number, number | null | undefined>()); // conversation -> newest message when fetched
  const ids = dms.map((c) => `${c.id}:${c.lastMessageId}`).join(",");
  useEffect(() => {
    // shortcut: the 50 most recent DMs get a preview, one request each; add the last message to /conversations if lists grow.
    for (const c of dms.slice(0, 50)) {
      if (!c.lastMessageId || fetched.current.get(c.id) === c.lastMessageId) continue;
      fetched.current.set(c.id, c.lastMessageId);
      api<Message[]>("GET", `/conversations/${c.id}/messages?limit=1`).then(
        (page) => page[0] && setLast((m) => new Map(m).set(c.id, page[0])),
        () => fetched.current.delete(c.id),
      );
    }
  }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  const names = namesFor(state);
  const [find, setFind] = useState("");
  const shown = dms.filter((c) => conversationLabel(c, state).toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <section className="listview" aria-label="Direct messages">
      <header className="convhead list-head"><h1>Direct messages</h1><button className="secondary small" onClick={onNew}>New message</button></header>
      {dms.length > 0 && <input className="dm-find" type="search" aria-label="Find a DM" placeholder="Find a DM" value={find} onChange={(e) => setFind(e.target.value)} />}
      <ul className="dm-list">
        {dms.length === 0 && <li className="muted empty-note">Start a conversation with anyone at Techomato.</li>}
        {dms.length > 0 && shown.length === 0 && <li className="muted empty-note">No DMs with “{find.trim()}”.</li>}
        {shown.map((c) => {
          const other = c.memberIds.find((id) => id !== state.me.id) ?? state.me.id;
          const m = last.get(c.id);
          const who = m ? (m.userId === state.me.id ? "You" : state.users.get(m.userId)?.displayName ?? "Someone") : "";
          return (
            <li key={c.id}>
              <button className={`dm-row${c.unread && !c.muted ? " unread" : ""}`} onClick={() => onOpen(c.id)}>
                <Avatar id={other} name={state.users.get(other)?.displayName ?? "?"} size={36} />
                <span className="dm-text">
                  <span className="dm-top"><strong>{conversationLabel(c, state)}</strong>{m && <span className="muted">{shortTime(m.createdAt)}</span>}</span>
                  <span className="dm-preview muted">{m ? (m.deletedAt ? "This message was deleted" : `${who}: ${mentionText(m.body, names) || "sent a file"}`) : "No messages yet"}</span>
                </span>
                {c.unread > 0 && !c.muted && <span className="badge">{c.unread}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type FileRow = FileInfo & { uploaderId: number; messageId: number; conversationId: number; createdAt: string };

/** Every file shared in the conversations I am in, newest first: Slack's Files page. */
export function FilesView({ state, onOpen }: { state: State; onOpen: (conversationId: number, messageId: number) => void }) {
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async (before?: number) => {
    setError("");
    try {
      const page = await api<FileRow[]>("GET", `/files${before ? `?before=${before}` : ""}`);
      setFiles((f) => (before && f ? [...f, ...page] : page));
      setMore(page.length === 100);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load files");
    }
  }, []);
  useEffect(() => void load(), [load]);
  return (
    <section className="listview" aria-label="Files">
      <header className="convhead list-head"><h1>Files</h1></header>
      {error && <p role="alert" className="error">{error} <button onClick={() => void load()}>Retry</button></p>}
      <ul className="result-list">
        {files === null && !error && <li className="muted empty-note">Loading…</li>}
        {files?.length === 0 && <li className="muted empty-note">Files shared in your conversations show up here.</li>}
        {files?.map((f) => (
          <li key={f.id} className="result-row">
            <Icon name="file" size={20} />
            <span className="result-text">
              <a href={fileUrl(f.id)} target="_blank" rel="noopener noreferrer">{f.name}</a>
              <span className="muted">{formatSize(f.size)} · {state.users.get(f.uploaderId)?.displayName ?? "Someone"} in {where(state, state.conversations.get(f.conversationId))} · {shortTime(f.createdAt)}</span>
            </span>
            {state.conversations.has(f.conversationId) && <button className="secondary small" onClick={() => onOpen(f.conversationId, f.messageId)}>Open</button>}
          </li>
        ))}
        {more && files?.length ? <li className="more-row"><button className="secondary" onClick={() => void load(files[files.length - 1].id)}>More files</button></li> : null}
      </ul>
    </section>
  );
}

type Scheduled = { id: number; conversationId: number; parentId: number | null; body: string; sendAt: string; error: string | null };

/** Drafts kept in this browser, and messages scheduled to go out later. */
export function DraftsView({ state, onOpen }: { state: State; onOpen: (convId: number, parentId?: number) => void }) {
  const drafts = useDrafts();
  const [tab, setTab] = useState<"drafts" | "scheduled">("drafts");
  const [scheduled, setScheduled] = useState<Scheduled[] | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ id: number; text: string } | null>(null);
  const [moving, setMoving] = useState<Scheduled | null>(null);
  const load = useCallback(() => {
    api<Scheduled[]>("GET", "/scheduled").then(setScheduled, (e) => setError(e instanceof Error ? e.message : "Could not load scheduled messages"));
  }, []);
  useEffect(load, [load, state.laterVersion]);
  const run = async (fn: () => Promise<unknown>) => {
    setError("");
    try {
      await fn();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  };
  const names = namesFor(state);
  return (
    <section className="listview" aria-label="Drafts & sent">
      <header className="convhead list-head"><h1>Drafts &amp; sent</h1></header>
      <div className="pill-tabs" role="tablist" aria-label="Drafts and scheduled" onKeyDown={(e) => onTabsKeyDown(e, ["drafts", "scheduled"] as const, tab, setTab)}>
        <button role="tab" aria-selected={tab === "drafts"} tabIndex={tab === "drafts" ? 0 : -1} className="pill-tab" onClick={() => setTab("drafts")}>Drafts {drafts.length || ""}</button>
        <button role="tab" aria-selected={tab === "scheduled"} tabIndex={tab === "scheduled" ? 0 : -1} className="pill-tab" onClick={() => setTab("scheduled")}>Scheduled {scheduled?.length || ""}</button>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      <ul className="draft-list">
        {tab === "drafts" && drafts.length === 0 && <li className="muted empty-note">Messages you start but don't send stay here.</li>}
        {tab === "drafts" && drafts.map((d) => (
          <li key={`${d.convId}:${d.parentId ?? ""}`} className="draft">
            <div className="draft-where"><strong>{where(state, state.conversations.get(d.convId))}</strong>{d.parentId ? <span className="muted"> · thread</span> : null}</div>
            <p className="draft-text">{d.text}</p>
            <div className="entry-foot">
              <button className="secondary small" onClick={() => onOpen(d.convId, d.parentId)}>Open</button>
              <button className="secondary small" onClick={() => setDraft(d.convId, d.parentId, "")}>Delete draft</button>
            </div>
          </li>
        ))}
        {tab === "scheduled" && scheduled === null && <li className="muted">Loading…</li>}
        {tab === "scheduled" && scheduled?.length === 0 && <li className="muted empty-note">Schedule a message from the arrow next to Send.</li>}
        {tab === "scheduled" && scheduled?.map((s) => (
          <li key={s.id} className="draft">
            <div className="draft-where"><strong>{where(state, state.conversations.get(s.conversationId))}</strong> <span className="muted">· {whenText(s.sendAt)}</span></div>
            {s.error && <p className="error">Not sent: {s.error}</p>}
            {editing?.id === s.id ? (
              <textarea aria-label="Edit scheduled message" value={editing.text} onChange={(e) => setEditing({ id: s.id, text: e.target.value })} rows={3} />
            ) : <div className="body">{renderMarkdown(s.body, names)}</div>}
            <div className="entry-foot">
              {editing?.id === s.id ? (
                <>
                  <button className="secondary small" onClick={() => setEditing(null)}>Cancel</button>
                  <button className="small" onClick={() => void run(async () => { await api("PATCH", `/scheduled/${s.id}`, { body: editing.text }); setEditing(null); })}>Save</button>
                </>
              ) : (
                <>
                  <button className="secondary small" onClick={() => void run(() => api("POST", `/scheduled/${s.id}/send`))}>Send now</button>
                  <button className="secondary small" onClick={() => setEditing({ id: s.id, text: s.body })}>Edit</button>
                  <button className="secondary small" onClick={() => setMoving(s)}>Reschedule</button>
                  <button className="secondary small" onClick={() => void run(() => api("DELETE", `/scheduled/${s.id}`))}>Delete</button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {moving && (
        <WhenDialog title="Reschedule message" presets={schedulePresets()} onClose={() => setMoving(null)}
          onPick={(at) => { const id = moving.id; setMoving(null); void run(() => api("PATCH", `/scheduled/${id}`, { sendAt: at.toISOString() })); }} />
      )}
    </section>
  );
}

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent); // Slack shows ⌘ on Apple keyboards
const SHORTCUTS: [string, string][] = [
  ["Ctrl + K", "Jump to a conversation"],
  ["Alt + ↑ / ↓", "Previous / next conversation"],
  ["Alt + Shift + ↑ / ↓", "Previous / next unread conversation"],
  ["Ctrl + Shift + A", "All unreads"],
  ["/", "Search"],
  ["↑", "Edit your last message (in an empty message box)"],
  ["Esc", "Mark the conversation as read (in the messages)"],
  ["Ctrl + /", "This list"],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="Keyboard shortcuts" onClose={onClose}>
      <dl className="shortcuts">
        {SHORTCUTS.map(([k, what]) => (
          <div key={k}><dt><kbd>{MAC ? k.replace(/^Ctrl/, "⌘") : k}</kbd></dt><dd>{what}</dd></div>
        ))}
      </dl>
    </Dialog>
  );
}
