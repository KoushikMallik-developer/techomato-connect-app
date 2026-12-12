import { useId, useState, type KeyboardEvent } from "react";
import { api } from "../api";
import { conversationLabel, type Conversation, type State } from "../state";
import Dialog from "./Dialog";
import Icon, { Avatar } from "./Icon";

type Item = { key: string; label: string; conversation?: Conversation; userId?: number };

export default function QuickSwitcher({ state, onOpen, onClose }: { state: State; onOpen: (c: Conversation) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [error, setError] = useState("");
  const listId = useId();
  const items: Item[] = [
    ...[...state.conversations.values()]
      .filter((c) => !c.archivedAt)
      .map((c) => ({ key: `c${c.id}`, label: (c.kind === "channel" ? "#" : "") + conversationLabel(c, state), conversation: c })),
    ...[...state.users.values()].filter((u) => u.id !== state.me.id && !u.deactivatedAt).map((u) => ({ key: `u${u.id}`, label: u.displayName, userId: u.id })),
  ].filter((i) => i.label.toLowerCase().includes(text.trim().toLowerCase()));
  const sel = Math.min(at, items.length - 1);

  async function choose(i?: Item) {
    if (!i) return;
    setError("");
    try {
      onOpen(i.conversation ?? (await api<Conversation>("POST", "/dms", { userIds: [i.userId] })));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open that conversation");
    }
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setAt((sel + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      void choose(items[sel]);
    }
  }

  return (
    <Dialog title="Quick switcher" onClose={onClose}>
      <input autoFocus placeholder="Where would you like to go?" aria-label="Jump to" role="combobox" aria-expanded="true" aria-controls={listId} aria-activedescendant={items[sel] ? `${listId}${items[sel].key}` : undefined} value={text} onChange={(e) => { setText(e.target.value); setAt(0); }} onKeyDown={onKey} />
      <ul id={listId} role="listbox" aria-label="Results" className="switch-list">
        {items.map((i, n) => {
          const c = i.conversation;
          const person = i.userId ?? (c?.kind === "dm" ? c.memberIds.find((id) => id !== state.me.id) : undefined);
          return (
            <li key={i.key} id={`${listId}${i.key}`} role="option" aria-selected={n === sel} onClick={() => void choose(i)} onMouseMove={() => setAt(n)}>
              {c?.kind === "channel" ? <Icon name={c.isPrivate ? "lock" : "hash"} size={16} /> : (
                <span className="who"><Avatar id={person ?? state.me.id} name={i.label} size={20} />
                  <span className={`dot ${state.presence.get(person ?? state.me.id) ?? "offline"}`} aria-hidden="true" /></span>
              )}
              <span className="name">{c?.kind === "channel" ? <><span className="sr-only">#</span>{c.name}</> : i.label}</span>
              {!c && <span className="muted hint">Direct message</span>}
            </li>
          );
        })}
        {items.length === 0 && <li className="muted">Nothing matches “{text.trim()}”.</li>}
      </ul>
      {error && <p role="alert" className="error">{error}</p>}
    </Dialog>
  );
}
