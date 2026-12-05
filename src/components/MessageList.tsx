import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { renderMarkdown } from "../markdown";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import { sendMessage } from "./Composer";

const PAGE = 50;
const GROUP_MS = 5 * 60 * 1000;
const day = (iso: string) => new Date(iso).toDateString();

export default function MessageList({ state, conv, dispatch, onEdit }: {
  state: State;
  conv: Conversation;
  dispatch: Dispatch<Action>;
  onEdit: (m: Message) => void;
}) {
  const list = state.messages.get(conv.id) ?? [];
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState("");
  const [deleteError, setDeleteError] = useState<{ id: number; text: string } | null>(null);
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
    <div className="messages" role="log" aria-label={`Messages in ${name}`} ref={box}
      onScroll={(e) => { if (e.currentTarget.scrollTop === 0 && hasMore && oldest) void fetchPage(oldest); }}>
      {error && (
        <p role="alert" className="error">
          {error} <button onClick={() => void fetchPage()}>Retry</button>
        </p>
      )}
      {list.map((m, i) => {
        const prev = list[i - 1];
        const newDay = !prev || day(prev.createdAt) !== day(m.createdAt);
        const grouped = !newDay && prev.userId === m.userId && new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < GROUP_MS;
        const showNew = !marked && seen.unread > 0 && !m.pending && m.id > seen.lastReadId && m.userId !== state.me.id;
        if (showNew) marked = true;
        const mine = m.userId === state.me.id;
        const who = state.users.get(m.userId)?.displayName ?? "Unknown";
        const time = new Date(m.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        return (
          <Fragment key={m.clientId ?? m.id}>
            {newDay && <div className="day" role="separator">{new Date(m.createdAt).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}</div>}
            {showNew && <div className="newline" role="separator">New messages</div>}
            <div className={`message${m.pending ? " pending" : ""}`} data-grouped={grouped}>
              {!grouped && (
                <div className="meta">
                  <strong>{state.users.get(m.userId)?.displayName ?? "Unknown"}</strong>{" "}
                  <time className="muted" dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</time>
                </div>
              )}
              {m.deletedAt ? (
                <p className="muted"><em>This message was deleted</em></p>
              ) : (
                <div className="body">{renderMarkdown(m.body)}{m.editedAt && <span className="muted"> (edited)</span>}</div>
              )}
              {m.pending === "failed" && (
                <p className="error">Not sent — <button onClick={() => void sendMessage(dispatch, conv, m)}>Retry</button></p>
              )}
              {deleteError?.id === m.id && <p role="alert" className="error">{deleteError.text}</p>}
              {!m.pending && !m.deletedAt && (mine || state.me.isAdmin) && (
                <span className="actions">
                  {mine && <button className="secondary" aria-label={`Edit message from ${who} at ${time}`} onClick={() => onEdit(m)}>Edit</button>}
                  <button className="secondary" aria-label={`Delete message from ${who} at ${time}`} onClick={async () => {
                    setDeleteError(null);
                    try {
                      dispatch({ type: "messageEdited", conversationId: conv.id, message: await api<Message>("DELETE", `/messages/${m.id}`) });
                    } catch (e) {
                      setDeleteError({ id: m.id, text: e instanceof Error ? e.message : "Could not delete the message" });
                    }
                  }}>Delete</button>
                </span>
              )}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
