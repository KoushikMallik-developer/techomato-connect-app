import { useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { api } from "../api";
import { conversationLabel, type Action, type Conversation, type Message, type State } from "../state";
import Composer from "./Composer";
import MessageItem from "./MessageItem";
import Icon from "./Icon";
import { onMessagesKeyDown } from "../a11y";

/** The side panel for one thread: the parent, its replies and a reply box. */
export default function ThreadPanel({ state, conv, parentId, dispatch, onClose }: {
  state: State;
  conv: Conversation;
  parentId: number;
  dispatch: Dispatch<Action>;
  onClose: () => void;
}) {
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Message | null>(null);
  const [following, setFollowing] = useState<boolean | null>(null);
  const thread = state.threads.get(parentId);
  const box = useRef<HTMLDivElement>(null);

  const load = async () => {
    setError("");
    try {
      const [parent, replies] = await Promise.all([api<Message>("GET", `/messages/${parentId}`), api<Message[]>("GET", `/messages/${parentId}/replies`)]);
      dispatch({ type: "thread", parent, replies });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the thread");
    }
  };
  useEffect(() => void load(), [parentId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Mark replies read once they are shown.
  const newest = thread?.replies.reduce((n, m) => Math.max(n, m.id), 0) ?? 0;
  useEffect(() => {
    if (newest) api("POST", `/messages/${parentId}/thread/read`, { lastReadReplyId: newest }).catch(() => {});
  }, [newest, parentId]);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [newest]);

  const follow = async (on: boolean) => {
    try {
      await api(on ? "PUT" : "DELETE", `/messages/${parentId}/follow`);
      setFollowing(on);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change following");
    }
  };
  const iFollow = following ?? (thread ? thread.parent.userId === state.me.id || (thread.parent.replyUserIds ?? []).includes(state.me.id) : false);
  const name = conv.kind === "channel" ? `#${conv.name}` : conversationLabel(conv, state);

  return (
    <aside className="details thread" aria-label="Thread">
      <header className="panel-head">
        <h2>Thread <span className="muted">{name}</span></h2>
        <button className="secondary small" aria-pressed={iFollow} title={iFollow ? "You get notified about new replies" : "Get notified about new replies"}
          onClick={() => void follow(!iFollow)}>{iFollow ? "Unfollow" : "Follow"}</button>
        <button className="icon-btn" onClick={onClose} aria-label="Close thread" title="Close"><Icon name="close" size={20} /></button>
      </header>
      {error && <p role="alert" className="error">{error} <button onClick={() => void load()}>Retry</button></p>}
      <div className="messages" role="log" aria-label="Thread replies" ref={box} tabIndex={0} onKeyDown={onMessagesKeyDown}>
        {thread && <MessageItem state={state} m={thread.parent} conv={conv} dispatch={dispatch} inThread />}
        {thread && <div className="reply-count" role="separator">{thread.replies.length} {thread.replies.length === 1 ? "reply" : "replies"}</div>}
        {thread?.replies.map((m) => <MessageItem key={m.id} state={state} m={m} conv={conv} dispatch={dispatch} onEdit={setEditing} inThread editing={m.id === editing?.id} />)}
      </div>
      <Composer state={state} conv={conv} dispatch={dispatch} editing={null} onEdit={setEditing} parentId={parentId} />
    </aside>
  );
}
