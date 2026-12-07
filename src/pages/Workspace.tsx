import { useCallback, useEffect, useReducer, useRef, useState } from "react";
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
import { connectLive } from "../live";
import { conversationLabel, initialState, reduce, type Conversation, type Me, type Message } from "../state";

const NARROW = "(max-width: 700px)"; // keep in step with theme.css

export default function Workspace({ user, onSignedOut }: { user: Me; onSignedOut: () => void }) {
  const [state, dispatch] = useReducer(reduce, user, initialState);
  const [dialog, setDialog] = useState<"browse" | "channel" | "dm" | "switch" | null>(null);
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(NARROW).matches ?? false);
  const [showDetails, setShowDetails] = useState(!narrow);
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
  useEffect(() => connectLive(dispatch, () => stateRef.current, () => signedOutRef.current()), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog("switch");
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const load = useCallback(() => {
    setLoadError("");
    Promise.all([api<User[]>("GET", "/users"), api<Conversation[]>("GET", "/conversations")]).then(
      ([users, conversations]) => dispatch({ type: "loaded", users, conversations }),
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
      await api("POST", "/auth/logout");
      onSignedOut();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not sign out");
    }
  }

  // Create/join: add it to the sidebar, open it and close the dialog.
  const open = (conversation: Conversation) => {
    dispatch({ type: "conversation", conversation });
    dispatch({ type: "select", id: conversation.id });
    setChatOpen(true);
    setDialog(null);
  };
  const current = state.currentId === null || !chatVisible ? undefined : state.conversations.get(state.currentId);
  useEffect(() => setEditing(null), [current?.id]); // an edit belongs to one conversation

  return (
    <div className={`workspace${chatOpen ? " show-chat" : ""}${narrow && showDetails ? " show-details" : ""}`}>
      <Sidebar
        state={state}
        onSelect={(id) => {
          dispatch({ type: "select", id });
          setChatOpen(true);
        }}
        onBrowse={() => setDialog("browse")}
        onNewChannel={() => setDialog("channel")}
        onNewDM={() => setDialog("dm")}
        onSignOut={signOut}
      />
      <main className="pane">
        {error && <p role="alert" className="error">{error}</p>}
        {loadError && (
          <p className="error">
            {loadError} <button onClick={load}>Retry</button>
          </p>
        )}
        {current ? (
          <>
            <header className="convhead">
              <button className="secondary back" onClick={() => setChatOpen(false)}>Back</button>
              <h1>{current.kind === "channel" ? `#${current.name}` : conversationLabel(current, state)}</h1>
              {current.topic && <span className="muted">{current.topic}</span>}
              <span className="muted">{current.memberIds.length} members</span>
              <button className="secondary" aria-expanded={showDetails} onClick={() => setShowDetails((v) => !v)}>Details</button>
            </header>
            <MessageList key={current.id} state={state} conv={current} dispatch={dispatch} onEdit={setEditing} />
            <TypingIndicator state={state} conversationId={current.id} />
            <Composer key={`c${current.id}`} state={state} conv={current} dispatch={dispatch} editing={editing?.conversationId === current.id ? editing : null} onEdit={setEditing} />
          </>
        ) : (
          !loadError && <p className="muted">Select a conversation.</p>
        )}
      </main>
      {current && showDetails && (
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
      {dialog === "switch" && <QuickSwitcher state={state} onOpen={open} onClose={() => setDialog(null)} />}
      {dialog === "channel" && <NewChannel onCreated={open} onClose={() => setDialog(null)} />}
      {dialog === "dm" && <NewDM me={state.me} users={[...state.users.values()]} onCreated={open} onClose={() => setDialog(null)} />}
    </div>
  );
}
