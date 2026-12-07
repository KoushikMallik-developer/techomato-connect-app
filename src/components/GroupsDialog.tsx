import { useState, type Dispatch, type FormEvent } from "react";
import { api } from "../api";
import type { Action, Group, State } from "../state";
import Dialog from "./Dialog";

/** People groups you can @mention, like @design. Anyone can create one or change members. */
export default function GroupsDialog({ state, dispatch, onClose }: { state: State; dispatch: Dispatch<Action>; onClose: () => void }) {
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [adding, setAdding] = useState<Record<number, string>>({});
  const [error, setError] = useState("");
  const groups = [...state.groups.values()].sort((a, b) => a.handle.localeCompare(b.handle));
  const people = [...state.users.values()].filter((u) => !u.deactivatedAt);

  async function run(fn: () => Promise<void>, fallback: string) {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    }
  }
  const create = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      dispatch({ type: "group", group: await api<Group>("POST", "/groups", { handle, name }) });
      setHandle("");
      setName("");
    }, "Could not create the group");
  };

  return (
    <Dialog title="People groups" onClose={onClose}>
      {error && <p role="alert" className="error">{error}</p>}
      <form className="stack" onSubmit={create}>
        <label>Handle <input value={handle} pattern="[a-z0-9_\-]{1,40}" title="Lowercase letters, digits, - and _" onChange={(e) => setHandle(e.target.value.toLowerCase())} /></label>
        <label>Name <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" disabled={!handle || !name}>Create group</button>
      </form>
      <ul className="stack">
        {groups.map((g) => (
          <li key={g.id} className="stack">
            <strong>@{g.handle}</strong> <span className="muted">{g.name}</span>
            <ul className="plain">
              {g.memberIds.map((id) => (
                <li key={id} className="row">
                  {state.users.get(id)?.displayName ?? "Unknown"}
                  <button className="secondary" aria-label={`Remove ${state.users.get(id)?.displayName ?? "person"} from @${g.handle}`}
                    onClick={() => void run(async () => dispatch({ type: "group", group: await api<Group>("DELETE", `/groups/${g.id}/members/${id}`) }), "Could not remove")}>Remove</button>
                </li>
              ))}
            </ul>
            <div className="row">
              <select aria-label={`Add a person to @${g.handle}`} value={adding[g.id] ?? ""} onChange={(e) => setAdding({ ...adding, [g.id]: e.target.value })}>
                <option value="">Choose a person</option>
                {people.filter((u) => !g.memberIds.includes(u.id)).map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
              </select>
              <button disabled={!adding[g.id]} onClick={() => void run(async () => {
                dispatch({ type: "group", group: await api<Group>("PUT", `/groups/${g.id}/members/${adding[g.id]}`) });
                setAdding({ ...adding, [g.id]: "" });
              }, "Could not add")}>Add</button>
              {state.me.isAdmin && (
                <button className="danger" onClick={() => void run(async () => {
                  await api("DELETE", `/groups/${g.id}`);
                  dispatch({ type: "group/removed", id: g.id });
                }, "Could not delete")}>Delete group</button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
