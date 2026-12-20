import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import MessageItem from "./MessageItem";
import Icon from "./Icon";
import { onMessagesKeyDown } from "../a11y";

const PAGE = 50;
const GROUP_MS = 5 * 60 * 1000;
const day = (iso: string) => new Date(iso).toDateString();

const JUMP_PAGES = 20; // a link to a message loads at most 1,000 older messages to find it

export default function MessageList({ state, conv, dispatch, onEdit, onReply, editingId = null, jumpTo = null, onJumped, covered = false, onDetails, onJoin }: {
  state: State;
  conv: Conversation;
  dispatch: Dispatch<Action>;
  onEdit: (m: Message | null) => void;
  onReply: (m: Message) => void;
  editingId?: number | null;
  jumpTo?: number | null; // a message to scroll to and highlight, from a link
  onJumped?: () => void;
  covered?: boolean; // an open huddle is on top: nothing here is being read
  onDetails?: (tab: "members" | "about") => void; // the channel's first steps: add people, add a topic
  onJoin?: () => void; // join the huddle running here; absent when I am already in it
}) {
  const list = state.messages.get(conv.id) ?? [];
  const [hasMore, setHasMore] = useState(true);
  const [loaded, setLoaded] = useState(false); // the first page has arrived
  const [error, setError] = useState("");
  const [seen] = useState({ unread: conv.unread, lastReadId: conv.lastReadId ?? 0 }); // as it was on open
  const box = useRef<HTMLDivElement>(null);
  const prevHeight = useRef(0);
  const latest = useRef(conv);
  latest.current = conv;

  const fetchPage = useCallback(async (before?: number) => {
    setError("");
    try {
      const page = await api<Message[]>("GET", `/conversations/${conv.id}/messages?limit=${PAGE}${before ? `&before=${before}` : ""}`);
      if (before) prevHeight.current = box.current?.scrollHeight ?? 0;
      dispatch({ type: "messages", conversationId: conv.id, messages: page });
      if (page.length < PAGE) setHasMore(false);
      setLoaded(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load messages");
    }
  }, [conv.id, dispatch]);
  useEffect(() => void fetchPage(), [fetchPage]);

  // Mark read once messages are shown: not while the tab is hidden, as in Slack; on coming back, then.
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const onChange = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  const newest = list.reduce((n, m) => (m.pending ? n : Math.max(n, m.id)), 0);
  useEffect(() => {
    const c = latest.current;
    if (!visible || covered || !newest || newest <= (c.lastReadId ?? 0)) return;
    api("POST", `/conversations/${c.id}/read`, { lastReadId: newest }).then(
      () => dispatch({ type: "conversation", conversation: { ...latest.current, unread: 0, lastReadId: newest } }),
      () => {}, // read marker is best-effort; it is retried when a newer message arrives
    );
  }, [newest, visible, covered, dispatch]);

  // Stick to the bottom for new entries; keep position when older history is prepended.
  const last = list[list.length - 1];
  const lastKey = last?.clientId ?? last?.id;
  const atBottom = useRef(true); // someone reading older messages keeps their place
  const [below, setBelow] = useState(0); // messages that arrived below while reading older ones
  const toBottom = () => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
    setBelow(0);
  };
  useLayoutEffect(() => {
    const el = box.current;
    if (el && (atBottom.current || last?.userId === state.me.id)) toBottom();
    else if (last && !last.pending) setBelow((n) => n + 1);
  }, [lastKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = box.current;
    if (el && prevHeight.current) {
      el.scrollTop = el.scrollHeight - prevHeight.current;
      prevHeight.current = 0;
    }
  }, [list[0]?.id]);

  const oldest = list.find((m) => !m.pending)?.id;

  const jumpPages = useRef(0); // older pages fetched to reach a link or the first unread

  // Once per open, start reading at the first unread message, else at the latest.
  const placed = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || placed.current || !loaded) return;
    if (jumpTo !== null) return void (placed.current = true); // the link picks the place
    if (seen.unread > 0 && hasMore && oldest && oldest > seen.lastReadId && jumpPages.current < JUMP_PAGES) {
      jumpPages.current++;
      return void fetchPage(oldest); // the first unread is further back
    }
    placed.current = true;
    const line = el.querySelector(".newline");
    if (!line) return toBottom();
    el.scrollTop += line.getBoundingClientRect().top - el.getBoundingClientRect().top;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }, [loaded, oldest]); // eslint-disable-line react-hooks/exhaustive-deps

  // A link to a message: page back until it is loaded, then scroll to it and highlight it for a moment.
  const [lit, setLit] = useState<number | null>(null);
  const has = jumpTo !== null && list.some((m) => m.id === jumpTo);
  useEffect(() => {
    if (jumpTo === null || !loaded) return;
    if (has) {
      box.current?.querySelector<HTMLElement>(`[data-id="${jumpTo}"]`)?.scrollIntoView?.({ block: "center" });
      setLit(jumpTo);
      onJumped?.();
      const t = setTimeout(() => setLit(null), 3000);
      return () => clearTimeout(t);
    }
    if (hasMore && oldest && jumpPages.current < JUMP_PAGES) {
      jumpPages.current++;
      void fetchPage(oldest);
    } else {
      setError("That message is too far back, or was deleted.");
      onJumped?.();
    }
  }, [jumpTo, loaded, has, oldest]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc in the messages marks the conversation read, as in Slack.
  const markRead = () => {
    if (!newest) return;
    api("POST", `/conversations/${conv.id}/read`, { lastReadId: newest }).then(
      () => dispatch({ type: "read", conversationId: conv.id, lastReadId: newest }),
      () => {},
    );
  };
  // The line that opened the running huddle carries its Join button.
  const lastHuddleLine = state.huddles.get(conv.id)?.length ? [...list].reverse().find((m) => m.kind?.startsWith("huddle")) : undefined;
  const joinAt = lastHuddleLine?.kind === "huddle_started" ? lastHuddleLine.id : undefined;
  const name = conv.kind === "channel" ? `#${conv.name}` : conversationLabel(conv, state);
  let marked = false;

  return (
    <div className="messages" role="log" aria-label={`Messages in ${name}`} ref={box} tabIndex={0} aria-busy={!loaded}
      onLoadCapture={() => atBottom.current && toBottom()} // a lazy image grows the list after the scroll; load does not bubble, so listen on the way down
      onKeyDown={(e) => {
        if (e.key === "Escape" && !(e.target as HTMLElement).closest("textarea, input, [role=menu], [role=dialog]")) markRead();
        onMessagesKeyDown(e);
      }}
      onScroll={(e) => {
        const el = e.currentTarget;
        atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        if (atBottom.current && below) setBelow(0);
        if (el.scrollTop === 0 && hasMore && oldest) void fetchPage(oldest);
      }}>
      {error && (
        <p role="alert" className="error">
          {error} <button onClick={() => void fetchPage()}>Retry</button>
        </p>
      )}
      {!loaded && !error && list.length === 0 && <p className="muted list-note">Loading messages…</p>}
      {loaded && !hasMore && (
        // The top of the history, as Slack marks it; also what an empty conversation shows.
        <div className="intro">
          <h2>{conv.kind === "channel" ? <>This is the very beginning of the <span className="hl">{name}</span> channel</> : <>This is the very beginning of your messages with <span className="hl">{name}</span></>}</h2>
          {conv.topic && <p className="muted">{conv.topic}</p>}
          {conv.kind === "channel" && onDetails && !conv.archivedAt && (
            <div className="intro-actions">
              <button className="secondary small" onClick={() => onDetails("members")}><Icon name="people" size={16} /> Add people</button>
              {!conv.topic && <button className="secondary small" onClick={() => onDetails("about")}><Icon name="edit" size={16} /> Add a topic</button>}
            </div>
          )}
        </div>
      )}
      {list.map((m, i) => {
        const prev = list[i - 1];
        const newDay = !prev || day(prev.createdAt) !== day(m.createdAt);
        const grouped = !newDay && prev.userId === m.userId && !prev.kind?.startsWith("huddle") && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_MS;
        const showNew = !marked && seen.unread > 0 && !m.pending && m.id > seen.lastReadId && m.userId !== state.me.id;
        if (showNew) marked = true;
        return (
          <Fragment key={m.clientId ?? m.id}>
            {newDay && <div className="day" role="separator"><span>{new Date(m.createdAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span></div>}
            {showNew && <div className="newline" role="separator">New messages</div>}
            <MessageItem state={state} m={m} conv={conv} dispatch={dispatch} grouped={grouped} onEdit={onEdit} onReply={onReply}
              editing={!m.pending && m.id === editingId} highlight={m.id === lit} onJoin={m.id === joinAt ? onJoin : undefined} />
          </Fragment>
        );
      })}
      {below > 0 && <button className="new-below" onClick={toBottom}>{below === 1 ? "1 new message" : `${below} new messages`} <Icon name="chevron" size={14} /></button>}
    </div>
  );
}
