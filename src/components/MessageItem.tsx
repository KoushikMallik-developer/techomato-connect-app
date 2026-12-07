import { useEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { renderMarkdown } from "../markdown";
import { namesFor } from "../notify";
import type { Action, Conversation, Message, State } from "../state";
import { sendMessage } from "./Composer";
import EmojiPicker from "./EmojiPicker";
import Attachments from "./Attachments";
import Icon, { Avatar } from "./Icon";

const QUICK = ["✅", "👀", "🙌"]; // Slack's one-click reactions
// The gutter of a grouped message is narrow: Slack shows "12:11" there, without AM/PM.
const clock = (iso: string) =>
  new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).formatToParts(new Date(iso)).filter((p) => p.type !== "dayPeriod").map((p) => p.value).join("").trim();
const time = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const ago = (iso: string) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : new Date(iso).toLocaleDateString();
};

/** One message with its reactions, thread summary and actions; used by every message list. */
export default function MessageItem({ state, m, conv, dispatch, grouped = false, onEdit, onReply, context, inThread = false }: {
  state: State;
  m: Message;
  conv?: Conversation;
  dispatch: Dispatch<Action>;
  grouped?: boolean;
  onEdit?: (m: Message) => void;
  onReply?: (m: Message) => void;
  context?: string; // conversation name, shown in search and other cross-conversation lists
  inThread?: boolean;
}) {
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!more) return;
    bar.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const onDown = (e: MouseEvent) => !bar.current?.contains(e.target as Node) && setMore(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [more]);
  const mine = m.userId === state.me.id;
  const who = state.users.get(m.userId)?.displayName ?? "Unknown";
  const label = `message from ${who} at ${time(m.createdAt)}`;
  const live = !m.pending && !m.deletedAt;
  const archived = !!conv?.archivedAt;

  async function run(fn: () => Promise<void>, fallback: string) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    }
  }
  const react = (emoji: string, add: boolean) =>
    run(async () => {
      await api(add ? "PUT" : "DELETE", `/messages/${m.id}/reactions/${encodeURIComponent(emoji)}`);
      dispatch({ type: "reaction", messageId: m.id, emoji, userId: state.me.id, added: add });
    }, "Could not react");
  const flash = (text: string) => {
    setNote(text);
    setTimeout(() => setNote(""), 2000);
  };

  const mineFor = (emoji: string) => !!m.reactions?.find((r) => r.emoji === emoji)?.userIds.includes(state.me.id);
  const canDelete = mine || state.me.isAdmin;
  const repliers = [...new Set(m.replyUserIds ?? [])].slice(0, 4);

  return (
    <div className={`message${m.pending ? " pending" : ""}${more || picking ? " active" : ""}`} data-grouped={grouped && !context}>
      <div className="gutter">
        {grouped && !context
          ? <time className="hover-time" dateTime={m.createdAt} title={time(m.createdAt)}>{clock(m.createdAt)}</time>
          : <Avatar id={m.userId} name={who} />}
      </div>
      <div className="content">
      {(!grouped || context) && (
        <div className="meta">
          <strong className="author">{who}</strong> <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
          {context && <span className="muted"> in {context}</span>}
          {m.parentId && !inThread && <span className="muted"> · reply in thread</span>}
        </div>
      )}
      {m.deletedAt ? (
        <p className="muted"><em>This message was deleted</em></p>
      ) : (
        <>
          {m.body && <div className="body">{renderMarkdown(m.body, namesFor(state))}{m.editedAt && <span className="edited"> (edited)</span>}</div>}
          <Attachments files={m.files ?? []} />
        </>
      )}
      {m.pending === "failed" && conv && (
        <p className="error">Not sent. <button className="link" onClick={() => void sendMessage(dispatch, conv, m)}>Retry</button></p>
      )}
      {live && (m.reactions?.length ?? 0) > 0 && (
        <div className="reactions">
          {m.reactions!.map((r) => {
            const me = r.userIds.includes(state.me.id);
            const names = r.userIds.map((id) => state.users.get(id)?.displayName ?? "Unknown").join(", ");
            return (
              <button key={r.emoji} type="button" className={`chip${me ? " on" : ""}`} aria-pressed={me} title={names}
                aria-label={`${r.emoji} ${r.count}, by ${names}`} disabled={archived} onClick={() => void react(r.emoji, !me)}>
                <span className="chip-emoji">{r.emoji}</span> {r.count}
              </button>
            );
          })}
          {!archived && (
            <button type="button" className="chip add-reaction" aria-label="Add reaction" title="Add reaction" onClick={() => setPicking(true)}>
              <Icon name="smile" size={16} /><Icon name="plus" size={10} />
            </button>
          )}
        </div>
      )}
      {!inThread && !m.parentId && (m.replyCount ?? 0) > 0 && onReply && (
        <button type="button" className="thread-summary" onClick={() => onReply(m)}>
          {repliers.length > 0 && (
            <span className="faces" aria-hidden="true">
              {repliers.map((id) => <Avatar key={id} id={id} name={state.users.get(id)?.displayName ?? "?"} size={24} />)}
            </span>
          )}
          <span className="count">{m.replyCount} {m.replyCount === 1 ? "reply" : "replies"}</span>
          {m.lastReplyAt && <span className="muted last">Last reply {ago(m.lastReplyAt)}</span>}
          <span className="muted view" aria-hidden="true">View thread <Icon name="forward" size={14} /></span>
        </button>
      )}
      {error && <p role="alert" className="error">{error}</p>}
      {note && <p role="status" className="muted">{note}</p>}
      </div>
      {live && (
        <span className="actions" role="toolbar" aria-label={`Actions for ${label}`} ref={bar}>
          {!archived && QUICK.map((e) => (
            <button key={e} className="icon-btn emoji-btn" title={`React with ${e}`} aria-label={`React with ${e} to ${label}`} onClick={() => void react(e, !mineFor(e))}>{e}</button>
          ))}
          {!archived && <button className="icon-btn" title="Add reaction" aria-label={`React to ${label}`} aria-expanded={picking} onClick={() => setPicking((v) => !v)}><Icon name="smile" /></button>}
          {onReply && !m.parentId && !inThread && <button className="icon-btn" title="Reply in thread" aria-label={`Reply in thread to ${label}`} onClick={() => onReply(m)}><Icon name="reply" /></button>}
          <button className="icon-btn" title="Save for later" aria-label={`Save ${label}`} onClick={() => void run(async () => { await api("PUT", `/saved/${m.id}`); flash("Saved for later"); }, "Could not save")}><Icon name="bookmark" /></button>
          <button className="icon-btn" title="More actions" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((v) => !v)}><Icon name="dots" /></button>
          {more && (
            <div className="menu message-menu" role="menu">
              <button role="menuitem" aria-label={`Pin ${label}`} onClick={() => { setMore(false); void run(async () => { await api("PUT", `/conversations/${m.conversationId}/pins/${m.id}`); flash("Pinned to this conversation"); }, "Could not pin"); }}>Pin to this conversation</button>
              {mine && onEdit && <button role="menuitem" aria-label={`Edit ${label}`} onClick={() => { setMore(false); onEdit(m); }}>Edit message</button>}
              {canDelete && <hr />}
              {canDelete && (
                <button role="menuitem" className="danger-item" aria-label={`Delete ${label}`} onClick={() => { setMore(false); void run(async () => {
                  const gone = await api<Message>("DELETE", `/messages/${m.id}`);
                  dispatch(gone.parentId && !gone.alsoInChannel ? { type: "message/patch", message: gone } : { type: "messageEdited", conversationId: m.conversationId, message: gone });
                }, "Could not delete the message"); }}>Delete message</button>
              )}
            </div>
          )}
          {picking && <EmojiPicker onPick={(e) => void react(e, true)} onClose={() => setPicking(false)} />}
        </span>
      )}
    </div>
  );
}
