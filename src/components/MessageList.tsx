import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import MessageItem from "./MessageItem";
import { onMessagesKeyDown } from "../a11y";

const PAGE = 50;
const GROUP_MS = 5 * 60 * 1000;
const day = (iso: string) => new Date(iso).toDateString();

export default function MessageList({ state, conv, dispatch, onEdit, onReply }: {
  state: State;
  conv: Conversation;
  dispatch: Dispatch<Action>;
  onEdit: (m: Message) => void;
  onReply: (m: Message) => void;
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

  // Mark read once messages are shown.
  const newest = list.reduce((n, m) => (m.pending ? n : Math.max(n, m.id)), 0);
  useEffect(() => {
    const c = latest.current;
    if (!newest || newest <= (c.lastReadId ?? 0)) return;
    api("POST", `/conversations/${c.id}/read`, { lastReadId: newest }).then(
      () => dispatch({ type: "conversation", conversation: { ...latest.current, unread: 0, lastReadId: newest } }),
      () => {}, // read marker is best-effort; it is retried when a newer message arrives
    );
  }, [newest, dispatch]);

  // Stick to the bottom for new entries; keep position when older history is prepended.
  const last = list[list.length - 1];
  const lastKey = last?.clientId ?? last?.id;
  useLayoutEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lastKey]);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && prevHeight.current) {
      el.scrollTop = el.scrollHeight - prevHeight.current;
      prevHeight.current = 0;
    }
  }, [list[0]?.id]);

  const oldest = list.find((m) => !m.pending)?.id;
  const name = conv.kind === "channel" ? `#${conv.name}` : conversationLabel(conv, state);
  let marked = false;

  return (
    <div className="messages" role="log" aria-label={`Messages in ${name}`} ref={box} tabIndex={0} onKeyDown={onMessagesKeyDown} aria-busy={!loaded}
      onScroll={(e) => { if (e.currentTarget.scrollTop === 0 && hasMore && oldest) void fetchPage(oldest); }}>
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
        </div>
      )}
      {list.map((m, i) => {
        const prev = list[i - 1];
        const newDay = !prev || day(prev.createdAt) !== day(m.createdAt);
        const grouped = !newDay && prev.userId === m.userId && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_MS;
        const showNew = !marked && seen.unread > 0 && !m.pending && m.id > seen.lastReadId && m.userId !== state.me.id;
        if (showNew) marked = true;
        return (
          <Fragment key={m.clientId ?? m.id}>
            {newDay && <div className="day" role="separator"><span>{new Date(m.createdAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</span></div>}
            {showNew && <div className="newline" role="separator">New messages</div>}
            <MessageItem state={state} m={m} conv={conv} dispatch={dispatch} grouped={grouped} onEdit={onEdit} onReply={onReply} />
          </Fragment>
        );
      })}
    </div>
  );
}
