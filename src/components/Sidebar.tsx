import { useRef, useState, type Dispatch, type FormEvent, type ReactNode } from "react";
import { api } from "../api";
import { conversationLabel, statusOf, type Action, type Conversation, type Section, type State } from "../state";
import Dialog from "./Dialog";
import { ask } from "./Confirm";
import type { View } from "./ListView";
import Icon, { Avatar } from "./Icon";
import { useMenu } from "../a11y";
import { useDrafts } from "../drafts";

const canAskNotify = () => typeof Notification !== "undefined" && Notification.permission === "default";

/** Where a conversation sits in the sidebar: Starred, one of my own sections, Channels or Direct messages. */
type Place = "starred" | "channel" | "dm" | `s${number}`;
function placeOf(state: State, c: Conversation): Place {
  if (c.starred) return "starred";
  if (c.sectionId != null && state.sections.some((s) => s.id === c.sectionId)) return `s${c.sectionId}`;
  return c.kind;
}
const places = (state: State): Place[] => ["starred", ...state.sections.map((s) => `s${s.id}` as const), "channel", "dm"];

/** Conversations in sidebar order: Starred, my own sections, Channels, then Direct messages, each A–Z. Alt+↑/↓ walk this. */
export function sidebarOrder(state: State): Conversation[] {
  const all = [...state.conversations.values()].filter((c) => !c.archivedAt);
  const label = (c: Conversation) => conversationLabel(c, state);
  return places(state).flatMap((p) => all.filter((c) => placeOf(state, c) === p).sort((a, b) => label(a).localeCompare(label(b))));
}

/** The channel sidebar, as Slack's: workspace name, Threads, then collapsible Channels and Direct messages. */
export default function Sidebar({ state, dispatch, view, onView, onGroups, onSelect, onBrowse, onNewChannel, onNewDM }: {
  state: State;
  dispatch: Dispatch<Action>;
  view: View | null;
  onView: (v: View) => void;
  onGroups: () => void;
  onSelect: (id: number) => void;
  onBrowse: () => void;
  onNewChannel: () => void;
  onNewDM: () => void;
}) {
  const [askable, setAskable] = useState(canAskNotify);
  const [closed, setClosed] = useState<Partial<Record<Place, boolean>>>({});
  // the right-click (or Shift+F10) menu of one conversation, the ⋯ menu of one section, and the name dialog
  const [moving, setMoving] = useState<number | null>(null);
  const moveMenu = useRef<HTMLLIElement>(null);
  useMenu(moveMenu, moving !== null, () => {
    document.querySelector<HTMLElement>(`[data-conv="${moving}"]`)?.focus();
    setMoving(null);
  });
  const [sectionMenu, setSectionMenu] = useState<number | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  useMenu(sectionRef, sectionMenu !== null, () => setSectionMenu(null));
  const [naming, setNaming] = useState<{ section?: Section; move?: number } | null>(null);
  const [error, setError] = useState("");
  const run = async (f: () => Promise<unknown>, failed: string) => {
    setError("");
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : failed);
    }
  };
  // A moved row is drawn again in its new section: keep keyboard focus on it.
  const focusConv = (id: number) => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-conv="${id}"]`)?.focus());
  const moveTo = (c: Conversation, sectionId: number | null) =>
    run(async () => {
      await api("PUT", `/conversations/${c.id}/section`, { sectionId });
      dispatch({ type: "conversation", conversation: { ...c, sectionId } });
      focusConv(c.id);
    }, "Could not move the conversation");
  const saveName = (name: string) =>
    run(async () => {
      const editing = naming?.section;
      if (editing) {
        const s = await api<Section>("PATCH", `/sections/${editing.id}`, { name });
        dispatch({ type: "sections", sections: state.sections.map((x) => (x.id === s.id ? s : x)) });
      } else {
        const s = await api<Section>("POST", "/sections", { name });
        dispatch({ type: "sections", sections: [...state.sections, s] });
        const c = naming?.move !== undefined ? state.conversations.get(naming.move) : undefined;
        if (c) await moveTo(c, s.id); // "New section…" from a conversation's menu takes the conversation along
      }
      setNaming(null);
    }, "Could not save the section");
  const removeSection = (s: Section) =>
    run(async () => {
      if (!(await ask("Delete section", `Delete the section "${s.name}"? Its conversations go back to Channels and Direct messages.`, "Delete"))) return;
      await api("DELETE", `/sections/${s.id}`);
      dispatch({ type: "sections", sections: state.sections.filter((x) => x.id !== s.id) });
      for (const c of state.conversations.values()) if (c.sectionId === s.id) dispatch({ type: "conversation", conversation: { ...c, sectionId: null } });
    }, "Could not delete the section");
  const drafts = useDrafts();
  const drafted = new Set(drafts.filter((d) => !d.parentId).map((d) => d.convId));
  const [adding, setAdding] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  useMenu(menu, adding, () => setAdding(false));

  const order = sidebarOrder(state);
  const label = (c: Conversation) => conversationLabel(c, state);
  const sorted = (p: Place) => order.filter((c) => placeOf(state, c) === p);
  const unreadCount = order.filter((c) => c.unread > 0 && !c.muted).length;

  function item(c: Conversation) {
    const other = c.kind === "dm" ? c.memberIds.find((id) => id !== state.me.id) : undefined;
    const presence = c.kind === "dm" ? state.presence.get(other ?? state.me.id) ?? "offline" : undefined;
    const huddlers = state.huddles.get(c.id)?.length ?? 0;
    const selected = c.id === state.currentId && !view;
    const others = state.sections.filter((s) => s.id !== c.sectionId);
    return (
      <li key={c.id} ref={moving === c.id ? moveMenu : undefined} className="conv-li">
        <button className={`conv${selected ? " selected" : ""}${c.unread && !c.muted ? " unread" : ""}${c.muted ? " muted-conv" : ""}`}
          data-conv={c.id} aria-current={selected ? "true" : undefined} onClick={() => onSelect(c.id)}
          onContextMenu={(e) => { e.preventDefault(); setMoving(c.id); }}
          onKeyDown={(e) => { if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) { e.preventDefault(); setMoving(c.id); } }}>
          {presence ? (
            <span className="who">
              <Avatar id={other ?? state.me.id} name={label(c)} size={20} />
              <span className={`dot ${presence}`} role="img" aria-label={presence} />
            </span>
          ) : <Icon name={c.isPrivate ? "lock" : "hash"} size={16} />}
          <span className="name">{label(c)}</span>
          {other !== undefined && statusOf(state.users.get(other))?.emoji && (
            <span className="status-emoji" aria-hidden="true">{statusOf(state.users.get(other))!.emoji}</span>
          )}
          {drafted.has(c.id) && !selected && <span className="draft-mark" role="img" aria-label="draft"><Icon name="edit" size={14} /></span>}
          {huddlers > 0 && (
            <span className="huddle-mark" role="img" aria-label={`huddle with ${huddlers}`}><Icon name="headphones" size={14} /></span>
          )}
          {(c.mentions ?? 0) > 0 && <span className="badge" aria-label={`${c.mentions} mentions`}>{c.mentions}</span>}
          {/* Slack counts unread only for DMs; a channel just turns bold. The count stays for screen readers. */}
          {c.unread > 0 && !c.muted && !(c.mentions ?? 0) && (
            <span className={`badge${c.kind === "channel" ? " sr-only" : ""}`} aria-label={`${c.unread} unread`}>{c.unread}</span>
          )}
        </button>
        {moving === c.id && (
          <div className="menu move-menu" role="menu" aria-label={`Move ${label(c)}`}>
            <p className="menu-title">Move to…</p>
            {others.map((s) => <button key={s.id} role="menuitem" onClick={() => { setMoving(null); void moveTo(c, s.id); }}>{s.name}</button>)}
            <button role="menuitem" onClick={() => { setMoving(null); setNaming({ move: c.id }); }}>New section…</button>
            {c.sectionId != null && <button role="menuitem" onClick={() => { setMoving(null); void moveTo(c, null); }}>Remove from section</button>}
          </div>
        )}
      </li>
    );
  }

  const section = (kind: Place, title: string, extra: ReactNode, own?: Section) => (
    <div className="section" key={kind}>
      <h2 className="section-head">
        <button className="section-toggle" aria-expanded={!closed[kind]} onClick={() => setClosed((s) => ({ ...s, [kind]: !s[kind] }))}>
          <Icon name="chevron" size={14} /> {title}
        </button>
        {own && (
          <div className="section-tools" ref={sectionMenu === own.id ? sectionRef : undefined}>
            <button className="icon-btn on-side" aria-label={`Options for ${own.name}`} aria-haspopup="menu" aria-expanded={sectionMenu === own.id}
              onClick={() => setSectionMenu((v) => (v === own.id ? null : own.id))}><Icon name="dots" size={14} /></button>
            {sectionMenu === own.id && (
              <div className="menu" role="menu">
                <button role="menuitem" onClick={() => { setSectionMenu(null); setNaming({ section: own }); }}>Rename section</button>
                <button role="menuitem" className="danger-item" onClick={() => { setSectionMenu(null); void removeSection(own); }}>Delete section</button>
              </div>
            )}
          </div>
        )}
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
            <button className={`conv${view === "unreads" ? " selected" : ""}${unreadCount ? " unread" : ""}`} aria-current={view === "unreads" ? "true" : undefined} onClick={() => onView("unreads")}>
              <Icon name="inbox" size={16} /><span className="name">All unreads</span>
            </button>
          </li>
          <li>
            <button className={`conv${view === "threads" ? " selected" : ""}${state.threadsUnread ? " unread" : ""}`} aria-current={view === "threads" ? "true" : undefined} onClick={() => onView("threads")}>
              <Icon name="threads" size={16} /><span className="name">Threads</span>
            </button>
          </li>
          <li>
            <button className={`conv${view === "drafts" ? " selected" : ""}`} aria-current={view === "drafts" ? "true" : undefined} onClick={() => onView("drafts")}>
              <Icon name="send" size={16} /><span className="name">Drafts &amp; sent</span>
              {drafts.length > 0 && <span className="count muted" aria-label={`${drafts.length} drafts`}>{drafts.length}</span>}
            </button>
          </li>
          <li><button className="conv" onClick={onGroups}><Icon name="people" size={16} /><span className="name">People groups</span></button></li>
        </ul>
        {sorted("starred").length > 0 && section("starred", "Starred", null)}
        {state.sections.map((s) => section(`s${s.id}`, s.name, sorted(`s${s.id}`).length ? null : <p className="section-empty">{window.matchMedia?.("(hover: none)").matches ? "Open a conversation's details to move it here." : "Right-click a conversation to move it here."}</p>, s))}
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
        <button className="conv add new-section" onClick={() => setNaming({})}><span className="plus"><Icon name="plus" size={14} /></span><span className="name">Create a section</span></button>
        {error && <p role="alert" className="error sidebar-error">{error}</p>}
      </div>
      {naming && <SectionName section={naming.section} onSave={(n) => void saveName(n)} onClose={() => { if (naming.move !== undefined) focusConv(naming.move); setNaming(null); }} />}
    </nav>
  );
}

/** Name a new section, or rename one. */
function SectionName({ section, onSave, onClose }: { section?: Section; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(section?.name ?? "");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) onSave(name.trim());
  };
  return (
    <Dialog title={section ? "Rename section" : "Create a section"} onClose={onClose}>
      <form className="plain-form" onSubmit={submit}>
        <label>Name<input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="e.g. Projects" /></label>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={!name.trim()}>{section ? "Save" : "Create"}</button>
        </div>
      </form>
    </Dialog>
  );
}
