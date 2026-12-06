import { useEffect, useId, useLayoutEffect, useRef, useState, type Dispatch, type KeyboardEvent } from "react";
import { api } from "../api";
import { sendTyping } from "../live";
import { mentionText } from "../markdown";
import { namesFor } from "../notify";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";

// Used by the composer and by Retry; a retry passes the same clientId so the server de-duplicates.
export async function sendMessage(dispatch: Dispatch<Action>, conv: Conversation, message: Message) {
  dispatch({ type: "messageSending", conversationId: conv.id, message });
  try {
    const sent = await api<Message>("POST", `/conversations/${conv.id}/messages`, { body: message.body, clientId: message.clientId });
    dispatch({ type: "messageSent", conversationId: conv.id, message: sent });
  } catch {
    dispatch({ type: "messageFailed", conversationId: conv.id, clientId: message.clientId! });
  }
}

type Option = { label: string; token: string; note?: string };
const TOKEN = /<@\d{1,15}>|<!(?:here|channel)>|<!group:\d{1,15}>/g;

export default function Composer({ state, conv, dispatch, editing, onEdit, parentId }: {
  state: State;
  conv: Conversation;
  dispatch: Dispatch<Action>;
  editing: Message | null;
  onEdit: (m: Message | null) => void;
  parentId?: number; // set in a thread: sends replies
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [alsoInChannel, setAlsoInChannel] = useState(false);
  const [picks, setPicks] = useState(() => new Map<string, string>()); // "@Asha Rao" -> "<@2>"
  const [query, setQuery] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<number | null>(null); // where to put the cursor once the new text is on screen
  useLayoutEffect(() => {
    if (caret.current === null) return;
    box.current?.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [text]);
  const listId = useId();
  const label = parentId ? "reply" : conv.kind === "channel" ? `#${conv.name}` : conversationLabel(conv, state);

  useEffect(() => {
    if (!editing) return;
    // Show mention tokens as names; remember them so saving turns the names back into tokens.
    const names = namesFor(state);
    const next = new Map<string, string>();
    for (const [token] of editing.body.matchAll(TOKEN)) next.set(mentionText(token, names), token);
    setPicks(next);
    setText(mentionText(editing.body, names));
    box.current?.focus();
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = query?.toLowerCase() ?? "";
  const options: Option[] = query === null ? [] : [
    ...(conv.kind === "channel" ? ["here", "channel"].filter((s) => s.startsWith(q)).map((s) => ({ label: `@${s}`, token: `<!${s}>`, note: s === "here" ? "people online" : "everyone here" })) : []),
    ...[...state.users.values()]
      .filter((u) => !u.deactivatedAt && (u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().startsWith(q)))
      .map((u) => ({ label: `@${u.displayName}`, token: `<@${u.id}>`, note: conv.memberIds.includes(u.id) ? undefined : "not in this conversation" })),
    ...[...state.groups.values()].filter((g) => g.handle.includes(q)).map((g) => ({ label: `@${g.handle}`, token: `<!group:${g.id}>`, note: g.name })),
  ].slice(0, 8);
  const at = Math.min(sel, options.length - 1);

  function choose(o: Option) {
    const el = box.current!;
    const at = el.selectionStart ?? text.length;
    const before = text.slice(0, at).replace(/@[^\s@]*$/, `${o.label} `);
    caret.current = before.length;
    setText(before + text.slice(at));
    setPicks((p) => new Map(p).set(o.label, o.token));
    setQuery(null);
  }

  /** Names chosen from the list become tokens; longest first so "@Asha Rao" wins over "@Asha". */
  const toTokens = (s: string) => [...picks].sort((a, b) => b[0].length - a[0].length).reduce((t, [l, tok]) => t.split(l).join(tok), s);

  async function submit() {
    const body = toTokens(text.trim());
    if (!body) return;
    if (body.length > 10000) return setError("Message is too long (10,000 characters at most)");
    setError("");
    if (editing) {
      try {
        const message = await api<Message>("PATCH", `/messages/${editing.id}`, { body });
        dispatch(message.parentId && !message.alsoInChannel ? { type: "message/patch", message } : { type: "messageEdited", conversationId: conv.id, message });
        onEdit(null);
        setText("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save the edit");
      }
      return;
    }
    if (parentId) {
      // Replies are not shown before the server confirms them; on failure the text stays for another try.
      try {
        const message = await api<Message>("POST", `/conversations/${conv.id}/messages`, { body, clientId: crypto.randomUUID(), parentId, alsoInChannel });
        dispatch({ type: "message/new", message });
        setText("");
        setAlsoInChannel(false);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not send the reply");
      }
      return;
    }
    setText("");
    void sendMessage(dispatch, conv, {
      id: 0, conversationId: conv.id, userId: state.me.id, body, createdAt: new Date().toISOString(),
      editedAt: null, deletedAt: null, clientId: crypto.randomUUID(), pending: "sending",
    });
  }

  function onKeyDown(e: KeyboardEvent) {
    if (options.length) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        setSel((at + (e.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        choose(options[at]);
        return;
      }
      if (e.key === "Escape") {
        setQuery(null);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape" && editing) {
      onEdit(null);
      setText("");
      setError("");
    } else if (e.key === "ArrowUp" && !editing && !text && !parentId) {
      const last = [...(state.messages.get(conv.id) ?? [])].reverse().find((m) => m.userId === state.me.id && !m.pending && !m.deletedAt);
      if (last) {
        e.preventDefault();
        onEdit(last);
      }
    }
  }

  if (conv.archivedAt) return <p className="composer muted">This channel is archived.</p>;

  return (
    <div className="composer">
      {editing && <p className="muted">Editing message — Enter to save, Esc to cancel</p>}
      {error && <p role="alert" className="error">{error}</p>}
      {options.length > 0 && (
        <ul id={listId} role="listbox" aria-label="People and groups" className="suggest">
          {options.map((o, n) => (
            <li key={o.token} id={`${listId}${n}`} role="option" aria-selected={n === at} onMouseDown={(e) => { e.preventDefault(); choose(o); }}>
              {o.label}{o.note && <span className="muted"> — {o.note}</span>}
            </li>
          ))}
        </ul>
      )}
      <textarea ref={box} aria-label={`Message ${label}`} rows={2} value={text}
        aria-autocomplete="list" aria-controls={options.length ? listId : undefined} aria-activedescendant={options.length ? `${listId}${at}` : undefined}
        onChange={(e) => {
          setText(e.target.value);
          const m = /(?:^|\s)@([^\s@]{0,30})$/.exec(e.target.value.slice(0, e.target.selectionStart ?? e.target.value.length));
          setQuery(m ? m[1] : null);
          setSel(0);
          if (e.target.value && !editing && !parentId) sendTyping(conv.id);
        }} onKeyDown={onKeyDown} />
      {parentId && conv.kind === "channel" && !editing && (
        <label className="check">
          <input type="checkbox" checked={alsoInChannel} onChange={(e) => setAlsoInChannel(e.target.checked)} /> Also send to #{conv.name}
        </label>
      )}
    </div>
  );
}
