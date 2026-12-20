import { useContext, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { api, API } from "../api";
import { renderMarkdown } from "../markdown";
import { namesFor } from "../notify";
import { statusOf, type Action, type Conversation, type Message, type State } from "../state";
import { OpenProfile, remindPresets, whenText } from "../context";
import Composer, { sendMessage } from "./Composer";
import WhenDialog from "./WhenDialog";
import EmojiPicker from "./EmojiPicker";
import Attachments from "./Attachments";
import Icon, { Avatar } from "./Icon";
import { useMenu } from "../a11y";
import ForwardDialog from "./Forward";
import { ask } from "./Confirm";
import { usePrefs } from "../prefs";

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
export default function MessageItem({ onJoin, ...props }: Parameters<typeof ChatMessage>[0] & { onJoin?: () => void }) {
  return props.m.kind?.startsWith("huddle") ? <HuddleLine m={props.m} onJoin={onJoin} /> : <ChatMessage {...props} />;
}

/** "Ana started a huddle" / "Huddle ended · lasted 12 min": a line the server wrote, not a message to react to. */
function HuddleLine({ m, onJoin }: { m: Message; onJoin?: () => void }) {
  return (
    <div className="huddle-line" data-id={m.id || undefined}>
      <Icon name="headphones" size={16} />
      <span>{m.body}</span>
      <time dateTime={m.createdAt}>{time(m.createdAt)}</time>
      {onJoin && <button type="button" className="huddle-btn live" onClick={onJoin}>Join huddle</button>}
    </div>
  );
}

function ChatMessage({ state, m, conv, dispatch, grouped = false, onEdit, onReply, context, inThread = false, editing = false, highlight = false }: {
  state: State;
  m: Message;
  conv?: Conversation;
  dispatch: Dispatch<Action>;
  grouped?: boolean;
  onEdit?: (m: Message | null) => void;
  onReply?: (m: Message) => void;
  context?: string; // conversation name, shown in search and other cross-conversation lists
  inThread?: boolean;
  editing?: boolean; // shows the message's own editor in place of its text
  highlight?: boolean; // opened from a link to this message
}) {
  const openProfile = useContext(OpenProfile);
  const [reminding, setReminding] = useState(false);
  const status = statusOf(state.users.get(m.userId));
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState("");
  const [more, setMore] = useState(false);
  const [forwarding, setForwarding] = useState(false);
  const prefs = usePrefs();
  // The ⋯ button joins the Tab order only while this message has focus, so Tab does not walk every message's buttons.
  const [focused, setFocused] = useState(false);
  const tab = focused ? 0 : -1;
  const bar = useRef<HTMLSpanElement>(null);
  useMenu(bar, more, () => setMore(false));
  // On a wide screen the menu hangs below the ⋯ button; near the bottom of the list it opens upward instead of running under the composer.
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    const menu = bar.current?.querySelector<HTMLElement>(".message-menu");
    if (!more || !menu || getComputedStyle(menu).position !== "absolute") return setUp(false);
    const room = menu.closest('[role="log"]')?.getBoundingClientRect().bottom ?? window.innerHeight;
    setUp(menu.getBoundingClientRect().bottom > room);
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
    <div className={`message${m.pending ? " pending" : ""}${more || picking ? " active" : ""}${highlight ? " highlight" : ""}${editing ? " editing" : ""}`}
      data-grouped={grouped && !context} data-id={m.id || undefined} tabIndex={-1}
      onFocus={() => setFocused(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}>
      <div className="gutter">
        {grouped && !context
          ? <time className="hover-time" dateTime={m.createdAt} title={time(m.createdAt)}>{clock(m.createdAt)}</time>
          : <button type="button" className="avatar-btn" tabIndex={tab} aria-label={`${who}'s profile`} onClick={() => openProfile(m.userId)}><Avatar id={m.userId} name={who} /></button>}
      </div>
      <div className="content">
      {(!grouped || context) && (
        <div className="meta">
          <button type="button" className="author" tabIndex={tab} onClick={() => openProfile(m.userId)}>{who}</button>
          {status?.emoji && <span className="status-emoji" title={status.text || undefined} aria-label={`status: ${status.emoji} ${status.text}`.trim()}>{status.emoji}</span>}
          {" "}<time dateTime={m.createdAt}>{time(m.createdAt)}</time>
          {context && <span className="muted"> in {context}</span>}
          {m.parentId && !inThread && <span className="muted"> · reply in thread</span>}
        </div>
      )}
      {m.deletedAt ? (
        <p className="muted"><em>This message was deleted</em></p>
      ) : editing && conv && onEdit ? (
        <Composer state={state} conv={conv} dispatch={dispatch} editing={m} onEdit={onEdit} parentId={m.parentId ?? undefined} />
      ) : (
        <>
          {m.body && <div className="body">{renderMarkdown(m.body, namesFor(state))}{m.editedAt && <span className="edited"> (edited)</span>}</div>}
          <Attachments files={m.files ?? []} />
          {m.kept && <p className="muted kept"><Icon name="bookmark" size={14} /> Kept: not deleted after 30 days</p>}
          {m.preview && prefs.previews && (
            <div className="preview-card">
              <div className="preview-text">
                {m.preview.site && <strong className="site">{m.preview.site}</strong>}
                {m.preview.title && <a className="title" href={m.preview.url} target="_blank" rel="noopener noreferrer">{m.preview.title}</a>}
                {m.preview.description && <p>{m.preview.description}</p>}
              </div>
              {m.preview.image && <img src={`${API}/previews/${m.preview.id}/image`} alt="" loading="lazy" />}
              {mine && live && (
                <button type="button" className="icon-btn remove-preview" tabIndex={tab} aria-label="Remove preview" title="Remove preview"
                  onClick={() => void run(async () => { dispatch({ type: "message/patch", message: await api<Message>("DELETE", `/messages/${m.id}/preview`) }); }, "Could not remove the preview")}>
                  <Icon name="close" size={14} />
                </button>
              )}
            </div>
          )}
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
              <button key={r.emoji} type="button" tabIndex={tab} className={`chip${me ? " on" : ""}`} aria-pressed={me} title={names}
                aria-label={`${r.emoji} ${r.count}, by ${names}`} disabled={archived} onClick={() => void react(r.emoji, !me)}>
                <span className="chip-emoji">{r.emoji}</span> {r.count}
              </button>
            );
          })}
          {!archived && (
            <button type="button" tabIndex={tab} className="chip add-reaction" aria-label="Add reaction" title="Add reaction" onClick={() => setPicking(true)}>
              <Icon name="smile" size={16} /><Icon name="plus" size={10} />
            </button>
          )}
        </div>
      )}
      {!inThread && !m.parentId && (m.replyCount ?? 0) > 0 && onReply && (
        <button type="button" tabIndex={tab} className="thread-summary" onClick={() => onReply(m)}>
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
        <span className="actions" ref={bar}>
          <button tabIndex={tab} className="icon-btn" title="More actions" aria-label={`More actions for ${label}`} aria-haspopup="menu" aria-expanded={more} onClick={() => setMore((v) => !v)}><Icon name="dots" /></button>
          {more && (
            <div className={`menu message-menu${up ? " up" : ""}`} role="menu" onClick={(e) => e.target === e.currentTarget && setMore(false)}>
              <div className="menu-quick" role="group" aria-label="Quick actions">
                {!archived && QUICK.map((e) => (
                  <button key={e} role="menuitem" className="icon-btn emoji-btn" title={`React with ${e}`} aria-label={`React with ${e} to ${label}`} onClick={() => { setMore(false); void react(e, !mineFor(e)); }}>{e}</button>
                ))}
                {!archived && <button role="menuitem" className="icon-btn" title="Add reaction" aria-label={`React to ${label}`} onClick={() => { setMore(false); setPicking(true); }}><Icon name="smile" /></button>}
                {onReply && !m.parentId && !inThread && <button role="menuitem" className="icon-btn" title="Reply in thread" aria-label={`Reply in thread to ${label}`} onClick={() => { setMore(false); onReply(m); }}><Icon name="reply" /></button>}
                <button role="menuitem" className="icon-btn" title="Save for later" aria-label={`Save ${label}`} onClick={() => { setMore(false); void run(async () => { await api("PUT", `/saved/${m.id}`); flash("Saved for later"); }, "Could not save"); }}><Icon name="bookmark" /></button>
              </div>
              <hr />
              <button role="menuitem" onClick={() => { setMore(false); void run(async () => {
                const hash = m.parentId && !m.alsoInChannel ? `#/c/${m.conversationId}/t/${m.parentId}` : `#/c/${m.conversationId}/m/${m.id}`;
                await navigator.clipboard.writeText(`${location.origin}${location.pathname}${hash}`);
                flash("Link copied");
              }, "Could not copy the link"); }}>Copy link</button>
              <button role="menuitem" onClick={() => { setMore(false); setForwarding(true); }}>Forward message</button>
              {conv && !inThread && (!m.parentId || m.alsoInChannel) && (
                <button role="menuitem" onClick={() => { setMore(false); void run(async () => {
                  const c = await api<Conversation>("POST", `/conversations/${m.conversationId}/unread`, { messageId: m.id });
                  dispatch({ type: "read", conversationId: c.id, lastReadId: c.lastReadId ?? 0, unread: c.unread, mentions: c.mentions ?? 0 });
                  flash("Marked unread");
                }, "Could not mark unread"); }}>Mark unread</button>
              )}
              <button role="menuitem" onClick={() => { setMore(false); setReminding(true); }}>Remind me about this</button>
              <button role="menuitem" title="Messages are deleted 30 days after they are sent, unless kept" onClick={() => { setMore(false); void run(async () => {
                const changed = await api<Message>(m.kept ? "DELETE" : "PUT", `/messages/${m.id}/keep`);
                dispatch({ type: "message/patch", message: changed });
                flash(changed.kept ? "Kept" : "No longer kept");
              }, "Could not change that"); }}>{m.kept ? "Stop keeping message" : "Keep message"}</button>
              <hr />
              <button role="menuitem" aria-label={`Pin ${label}`} onClick={() => { setMore(false); void run(async () => { await api("PUT", `/conversations/${m.conversationId}/pins/${m.id}`); flash("Pinned to this conversation"); }, "Could not pin"); }}>Pin to this conversation</button>
              {mine && onEdit && <button role="menuitem" aria-label={`Edit ${label}`} onClick={() => { setMore(false); onEdit(m); }}>Edit message</button>}
              {canDelete && <hr />}
              {canDelete && (
                <button role="menuitem" className="danger-item" aria-label={`Delete ${label}`} onClick={() => { setMore(false); void ask("Delete message", "Are you sure you want to delete this message? This can't be undone.", "Delete").then((ok) => { if (ok) void run(async () => {
                  const gone = await api<Message>("DELETE", `/messages/${m.id}`);
                  dispatch(gone.parentId && !gone.alsoInChannel ? { type: "message/patch", message: gone } : { type: "messageEdited", conversationId: m.conversationId, message: gone });
                }, "Could not delete the message"); }); }}>Delete message</button>
              )}
            </div>
          )}
          {picking && <EmojiPicker onPick={(e) => void react(e, true)} onClose={() => setPicking(false)} />}
        </span>
      )}
      {forwarding && (
        <ForwardDialog state={state} message={m} dispatch={dispatch} onClose={() => setForwarding(false)}
          onSent={(to) => { setForwarding(false); flash(`Forwarded to ${to}`); }} />
      )}
      {reminding && (
        <WhenDialog title="Remind me about this" action="Set reminder" presets={remindPresets()} onClose={() => setReminding(false)}
          onPick={(at) => { setReminding(false); void run(async () => { await api("POST", `/messages/${m.id}/remind`, { at: at.toISOString() }); flash(`I'll remind you ${whenText(at)}`); }, "Could not set the reminder"); }} />
      )}
    </div>
  );
}
