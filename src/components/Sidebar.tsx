import { useState, type ReactNode } from "react";
import { conversationLabel, type Conversation, type State } from "../state";
import type { ListKind } from "./ListView";
import Icon, { Avatar, type IconName } from "./Icon";

const canAskNotify = () => typeof Notification !== "undefined" && Notification.permission === "default";
const VIEWS: { v: ListKind; label: string; icon: IconName }[] = [
  { v: "threads", label: "Threads", icon: "threads" },
  { v: "mentions", label: "Mentions", icon: "at" },
  { v: "saved", label: "Saved", icon: "bookmark" },
  { v: "search", label: "Search", icon: "search" },
];

export default function Sidebar({ state, view, onView, onGroups, onSelect, onBrowse, onNewChannel, onNewDM }: {
  state: State;
  view: ListKind | null;
  onView: (v: ListKind) => void;
  onGroups: () => void;
  onSelect: (id: number) => void;
  onBrowse: () => void;
  onNewChannel: () => void;
  onNewDM: () => void;
}) {
  const [askable, setAskable] = useState(canAskNotify);
  const [closed, setClosed] = useState({ channel: false, dm: false });
  const all = [...state.conversations.values()].filter((c) => !c.archivedAt);
  const label = (c: Conversation) => conversationLabel(c, state);
  const sorted = (kind: Conversation["kind"]) => all.filter((c) => c.kind === kind).sort((a, b) => label(a).localeCompare(label(b)));

  function item(c: Conversation) {
    const other = c.kind === "dm" ? c.memberIds.find((id) => id !== state.me.id) : undefined;
    const presence = c.kind === "dm" ? state.presence.get(other ?? state.me.id) ?? "offline" : undefined;
    const huddlers = state.huddles.get(c.id)?.length ?? 0;
    return (
      <li key={c.id}>
        <button
          className={`conv${c.id === state.currentId && !view ? " selected" : ""}${c.unread && !c.muted ? " unread" : ""}${c.muted ? " muted-conv" : ""}`}
          aria-current={c.id === state.currentId && !view ? "true" : undefined}
          onClick={() => onSelect(c.id)}
        >
          {presence ? (
            <span className="who">
              <Avatar id={other ?? state.me.id} name={label(c)} size={20} />
              <span className={`dot ${presence}`} role="img" aria-label={presence} />
            </span>
          ) : <Icon name={c.isPrivate ? "lock" : "hash"} size={16} />}
          <span className="name">{label(c)}</span>
          {huddlers > 0 && (
            <span className="huddle-mark" role="img" aria-label={`huddle with ${huddlers}`}><Icon name="headphones" size={14} /> {huddlers}</span>
          )}
          {(c.mentions ?? 0) > 0 && <span className="badge mention-badge" aria-label={`${c.mentions} mentions`}>@{c.mentions}</span>}
          {c.unread > 0 && !c.muted && <span className="badge" aria-label={`${c.unread} unread`}>{c.unread}</span>}
        </button>
      </li>
    );
  }

  const section = (kind: "channel" | "dm", title: string, adds: ReactNode) => (
    <>
      <h2>
        <button className="section" aria-expanded={!closed[kind]} onClick={() => setClosed((s) => ({ ...s, [kind]: !s[kind] }))}>
          <Icon name="chevron" size={14} /> {title}
        </button>
      </h2>
      {/* A closed section still shows the conversation you are in, as Slack does. */}
      <ul>{sorted(kind).filter((c) => !closed[kind] || (c.id === state.currentId && !view) || (c.unread > 0 && !c.muted)).map(item)}</ul>
      {!closed[kind] && adds}
    </>
  );

  return (
    <nav className="sidebar" aria-label="Conversations">
      <header className="team"><strong>Techomato</strong></header>
      <div className="sidebar-scroll">
        {askable && (
          <button className="notify-ask" onClick={() => void Notification.requestPermission().then(() => setAskable(canAskNotify()))}>Turn on notifications</button>
        )}
        <ul>
          {VIEWS.map(({ v, label: text, icon }) => (
            <li key={v}>
              <button className={`conv${view === v ? " selected" : ""}${v === "threads" && state.threadsUnread ? " unread" : ""}`} aria-current={view === v ? "true" : undefined} onClick={() => onView(v)}>
                <Icon name={icon} size={16} /><span className="name">{text}</span>
              </button>
            </li>
          ))}
          <li><button className="conv" onClick={onGroups}><Icon name="people" size={16} /><span className="name">People groups</span></button></li>
        </ul>
        {section("channel", "Channels", <>
          <button className="conv add" onClick={onBrowse}><Icon name="search" size={16} /><span className="name">Browse channels</span></button>
          <button className="conv add" onClick={onNewChannel}><Icon name="plus" size={16} /><span className="name">New channel</span></button>
        </>)}
        {section("dm", "Direct messages",
          <button className="conv add" onClick={onNewDM}><Icon name="plus" size={16} /><span className="name">New message</span></button>)}
      </div>
    </nav>
  );
}
