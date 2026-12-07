import { useEffect, useRef, useState, type Dispatch, type KeyboardEvent } from "react";
import { api } from "../api";
import { sendTyping } from "../live";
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

export default function Composer({ state, conv, dispatch, editing, onEdit }: {
  state: State;
  conv: Conversation;
  dispatch: Dispatch<Action>;
  editing: Message | null;
  onEdit: (m: Message | null) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const label = conv.kind === "channel" ? `#${conv.name}` : conversationLabel(conv, state);

  useEffect(() => {
    if (!editing) return;
    setText(editing.body);
    box.current?.focus();
  }, [editing]);

  async function submit() {
    const body = text.trim();
    if (!body) return;
    if (body.length > 10000) return setError("Message is too long (10,000 characters at most)");
    setError("");
    if (editing) {
      try {
        const message = await api<Message>("PATCH", `/messages/${editing.id}`, { body });
        dispatch({ type: "messageEdited", conversationId: conv.id, message });
        onEdit(null);
        setText("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not save the edit");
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
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    } else if (e.key === "Escape" && editing) {
      onEdit(null);
      setText("");
      setError("");
    } else if (e.key === "ArrowUp" && !editing && !text) {
      const last = [...(state.messages.get(conv.id) ?? [])].reverse().find((m) => m.userId === state.me.id && !m.pending && !m.deletedAt);
      if (last) {
        e.preventDefault();
        onEdit(last);
      }
    }
  }

  return (
    <div className="composer">
      {editing && <p className="muted">Editing message — Enter to save, Esc to cancel</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <textarea ref={box} aria-label={`Message ${label}`} rows={2} value={text} onChange={(e) => {
        setText(e.target.value);
        if (e.target.value && !editing) sendTyping(conv.id);
      }} onKeyDown={onKeyDown} />
    </div>
  );
}
