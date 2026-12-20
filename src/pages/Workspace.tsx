import { lazy, Suspense, useCallback, useEffect, useReducer, useRef, useState } from "react";
import { api, type User } from "../api";
import ChannelBrowser from "../components/ChannelBrowser";
import DetailsPanel, { type DetailsTab } from "../components/DetailsPanel";
import NewChannel from "../components/NewChannel";
import NewDM from "../components/NewDM";
import Composer from "../components/Composer";
import MessageList from "../components/MessageList";
import QuickSwitcher from "../components/QuickSwitcher";
import TypingIndicator from "../components/TypingIndicator";
import Sidebar from "../components/Sidebar";
import GroupsDialog from "../components/GroupsDialog";
import ListView, { type ListKind, type View } from "../components/ListView";
import { LastSeen, PeopleView, ProfileCard, ProfileDialog } from "../components/Profile";
import { DmsView, DraftsView, FilesView, ShortcutsDialog, UnreadsView } from "../components/Views";
import BookmarksBar from "../components/Bookmarks";
import { ConfirmHost } from "../components/Confirm";
import WhenDialog from "../components/WhenDialog";
import { sidebarOrder } from "../components/Sidebar";
import { OpenProfile, People, pausePresets, whenText } from "../context";
import { clearDrafts, setDraftOwner } from "../drafts";
import ThreadPanel from "../components/ThreadPanel";
import type { ActiveHuddle } from "../components/Huddle";
import IncomingCall from "../components/IncomingCall";
import Preferences from "../components/Preferences";
import Icon, { Avatar, type IconName } from "../components/Icon";

const Huddle = lazy(() => import("../components/Huddle")); // LiveKit is large: load it with the first call
import { connectLive } from "../live";
import { playSound } from "../sounds";
import { useMenu } from "../a11y";
import { shouldNotify, shouldNotifyReply, showNotification } from "../notify";
import { conversationLabel, dotOf, initialState, pausedNow, reduce, statusOf, type Conversation, type Group, type Me, type Message, type Section } from "../state";

const NARROW = "(max-width: 700px)"; // keep in step with theme.css

export default function Workspace({ user, onSignedOut }: { user: Me; onSignedOut: () => void }) {
  setDraftOwner(user.id); // before any composer reads its draft
  const [state, dispatch] = useReducer(reduce, user, initialState);
  const [dialog, setDialog] = useState<"browse" | "channel" | "dm" | "switch" | "groups" | "prefs" | "profile" | "shortcuts" | "pause" | null>(null);
  const [view, setView] = useState<View | null>(null); // a cross-conversation list instead of a conversation
  const [profileId, setProfileId] = useState<number | null>(null); // whose profile card is open
  const [jumpTo, setJumpTo] = useState<number | null>(null); // a linked message to scroll to
  const [reminder, setReminder] = useState<Message | null>(null); // a reminder that just went off
  const [thread, setThread] = useState<{ convId: number; parentId: number } | null>(null);
  const [huddle, setHuddle] = useState<ActiveHuddle | null>(null);
  const [huddleOpen, setHuddleOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia?.(NARROW).matches ?? false);
  const [details, setDetails] = useState<DetailsTab | null>(null); // the channel details modal and its tab
  const [youOpen, setYouOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  useMenu(moreRef, moreOpen, () => setMoreOpen(false));
  const youRef = useRef<HTMLDivElement>(null);
  useMenu(youRef, youOpen, () => setYouOpen(false));
  const [loadError, setLoadError] = useState("");
  const [loaded, setLoaded] = useState(false);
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
      if (!c || !check(s, m) || pausedNow(s.me)) return; // paused notifications: no sound, no pop-up
      playSound("message"); // same rule as the notification: the conversation's "Notify me about" setting
      showNotification(s, m, c.kind === "channel" ? `#${c.name}` : conversationLabel(c, s), () => openAt.current(c.id, m.parentId ?? undefined));
    };
    const onReminder = (m: Message) => {
      setReminder(m);
      const s = stateRef.current;
      if (pausedNow(s.me)) return;
      playSound("message");
      showNotification(s, m, "Reminder", () => openAt.current(m.conversationId, m.parentId ?? undefined));
    };
    return connectLive(dispatch, () => stateRef.current, () => signedOutRef.current(), notifyIf(shouldNotify), notifyIf(shouldNotifyReply), onReminder);
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && !!e.target.closest("input, textarea, select, [contenteditable]");
      if ((e.ctrlKey || e.metaKey) && e.key === "/") {
        e.preventDefault();
        setDialog("shortcuts");
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        showViewRef.current("unreads");
      } else if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        // Alt+↑/↓: the conversation above or below in the sidebar; with Shift, the next one with unread messages.
        e.preventDefault();
        const s = stateRef.current;
        const order = sidebarOrder(s);
        const step = e.key === "ArrowUp" ? -1 : 1;
        const at = order.findIndex((c) => c.id === s.currentId);
        for (let i = (at < 0 ? (step > 0 ? -1 : order.length) : at) + step; i >= 0 && i < order.length; i += step) {
          if (e.shiftKey && !(order[i].unread > 0 && !order[i].muted)) continue;
          openAt.current(order[i].id);
          break;
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDialog("switch");
      } else if (e.key === "/" && !typing) {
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
      api<Section[]>("GET", "/sections").catch(() => []),
    ]).then(
      ([users, conversations, groups, threads, sections]) => {
        dispatch({ type: "sections", sections });
        dispatch({ type: "loaded", users, conversations });
        setLoaded(true);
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
      clearDrafts();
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
    setHuddleOpen(false); // an open huddle covers the conversation: going somewhere shrinks it to its bar
  };
  openAt.current = openConversation;
  // Create/join: add it to the sidebar, open it and close the dialog.
  const open = (conversation: Conversation) => {
    dispatch({ type: "conversation", conversation });
    openConversation(conversation.id);
    setDialog(null);
  };
  // A list view replaces the conversation, so nothing counts as being read meanwhile.
  function showView(v: View) {
    dispatch({ type: "select", id: null });
    setView(v);
    setThread(null);
    setChatOpen(true);
    setHuddleOpen(false);
  }
  const current = state.currentId === null || !chatVisible || view ? undefined : state.conversations.get(state.currentId);
  const openThread = current && thread?.convId === current.id ? thread.parentId : null;
  const side = huddle && huddleOpen ? "huddle" : openThread ? "thread" : null;
  const huddleConv = huddle ? state.conversations.get(huddle.conversationId) : undefined;

  // The page address follows what is open (#/c/12, #/c/12/t/345, #/mentions, #/), so the phone's Back button,
  // the browser's Back and Forward, a reload and a shared link all land in the right place.
  const route = view ? `#/${view}` : current ? `#/c/${current.id}${openThread ? `/t/${openThread}` : ""}` : "#/";
  const pause = async (until: Date | null) => {
    setError("");
    try {
      dispatch({ type: "user", user: await api<User>("PATCH", "/me", { pausedUntil: until?.toISOString() ?? null }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change notifications");
    }
  };
  const setAway = async (away: boolean) => {
    setError("");
    try {
      dispatch({ type: "user", user: await api<User>("PATCH", "/me", { awayManual: away }) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change your status");
    }
  };
  const messageUser = async (userId: number) => {
    setError("");
    try {
      open(await api<Conversation>("POST", "/dms", { userIds: [userId] }));
      setProfileId(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the conversation");
    }
  };
  const showViewRef = useRef(showView);
  showViewRef.current = showView;
  const applyRoute = useCallback((hash: string) => {
    const c = /^#\/c\/(\d+)(?:\/t\/(\d+)|\/m\/(\d+))?$/.exec(hash);
    const v = /^#\/(threads|mentions|saved|search|people|drafts|unreads|dms|files)$/.exec(hash);
    if (c && stateRef.current.conversations.has(Number(c[1]))) {
      openAt.current(Number(c[1]), c[2] ? Number(c[2]) : undefined);
      if (c[3]) setJumpTo(Number(c[3])); // a link to one message: scroll to it
    } else if (v) showViewRef.current(v[1] as View);
    else {
      setView(null);
      setThread(null);
      setChatOpen(false);
    }
  }, []);
  const firstHash = useRef(location.hash); // read before anything rewrites it
  const [routed, setRouted] = useState(false);
  useEffect(() => {
    if (!loaded || routed) return;
    if (firstHash.current && firstHash.current !== "#/") applyRoute(firstHash.current);
    setRouted(true);
  }, [loaded, routed, applyRoute]);
  // The tab title says where you are and how many mentions and DMs wait, as Slack's does: "(3) #general · Techomato Connect".
  const waiting = [...state.conversations.values()].reduce((n, c) => n + (c.archivedAt || c.muted ? 0 : (c.mentions ?? 0) + (c.kind === "dm" ? c.unread : 0)), 0);
  const place = view ? { threads: "Threads", mentions: "Activity", saved: "Later", search: "Search", people: "People", drafts: "Drafts & sent", unreads: "All unreads", dms: "Direct messages", files: "Files" }[view] : current ? (current.kind === "channel" ? `#${current.name}` : conversationLabel(current, state)) : "";
  useEffect(() => {
    document.title = `${waiting ? `(${waiting}) ` : ""}${place ? `${place} · ` : ""}Techomato Connect`;
  }, [waiting, place]);
  useEffect(() => () => void (document.title = "Techomato Connect"), []);
  const replaceNext = useRef(true); // the first address, and one fixed up after Back, replace instead of adding a step
  const [pops, setPops] = useState(0); // re-checks the address after Back even when the screen does not change
  useEffect(() => {
    const onPop = () => {
      replaceNext.current = true;
      applyRoute(location.hash);
      setPops((n) => n + 1);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [applyRoute]);
  useEffect(() => {
    if (!routed) return;
    if (location.hash !== route) history[replaceNext.current ? "replaceState" : "pushState"](null, "", route);
    replaceNext.current = false;
  }, [route, routed, pops]);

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
  useEffect(() => {
    setEditing(null); // an edit belongs to one conversation
    setDetails(null);
  }, [current?.id]);
  const star = async (c: Conversation) => {
    setError("");
    try {
      const next = await api<Conversation>("PATCH", `/conversations/${c.id}/prefs`, { starred: !c.starred });
      dispatch({ type: "prefs", conversationId: c.id, notify: next.notify, muted: !!next.muted, starred: !!next.starred });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not star the conversation");
    }
  };
  const myStatus = statusOf(state.users.get(state.me.id) ?? state.me);
  const paused = pausedNow(state.me);
  const myPresence = dotOf(state, state.me.id, "online") === "huddle" ? "huddle" : state.me.awayManual ? "away" : state.presence.get(state.me.id) ?? "online";

  const mentionCount = [...state.conversations.values()].reduce((n, c) => n + (c.archivedAt ? 0 : c.mentions ?? 0), 0);
  const goHome = () => {
    setView(null);
    if (narrow) setChatOpen(false);
  };
  const dmUnread = [...state.conversations.values()].reduce((n, c) => n + (c.kind === "dm" && !c.muted ? c.unread : 0), 0);
  const railItem = (name: string, icon: IconName, active: boolean, onClick: () => void, badge = 0, badgeWord = "mentions") => (
    <button className={`rail-item${active ? " active" : ""}`} aria-current={active ? "page" : undefined} onClick={onClick}>
      <span className="rail-icon"><Icon name={icon} size={20} />{badge > 0 && <span className="badge" aria-label={`${badge} ${badgeWord}`}>{badge}</span>}</span>
      <span className="rail-label">{name}</span>
    </button>
  );

  return (
    <People.Provider value={state.users}>
    <OpenProfile.Provider value={setProfileId}>
    <div className={`workspace${chatOpen || (narrow && side === "huddle") ? " show-chat" : ""}${narrow && side ? " show-details" : ""}`}>
      <header className="topbar">
        <span className="brand topbar-brand"><img className="brand-mark" src="/favicon.svg" alt="" width={28} height={28} /><span className="topbar-name">techomato <span className="lp-product">connect</span></span></span>
        <button className="searchbox" onClick={() => showView("search")}><Icon name="search" size={15} /> Search Techomato</button>
      </header>
      <nav className="rail" aria-label="Workspace">
        {railItem("Home", "home", !view || view === "threads", goHome)}
        {railItem("DMs", "message", view === "dms", () => showView("dms"), dmUnread, "unread DMs")}
        {railItem("Activity", "bell", view === "mentions", () => showView("mentions"), mentionCount)}
        {railItem("Later", "bookmark", view === "saved", () => showView("saved"))}
        <div className="rail-more" ref={moreRef}>
          <button className={`rail-item${view === "files" || view === "people" ? " active" : ""}`} aria-haspopup="menu" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
            <span className="rail-icon"><Icon name="dots" size={20} /></span>
            <span className="rail-label">More</span>
          </button>
          {moreOpen && (
            <div className="menu more-menu" role="menu">
              <button role="menuitem" onClick={() => { setMoreOpen(false); showView("files"); }}><Icon name="file" size={16} /> Files</button>
              <button role="menuitem" onClick={() => { setMoreOpen(false); showView("people"); }}><Icon name="user" size={16} /> People</button>
            </div>
          )}
        </div>
        <div className="you" ref={youRef}>
          <button className="you-btn" aria-label="You" aria-haspopup="menu" aria-expanded={youOpen} onClick={() => setYouOpen((v) => !v)}>
            <Avatar id={state.me.id} name={state.me.displayName} size={36} />
            <span className={`dot ${myPresence}`} aria-hidden="true" />
            {paused && <span className="zzz" aria-hidden="true">z</span>}
          </button>
          {youOpen && (
            <div className="menu you-menu" role="menu">
              <div className="you-head">
                <Avatar id={state.me.id} name={state.me.displayName} size={36} />
                <span><strong>{state.me.displayName}</strong><span className="muted"><span className={`dot ${myPresence}`} aria-hidden="true" /> {myPresence === "huddle" ? "In a huddle" : myPresence === "away" ? "Away" : "Active"}</span></span>
              </div>
              <button role="menuitem" className="status-item" onClick={() => { setYouOpen(false); setDialog("profile"); }}>
                {myStatus ? <><span aria-hidden="true">{myStatus.emoji}</span> {myStatus.text || "Update your status"}</> : <><Icon name="smile" size={16} /> Update your status</>}
              </button>
              <hr />
              <button role="menuitem" onClick={() => { setYouOpen(false); void setAway(!state.me.awayManual); }}>
                {state.me.awayManual ? "Set yourself as active" : "Set yourself as away"}
              </button>
              {paused ? (
                <button role="menuitem" onClick={() => { setYouOpen(false); void pause(null); }}>Resume notifications <span className="muted">(paused until {whenText(state.me.pausedUntil!)})</span></button>
              ) : (
                <button role="menuitem" onClick={() => { setYouOpen(false); setDialog("pause"); }}>Pause notifications</button>
              )}
              <hr />
              <button role="menuitem" onClick={() => { setYouOpen(false); setProfileId(state.me.id); }}>Profile</button>
              <button role="menuitem" onClick={() => { setYouOpen(false); setDialog("prefs"); }}>Preferences</button>
              <button role="menuitem" className="shortcuts-item" onClick={() => { setYouOpen(false); setDialog("shortcuts"); }}>Keyboard shortcuts</button>
              <hr />
              <button role="menuitem" onClick={() => { setYouOpen(false); void signOut(); }}>Sign out</button>
            </div>
          )}
        </div>
      </nav>
      <Sidebar
        state={state}
        dispatch={dispatch}
        view={view}
        onView={showView}
        onGroups={() => setDialog("groups")}
        onSelect={(id) => openConversation(id)}
        onBrowse={() => setDialog("browse")}
        onNewChannel={() => setDialog("channel")}
        onNewDM={() => setDialog("dm")}
      />
      <main className="pane">
        {error && <p role="alert" className="error banner">{error}</p>}
        {declinedBy && <p role="status" className="muted banner">{declinedBy} declined the call.</p>}
        {reminder && (
          <p role="status" className="banner reminder-banner">
            <Icon name="clock" size={16} /> Reminder: <span className="snippet">{reminder.body.slice(0, 120)}</span>
            <button className="secondary small" onClick={() => { setReminder(null); openConversation(reminder.conversationId, reminder.parentId ?? undefined); }}>View</button>
            <button className="icon-btn" aria-label="Dismiss reminder" onClick={() => setReminder(null)}><Icon name="close" size={14} /></button>
          </p>
        )}
        {loadError && (
          <p className="error banner">
            {loadError} <button className="secondary" onClick={load}>Retry</button>
          </p>
        )}
        {view ? (
          <>
            {narrow && <button className="icon-btn back list-back" aria-label="Back" onClick={() => { setView(null); setChatOpen(false); }}><Icon name="back" /></button>}
            {view === "people" ? <PeopleView state={state} onProfile={setProfileId} />
              : view === "files" ? <FilesView state={state} onOpen={(c, m) => { openConversation(c); setJumpTo(m); }} />
              : view === "dms" ? <DmsView state={state} onOpen={(id) => openConversation(id)} onNew={() => setDialog("dm")} />
              : view === "drafts" ? <DraftsView state={state} onOpen={openConversation} />
              : view === "unreads" ? <UnreadsView state={state} dispatch={dispatch} onOpen={(id) => openConversation(id)} />
              : <ListView state={state} kind={view as ListKind} dispatch={dispatch} onOpen={openConversation} onJoined={open} />}
          </>
        ) : current ? (
          <>
            <header className="convhead">
              <button className="icon-btn back" aria-label="Back" onClick={() => setChatOpen(false)}><Icon name="back" /></button>
              <h1>
                <button className="channel-title" aria-haspopup="dialog" aria-label={current.kind === "channel" ? `#${current.name}` : conversationLabel(current, state)} onClick={() => setDetails("about")}>
                  {current.kind === "channel" ? (
                    <><Icon name={current.isPrivate ? "lock" : "hash"} size={18} /><span className="sr-only">#</span>{current.name}</>
                  ) : (
                    <><Avatar id={current.memberIds.find((id) => id !== state.me.id) ?? state.me.id} name={conversationLabel(current, state)} size={24} />{conversationLabel(current, state)}</>
                  )}
                  <Icon name="chevron" size={16} />
                </button>
              </h1>
              <button className={`icon-btn star-btn${current.starred ? " on" : ""}`} aria-pressed={!!current.starred} aria-label={current.starred ? "Unstar" : "Star"}
                title={current.starred ? "Remove from Starred" : "Add to Starred"} onClick={() => void star(current)}><Icon name="star" size={16} /></button>
              <div className="head-tools">
                <button className="members" aria-label={`${current.memberIds.length} ${current.memberIds.length === 1 ? "member" : "members"}`} onClick={() => setDetails("members")}>
                  <span className="faces" aria-hidden="true">
                    {current.memberIds.slice(0, 3).map((id) => <Avatar key={id} id={id} name={state.users.get(id)?.displayName ?? "?"} size={24} />)}
                  </span>
                  <span aria-hidden="true">{current.memberIds.length}</span>
                </button>
                {state.me.features?.huddles && !current.archivedAt && (inThisHuddle ? (
                  <button className="huddle-btn on" onClick={() => setHuddleOpen(true)}><Icon name="headphones" /> Show huddle</button>
                ) : (
                  <span className="huddle-group">
                    <button className={`huddle-btn${huddleHere.length ? " live" : ""}`} onClick={() => void startHuddle(current.id, false)}>
                      <Icon name="headphones" /> {huddleHere.length ? `Join huddle (${huddleHere.length})` : "Start huddle"}
                    </button>
                    {!huddleHere.length && (
                      <button className="huddle-btn video" aria-label="Video call" title="Start a huddle with video" onClick={() => void startHuddle(current.id, true)}><Icon name="video" /></button>
                    )}
                  </span>
                ))}
              </div>
              {current.topic && <p className="topic">{current.topic}</p>}
              {(() => {
                const other = current.kind === "dm" && current.memberIds.length === 2 ? current.memberIds.find((id) => id !== state.me.id) : undefined;
                const at = other !== undefined && dotOf(state, other) === "offline" ? state.users.get(other)?.lastSeenAt : null;
                return at && <p className="topic"><LastSeen iso={at} /></p>;
              })()}
            </header>
            <div className="conv-tabs">
              <button className="conv-tab active" aria-current="page"><Icon name="message" size={16} /> Messages</button>
              <button className="conv-tab" aria-haspopup="dialog" onClick={() => setDetails("pins")}><Icon name="pin" size={16} /> Pins</button>
              {state.me.features?.files && <button className="conv-tab" aria-haspopup="dialog" onClick={() => setDetails("files")}><Icon name="file" size={16} /> Files</button>}
            </div>
            <BookmarksBar conv={current} version={state.bookmarksVersion} />
            <MessageList key={current.id} state={state} conv={current} dispatch={dispatch} covered={side === "huddle"} onDetails={setDetails} onEdit={setEditing} onReply={(m) => setThread({ convId: current.id, parentId: m.id })}
              editingId={editing?.conversationId === current.id ? editing.id : null} jumpTo={jumpTo} onJumped={() => setJumpTo(null)}
              onJoin={state.me.features?.huddles && !current.archivedAt && !inThisHuddle ? () => void startHuddle(current.id, false) : undefined} />
            <Composer key={`c${current.id}${side === "huddle" ? "h" : ""}`} state={state} conv={current} dispatch={dispatch} editing={null} onEdit={setEditing} />
            <TypingIndicator state={state} conversationId={current.id} />
          </>
        ) : (
          !loadError && <p className="muted empty">Select a conversation.</p>
        )}
      </main>
      {huddle && (
        <Suspense fallback={<p className="huddle-dock" data-theme="dark" role="status">Connecting to the huddle…</p>}>
          <Huddle key={huddle.token} active={huddle} title={label(huddle.conversationId)} expanded={side === "huddle"}
            onExpand={() => setHuddleOpen(true)} onMinimize={() => setHuddleOpen(false)} onLeave={() => void leaveHuddle()} onError={setError}
            chat={huddleConv && (
              <>
                <MessageList key={`h${huddleConv.id}`} state={state} conv={huddleConv} dispatch={dispatch} onEdit={setEditing}
                  onReply={(m) => openConversation(huddleConv.id, m.id)} />
                <Composer key={`hc${huddleConv.id}`} state={state} conv={huddleConv} dispatch={dispatch} editing={null} onEdit={setEditing} />
              </>
            )} />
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
      {details && current && (
        <DetailsPanel
          key={current.id}
          state={state}
          conv={current}
          tab={details}
          onUpdated={(conversation) => dispatch({ type: "conversation", conversation })}
          onGone={(id) => { setDetails(null); dispatch({ type: "conversation/removed", id }); }}
          onClose={() => setDetails(null)}
        />
      )}
      {dialog === "browse" && (
        <ChannelBrowser joinedIds={new Set(state.conversations.keys())} onJoined={open} onClose={() => setDialog(null)} />
      )}
      {dialog === "prefs" && <Preferences onClose={() => setDialog(null)} />}
      {dialog === "profile" && <ProfileDialog state={state} dispatch={dispatch} onClose={() => setDialog(null)} />}
      {dialog === "shortcuts" && <ShortcutsDialog onClose={() => setDialog(null)} />}
      {dialog === "pause" && (
        <WhenDialog title="Pause notifications" action="Pause" presets={pausePresets()} onClose={() => setDialog(null)} onPick={(at) => { setDialog(null); void pause(at); }} />
      )}
      {profileId !== null && (
        <ProfileCard state={state} userId={profileId} onMessage={(id) => void messageUser(id)} onEdit={() => { setProfileId(null); setDialog("profile"); }} onClose={() => setProfileId(null)} />
      )}
      {dialog === "groups" && <GroupsDialog state={state} dispatch={dispatch} onClose={() => setDialog(null)} />}
      {dialog === "switch" && <QuickSwitcher state={state} onOpen={open} onClose={() => setDialog(null)} />}
      {dialog === "channel" && <NewChannel onCreated={open} onClose={() => setDialog(null)} />}
      {dialog === "dm" && <NewDM me={state.me} users={[...state.users.values()]} onCreated={open} onClose={() => setDialog(null)} />}
      <ConfirmHost />
    </div>
    </OpenProfile.Provider>
    </People.Provider>
  );
}
