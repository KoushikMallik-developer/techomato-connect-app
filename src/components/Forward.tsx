import { useState, type Dispatch } from "react";
import Dialog from "./Dialog";
import { sendMessage } from "./Composer";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";

/** "Forward message", as Slack's: pick a conversation, add a note, and the message goes there quoted, with a link back. */
export default function ForwardDialog({ state, message: m, dispatch, onClose, onSent }: {
  state: State;
  message: Message;
  dispatch: Dispatch<Action>;
  onClose: () => void;
  onSent: (where: string) => void;
}) {
  const [q, setQ] = useState("");
  const [to, setTo] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const label = (c: Conversation) => (c.kind === "channel" ? `#${c.name}` : conversationLabel(c, state));
  const list = [...state.conversations.values()]
    .filter((c) => !c.archivedAt && label(c).toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => label(a).localeCompare(label(b)))
    .slice(0, 50);

  function send() {
    const target = to === null ? undefined : state.conversations.get(to);
    if (!target) return;
    const from = state.conversations.get(m.conversationId);
    const who = state.users.get(m.userId)?.displayName ?? "Someone";
    const hash = m.parentId && !m.alsoInChannel ? `#/c/${m.conversationId}/t/${m.parentId}` : `#/c/${m.conversationId}/m/${m.id}`;
    const quote = (m.body.slice(0, 4000) || "(a file)").split("\n").map((l) => `> ${l}`).join("\n");
    const body = `${note.trim() ? `${note.trim()}\n` : ""}${quote}\n> — ${who}${from ? ` in ${label(from)}` : ""} · ${location.origin}${location.pathname}${hash}`;
    void sendMessage(dispatch, target, {
      id: 0, conversationId: target.id, userId: state.me.id, body, createdAt: new Date().toISOString(),
      editedAt: null, deletedAt: null, clientId: crypto.randomUUID(), pending: "sending", fileIds: [], files: [],
    } as Message);
    onSent(label(target));
  }

  return (
    <Dialog title="Forward message" onClose={onClose}>
      <div className="forward">
        <label>Forward to<input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search for a channel or person" /></label>
        <p className="sr-only" role="status">{list.length === 1 ? "1 conversation" : `${list.length} conversations`}</p>
        <ul className="forward-list" role="radiogroup" aria-label="Conversations">
          {list.map((c) => (
            <li key={c.id}>
              <label className={`forward-item${to === c.id ? " on" : ""}`}>
                <input type="radio" name="forward-to" checked={to === c.id} onChange={() => setTo(c.id)} /> {label(c)}
              </label>
            </li>
          ))}
          {list.length === 0 && <li className="muted">No conversation matches.</li>}
        </ul>
        <label>Add a message<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Optional" /></label>
        <blockquote className="forward-quote">{m.body.slice(0, 280) || "(a file)"}</blockquote>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="button" disabled={to === null} onClick={send}>Forward</button>
        </div>
      </div>
    </Dialog>
  );
}
