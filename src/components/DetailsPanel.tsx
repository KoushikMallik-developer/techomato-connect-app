import { useEffect, useState } from "react";
import { api } from "../api";
import { renderMarkdown } from "../markdown";
import { namesFor } from "../notify";
import { conversationLabel, type Conversation, type Message, type State } from "../state";
import { fileUrl, formatSize, type FileInfo } from "../upload";

export default function DetailsPanel({ state, conv, onUpdated, onGone, onBack }: { state: State; conv: Conversation; onUpdated: (c: Conversation) => void; onGone: (id: number) => void; onBack?: () => void }) {
  const [topic, setTopic] = useState(conv.topic);
  const [invitee, setInvitee] = useState("");
  const [error, setError] = useState("");
  const isChannel = conv.kind === "channel";
  const isGeneral = isChannel && conv.name === "general";
  const candidates = [...state.users.values()].filter((u) => !u.deactivatedAt && !conv.memberIds.includes(u.id));

  async function run(fn: () => Promise<void>, fallback: string) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    }
  }
  const base = `/channels/${conv.id}`;
  const [pins, setPins] = useState<Message[]>([]);
  useEffect(() => {
    api<Message[]>("GET", `/conversations/${conv.id}/pins`).then(setPins, () => {});
  }, [conv.id, state.pinsVersion]);
  const [files, setFiles] = useState<(FileInfo & { uploaderId: number })[]>([]);
  useEffect(() => {
    if (state.me.features?.files) api<(FileInfo & { uploaderId: number })[]>("GET", `/conversations/${conv.id}/files`).then(setFiles, () => {});
  }, [conv.id, conv.lastMessageId, state.me.features?.files]);
  const notify = conv.notify ?? (conv.kind === "dm" ? "all" : "mentions");
  const setPrefs = (prefs: { notify?: string; muted?: boolean }) =>
    run(async () => onUpdated(await api<Conversation>("PATCH", `/conversations/${conv.id}/prefs`, prefs)), "Could not save the setting");

  return (
    <aside className="details" aria-label="Details">
      {onBack && <button className="secondary back" onClick={onBack}>Back</button>}
      <h2>{conversationLabel(conv, state)}</h2>
      {error && <p role="alert" className="error">{error}</p>}
      {isChannel && (
        <form onSubmit={(e) => { e.preventDefault(); run(async () => onUpdated(await api<Conversation>("PATCH", base, { topic })), "Could not save the topic"); }}>
          <label>
            Topic
            <input value={topic} onChange={(e) => setTopic(e.target.value)} />
          </label>
          <button type="submit" disabled={topic === conv.topic}>Save topic</button>
        </form>
      )}
      <fieldset>
        <legend>Notifications</legend>
        <label>
          Notify me about
          <select value={notify} onChange={(e) => void setPrefs({ notify: e.target.value })}>
            <option value="all">All new messages</option>
            <option value="mentions">Mentions only</option>
            <option value="nothing">Nothing</option>
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={!!conv.muted} onChange={(e) => void setPrefs({ muted: e.target.checked })} /> Mute this conversation</label>
      </fieldset>
      <h3>Pinned ({pins.length})</h3>
      <ul className="plain pins">
        {pins.map((m) => (
          <li key={m.id}>
            <div className="muted">{state.users.get(m.userId)?.displayName ?? "Unknown"}</div>
            <div className="body">{renderMarkdown(m.body, namesFor(state))}</div>
            <button className="secondary" onClick={() => run(async () => { await api("DELETE", `/conversations/${conv.id}/pins/${m.id}`); setPins((p) => p.filter((x) => x.id !== m.id)); }, "Could not unpin")}>Unpin</button>
          </li>
        ))}
      </ul>
      {state.me.features?.files && (
        <>
          <h3>Files ({files.length})</h3>
          <ul className="plain">
            {files.map((f) => (
              <li key={f.id}>
                <a href={fileUrl(f.id)} target="_blank" rel="noopener noreferrer">{f.name}</a>{" "}
                <span className="muted">{formatSize(f.size)} · {state.users.get(f.uploaderId)?.displayName ?? "Unknown"}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Members ({conv.memberIds.length})</h3>
      <ul className="plain">
        {conv.memberIds.map((id) => <li key={id}>{state.users.get(id)?.displayName ?? "Unknown"}</li>)}
      </ul>
      {isChannel && !conv.archivedAt && (
        <form onSubmit={(e) => { e.preventDefault(); if (invitee) run(async () => { await api("POST", `${base}/members`, { userIds: [Number(invitee)] }); onUpdated({ ...conv, memberIds: [...conv.memberIds, Number(invitee)] }); setInvitee(""); }, "Could not invite"); }}>
          <label>
            Invite
            <select value={invitee} onChange={(e) => setInvitee(e.target.value)}>
              <option value="">Choose a person</option>
              {candidates.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
            </select>
          </label>
          <button type="submit" disabled={!invitee}>Invite</button>
        </form>
      )}
      {isChannel && !isGeneral && (
        <div className="stack">
          <button className="secondary" onClick={() => run(async () => { await api("POST", `${base}/leave`); onGone(conv.id); }, "Could not leave")}>Leave channel</button>
          {(conv.createdBy === state.me.id || state.me.isAdmin) && <button className="danger" onClick={() => run(async () => { await api("POST", `${base}/archive`); onGone(conv.id); }, "Could not archive")}>Archive channel</button>}
        </div>
      )}
    </aside>
  );
}
