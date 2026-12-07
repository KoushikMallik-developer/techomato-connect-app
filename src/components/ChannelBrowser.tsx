import { useEffect, useState } from "react";
import { api } from "../api";
import type { Conversation } from "../state";
import Dialog from "./Dialog";

type Listed = Conversation & { memberCount: number };

export default function ChannelBrowser({ joinedIds, onJoined, onClose }: { joinedIds: Set<number>; onJoined: (c: Conversation) => void; onClose: () => void }) {
  const [list, setList] = useState<Listed[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Listed[]>("GET", "/channels").then(setList, (e) => setError(e.message));
  }, []);

  async function join(c: Listed) {
    setError("");
    try {
      onJoined(await api<Conversation>("POST", `/channels/${c.id}/join`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not join");
    }
  }

  return (
    <Dialog title="Browse channels" onClose={onClose}>
      {error && <p role="alert" className="error">{error}</p>}
      {!list && !error && <p className="muted">Loading…</p>}
      <ul className="plain">
        {list?.filter((c) => !joinedIds.has(c.id)).map((c) => (
          <li key={c.id} className="row">
            <span><strong>#{c.name}</strong> <span className="muted">{c.memberCount} members{c.topic && ` · ${c.topic}`}</span></span>
            <button onClick={() => join(c)} aria-label={`Join ${c.name}`}>Join</button>
          </li>
        ))}
      </ul>
      {list && !list.some((c) => !joinedIds.has(c.id)) && <p className="muted">You are in every public channel.</p>}
    </Dialog>
  );
}
