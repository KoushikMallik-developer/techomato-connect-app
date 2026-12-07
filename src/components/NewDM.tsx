import { useState, type FormEvent } from "react";
import { api, type User } from "../api";
import type { Conversation } from "../state";
import Dialog from "./Dialog";
import PeoplePicker from "./PeoplePicker";

export const MAX_OTHERS = 8; // group DMs hold at most 9 people including you

export default function NewDM({ me, users, onCreated, onClose }: { me: User; users: User[]; onCreated: (c: Conversation) => void; onClose: () => void }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState("");
  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    try {
      onCreated(await api<Conversation>("POST", "/dms", { userIds: [...picked] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the conversation");
    }
  }

  return (
    <Dialog title="New message" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <PeoplePicker label="People" max={MAX_OTHERS} people={users.filter((u) => u.id !== me.id && !u.deactivatedAt)} picked={picked} onToggle={toggle} />
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" disabled={picked.size === 0}>Start conversation</button>
      </form>
    </Dialog>
  );
}
