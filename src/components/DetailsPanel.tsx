import { useState } from "react";
import { api } from "../api";
import { conversationLabel, type Conversation, type State } from "../state";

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
