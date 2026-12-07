import { useEffect, useRef, useState, type ReactNode } from "react";
import { conversationLabel, type Conversation, type State } from "../state";
import type { ListKind } from "./ListView";
import Icon, { Avatar } from "./Icon";

const canAskNotify = () => typeof Notification !== "undefined" && Notification.permission === "default";

/** The channel sidebar, as Slack's: workspace name, Threads, then collapsible Channels and Direct messages. */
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
  const [adding, setAdding] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!adding) return;
    menu.current?.querySelector("button")?.focus();
    const onDown = (e: MouseEvent) => !menu.current?.contains(e.target as Node) && setAdding(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAdding(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [adding]);

  const all = [...state.conversations.values()].filter((c) => !c.archivedAt);
  const label = (c: Conversation) => conversationLabel(c, state);
  const sorted = (kind: Conversation["kind"]) => all.filter((c) => c.kind === kind).sort((a, b) => label(a).localeCompare(label(b)));

  function item(c: Conversation) {
    const other = c.kind === "dm" ? c.memberIds.find((id) => id !== state.me.id) : undefined;
    const presence = c.kind === "dm" ? state.presence.get(other ?? state.me.id) ?? "offline" : undefined;
    const huddlers = state.huddles.get(c.id)?.length ?? 0;
    const selected = c.id === state.currentId && !view;
    return (
      <li key={c.id}>
        <button className={`conv${selected ? " selected" : ""}${c.unread && !c.muted ? " unread" : ""}${c.muted ? " muted-conv" : ""}`}
          aria-current={selected ? "true" : undefined} onClick={() => onSelect(c.id)}>
          {presence ? (
            <span className="who">
              <Avatar id={other ?? state.me.id} name={label(c)} size={20} />
              <span className={`dot ${presence}`} role="img" aria-label={presence} />
            </span>
          ) : <Icon name={c.isPrivate ? "lock" : "hash"} size={16} />}
          <span className="name">{label(c)}</span>
          {huddlers > 0 && (
            <span className="huddle-mark" role="img" aria-label={`huddle with ${huddlers}`}><Icon name="headphones" size={14} /></span>
          )}
          {(c.mentions ?? 0) > 0 && <span className="badge" aria-label={`${c.mentions} mentions`}>{c.mentions}</span>}
          {/* Slack counts unread only for DMs; a channel just turns bold. The count stays for screen readers. */}
          {c.unread > 0 && !c.muted && !(c.mentions ?? 0) && (
            <span className={`badge${c.kind === "channel" ? " sr-only" : ""}`} aria-label={`${c.unread} unread`}>{c.unread}</span>
          )}
        </button>
      </li>
    );
  }

  const section = (kind: "channel" | "dm", title: string, extra: ReactNode) => (
    <div className="section">
      <h2>
        <button className="section-toggle" aria-expanded={!closed[kind]} onClick={() => setClosed((s) => ({ ...s, [kind]: !s[kind] }))}>
          <Icon name="chevron" size={14} /> {title}
        </button>
      </h2>
      {/* A closed section still shows the open conversation and unread ones, as Slack does. */}
      <ul>{sorted(kind).filter((c) => !closed[kind] || (c.id === state.currentId && !view) || (c.unread > 0 && !c.muted)).map(item)}</ul>
      {!closed[kind] && extra}
    </div>
  );

  return (
    <nav className="sidebar" aria-label="Conversations">
      <header className="team">
        <strong>Techomato</strong>
        <button className="icon-btn on-dark" aria-label="New message" title="New message" onClick={onNewDM}><Icon name="compose" /></button>
      </header>
      <div className="sidebar-scroll">
        {askable && (
          <button className="notify-ask" onClick={() => void Notification.requestPermission().then(() => setAskable(canAskNotify()))}>
            <Icon name="bell" size={16} /> Turn on notifications
          </button>
        )}
        <ul>
          <li>
            <button className={`conv${view === "threads" ? " selected" : ""}${state.threadsUnread ? " unread" : ""}`} aria-current={view === "threads" ? "true" : undefined} onClick={() => onView("threads")}>
              <Icon name="threads" size={16} /><span className="name">Threads</span>
            </button>
          </li>
          <li><button className="conv" onClick={onGroups}><Icon name="people" size={16} /><span className="name">People groups</span></button></li>
        </ul>
        {section("channel", "Channels", (
          <div className="add-wrap" ref={menu}>
            <button className="conv add" aria-haspopup="menu" aria-expanded={adding} onClick={() => setAdding((v) => !v)}>
              <span className="plus"><Icon name="plus" size={14} /></span><span className="name">Add channels</span>
            </button>
            {adding && (
              <div className="menu" role="menu">
                <button role="menuitem" onClick={() => { setAdding(false); onNewChannel(); }}>Create a new channel</button>
                <button role="menuitem" onClick={() => { setAdding(false); onBrowse(); }}>Browse channels</button>
              </div>
            )}
          </div>
        ))}
        {section("dm", "Direct messages", (
          <button className="conv add" onClick={onNewDM}><span className="plus"><Icon name="plus" size={14} /></span><span className="name">Message a coworker</span></button>
        ))}
      </div>
    </nav>
  );
}
