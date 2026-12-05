import { useState, type FormEvent } from "react";
import { api } from "../api";
import type { Conversation } from "../state";
import Dialog from "./Dialog";

export const NAME_RULE = "Use 1–80 lowercase letters, numbers, hyphens or underscores.";
const valid = (n: string) => /^[a-z0-9_-]{1,80}$/.test(n);

export default function NewChannel({ onCreated, onClose }: { onCreated: (c: Conversation) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [topic, setTopic] = useState("");
  const [isPrivate, setPrivate] = useState(false);
  const [error, setError] = useState("");
  const bad = name !== "" && !valid(name);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid(name)) return;
    setError("");
    try {
      onCreated(await api<Conversation>("POST", "/channels", { name, topic, isPrivate }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the channel");
    }
  }

  return (
    <Dialog title="New channel" onClose={onClose}>
      <form onSubmit={submit} className="stack">
        <label>
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} aria-invalid={bad} aria-describedby="name-rule" autoFocus />
        </label>
        <p id="name-rule" className={bad ? "error" : "muted"}>{NAME_RULE}</p>
        <label>
          Topic (optional)
          <input value={topic} onChange={(e) => setTopic(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={isPrivate} onChange={(e) => setPrivate(e.target.checked)} /> Private
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" disabled={!valid(name)}>Create channel</button>
      </form>
    </Dialog>
  );
}
