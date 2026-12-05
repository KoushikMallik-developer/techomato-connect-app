import { conversationLabel, type Conversation, type State } from "../state";

export default function Sidebar({ state, onSelect, onBrowse, onNewChannel, onNewDM, onSignOut }: {
  state: State;
  onSelect: (id: number) => void;
  onBrowse: () => void;
  onNewChannel: () => void;
  onNewDM: () => void;
  onSignOut: () => void;
}) {
  const all = [...state.conversations.values()].filter((c) => !c.archivedAt);
  const label = (c: Conversation) => conversationLabel(c, state);
  const sorted = (kind: Conversation["kind"]) => all.filter((c) => c.kind === kind).sort((a, b) => label(a).localeCompare(label(b)));

  function item(c: Conversation) {
    const other = c.kind === "dm" ? c.memberIds.find((id) => id !== state.me.id) : undefined;
    const presence = other === undefined ? undefined : state.presence.get(other) ?? "offline";
    return (
      <li key={c.id}>
        <button
          className={`conv${c.id === state.currentId ? " selected" : ""}${c.unread ? " unread" : ""}`}
          aria-current={c.id === state.currentId ? "true" : undefined}
          onClick={() => onSelect(c.id)}
        >
          {presence ? <span className={`dot ${presence}`} role="img" aria-label={presence} /> : <span aria-hidden="true">{c.isPrivate ? "🔒" : "#"}</span>}
          <span className="name">{label(c)}</span>
          {c.unread > 0 && <span className="badge" aria-label={`${c.unread} unread`}>{c.unread}</span>}
        </button>
      </li>
    );
  }

  return (
    <nav className="sidebar" aria-label="Conversations">
      <header>
        <strong>Techomato</strong>
        <div className="me">{state.me.displayName}</div>
        <button className="secondary" onClick={onSignOut}>Sign out</button>
      </header>
      <h2>Channels</h2>
      <ul>{sorted("channel").map(item)}</ul>
      <button className="link" onClick={onBrowse}>Browse channels</button>
      <button className="link" onClick={onNewChannel}>New channel</button>
      <h2>Direct messages</h2>
      <ul>{sorted("dm").map(item)}</ul>
      <button className="link" onClick={onNewDM}>New message</button>
    </nav>
  );
}
