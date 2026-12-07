import { lazy, Suspense, useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api, type User } from "../api";
import ChannelBrowser from "../components/ChannelBrowser";
import DetailsPanel from "../components/DetailsPanel";
import NewChannel from "../components/NewChannel";
import NewDM from "../components/NewDM";
import Composer from "../components/Composer";
import MessageList from "../components/MessageList";
import QuickSwitcher from "../components/QuickSwitcher";
import TypingIndicator from "../components/TypingIndicator";
import Sidebar from "../components/Sidebar";
import GroupsDialog from "../components/GroupsDialog";
import ListView, { type ListKind } from "../components/ListView";
import ThreadPanel from "../components/ThreadPanel";
import type { ActiveHuddle } from "../components/Huddle";
import IncomingCall from "../components/IncomingCall";
import Icon, { Avatar } from "../components/Icon";

const Huddle = lazy(() => import("../components/Huddle")); // LiveKit is large: load it with the first call
import { connectLive } from "../live";
import { shouldNotify, shouldNotifyReply, showNotification } from "../notify";
import { conversationLabel, initialState, reduce, type Conversation, type Group, type Me, type Message } from "../state";

const NARROW = "(max-width: 700px)"; // keep in step with theme.css

export default function Workspace({ user, onSignedOut }: { user: Me; onSignedOut: () => void }) {
  const [state, dispatch] = useReducer(reduce, user, initialState);
  const [dialog, setDialog] = useState<"browse" | "channel" | "dm" | "switch" | "groups" | null>(null);
  const [view, setView] = useState<ListKind | null>(null); // a cross-conversation list instead of a conversation
  const [thread, setThread] = useState<{ convId: number; parentId: number } | null>(null);
  const [huddle, setHuddle] = useState<ActiveHuddle | null>(null);
  const [huddleOpen, setHuddleOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(NARROW).matches ?? false);
  const [showDetails, setShowDetails] = useState(false); // opened from the header, as in Slack
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Message | null>(null);
  const [chatOpen, setChatOpen] = useState(false); // narrow screens show the list or the chat

  useEffect(() => {
    const mq = window.matchMedia?.(NARROW);
    const onChange = () => setNarrow(mq!.matches);
    mq?.addEventListener("change", onChange);
    return () => mq?.removeEventListener("change", onChange);
  }, []);
  // On a narrow screen showing the list, nothing is open: otherwise the hidden chat marks new messages read.
  const chatVisible = !narrow || chatOpen;
  useEffect(() => {
    if (!chatVisible && state.currentId !== null) dispatch({ type: "select", id: null });
  }, [chatVisible, state.currentId]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const signedOutRef = useRef(onSignedOut);
  signedOutRef.current = onSignedOut;
  const openAt = useRef<(convId: number, parentId?: number) => void>(() => {});
  useEffect(() => {
    const notifyIf = (check: (s: typeof state, m: Message) => boolean) => (m: Message) => {
      const s = stateRef.current;
      const c = s.conversations.get(m.conversationId);
      if (!c || !check(s, m)) return;
      showNotification(s, m, c.kind === "channel" ? `#${c.name}` : conversationLabel(c, s), () => openAt.current(c.id, m.parentId ?? undefined));
    };
    return connectLive(dispatch, () => stateRef.current, () => signedOutRef.current(), notifyIf(shouldNotify), notifyIf(shouldNotifyReply));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog("switch");
      } else if (e.key === "/" && !(e.target instanceof HTMLElement && e.target.closest("input, textarea, select, [contenteditable]"))) {
        e.preventDefault();
        showView("search");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const load = useCallback(() => {
    setLoadError("");
    Promise.all([
      api<User[]>("GET", "/users"), api<Conversation[]>("GET", "/conversations"),
      api<Group[]>("GET", "/groups").catch(() => []), api<unknown[]>("GET", "/threads").catch(() => []),
    ]).then(
      ([users, conversations, groups, threads]) => {
        dispatch({ type: "loaded", users, conversations });
        dispatch({ type: "groups", groups });
        if (threads.length) dispatch({ type: "threadsUnread" });
      },
      (e) => setLoadError(e instanceof Error ? e.message : "Could not load your conversations"),
    );
  }, []);
  useEffect(load, [load]);

  // A message or presence from someone we do not know yet: refetch the people list. Each unknown id is asked about
  // once, so concurrent events coalesce into one request and a deleted user cannot cause a loop.
  const asked = useRef(new Set<number>());
  useEffect(() => {
    if (state.users.size === 0) return;
    const unknown = new Set<number>();
    for (const map of [state.messages, state.buffered])
      for (const list of map.values()) for (const m of list) if (!state.users.has(m.userId) && !asked.current.has(m.userId)) unknown.add(m.userId);
    for (const id of state.presence.keys()) if (!state.users.has(id) && !asked.current.has(id)) unknown.add(id); // a first sign-in shows up as presence
    if (unknown.size === 0) return;
    unknown.forEach((id) => asked.current.add(id));
    api<User[]>("GET", "/users").then((users) => dispatch({ type: "users", users }), () => asked.current.clear());
  }, [state.messages, state.buffered, state.presence, state.users]);

  async function signOut() {
    setError("");
    try {
      await leaveHuddle(); // while still signed in, so the server hears it
      await api("POST", "/auth/logout");
      onSignedOut();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign out");
    }
  }

  /** Opens a conversation (and optionally one of its threads) in the middle pane. */
  const openConversation = (convId: number, parentId?: number) => {
    dispatch({ type: "select", id: convId });
    setView(null);
    setChatOpen(true);
    setThread(parentId ? { convId, parentId } : null);
  };
  openAt.current = openConversation;
  // Create/join: add it to the sidebar, open it and close the dialog.
  const open = (conversation: Conversation) => {
    dispatch({ type: "conversation", conversation });
    openConversation(conversation.id);
    setDialog(null);
  };
  // A list view replaces the conversation, so nothing counts as being read meanwhile.
  function showView(v: ListKind) {
    dispatch({ type: "select", id: null });
    setView(v);
    setThread(null);
    setChatOpen(true);
  }
  const current = state.currentId === null || !chatVisible || view ? undefined : state.conversations.get(state.currentId);
  const openThread = current && thread?.convId === current.id ? thread.parentId : null;
  const side = huddle && huddleOpen ? "huddle" : openThread ? "thread" : current && showDetails ? "details" : null;

  const label = (id: number) => {
    const c = state.conversations.get(id);
    return c ? (c.kind === "channel" ? `#${c.name}` : conversationLabel(c, state)) : "";
  };
  async function startHuddle(convId: number, video: boolean) {
    setError("");
    try {
      if (huddle && huddle.conversationId !== convId) await leaveHuddle();
      const { url, token } = await api<{ url: string; token: string }>("POST", `/conversations/${convId}/huddle/join`);
      setHuddle({ conversationId: convId, url, token, video });
      setHuddleOpen(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join the huddle");
    }
  }
  async function leaveHuddle() {
    const h = huddle;
    setHuddle(null);
    setHuddleOpen(false);
    if (h) await api("POST", `/conversations/${h.conversationId}/huddle/leave`).catch(() => {});
  }
  // Closing the tab tells the server at once, instead of others seeing me in the call for 30 s.
  useEffect(() => {
    if (!huddle) return;
    const onHide = () => void fetch(`${import.meta.env.VITE_API_URL ?? ""}/conversations/${huddle.conversationId}/huddle/leave`, { method: "POST", credentials: "include", keepalive: true });
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, [huddle]);
  const huddleHere = current ? state.huddles.get(current.id) ?? [] : [];
  const declinedBy = huddle && state.declined?.conversationId === huddle.conversationId ? state.users.get(state.declined.userId)?.displayName : undefined;
  const inThisHuddle = !!current && huddle?.conversationId === current.id;
  useEffect(() => setEditing(null), [current?.id]); // an edit belongs to one conversation

  return (
    <div className={`workspace${chatOpen || (narrow && side === "huddle") ? " show-chat" : ""}${narrow && side ? " show-details" : ""}`}>
      <header className="topbar">
        <button className="searchbox" onClick={() => showView("search")}><Icon name="search" size={16} /> Search Techomato</button>
        <span className="me">
          <Avatar id={state.me.id} name={state.me.displayName} size={26} />
          <span className="me-name">{state.me.displayName}</span>
          <button className="ghost" onClick={signOut}>Sign out</button>
        </span>
      </header>
      <Sidebar
        state={state}
        view={view}
        onView={showView}
        onGroups={() => setDialog("groups")}
        onSelect={(id) => openConversation(id)}
        onBrowse={() => setDialog("browse")}
        onNewChannel={() => setDialog("channel")}
        onNewDM={() => setDialog("dm")}
      />
      <main className="pane">
        {error && <p role="alert" className="error">{error}</p>}
        {declinedBy && <p role="status" className="muted">{declinedBy} declined the call.</p>}
        {loadError && (
          <p className="error">
            {loadError} <button onClick={load}>Retry</button>
          </p>
        )}
        {view ? (
          <>
            {narrow && <button className="secondary back" onClick={() => { setView(null); setChatOpen(false); }}>Back</button>}
            <ListView state={state} kind={view} dispatch={dispatch} onOpen={openConversation} onJoined={open} />
          </>
        ) : current ? (
          <>
            <header className="convhead">
              <button className="icon-btn back" aria-label="Back" onClick={() => setChatOpen(false)}><Icon name="back" /></button>
              <div className="title">
                <h1>
                  {current.kind === "channel" && <Icon name={current.isPrivate ? "lock" : "hash"} />}
                  {current.kind === "channel" ? <span className="sr-only">#</span> : null}
                  {current.kind === "channel" ? current.name : conversationLabel(current, state)}
                </h1>
                {current.topic && <span className="muted topic">{current.topic}</span>}
              </div>
              <span className="members" title="Members">
                <span className="faces" aria-hidden="true">
                  {current.memberIds.slice(0, 3).map((id) => <Avatar key={id} id={id} name={state.users.get(id)?.displayName ?? "?"} size={22} />)}
                </span>
                <span className="muted">{current.memberIds.length} members</span>
              </span>
              {state.me.features?.huddles && !current.archivedAt && (inThisHuddle ? (
                <button className="tool on" onClick={() => setHuddleOpen(true)}><Icon name="headphones" /> Show huddle</button>
              ) : (
                <>
                  <button className={`tool${huddleHere.length ? " live" : ""}`} onClick={() => void startHuddle(current.id, false)}>
                    <Icon name="headphones" /> {huddleHere.length ? `Join huddle (${huddleHere.length})` : "Start huddle"}
                  </button>
                  {!huddleHere.length && <button className="tool" onClick={() => void startHuddle(current.id, true)}><Icon name="video" /> Video call</button>}
                </>
              ))}
              <button className="icon-btn" aria-label="Details" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}><Icon name="info" /></button>
            </header>
            <MessageList key={current.id} state={state} conv={current} dispatch={dispatch} onEdit={setEditing} onReply={(m) => setThread({ convId: current.id, parentId: m.id })} />
            <TypingIndicator state={state} conversationId={current.id} />
            <Composer key={`c${current.id}`} state={state} conv={current} dispatch={dispatch} editing={editing?.conversationId === current.id ? editing : null} onEdit={setEditing} />
          </>
        ) : (
          !loadError && <p className="muted empty">Select a conversation.</p>
        )}
      </main>
      {huddle && (
        <Suspense fallback={<p className="huddle-dock" role="status">Connecting to the huddle…</p>}>
          <Huddle key={huddle.token} active={huddle} title={label(huddle.conversationId)} expanded={side === "huddle"}
            onExpand={() => setHuddleOpen(true)} onMinimize={() => setHuddleOpen(false)} onLeave={() => void leaveHuddle()} onError={setError} />
        </Suspense>
      )}
      {state.ring && huddle?.conversationId !== state.ring.conversationId && (
        <IncomingCall state={state}
          onJoin={() => {
            const id = state.ring!.conversationId;
            dispatch({ type: "ring/clear" });
            openConversation(id);
            void startHuddle(id, false);
          }}
          onDecline={() => {
            void api("POST", `/conversations/${state.ring!.conversationId}/huddle/decline`).catch(() => {});
            dispatch({ type: "ring/clear" });
          }}
          onTimeout={() => dispatch({ type: "ring/clear" })} />
      )}
      {side === "thread" && current && (
        <ThreadPanel key={openThread} state={state} conv={current} parentId={openThread!} dispatch={dispatch} onClose={() => setThread(null)} />
      )}
      {side === "details" && current && (
        <DetailsPanel
          key={current.id}
          state={state}
          conv={current}
          onUpdated={(conversation) => dispatch({ type: "conversation", conversation })}
          onGone={(id) => dispatch({ type: "conversation/removed", id })}
          onBack={narrow ? () => setShowDetails(false) : undefined}
        />
      )}
      {dialog === "browse" && (
        <ChannelBrowser joinedIds={new Set(state.conversations.keys())} onJoined={open} onClose={() => setDialog(null)} />
      )}
      {dialog === "groups" && <GroupsDialog state={state} dispatch={dispatch} onClose={() => setDialog(null)} />}
      {dialog === "switch" && <QuickSwitcher state={state} onOpen={open} onClose={() => setDialog(null)} />}
      {dialog === "channel" && <NewChannel onCreated={open} onClose={() => setDialog(null)} />}
      {dialog === "dm" && <NewDM me={state.me} users={[...state.users.values()]} onCreated={open} onClose={() => setDialog(null)} />}
    </div>
  );
}
