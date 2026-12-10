import { useState, type Dispatch, type FormEvent } from "react";
import { api } from "../api";
import type { Action, Group, State } from "../state";
import Dialog from "./Dialog";
import { ask } from "./Confirm";
import PeoplePicker from "./PeoplePicker";

/** People groups you can @mention, like @design. Anyone can create one or change members. */
export default function GroupsDialog({ state, dispatch, onClose }: { state: State; dispatch: Dispatch<Action>; onClose: () => void }) {
  const [handle, setHandle] = useState("");
  const [name, setName] = useState("");
  const [addingTo, setAddingTo] = useState<number | null>(null); // the group whose people picker is open
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [error, setError] = useState("");
  const groups = [...state.groups.values()].sort((a, b) => a.handle.localeCompare(b.handle));
  const people = [...state.users.values()].filter((u) => !u.deactivatedAt);
  const badHandle = handle !== "" && !/^[a-z0-9_-]{1,40}$/.test(handle);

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
        <label>
          Handle
          <input value={handle} placeholder="design-team" aria-invalid={badHandle} aria-describedby="handle-note" onChange={(e) => setHandle(e.target.value.toLowerCase())} />
        </label>
        <p id="handle-note" className={badHandle ? "error" : "muted"}>People mention the group with it, like @design-team. Use 1–40 lowercase letters, numbers, - or _.</p>
        <label>Name <input value={name} maxLength={80} placeholder="Design team" onChange={(e) => setName(e.target.value)} /></label>
        <button type="submit" disabled={!handle || !name || badHandle}>Create group</button>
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
            {addingTo === g.id && (
              <PeoplePicker label={`Add people to @${g.handle}`} people={people.filter((u) => !g.memberIds.includes(u.id))} picked={picked}
                onToggle={(id) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; })} />
            )}
            <div className="row">
              {addingTo === g.id ? (
                <button disabled={!picked.size} onClick={() => void run(async () => {
                  for (const id of picked) dispatch({ type: "group", group: await api<Group>("PUT", `/groups/${g.id}/members/${id}`) });
                  setPicked(new Set());
                  setAddingTo(null);
                }, "Could not add")}>Add {picked.size || ""}</button>
              ) : (
                <button className="secondary" onClick={() => { setAddingTo(g.id); setPicked(new Set()); }}>Add people</button>
              )}
              {state.me.isAdmin && (
                <button className="danger" onClick={async () => (await ask("Delete group", `Delete @${g.handle} for everyone? This can't be undone.`, "Delete")) && void run(async () => {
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
