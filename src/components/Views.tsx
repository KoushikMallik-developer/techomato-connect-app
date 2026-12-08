import { useCallback, useEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import { setDraft, useDrafts } from "../drafts";
import { schedulePresets, whenText } from "../context";
import { renderMarkdown } from "../markdown";
import { namesFor } from "../notify";
import { onMessagesKeyDown } from "../a11y";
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
      <div className="pill-tabs" role="tablist">
        <button role="tab" aria-selected={tab === "drafts"} className="pill-tab" onClick={() => setTab("drafts")}>Drafts {drafts.length || ""}</button>
        <button role="tab" aria-selected={tab === "scheduled"} className="pill-tab" onClick={() => setTab("scheduled")}>Scheduled {scheduled?.length || ""}</button>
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
          <div key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></div>
        ))}
      </dl>
    </Dialog>
  );
}
