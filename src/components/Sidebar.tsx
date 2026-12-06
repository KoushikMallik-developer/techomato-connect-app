import { useState } from "react";
import { conversationLabel, type Conversation, type State } from "../state";
import type { ListKind } from "./ListView";

const canAskNotify = () => typeof Notification !== "undefined" && Notification.permission === "default";

export default function Sidebar({ state, view, onView, onGroups, onSelect, onBrowse, onNewChannel, onNewDM, onSignOut }: {
  state: State;
  view: ListKind | null;
  onView: (v: ListKind) => void;
  onGroups: () => void;
  onSelect: (id: number) => void;
  onBrowse: () => void;
  onNewChannel: () => void;
  onNewDM: () => void;
  onSignOut: () => void;
}) {
  const [askable, setAskable] = useState(canAskNotify);
  const all = [...state.conversations.values()].filter((c) => !c.archivedAt);
  const label = (c: Conversation) => conversationLabel(c, state);
  const sorted = (kind: Conversation["kind"]) => all.filter((c) => c.kind === kind).sort((a, b) => label(a).localeCompare(label(b)));

  function item(c: Conversation) {
    const other = c.kind === "dm" ? c.memberIds.find((id) => id !== state.me.id) : undefined;
    const presence = other === undefined ? undefined : state.presence.get(other) ?? "offline";
    return (
      <li key={c.id}>
        <button
          className={`conv${c.id === state.currentId && !view ? " selected" : ""}${c.unread && !c.muted ? " unread" : ""}${c.muted ? " muted-conv" : ""}`}
          aria-current={c.id === state.currentId && !view ? "true" : undefined}
          onClick={() => onSelect(c.id)}
        >
          {presence ? <span className={`dot ${presence}`} role="img" aria-label={presence} /> : <span aria-hidden="true">{c.isPrivate ? "🔒" : "#"}</span>}
          <span className="name">{label(c)}</span>
          {(state.huddles.get(c.id)?.length ?? 0) > 0 && (
            <span className="huddle-mark" role="img" aria-label={`huddle with ${state.huddles.get(c.id)!.length}`}>🎧 {state.huddles.get(c.id)!.length}</span>
          )}
          {(c.mentions ?? 0) > 0 && <span className="badge mention-badge" aria-label={`${c.mentions} mentions`}>@{c.mentions}</span>}
          {c.unread > 0 && !c.muted && <span className="badge" aria-label={`${c.unread} unread`}>{c.unread}</span>}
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
        {askable && (
          <button className="secondary" onClick={() => void Notification.requestPermission().then(() => setAskable(canAskNotify()))}>Turn on notifications</button>
        )}
      </header>
      <ul>
        {(["threads", "mentions", "saved", "search"] as const).map((v) => (
          <li key={v}>
            <button className={`conv${view === v ? " selected" : ""}${v === "threads" && state.threadsUnread ? " unread" : ""}`} aria-current={view === v ? "true" : undefined} onClick={() => onView(v)}>
              <span className="name">{{ threads: "Threads", mentions: "Mentions", saved: "Saved", search: "Search" }[v]}</span>
            </button>
          </li>
        ))}
        <li><button className="conv" onClick={onGroups}><span className="name">People groups</span></button></li>
      </ul>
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
